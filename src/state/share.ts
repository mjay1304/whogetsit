// Scenario ⇄ URL. The whole scenario is held in the link's fragment (#c=...), so a link is
// self-contained and nothing is sent to a server. link.ts makes that text short. Data read
// back from a link is untrusted, so it is rebuilt field by field.
//
// Three kinds of link are read:
//   #example=<id>   an example as it ships
//   #c=<text>       a scenario, in the short form (written since 7 December 2026)
//   #s=<text>       a scenario, in the long form used before that; read, never written

import LZString from 'lz-string';
import {
  ALL_DEVICES,
  ALL_USERS,
  INTENTS,
  OWNERSHIPS,
  PLATFORMS,
  type Assignment,
  type Device,
  type Filter,
  type Group,
  type Scenario,
  type User,
} from '../engine/model';
import { MAX_RULE_LENGTH } from '../engine/filterParser';
import { decodeLink, encodeLink } from './link';

const MAX_ITEMS = 100;
const MAX_TEXT = 120;

type Raw = Record<string, unknown>;

const obj = (v: unknown): Raw => (v !== null && typeof v === 'object' && !Array.isArray(v) ? (v as Raw) : {});
const arr = (v: unknown): Raw[] => (Array.isArray(v) ? v.slice(0, MAX_ITEMS).map(obj) : []);
const str = (v: unknown, max = MAX_TEXT): string => (typeof v === 'string' ? v.slice(0, max) : '');
const strOrNull = (v: unknown): string | null => (typeof v === 'string' && v !== '' ? v.slice(0, MAX_TEXT) : null);
const oneOf = <T extends string>(v: unknown, options: readonly T[], fallback: T): T =>
  options.includes(v as T) ? (v as T) : fallback;

function uniqueById<T extends { id: string }>(items: T[]): T[] {
  const seen = new Set<string>();
  return items.filter((item) => {
    if (item.id === '' || item.id.startsWith('@') || seen.has(item.id)) return false;
    seen.add(item.id);
    return true;
  });
}

/** Rebuilds a scenario from unknown data, dropping anything malformed or dangling. */
export function sanitizeScenario(data: unknown): Scenario | null {
  const root = obj(data);
  if (root.v !== 1) return null;

  const users: User[] = uniqueById(arr(root.users).map((u) => ({ id: str(u.id, 40), name: str(u.name) })));
  const userIds = new Set(users.map((u) => u.id));

  const devices: Device[] = uniqueById(
    arr(root.devices).map((d) => {
      const userId = str(d.userId, 40);
      return {
        id: str(d.id, 40),
        name: str(d.name),
        userId: userIds.has(userId) ? userId : null,
        platform: oneOf(d.platform, PLATFORMS, 'Windows'),
        ownership: oneOf(d.ownership, OWNERSHIPS, 'Corporate'),
        manufacturer: str(d.manufacturer),
        model: str(d.model),
        category: strOrNull(d.category),
        enrollmentProfileName: strOrNull(d.enrollmentProfileName),
        osVersion: str(d.osVersion, 40),
        sku: strOrNull(d.sku),
        trustType: strOrNull(d.trustType),
        cpuArchitecture: strOrNull(d.cpuArchitecture),
      };
    }),
  );
  const deviceIds = new Set(devices.map((d) => d.id));

  const groups: Group[] = uniqueById(
    arr(root.groups).map((g) => {
      const kind = oneOf(g.kind, ['user', 'device'] as const, 'user');
      const valid = kind === 'user' ? userIds : deviceIds;
      const memberIds = Array.isArray(g.memberIds)
        ? [...new Set(g.memberIds.filter((m): m is string => typeof m === 'string' && valid.has(m)))]
        : [];
      return { id: str(g.id, 40), name: str(g.name), kind, memberIds };
    }),
  );
  const groupIds = new Set<string>([...groups.map((g) => g.id), ALL_USERS, ALL_DEVICES]);

  const filters: Filter[] = uniqueById(
    arr(root.filters).map((f) => ({ id: str(f.id, 40), name: str(f.name), rule: str(f.rule, MAX_RULE_LENGTH + 500) })),
  );
  const filterIds = new Set(filters.map((f) => f.id));

  const payload = obj(root.payload);
  const assignments: Assignment[] = uniqueById(
    arr(payload.assignments).map((a) => {
      const filterId = str(a.filterId, 40);
      return {
        id: str(a.id, 40),
        groupId: str(a.groupId, 40),
        mode: oneOf(a.mode, ['include', 'exclude'] as const, 'include'),
        intent: oneOf(a.intent, INTENTS, 'required'),
        filterId: filterIds.has(filterId) ? filterId : null,
        filterMode: oneOf(a.filterMode, ['include', 'exclude'] as const, 'include'),
      };
    }),
  )
    .filter((a) => groupIds.has(a.groupId))
    // The built-in groups can only be included, and a group has one assignment at most.
    .filter((a) => !(a.mode === 'exclude' && a.groupId.startsWith('@')))
    .filter((a, index, all) => all.findIndex((other) => other.groupId === a.groupId) === index);

  return {
    v: 1,
    title: str(root.title),
    users,
    devices,
    groups,
    filters,
    payload: {
      name: str(payload.name),
      kind: oneOf(payload.kind, ['policy', 'app'] as const, 'policy'),
      platform: oneOf(payload.platform, PLATFORMS, 'Windows'),
      assignments,
    },
  };
}

export function encodeScenario(scenario: Scenario): string {
  return encodeLink(scenario);
}

export function decodeScenario(encoded: string): Scenario | null {
  const data = decodeLink(encoded);
  return data === null ? null : sanitizeScenario(data);
}

/** The long form (#s=...) that links had before the short one. */
export function decodeOldScenario(encoded: string): Scenario | null {
  try {
    const json = LZString.decompressFromEncodedURIComponent(encoded);
    if (!json) return null;
    return sanitizeScenario(JSON.parse(json));
  } catch {
    return null;
  }
}

export type HashState = { kind: 'example'; id: string } | { kind: 'scenario'; scenario: Scenario } | { kind: 'none' };

/** Reads "#example=<id>", "#c=<data>" or the older "#s=<data>" from a location hash. */
export function readHash(hash: string): HashState {
  const params = new URLSearchParams(hash.replace(/^#/, ''));
  const example = params.get('example');
  if (example) return { kind: 'example', id: example };
  const short = params.get('c');
  const old = params.get('s');
  const scenario = short ? decodeScenario(short) : old ? decodeOldScenario(old) : null;
  return scenario ? { kind: 'scenario', scenario } : { kind: 'none' };
}

export function writeHash(state: { presetId: string | null; scenario: Scenario }): string {
  return state.presetId ? `#example=${state.presetId}` : `#c=${encodeScenario(state.scenario)}`;
}
