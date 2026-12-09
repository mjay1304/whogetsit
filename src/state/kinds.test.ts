import { describe, expect, it } from 'vitest';
import { ALL_USERS, makeAssignment, makeDevice, type Scenario } from '../engine/model';
import { blankScenario } from '../presets';
import { addNamedDevice, changeDevice, formOf, hasSuggestedName, renameUser, setForm, suggestedName } from './kinds';
import { addUser, updateDevice, updatePayload, updateUser } from './mutations';

/** Anna with nothing yet, and an iOS app for everyone. */
const base = (): Scenario => ({
  v: 1,
  title: '',
  users: [
    { id: 'u1', name: 'Anna' },
    { id: 'u2', name: 'Ben' },
  ],
  devices: [],
  groups: [],
  filters: [],
  payload: { name: 'Company Portal', kind: 'app', platform: 'iOS/iPadOS', assignments: [makeAssignment({ id: 'a1', groupId: ALL_USERS })] },
});

const device = (s: Scenario, id: string) => s.devices.find((d) => d.id === id)!;

describe('the shape of a device', () => {
  it('follows the platform and the model', () => {
    expect(formOf({ platform: 'Windows', model: 'Surface Laptop 6', name: 'X' })).toBe('laptop');
    expect(formOf({ platform: 'macOS', model: 'MacBook Air', name: 'X' })).toBe('laptop');
    expect(formOf({ platform: 'iOS/iPadOS', model: 'iPhone 15', name: 'X' })).toBe('phone');
    expect(formOf({ platform: 'iOS/iPadOS', model: 'iPad Air', name: 'X' })).toBe('tablet');
    expect(formOf({ platform: 'Android', model: 'Galaxy Tab S9', name: 'X' })).toBe('tablet');
  });

  it('goes by the name only when there is no model', () => {
    expect(formOf({ platform: 'iOS/iPadOS', model: '', name: "Ben's iPad" })).toBe('tablet');
    // Someone who picked "phone" keeps a phone, whatever they call it.
    expect(formOf({ platform: 'iOS/iPadOS', model: 'iPhone 15', name: "Ben's iPad" })).toBe('phone');
  });
});

describe('adding a device', () => {
  it('names it after its user and what it is', () => {
    const s = addNamedDevice(base(), 'u1', 'd1');
    expect(device(s, 'd1')).toMatchObject({ name: "Anna's iPhone", platform: 'iOS/iPadOS', userId: 'u1' });
  });

  it('numbers a second one of the same kind', () => {
    let s = addNamedDevice(base(), 'u1', 'd1');
    s = addNamedDevice(s, 'u1', 'd2');
    s = addNamedDevice(s, 'u1', 'd3');
    expect(s.devices.map((d) => d.name)).toEqual(["Anna's iPhone", "Anna's iPhone 2", "Anna's iPhone 3"]);
  });

  it('names a Windows laptop like a computer, and a device with no user as shared', () => {
    const windows = updatePayload(base(), { platform: 'Windows' });
    expect(device(addNamedDevice(windows, 'u1', 'd1'), 'd1').name).toBe('ANNA-LAPTOP');
    expect(device(addNamedDevice(windows, null, 'd1'), 'd1').name).toBe('SHARED-PC');
    expect(device(addNamedDevice(base(), null, 'd1'), 'd1').name).toBe('Shared iPhone');
  });
});

