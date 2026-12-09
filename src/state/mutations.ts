// Pure scenario edits. Each returns a new scenario and keeps references consistent
// (deleting a user removes them from groups, deleting a filter clears it from assignments...).
// The add functions take an optional id, so the caller can select the new thing right away.

import {
  ALL_USERS,
  makeAssignment,
  makeDevice,
  type Assignment,
  type AssignmentMode,
  type Device,
  type Filter,
  type Group,
  type GroupKind,
  type Id,
  type Platform,
  type Scenario,
  type User,
} from '../engine/model';

export function newId(prefix: string, existing: Array<{ id: Id }>): Id {
  const taken = new Set(existing.map((item) => item.id));
  let n = existing.length + 1;
  while (taken.has(`${prefix}${n}`)) n++;
  return `${prefix}${n}`;
}

const patchById = <T extends { id: Id }>(items: T[], id: Id, patch: Partial<T>): T[] =>
  items.map((item) => (item.id === id ? { ...item, ...patch } : item));

// ── Users ────────────────────────────────────────────────────────────────

export function addUser(s: Scenario, id: Id = newId('u', s.users)): Scenario {
  return { ...s, users: [...s.users, { id, name: `User ${s.users.length + 1}` }] };
}

export function updateUser(s: Scenario, id: Id, patch: Partial<User>): Scenario {
  return { ...s, users: patchById(s.users, id, patch) };
}

export function removeUser(s: Scenario, id: Id): Scenario {
  return {
    ...s,
    users: s.users.filter((u) => u.id !== id),
    devices: s.devices.map((d) => (d.userId === id ? { ...d, userId: null } : d)),
    groups: s.groups.map((g) =>
      g.kind === 'user' ? { ...g, memberIds: g.memberIds.filter((m) => m !== id) } : g,
    ),
  };
}

// ── Devices ──────────────────────────────────────────────────────────────

/** Typical property values when a device switches platform. */
export function platformDefaults(platform: Platform): Partial<Device> {
  switch (platform) {
    case 'Windows':
      return {
        manufacturer: 'Microsoft Corporation',
        model: 'Surface Laptop 6',
        osVersion: '10.0.26100.2314',
        sku: 'Enterprise',
        trustType: 'Azure AD joined',
        cpuArchitecture: 'amd64',
      };
    case 'iOS/iPadOS':
      return {
        manufacturer: 'Apple',
        model: 'iPhone 15',
        osVersion: '18.1.1',
        sku: null,
        trustType: null,
        cpuArchitecture: null,
      };
    case 'macOS':
      return {
        manufacturer: 'Apple',
        model: 'MacBook Air',
        osVersion: '15.1.1',
        sku: null,
        trustType: null,
        cpuArchitecture: 'arm64',
      };
    case 'Android':
      return {
        manufacturer: 'Samsung',
        model: 'Galaxy S24',
        osVersion: '15.0',
        sku: null,
        trustType: null,
        cpuArchitecture: null,
      };
  }
}

/** A new device starts on the platform of the app or policy, so it is applicable straight away. */
export function addDevice(
  s: Scenario,
  userId: Id | null = s.users[0]?.id ?? null,
  id: Id = newId('d', s.devices),
): Scenario {
  const number = String(s.devices.length + 1).padStart(2, '0');
  const { platform } = s.payload;
  const device = makeDevice({ id, name: `DEVICE-${number}`, userId, platform, ...platformDefaults(platform) });
  return { ...s, devices: [...s.devices, device] };
}

export function updateDevice(s: Scenario, id: Id, patch: Partial<Device>): Scenario {
  const withDefaults = patch.platform ? { ...platformDefaults(patch.platform), ...patch } : patch;
  return { ...s, devices: patchById(s.devices, id, withDefaults) };
}

export function removeDevice(s: Scenario, id: Id): Scenario {
  return {
    ...s,
    devices: s.devices.filter((d) => d.id !== id),
    groups: s.groups.map((g) =>
      g.kind === 'device' ? { ...g, memberIds: g.memberIds.filter((m) => m !== id) } : g,
    ),
  };
}

// ── Groups ───────────────────────────────────────────────────────────────

export function addGroup(s: Scenario, kind: GroupKind, id: Id = newId('g', s.groups)): Scenario {
  const name = kind === 'user' ? `User group ${s.groups.length + 1}` : `Device group ${s.groups.length + 1}`;
  return { ...s, groups: [...s.groups, { id, name, kind, memberIds: [] }] };
}

export function updateGroup(s: Scenario, id: Id, patch: Partial<Group>): Scenario {
  const current = s.groups.find((g) => g.id === id);
  // Members of a user group are users, members of a device group are devices: switching kind empties it.
  const kindChanged = current && patch.kind && patch.kind !== current.kind;
  return { ...s, groups: patchById(s.groups, id, kindChanged ? { ...patch, memberIds: [] } : patch) };
}

