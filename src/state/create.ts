// Adding a user, a device or a group in one step. The card that adds one collects the choices
// first (a draft), so nothing half-made ever stands on the page.

import { makeDevice, type Device, type GroupKind, type Id, type Ownership, type Scenario } from '../engine/model';
import { hasSuggestedName, shapeDefaults, suggestedName, type Kind } from './kinds';
import { duplicateDevice, setRole, updateDevice, type Role } from './mutations';

/** The name as something in the list already carries it, however it was typed here. null when it is free. */
export function takenName(items: Array<{ name: string }>, name: string): string | null {
  const wanted = name.trim().toLowerCase();
  if (wanted === '') return null;
  return items.find((item) => item.name.trim().toLowerCase() === wanted)?.name.trim() ?? null;
}

// ── Devices ──────────────────────────────────────────────────────────────

export interface DeviceDraft {
  kind: Kind;
  /** Its primary user, or null for a device nobody is the primary user of. */
  userId: Id | null;
  /** Left empty, the device gets the suggested name. */
  name: string;
  ownership: Ownership;
  /** The device groups it starts in. */
  groupIds: Id[];
}

const DRAFT_ID = '(new)';

function deviceFrom(draft: DeviceDraft, id: Id): Device {
  return makeDevice({
    id,
    name: '',
    userId: draft.userId,
    ownership: draft.ownership,
    ...shapeDefaults(draft.kind.form, draft.kind.platform),
  });
}

/** The name the device gets if nobody types one: "Anna's iPhone". */
export function draftName(s: Scenario, draft: DeviceDraft): string {
  return suggestedName(s, deviceFrom(draft, DRAFT_ID));
}

export function createDevice(s: Scenario, draft: DeviceDraft, id: Id): Scenario {
  const device = deviceFrom(draft, id);
  const name = draft.name.trim() || suggestedName(s, device);
  return {
    ...s,
    devices: [...s.devices, { ...device, name }],
    groups: s.groups.map((g) =>
      g.kind === 'device' && draft.groupIds.includes(g.id) ? { ...g, memberIds: [...g.memberIds, id] } : g,
    ),
  };
}

/** A copy of a device, in the same device groups. A device that never got a name of its own gets a numbered one. */
export function copyDevice(s: Scenario, id: Id, copyId: Id): Scenario {
  const source = s.devices.find((d) => d.id === id);
  if (!source) return s;
  const next = duplicateDevice(s, id, copyId);
  if (!hasSuggestedName(s, source)) return next;
  const copy = next.devices.find((d) => d.id === copyId);
  return copy ? updateDevice(next, copyId, { name: suggestedName(next, copy) }) : next;
}

// ── Users ────────────────────────────────────────────────────────────────

// Made-up first names, so a new user reads like a person. The examples use the first three.
const NAMES = ['Alex', 'Sam', 'Dana', 'Robin', 'Kim', 'Noor', 'Jo', 'Mika', 'Toni', 'Charlie', 'Ola', 'Kai'];

/** A name nobody in the scenario has yet. */
export function suggestedUserName(s: Scenario): string {
  const taken = new Set(s.users.map((u) => u.name.trim().toLowerCase()));
  const free = NAMES.find((name) => !taken.has(name.toLowerCase()));
  if (free) return free;
  for (let n = s.users.length + 1; ; n++) {
    if (!taken.has(`user ${n}`)) return `User ${n}`;
  }
}

export interface UserDraft {
  /** Left empty, the user gets the suggested name. */
  name: string;
  /** Their first device, or null for none. */
  device: Kind | null;
  /** The user groups they start in. */
  groupIds: Id[];
}

const firstDevice = (kind: Kind, userId: Id): DeviceDraft => ({ kind, userId, name: '', ownership: 'Corporate', groupIds: [] });

/** The name the user's first device will get, to show before anything is added. */
export function firstDeviceName(s: Scenario, draft: UserDraft): string | null {
  if (!draft.device) return null;
  const name = draft.name.trim() || suggestedUserName(s);
  return draftName({ ...s, users: [...s.users, { id: DRAFT_ID, name }] }, firstDevice(draft.device, DRAFT_ID));
}

export function createUser(s: Scenario, draft: UserDraft, userId: Id, deviceId: Id): Scenario {
  const name = draft.name.trim() || suggestedUserName(s);
  const next: Scenario = {
    ...s,
    users: [...s.users, { id: userId, name }],
    groups: s.groups.map((g) =>
      g.kind === 'user' && draft.groupIds.includes(g.id) ? { ...g, memberIds: [...g.memberIds, userId] } : g,
    ),
  };
  return draft.device ? createDevice(next, firstDevice(draft.device, userId), deviceId) : next;
}

// ── Groups ───────────────────────────────────────────────────────────────

/** "User group 1", "Device group 2": each type counts for itself. */
export function suggestedGroupName(s: Scenario, kind: GroupKind): string {
  const word = kind === 'user' ? 'User group' : 'Device group';
  const taken = new Set(s.groups.map((g) => g.name.trim().toLowerCase()));
  for (let n = s.groups.filter((g) => g.kind === kind).length + 1; ; n++) {
    if (!taken.has(`${word} ${n}`.toLowerCase())) return `${word} ${n}`;
  }
}

export interface GroupDraft {
  /** Left empty, the group gets the suggested name. */
  name: string;
  kind: GroupKind;
  memberIds: Id[];
  /** Its part in the assignment. */
  role: Role;
}

export function createGroup(s: Scenario, draft: GroupDraft, id: Id): Scenario {
  const name = draft.name.trim() || suggestedGroupName(s, draft.kind);
  const pool: Array<{ id: Id }> = draft.kind === 'user' ? s.users : s.devices;
  // Only users go in a user group, and only devices in a device group.
  const memberIds = pool.map((item) => item.id).filter((memberId) => draft.memberIds.includes(memberId));
  const next: Scenario = { ...s, groups: [...s.groups, { id, name, kind: draft.kind, memberIds }] };
  return setRole(next, id, draft.role);
}