describe('changing what a device is', () => {
  it('turns a phone into a tablet and a laptop, and the name follows', () => {
    let s = addNamedDevice(base(), 'u2', 'd1');
    s = setForm(s, 'd1', 'tablet');
    expect(device(s, 'd1')).toMatchObject({ name: "Ben's iPad", platform: 'iOS/iPadOS', model: 'iPad Air' });
    expect(formOf(device(s, 'd1'))).toBe('tablet');

    s = setForm(s, 'd1', 'tablet', 'Android');
    expect(device(s, 'd1')).toMatchObject({ name: "Ben's tablet", platform: 'Android', model: 'Galaxy Tab S9', manufacturer: 'Samsung' });

    s = setForm(s, 'd1', 'laptop');
    expect(device(s, 'd1')).toMatchObject({ name: 'BEN-LAPTOP', platform: 'Windows', model: 'Surface Laptop 6', sku: 'Enterprise' });
    expect(formOf(device(s, 'd1'))).toBe('laptop');

    s = setForm(s, 'd1', 'laptop', 'macOS');
    expect(device(s, 'd1')).toMatchObject({ name: "Ben's MacBook", platform: 'macOS', sku: null });

    // Back to a phone: it takes the platform of the app, because a laptop platform cannot be a phone.
    s = setForm(s, 'd1', 'phone');
    expect(device(s, 'd1')).toMatchObject({ name: "Ben's iPhone", platform: 'iOS/iPadOS', model: 'iPhone 15' });
  });

  it('keeps the platform when the new shape can run it', () => {
    let s = addNamedDevice(base(), 'u1', 'd1');
    s = setForm(s, 'd1', 'phone', 'Android');
    s = setForm(s, 'd1', 'tablet');
    expect(device(s, 'd1')).toMatchObject({ platform: 'Android', name: "Anna's tablet" });
  });

  it('follows a new primary user', () => {
    let s = addNamedDevice(base(), 'u1', 'd1');
    s = changeDevice(s, 'd1', { userId: 'u2' });
    expect(device(s, 'd1').name).toBe("Ben's iPhone");
    s = changeDevice(s, 'd1', { userId: null });
    expect(device(s, 'd1').name).toBe('Shared iPhone');
  });

  it('leaves a name alone once someone has typed their own', () => {
    let s = addNamedDevice(base(), 'u1', 'd1');
    s = changeDevice(s, 'd1', { name: 'WAW-PHONE-0042' });
    expect(hasSuggestedName(s, device(s, 'd1'))).toBe(false);
    s = setForm(s, 'd1', 'tablet');
    s = changeDevice(s, 'd1', { userId: 'u2', ownership: 'Personal' });
    expect(device(s, 'd1')).toMatchObject({ name: 'WAW-PHONE-0042', model: 'iPad Air', userId: 'u2', ownership: 'Personal' });
  });

  it('does not touch the name for a change that has nothing to do with it', () => {
    let s = addNamedDevice(base(), 'u1', 'd1');
    s = changeDevice(s, 'd1', { ownership: 'Personal' });
    expect(device(s, 'd1')).toMatchObject({ name: "Anna's iPhone", ownership: 'Personal' });
  });
});

describe('renaming a user', () => {
  it('renames their devices that still have a suggested name, and no others', () => {
    let s = addNamedDevice(base(), 'u1', 'd1');
    s = addNamedDevice(s, 'u1', 'd2');
    s = changeDevice(s, 'd2', { name: 'Kitchen phone' });
    s = addNamedDevice(s, 'u2', 'd3');
    s = renameUser(s, 'u1', 'Anna Kowalska');
    expect(s.users[0]!.name).toBe('Anna Kowalska');
    expect(s.devices.map((d) => d.name)).toEqual(["Anna Kowalska's iPhone", 'Kitchen phone', "Ben's iPhone"]);
  });

  it('works letter by letter, as someone types', () => {
    let s = addNamedDevice(base(), 'u1', 'd1');
    for (const typed of ['', 'M', 'Ma', 'Mar', 'Mari', 'Maria']) s = renameUser(s, 'u1', typed);
    expect(device(s, 'd1').name).toBe("Maria's iPhone");
  });

  it('renames the laptop that "Start from scratch" opens with', () => {
    expect(blankScenario().devices[0]!.name).toBe('ALEX-LAPTOP');
    const s = renameUser(blankScenario(), 'u1', 'Anna');
    expect(s.devices[0]!.name).toBe('ANNA-LAPTOP');
  });

  it('gives a device from an older link a real name, but only when its user or kind changes', () => {
    // Scenarios used to start with User 1 and DEVICE-01.
    const old = updateDevice(updateUser(blankScenario(), 'u1', { name: 'User 1' }), 'd1', { name: 'DEVICE-01' });
    expect(changeDevice(old, 'd1', { ownership: 'Personal' }).devices[0]!.name).toBe('DEVICE-01');
    expect(renameUser(old, 'u1', 'Anna').devices[0]!.name).toBe('ANNA-LAPTOP');
  });

  it('does not turn a device into a shared one when its user has no name for a moment', () => {
    let s = addNamedDevice(base(), 'u1', 'd1');
    s = renameUser(s, 'u1', '');
    expect(device(s, 'd1').name).toBe("Unnamed user's iPhone");
    expect(renameUser(s, 'u1', 'Mo').devices[0]!.name).toBe("Mo's iPhone");
  });

  it('names the device of a user who has no name yet', () => {
    const s = addNamedDevice(addUser(base(), 'u3'), 'u3', 'd1');
    expect(device(s, 'd1').name).toBe("User 3's iPhone");
    expect(suggestedName(s, makeDevice({ id: 'x', name: '', userId: 'u3' }))).toBe('USER-3-LAPTOP');
  });
});
