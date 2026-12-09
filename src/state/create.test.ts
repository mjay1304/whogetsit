import { describe, expect, it } from 'vitest';
import { evaluateScenario } from '../engine/evaluate';
import { ALL_USERS, makeAssignment, type Scenario } from '../engine/model';
import {
  copyDevice,
  createDevice,
  createGroup,
  createUser,
  draftName,
  firstDeviceName,
  suggestedGroupName,
  suggestedUserName,
  takenName,
  type DeviceDraft,
} from './create';
import { changeDevice, defaultKind, kindOf, KINDS, setKind } from './kinds';
import { roleOf, updatePayload } from './mutations';
import { sanitizeScenario } from './share';

/** Alex with nothing yet, and an iOS app for everyone. */
const base = (): Scenario => ({
  v: 1,
  title: '',
  users: [{ id: 'u1', name: 'Alex' }],
  devices: [],
  groups: [
    { id: 'g1', name: 'Pilot users', kind: 'user', memberIds: [] },
    { id: 'g2', name: 'Kiosks', kind: 'device', memberIds: [] },
  ],
  filters: [],
  payload: { name: 'Company Portal', kind: 'app', platform: 'iOS/iPadOS', assignments: [makeAssignment({ id: 'a1', groupId: ALL_USERS })] },
});

const kind = (label: string) => KINDS.find((k) => k.label === label)!;
const draft = (patch: Partial<DeviceDraft> = {}): DeviceDraft => ({
  kind: kind('iPhone'),
  userId: 'u1',
  name: '',
  ownership: 'Corporate',
  groupIds: [],
  ...patch,
});

describe('the six kinds', () => {
  it('starts a new device on something the app or policy can land on', () => {
    expect(defaultKind(base()).label).toBe('iPhone');
    expect(defaultKind(updatePayload(base(), { platform: 'Windows' })).label).toBe('Windows laptop');
    expect(defaultKind(updatePayload(base(), { platform: 'macOS' })).label).toBe('Mac');
    expect(defaultKind(updatePayload(base(), { platform: 'Android' })).label).toBe('Android phone');
  });

  it('makes a device that reads back as the kind that was picked', () => {
    for (const picked of KINDS) {
      const s = createDevice(base(), draft({ kind: picked }), 'd1');
      expect(kindOf(s.devices[0]!)).toBe(picked);
      expect(s.devices[0]!.platform).toBe(picked.platform);
    }
  });

  it('changes an existing device to another kind, and back', () => {
    let s = createDevice(base(), draft(), 'd1');
    s = setKind(s, 'd1', kind('Android tablet'));
    expect(s.devices[0]).toMatchObject({ name: "Alex's tablet", platform: 'Android', model: 'Galaxy Tab S9' });
    s = setKind(s, 'd1', kind('iPhone'));
    expect(s.devices[0]).toMatchObject({ name: "Alex's iPhone", platform: 'iOS/iPadOS', model: 'iPhone 15' });
  });

  it('leaves a device alone when the kind it already is gets picked', () => {
    let s = createDevice(base(), draft(), 'd1');
    s = changeDevice(s, 'd1', { model: 'iPhone 16 Pro', osVersion: '18.2' });
    expect(setKind(s, 'd1', kind('iPhone'))).toBe(s);
  });
});

describe('adding a device', () => {
  it('names it after its user and its kind, unless a name was typed', () => {
    expect(draftName(base(), draft())).toBe("Alex's iPhone");
    expect(draftName(base(), draft({ kind: kind('iPad') }))).toBe("Alex's iPad");
    expect(draftName(base(), draft({ kind: kind('Windows laptop'), userId: null }))).toBe('SHARED-PC');
    expect(createDevice(base(), draft(), 'd1').devices[0]!.name).toBe("Alex's iPhone");
    expect(createDevice(base(), draft({ name: '  Lobby phone ' }), 'd1').devices[0]!.name).toBe('Lobby phone');
  });

  it('takes the ownership, the primary user and the device groups that were picked', () => {
    const s = createDevice(base(), draft({ ownership: 'Personal', userId: null, groupIds: ['g1', 'g2'] }), 'd1');
    expect(s.devices[0]).toMatchObject({ id: 'd1', ownership: 'Personal', userId: null, manufacturer: 'Apple', sku: null });
    // A device does not go into a user group, whatever was asked.
    expect(s.groups.map((g) => g.memberIds)).toEqual([[], ['d1']]);
  });

  it('is applicable straight away when it matches the platform', () => {
    const s = createDevice(base(), draft(), 'd1');
    expect(evaluateScenario(s).devices[0]!.outcome).toBe('applies');
    const other = createDevice(base(), draft({ kind: kind('Windows laptop') }), 'd1');
    expect(evaluateScenario(other).devices[0]!.outcome).toBe('not-applicable');
  });

  it('numbers a copy of a device that still has its suggested name', () => {
    let s = createDevice(base(), draft({ groupIds: ['g2'] }), 'd1');
    s = copyDevice(s, 'd1', 'd2');
    expect(s.devices[1]).toMatchObject({ id: 'd2', name: "Alex's iPhone 2", userId: 'u1' });
    expect(s.groups[1]!.memberIds).toEqual(['d1', 'd2']);

    s = changeDevice(s, 'd1', { name: 'WAW-PHONE-0042' });
    expect(copyDevice(s, 'd1', 'd3').devices[2]!.name).toBe('WAW-PHONE-0042 copy');
    expect(copyDevice(s, 'missing', 'd3')).toBe(s);
  });
});

