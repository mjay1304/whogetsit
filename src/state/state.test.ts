import { describe, expect, it } from 'vitest';
import { ALL_USERS, makeAssignment, makeDevice, type Scenario } from '../engine/model';
import {
  addAssignment,
  addDevice,
  addFilter,
  addGroup,
  addUser,
  newId,
  removeDevice,
  removeFilter,
  removeGroup,
  removeUser,
  toggleMember,
  updateDevice,
  updateGroup,
} from './mutations';
import { decodeScenario, encodeScenario, readHash, sanitizeScenario, writeHash } from './share';

const base = (): Scenario => ({
  v: 1,
  title: 'Base',
  users: [
    { id: 'u1', name: 'Alex' },
    { id: 'u2', name: 'Sam' },
  ],
  devices: [makeDevice({ id: 'd1', name: 'ONE', userId: 'u1' }), makeDevice({ id: 'd2', name: 'TWO', userId: 'u2' })],
  groups: [
    { id: 'g1', name: 'Users', kind: 'user', memberIds: ['u1', 'u2'] },
    { id: 'g2', name: 'Devices', kind: 'device', memberIds: ['d1', 'd2'] },
  ],
  filters: [{ id: 'f1', name: 'Corp', rule: '(device.deviceOwnership -eq "Corporate")' }],
  payload: {
    name: 'Policy',
    kind: 'policy',
    platform: 'Windows',
    assignments: [
      makeAssignment({ id: 'a1', groupId: 'g1', filterId: 'f1' }),
      makeAssignment({ id: 'a2', groupId: 'g2', mode: 'exclude' }),
    ],
  },
});

describe('share links', () => {
  it('round-trips a scenario', () => {
    // A link carries everything but the title, which the page does not show.
    expect(decodeScenario(encodeScenario(base()))).toEqual({ ...base(), title: '' });
  });

  it('produces URL-safe text', () => {
    expect(encodeScenario(base())).toMatch(/^[A-Za-z0-9_-]+$/);
  });

  it('returns null for garbage', () => {
    expect(decodeScenario('not-a-scenario')).toBeNull();
    expect(decodeScenario('')).toBeNull();
    expect(sanitizeScenario({ v: 2 })).toBeNull();
    expect(sanitizeScenario(null)).toBeNull();
    expect(sanitizeScenario('text')).toBeNull();
  });

  it('drops dangling references and malformed values from untrusted data', () => {
    const cleaned = sanitizeScenario({
      v: 1,
      title: 42,
      users: [{ id: 'u1', name: 'Alex' }, { id: 'u1', name: 'Duplicate' }, { name: 'No id' }, 'nonsense'],
      devices: [{ id: 'd1', name: 'ONE', userId: 'ghost', platform: 'TempleOS', ownership: 'Stolen', category: '' }],
      groups: [{ id: 'g1', name: 'G', kind: 'user', memberIds: ['u1', 'ghost', 7, 'u1'] }, { id: '@all-users', name: 'Spoof' }],
      filters: [{ id: 'f1', name: 'F', rule: '(device.model -eq "x")' }],
      payload: {
        name: 'P',
        kind: 'weird',
        assignments: [
          { id: 'a1', groupId: 'g1', mode: 'include', intent: 'explode', filterId: 'ghost', filterMode: 'sideways' },
          { id: 'a2', groupId: 'ghost-group', mode: 'include' },
          { id: 'a3', groupId: ALL_USERS, mode: 'include' },
        ],
      },
    });
    expect(cleaned).not.toBeNull();
    expect(cleaned!.title).toBe('');
    expect(cleaned!.users).toEqual([{ id: 'u1', name: 'Alex' }]);
    expect(cleaned!.devices[0]).toMatchObject({ userId: null, platform: 'Windows', ownership: 'Corporate', category: null });
    expect(cleaned!.groups).toEqual([{ id: 'g1', name: 'G', kind: 'user', memberIds: ['u1'] }]);
    expect(cleaned!.payload.kind).toBe('policy');
    expect(cleaned!.payload.platform).toBe('Windows');
    expect(cleaned!.payload.assignments.map((a) => a.id)).toEqual(['a1', 'a3']);
    expect(cleaned!.payload.assignments[0]).toMatchObject({ intent: 'required', filterId: null, filterMode: 'include' });
  });

  it('caps very long text', () => {
    const cleaned = sanitizeScenario({ v: 1, title: 'x'.repeat(5000), users: [], devices: [], groups: [], filters: [], payload: {} });
    expect(cleaned!.title.length).toBeLessThanOrEqual(120);
  });

  it('reads and writes example and scenario hashes', () => {
    expect(readHash('#example=filter-fix')).toEqual({ kind: 'example', id: 'filter-fix' });
    expect(readHash('')).toEqual({ kind: 'none' });
    expect(readHash('#s=broken')).toEqual({ kind: 'none' });
    const hash = writeHash({ presetId: null, scenario: base() });
    expect(hash.startsWith('#c=')).toBe(true);
    expect(readHash(hash)).toEqual({ kind: 'scenario', scenario: { ...base(), title: '' } });
    expect(writeHash({ presetId: 'filter-fix', scenario: base() })).toBe('#example=filter-fix');
  });
});

