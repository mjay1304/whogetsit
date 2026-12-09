import LZString from 'lz-string';
import { describe, expect, it } from 'vitest';
import { makeAssignment, makeDevice, type Device, type Scenario } from '../engine/model';
import { blankScenario, cloneScenario, PRESETS } from '../presets';
import { bytesToText, decodeLink, encodeLink } from './link';
import { DICTIONARY_V1 } from './linkDictionary';
import {
  addDevice,
  addFilter,
  addGroup,
  addUser,
  platformDefaults,
  removeDevice,
  setRole,
  toggleMember,
  updateAssignment,
  updateDevice,
  updateGroup,
  updatePayload,
  updateUser,
} from './mutations';
import { decodeScenario, encodeScenario, readHash, sanitizeScenario, writeHash } from './share';

/** A link does not carry the title. */
const untitled = (s: Scenario): Scenario => ({ ...s, title: '' });
const first = (): Scenario => cloneScenario(PRESETS[0]!.scenario);

/** A scenario someone built from the blank one, with nothing but their own names in it. */
function ownScenario(): Scenario {
  let s = blankScenario();
  s = updatePayload(s, { name: 'Zscaler Client Connector', kind: 'app' });
  s = updateUser(s, 'u1', { name: 'Katarzyna' });
  s = addUser(s);
  s = updateUser(s, 'u2', { name: 'Jürgen' });
  s = updateDevice(s, 'd1', { name: 'WAW-NB-00231', model: 'Latitude 5550', manufacturer: 'Dell Inc.' });
  s = addDevice(s, 'u2');
  s = updateDevice(s, 'd2', { name: 'MUC-NB-00417', ownership: 'Personal' });
  s = addDevice(s, 'u2');
  s = updateDevice(s, 'd3', { name: 'MUC-TAB-0009', platform: 'Android' });
  s = addGroup(s, 'device');
  s = updateGroup(s, 'g1', { name: 'SG-Intune-Privatgeräte' });
  s = toggleMember(s, 'g1', 'd2');
  s = addGroup(s, 'user');
  s = updateGroup(s, 'g2', { name: 'SG-Vertrieb-DACH' });
  s = toggleMember(s, 'g2', 'u2');
  s = addFilter(s);
  s = setRole(s, 'g1', 'exclude');
  return s;
}