describe('adding a user', () => {
  it('suggests a first name nobody has yet', () => {
    expect(suggestedUserName(base())).toBe('Sam');
    expect(suggestedUserName({ ...base(), users: [] })).toBe('Alex');
    const crowded = { ...base(), users: Array.from({ length: 12 }, (_, i) => ({ id: `u${i}`, name: ['Alex', 'Sam', 'Dana', 'Robin', 'Kim', 'Noor', 'Jo', 'Mika', 'Toni', 'Charlie', 'Ola', 'Kai'][i]! })) };
    expect(suggestedUserName(crowded)).toBe('User 13');
  });

  it('adds the user, their first device and their user groups in one step', () => {
    const userDraft = { name: 'Robin', device: kind('iPad'), groupIds: ['g1', 'g2'] };
    expect(firstDeviceName(base(), userDraft)).toBe("Robin's iPad");
    const s = createUser(base(), userDraft, 'u2', 'd1');
    expect(s.users[1]).toEqual({ id: 'u2', name: 'Robin' });
    expect(s.devices[0]).toMatchObject({ id: 'd1', name: "Robin's iPad", userId: 'u2', ownership: 'Corporate' });
    // A user does not go into a device group.
    expect(s.groups.map((g) => g.memberIds)).toEqual([['u2'], []]);
    expect(evaluateScenario(s).devices[0]!.outcome).toBe('applies');
  });

  it('adds a user with no device, and names a user whose name was left empty', () => {
    const s = createUser(base(), { name: ' ', device: null, groupIds: [] }, 'u2', 'd1');
    expect(s.users[1]).toEqual({ id: 'u2', name: 'Sam' });
    expect(s.devices).toHaveLength(0);
    expect(firstDeviceName(base(), { name: '', device: null, groupIds: [] })).toBeNull();
    expect(firstDeviceName(base(), { name: '', device: kind('Mac'), groupIds: [] })).toBe("Sam's MacBook");
  });
});

describe('adding a group', () => {
  it('counts each type for itself when it suggests a name', () => {
    expect(suggestedGroupName(base(), 'user')).toBe('User group 2');
    expect(suggestedGroupName({ ...base(), groups: [] }, 'device')).toBe('Device group 1');
    const taken = { ...base(), groups: [{ id: 'g1', name: 'user group 2', kind: 'user' as const, memberIds: [] }] };
    expect(suggestedGroupName(taken, 'user')).toBe('User group 3');
  });

  it('adds it with its members and its part in the assignment', () => {
    let s = createDevice(base(), draft(), 'd1');
    s = createGroup(s, { name: 'Personal devices', kind: 'device', memberIds: ['d1', 'u1', 'nobody'], role: 'exclude' }, 'g3');
    expect(s.groups[2]).toEqual({ id: 'g3', name: 'Personal devices', kind: 'device', memberIds: ['d1'] });
    expect(roleOf(s, 'g3')).toBe('exclude');
  });

  it('can add a group that is not used yet, with a suggested name', () => {
    const s = createGroup(base(), { name: '', kind: 'user', memberIds: ['u1'], role: 'none' }, 'g3');
    expect(s.groups[2]).toEqual({ id: 'g3', name: 'User group 2', kind: 'user', memberIds: ['u1'] });
    expect(roleOf(s, 'g3')).toBe('none');
    expect(s.payload.assignments).toHaveLength(1);
  });
});

describe('a name that is already there', () => {
  it('is found however it is typed', () => {
    expect(takenName(base().users, 'Alex')).toBe('Alex');
    expect(takenName(base().users, '  alex ')).toBe('Alex');
    expect(takenName(base().groups, 'KIOSKS')).toBe('Kiosks');
  });

  it('is not found for a new name, or for no name at all', () => {
    expect(takenName(base().users, 'Alexander')).toBeNull();
    expect(takenName(base().users, '')).toBeNull();
    expect(takenName([{ name: '' }], '  ')).toBeNull();
  });
});

describe('what the cards make', () => {
  it('is a scenario a link can carry', () => {
    let s = createUser(base(), { name: 'Robin', device: kind('Android tablet'), groupIds: ['g1'] }, 'u2', 'd1');
    s = createDevice(s, draft({ kind: kind('Mac'), userId: null, groupIds: ['g2'] }), 'd2');
    s = createGroup(s, { name: '', kind: 'device', memberIds: ['d1', 'd2'], role: 'include' }, 'g3');
    expect(sanitizeScenario(JSON.parse(JSON.stringify(s)))).toEqual(s);
  });
});