export function toggleMember(s: Scenario, groupId: Id, memberId: Id): Scenario {
  return {
    ...s,
    groups: s.groups.map((g) => {
      if (g.id !== groupId) return g;
      const has = g.memberIds.includes(memberId);
      return { ...g, memberIds: has ? g.memberIds.filter((m) => m !== memberId) : [...g.memberIds, memberId] };
    }),
  };
}

export function removeGroup(s: Scenario, id: Id): Scenario {
  return {
    ...s,
    groups: s.groups.filter((g) => g.id !== id),
    payload: { ...s.payload, assignments: s.payload.assignments.filter((a) => a.groupId !== id) },
  };
}

// ── Filters ──────────────────────────────────────────────────────────────

export function addFilter(s: Scenario, id: Id = newId('f', s.filters)): Scenario {
  return {
    ...s,
    filters: [
      ...s.filters,
      { id, name: `Filter ${s.filters.length + 1}`, rule: '(device.deviceOwnership -eq "Corporate")' },
    ],
  };
}

export function updateFilter(s: Scenario, id: Id, patch: Partial<Filter>): Scenario {
  return { ...s, filters: patchById(s.filters, id, patch) };
}

export function removeFilter(s: Scenario, id: Id): Scenario {
  return {
    ...s,
    filters: s.filters.filter((f) => f.id !== id),
    payload: {
      ...s.payload,
      assignments: s.payload.assignments.map((a) => (a.filterId === id ? { ...a, filterId: null } : a)),
    },
  };
}

// ── Payload and assignments ──────────────────────────────────────────────

export function updatePayload(
  s: Scenario,
  patch: Partial<Pick<Scenario['payload'], 'name' | 'kind' | 'platform'>>,
): Scenario {
  return { ...s, payload: { ...s.payload, ...patch } };
}

export function addAssignment(s: Scenario, mode: AssignmentMode): Scenario | null {
  const id = newId('a', s.payload.assignments);
  // Only real groups can be excluded; the built-in groups can only be included.
  const groupId = mode === 'include' ? ALL_USERS : s.groups[0]?.id;
  if (!groupId) return null;
  return {
    ...s,
    payload: { ...s.payload, assignments: [...s.payload.assignments, makeAssignment({ id, groupId, mode })] },
  };
}

export function updateAssignment(s: Scenario, id: Id, patch: Partial<Assignment>): Scenario {
  return { ...s, payload: { ...s.payload, assignments: patchById(s.payload.assignments, id, patch) } };
}

export function removeAssignment(s: Scenario, id: Id): Scenario {
  return { ...s, payload: { ...s.payload, assignments: s.payload.assignments.filter((a) => a.id !== id) } };
}

// ── A group's role in the assignment ─────────────────────────────────────
// Intune allows one assignment per group, so the UI treats the role as a property of the group.

export type Role = AssignmentMode | 'none';

export function assignmentOf(s: Scenario, groupId: Id): Assignment | undefined {
  return s.payload.assignments.find((a) => a.groupId === groupId);
}

export function roleOf(s: Scenario, groupId: Id): Role {
  return assignmentOf(s, groupId)?.mode ?? 'none';
}

export function setRole(s: Scenario, groupId: Id, role: Role): Scenario {
  const existing = assignmentOf(s, groupId);
  if (role === 'none') return existing ? removeAssignment(s, existing.id) : s;
  // The built-in groups can only be included.
  if (role === 'exclude' && groupId.startsWith('@')) return s;
  if (existing) {
    if (existing.mode === role) return s;
    // Filters belong to included groups only.
    return updateAssignment(s, existing.id, role === 'exclude' ? { mode: role, filterId: null } : { mode: role });
  }
  const id = newId('a', s.payload.assignments);
  return {
    ...s,
    payload: { ...s.payload, assignments: [...s.payload.assignments, makeAssignment({ id, groupId, mode: role })] },
  };
}

export function patchAssignmentOf(s: Scenario, groupId: Id, patch: Partial<Assignment>): Scenario {
  const existing = assignmentOf(s, groupId);
  return existing ? updateAssignment(s, existing.id, patch) : s;
}

/** Puts another group on an assignment line, keeping its intent and filter. */
export function replaceAssignedGroup(s: Scenario, fromGroupId: Id, toGroupId: Id): Scenario {
  if (fromGroupId === toGroupId) return s;
  const existing = assignmentOf(s, fromGroupId);
  if (!existing) return s;
  // One assignment per group, and the built-in groups can only be included.
  if (assignmentOf(s, toGroupId)) return s;
  if (existing.mode === 'exclude' && toGroupId.startsWith('@')) return s;
  return updateAssignment(s, existing.id, { groupId: toGroupId });
}

/** A copy of a device, in the same device groups. */
export function duplicateDevice(s: Scenario, id: Id, copyId: Id = newId('d', s.devices)): Scenario {
  const source = s.devices.find((d) => d.id === id);
  if (!source) return s;
  return {
    ...s,
    devices: [...s.devices, { ...source, id: copyId, name: `${source.name} copy` }],
    groups: s.groups.map((g) =>
      g.kind === 'device' && g.memberIds.includes(id) ? { ...g, memberIds: [...g.memberIds, copyId] } : g,
    ),
  };
}