describe('scenario edits', () => {
  it('newId never collides', () => {
    expect(newId('u', [{ id: 'u1' }, { id: 'u3' }])).toBe('u4');
    expect(newId('u', [{ id: 'u2' }])).toBe('u3');
    expect(newId('u', [])).toBe('u1');
  });

  it('adds users, devices, groups and filters with fresh ids', () => {
    let s = base();
    s = addUser(s);
    s = addDevice(s);
    s = addGroup(s, 'device');
    s = addFilter(s);
    expect(s.users.at(-1)!.id).toBe('u3');
    expect(s.devices.at(-1)).toMatchObject({ id: 'd3', userId: 'u1' });
    expect(s.groups.at(-1)).toMatchObject({ id: 'g3', kind: 'device', memberIds: [] });
    expect(s.filters.at(-1)!.id).toBe('f2');
  });

  it('removing a user clears device ownership and group membership', () => {
    const s = removeUser(base(), 'u1');
    expect(s.devices[0].userId).toBeNull();
    expect(s.groups[0].memberIds).toEqual(['u2']);
    expect(s.groups[1].memberIds).toEqual(['d1', 'd2']);
  });

  it('removing a device clears device group membership', () => {
    const s = removeDevice(base(), 'd1');
    expect(s.groups[1].memberIds).toEqual(['d2']);
    expect(s.groups[0].memberIds).toEqual(['u1', 'u2']);
  });

  it('removing a group removes its assignments', () => {
    const s = removeGroup(base(), 'g2');
    expect(s.payload.assignments.map((a) => a.id)).toEqual(['a1']);
  });

  it('removing a filter clears it from assignments', () => {
    const s = removeFilter(base(), 'f1');
    expect(s.payload.assignments[0].filterId).toBeNull();
  });

  it('changing a group kind empties it', () => {
    const s = updateGroup(base(), 'g1', { kind: 'device' });
    expect(s.groups[0]).toMatchObject({ kind: 'device', memberIds: [] });
    expect(updateGroup(base(), 'g1', { name: 'Renamed' }).groups[0].memberIds).toEqual(['u1', 'u2']);
  });

  it('toggles group members', () => {
    let s = toggleMember(base(), 'g1', 'u1');
    expect(s.groups[0].memberIds).toEqual(['u2']);
    s = toggleMember(s, 'g1', 'u1');
    expect(s.groups[0].memberIds).toEqual(['u2', 'u1']);
  });

  it('switching platform applies typical property values', () => {
    const s = updateDevice(base(), 'd1', { platform: 'iOS/iPadOS' });
    expect(s.devices[0]).toMatchObject({ platform: 'iOS/iPadOS', manufacturer: 'Apple', sku: null, name: 'ONE' });
  });

  it('adds included and excluded assignments, and refuses an exclusion without groups', () => {
    const included = addAssignment(base(), 'include')!;
    expect(included.payload.assignments.at(-1)).toMatchObject({ id: 'a3', groupId: ALL_USERS, mode: 'include' });
    const excluded = addAssignment(base(), 'exclude')!;
    expect(excluded.payload.assignments.at(-1)).toMatchObject({ groupId: 'g1', mode: 'exclude' });
    expect(addAssignment({ ...base(), groups: [] }, 'exclude')).toBeNull();
  });
});
