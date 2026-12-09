import { describe, expect, it } from 'vitest';
import { ALL_DEVICES, ALL_USERS, makeAssignment, makeDevice, type Scenario } from '../engine/model';
import { addDevice, addFilter, addGroup, addUser, assignmentOf, patchAssignmentOf, roleOf, setRole } from './mutations';
import { sanitizeScenario } from './share';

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

describe("a group's role in the assignment", () => {
  it('reads the role from the assignments', () => {
    expect(roleOf(base(), 'g1')).toBe('include');
    expect(roleOf(base(), 'g2')).toBe('exclude');
    expect(roleOf(base(), ALL_USERS)).toBe('none');
    expect(assignmentOf(base(), 'g1')?.id).toBe('a1');
  });

  it('assigns a group that had no role', () => {
    const s = setRole(base(), ALL_USERS, 'include');
    expect(s.payload.assignments.at(-1)).toMatchObject({ id: 'a3', groupId: ALL_USERS, mode: 'include' });
  });

  it('switching to excluded drops the filter, because filters belong to included groups', () => {
    const s = setRole(base(), 'g1', 'exclude');
    expect(assignmentOf(s, 'g1')).toMatchObject({ mode: 'exclude', filterId: null });
    expect(s.payload.assignments).toHaveLength(2);
  });

  it('"not assigned" removes the assignment and keeps the group', () => {
    const s = setRole(base(), 'g2', 'none');
    expect(roleOf(s, 'g2')).toBe('none');
    expect(s.groups.map((g) => g.id)).toEqual(['g1', 'g2']);
  });

  it('never excludes a built-in group', () => {
    expect(setRole(base(), ALL_USERS, 'exclude')).toEqual(base());
  });

  it('returns the same scenario when nothing changes', () => {
    const s = base();
    expect(setRole(s, 'g1', 'include')).toBe(s);
    expect(setRole(s, ALL_USERS, 'none')).toBe(s);
    expect(patchAssignmentOf(s, ALL_USERS, { intent: 'uninstall' })).toBe(s);
  });

  it('patches the assignment of a group', () => {
    const s = patchAssignmentOf(base(), 'g1', { intent: 'available', filterMode: 'exclude' });
    expect(assignmentOf(s, 'g1')).toMatchObject({ intent: 'available', filterMode: 'exclude', filterId: 'f1' });
  });
});

describe('adding things', () => {
  it('uses the id the caller chose, so the new thing can be selected at once', () => {
    let s = addUser(base(), 'u9');
    s = addGroup(s, 'user', 'g9');
    s = addFilter(s, 'f9');
    s = addDevice(s, 'u9', 'd9');
    expect(s.users.at(-1)!.id).toBe('u9');
    expect(s.groups.at(-1)!.id).toBe('g9');
    expect(s.filters.at(-1)!.id).toBe('f9');
    expect(s.devices.at(-1)).toMatchObject({ id: 'd9', userId: 'u9' });
  });

  it('starts a new device on the platform of the app or policy', () => {
    const ios: Scenario = { ...base(), payload: { ...base().payload, platform: 'iOS/iPadOS' } };
    expect(addDevice(ios).devices.at(-1)).toMatchObject({ platform: 'iOS/iPadOS', manufacturer: 'Apple', sku: null });
    expect(addDevice(base(), null).devices.at(-1)).toMatchObject({ platform: 'Windows', userId: null });
  });
});

describe('links with odd assignments', () => {
  const kept = (assignments: unknown[]): string[] =>
    sanitizeScenario({ ...base(), payload: { ...base().payload, assignments } })!.payload.assignments.map((a) => a.id);

  it('keeps one assignment per group', () => {
    expect(
      kept([
        { id: 'a1', groupId: 'g1', mode: 'include' },
        { id: 'a2', groupId: 'g1', mode: 'exclude' },
        { id: 'a3', groupId: 'g2', mode: 'exclude' },
      ]),
    ).toEqual(['a1', 'a3']);
  });

  it('drops an excluded built-in group', () => {
    expect(
      kept([
        { id: 'a1', groupId: ALL_USERS, mode: 'exclude' },
        { id: 'a2', groupId: ALL_DEVICES, mode: 'include' },
      ]),
    ).toEqual(['a2']);
  });
});