// A small repeatable random source, so a failure can be reproduced.
function random(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const WORDS = ['Sales', 'Müller', 'Çağrı', '東京', 'Kiosk 🖥️', "O'Brien", 'a "quoted" one', '', 'x', 'Personal devices', 'SG-INT-0042'];

function randomScenario(seed: number): Scenario {
  const next = random(seed);
  const int = (below: number): number => Math.floor(next() * below);
  const pick = <T>(items: readonly T[]): T => items[int(items.length)]!;
  const word = (): string => `${pick(WORDS)}${next() < 0.5 ? ` ${int(1000)}` : ''}`;
  const some = <T>(items: T[]): T[] => items.filter(() => next() < 0.5);

  const users = Array.from({ length: int(5) }, (_, i) => ({ id: `u${i + 1}`, name: word() }));
  const devices = Array.from({ length: int(7) }, (_, i): Device => {
    const platform = pick(['Windows', 'iOS/iPadOS', 'macOS', 'Android'] as const);
    return makeDevice({
      id: `d${i + 1}`,
      name: word(),
      userId: users.length > 0 && next() < 0.8 ? pick(users).id : null,
      platform,
      ownership: pick(['Corporate', 'Personal', 'Unknown'] as const),
      ...platformDefaults(platform),
      ...(next() < 0.3 ? { model: word() } : {}),
      ...(next() < 0.2 ? { category: word() || null } : {}),
      ...(next() < 0.2 ? { enrollmentProfileName: word() || null } : {}),
      ...(next() < 0.2 ? { osVersion: `${int(20)}.${int(10)}` } : {}),
      ...(next() < 0.1 ? { manufacturer: '' } : {}),
      ...(next() < 0.1 ? { sku: null, trustType: null, cpuArchitecture: null } : {}),
    });
  });
  const groups = Array.from({ length: int(5) }, (_, i) => {
    const kind = pick(['user', 'device'] as const);
    const members = kind === 'user' ? users : devices;
    return { id: `g${i + 1}`, name: word(), kind, memberIds: some(members.map((m) => m.id)) };
  });
  const filters = Array.from({ length: int(3) }, (_, i) => ({
    id: `f${i + 1}`,
    name: word(),
    rule: `(device.model -startsWith "${word()}") or (device.deviceOwnership -eq "Personal")`,
  }));
  const targets = some(['@all-users', '@all-devices', ...groups.map((g) => g.id)]);
  const assignments = targets.map((groupId, i) =>
    makeAssignment({
      id: `a${i + 1}`,
      groupId,
      mode: groupId.startsWith('@') || next() < 0.5 ? 'include' : 'exclude',
      intent: pick(['required', 'available', 'availableWithoutEnrollment', 'uninstall'] as const),
      filterId: filters.length > 0 && next() < 0.5 ? pick(filters).id : null,
      filterMode: pick(['include', 'exclude'] as const),
    }),
  );
  return {
    v: 1,
    title: '',
    users,
    devices,
    groups,
    filters,
    payload: { name: word(), kind: pick(['policy', 'app'] as const), platform: pick(['Windows', 'iOS/iPadOS', 'macOS', 'Android'] as const), assignments },
  };
}

describe('short links', () => {
  it('bring every example back as it was', () => {
    for (const preset of PRESETS) {
      expect(decodeScenario(encodeScenario(preset.scenario)), preset.id).toEqual(untitled(preset.scenario));
    }
    expect(decodeScenario(encodeScenario(blankScenario()))).toEqual(untitled(blankScenario()));
    expect(decodeScenario(encodeScenario(ownScenario()))).toEqual(untitled(ownScenario()));
  });

  it('bring 300 random scenarios back as they were', () => {
    for (let seed = 1; seed <= 300; seed++) {
      const scenario = sanitizeScenario(randomScenario(seed))!;
      expect(decodeScenario(encodeScenario(scenario)), `seed ${seed}`).toEqual(scenario);
    }
  });

  it('use letters, digits, "-" and "_" only', () => {
    for (let seed = 1; seed <= 50; seed++) {
      expect(encodeScenario(randomScenario(seed))).toMatch(/^[A-Za-z0-9_-]+$/);
    }
  });

  it('number the ids again, and keep who belongs where', () => {
    // Alex's iPad (d2) is the member of "Personal devices". Remove the device before it.
    const opened = decodeScenario(encodeScenario(removeDevice(first(), 'd1')))!;
    expect(opened.devices.map((d) => [d.id, d.name])).toEqual([
      ['d1', "Alex's iPad"],
      ['d2', "Sam's iPhone"],
    ]);
    expect(opened.groups[0]!.memberIds).toEqual(['d1']);
    expect(opened.devices[0]!.userId).toBe('u1');
  });

  it('are short', () => {
    const length = (s: Scenario): number => writeHash({ presetId: null, scenario: s }).length;
    for (const preset of PRESETS) {
      const s = cloneScenario(preset.scenario);
      const edits = [
        addDevice(s),
        updateDevice(s, s.devices[0]!.id, { name: 'CONTOSO-PC-0042' }),
        updateAssignment(s, s.payload.assignments[0]!.id, { intent: 'available' }),
      ];
      for (const edited of edits) expect(length(edited), preset.id).toBeLessThanOrEqual(40);
    }
    expect(length(ownScenario())).toBeLessThanOrEqual(220);
    // The form used before was five to fifty times as long.
    const before = (s: Scenario): number => LZString.compressToEncodedURIComponent(JSON.stringify(s)).length + 3;
    expect(before(ownScenario())).toBeGreaterThan(5 * length(ownScenario()));
    expect(before(addDevice(first()))).toBeGreaterThan(40 * length(addDevice(first())));
  });

  it('come back as nothing, never as an error, when the text is not a link', () => {
    const next = random(7);
    const letters = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_';
    const texts = ['', '=', '%%%', 'not a link', '1wFvK', 'A', 'AAAA', '____', encodeLink(ownScenario()) + '!'];
    for (let i = 0; i < 2000; i++) {
      texts.push(Array.from({ length: 1 + Math.floor(next() * 80) }, () => letters[Math.floor(next() * 64)]).join(''));
    }
    // Every cut and every single changed letter of a real link.
    const real = encodeLink(ownScenario());
    for (let i = 0; i < real.length; i++) {
      texts.push(real.slice(0, i));
      texts.push(real.slice(0, i) + letters[Math.floor(next() * 64)] + real.slice(i + 1));
    }
    for (const text of texts) {
      const opened = decodeScenario(text);
      // Whatever comes back is either nothing or a scenario that is safe to show.
      if (opened !== null) expect(sanitizeScenario(opened), text).toEqual(opened);
    }
    expect(decodeScenario('')).toBeNull();
    expect(decodeScenario('not a link')).toBeNull();
    expect(decodeLink('A')).toBeNull();
  });

  it('are reported as unreadable when a letter is wrong or the end is missing', () => {
    const real = encodeLink(ownScenario());
    let opened = 0;
    for (let i = 0; i < real.length; i++) {
      if (decodeScenario(real.slice(0, i)) !== null) opened++;
      const other = real[i] === 'A' ? 'B' : 'A';
      if (decodeScenario(real.slice(0, i) + other + real.slice(i + 1)) !== null) opened++;
    }
    // The check is one byte, so a damaged link slips through about once in 256 times.
    expect(opened).toBeLessThanOrEqual(6);
  });

  it('refuse a link that would unfold into far too much', () => {
    // One plain byte, then twice "repeat the byte before this one 30 million times".
    const bomb = bytesToText(Uint8Array.from([0x02, 0x41, 0xf9, 0x8d, 0xce, 0x1c, 0x01, 0xf9, 0x8d, 0xce, 0x1c, 0x01, 0x00]));
    const started = Date.now();
    expect(decodeLink(bomb)).toBeNull();
    expect(Date.now() - started).toBeLessThan(500);
  });

  it('are what the page writes and reads', () => {
    const edited = addDevice(first());
    const hash = writeHash({ presetId: null, scenario: edited });
    expect(hash.startsWith('#c=')).toBe(true);
    expect(readHash(hash)).toEqual({ kind: 'scenario', scenario: untitled(edited) });
    expect(readHash('#c=!!!')).toEqual({ kind: 'none' });
  });
});

// Links that are out in the world. If one of these fails, old links have stopped opening:
// undo the change to link.ts or linkDictionary.ts instead of updating the expectation.
describe('links made on 7 December 2026 still open', () => {
  const fingerprint = (text: string): string => {
    let h = 0x811c9dc5;
    for (let i = 0; i < text.length; i++) {
      h ^= text.charCodeAt(i);
      h = Math.imul(h, 0x01000193) >>> 0;
    }
    return h.toString(16).padStart(8, '0');
  };

  it('the dictionary has not changed', () => {
    expect(DICTIONARY_V1.length).toBe(5488);
    expect(fingerprint(DICTIONARY_V1)).toBe('0ca2f5fd');
  });

  it('short links', () => {
    expect(decodeScenario('1wFvKw')).toEqual(untitled(first()));
    expect(decodeScenario('0QFvBgICAXg')).toEqual(untitled(updateAssignment(first(), 'a1', { intent: 'available' })));
    expect(decodeScenario('U28CEQEQBuKAmQVxAfcUZXVR')).toEqual(untitled(updateDevice(first(), 'd2', { name: 'Alex’s iPad Pro' })));
    // "Start from scratch" as it was that day: the names it starts with have changed since.
    const scratch = updateDevice(updateUser(blankScenario(), 'u1', { name: 'User 1' }), 'd1', { name: 'DEVICE-01' });
    expect(decodeScenario('Q_MKag')).toEqual(untitled(scratch));
    expect(
      decodeScenario(
        'HBhac2NhbGVyIENsaWVuAaUGBm5uZQGnA0YBAglLYXRhcnp5bmEHSsO8cmdlbgMMV0FXLU5CLTAwMjMxASXWBRA1NTUwDE1VQwUoCjQxNwIEAw8EVEEBEGwwOQIDAhdTRy1JbnR1bmUtUHJpdmF0Z2Vyw6R0ZQEBARBTRy1WZXJ0cmllYi1EQUNIAAEBAQgJxRBLygID3AHM',
      ),
    ).toEqual(untitled(ownScenario()));
  });

  it('the long links from before (#s=)', () => {
    const scenario = addDevice(first());
    const old = `#s=${LZString.compressToEncodedURIComponent(JSON.stringify(scenario))}`;
    expect(readHash(old)).toEqual({ kind: 'scenario', scenario });
    expect(readHash('#s=broken')).toEqual({ kind: 'none' });
  });
});
