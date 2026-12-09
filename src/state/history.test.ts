import { describe, expect, it } from 'vitest';
import type { Scenario } from '../engine/model';
import { blankScenario } from '../presets';
import { NO_PAST, addedBy, remember, removedBy, stepBack, type Step } from './history';
import { addDevice, addGroup, addUser, removeDevice, removeGroup, removeUser, toggleMember, updateGroup, updateUser } from './mutations';

const step = (scenario: Scenario): Step => ({ scenario, presetId: null, shared: scenario, sharedPresetId: null });
const named = (name: string): Scenario => updateUser(blankScenario(), 'u1', { name });

describe('undo', () => {
  it('goes back one edit at a time', () => {
    const a = named('A');
    const b = named('B');
    let past = remember(NO_PAST, step(a), undefined, 1000);
    past = remember(past, step(b), undefined, 1100);
    expect(past.steps).toHaveLength(2);

    const first = stepBack(past)!;
    expect(first.step.scenario).toBe(b);
    const second = stepBack(first.past)!;
    expect(second.step.scenario).toBe(a);
    expect(stepBack(second.past)).toBeNull();
    expect(stepBack(NO_PAST)).toBeNull();
  });

  it('counts the letters of one name as one step', () => {
    const before = named('Alex');
    let past = remember(NO_PAST, step(before), 'name:u1', 1000);
    past = remember(past, step(named('R')), 'name:u1', 1200);
    past = remember(past, step(named('Ro')), 'name:u1', 1500);
    expect(past.steps).toHaveLength(1);
    expect(stepBack(past)!.step.scenario).toBe(before);
  });

  it('starts a new step after a pause, for another field, or for another kind of edit', () => {
    let past = remember(NO_PAST, step(named('A')), 'name:u1', 1000);
    past = remember(past, step(named('B')), 'name:u1', 4000);
    expect(past.steps).toHaveLength(2);
    past = remember(past, step(named('C')), 'name:d1', 4100);
    expect(past.steps).toHaveLength(3);
    past = remember(past, step(named('D')), undefined, 4200);
    past = remember(past, step(named('E')), 'name:d1', 4300);
    expect(past.steps).toHaveLength(5);
  });

  it('does not join typing to an undo that came in between', () => {
    let past = remember(NO_PAST, step(named('A')), 'name:u1', 1000);
    past = remember(past, step(named('B')), undefined, 1100);
    past = stepBack(past)!.past;
    past = remember(past, step(named('C')), 'name:u1', 1200);
    expect(past.steps).toHaveLength(2);
  });

  it('keeps the last hundred steps', () => {
    let past = NO_PAST;
    for (let n = 0; n < 130; n++) past = remember(past, step(named(String(n))), undefined, n);
    expect(past.steps).toHaveLength(100);
    expect(past.steps[0]!.scenario.users[0]!.name).toBe('30');
  });
});

describe('what an edit took away', () => {
  const full = (): Scenario => updateUser(addGroup(addUser(blankScenario(), 'u2'), 'device', 'g1'), 'u2', { name: 'Robin' });

  it('names the user, device or group, in the words of the button', () => {
    const s = full();
    expect(removedBy(s, removeUser(s, 'u2'))).toBe('Removed Robin');
    expect(removedBy(s, removeDevice(s, 'd1'))).toBe('Removed ALEX-LAPTOP');
    expect(removedBy(s, removeGroup(s, 'g1'))).toBe('Deleted Device group 1');
  });

  it('says nothing when nothing was taken away', () => {
    const s = full();
    expect(removedBy(s, s)).toBeNull();
    expect(removedBy(s, addUser(s, 'u3'))).toBeNull();
    expect(removedBy(s, updateUser(s, 'u2', { name: '' }))).toBeNull();
  });

  it('still finds words for something that had no name', () => {
    const s = updateUser(full(), 'u2', { name: '' });
    expect(removedBy(s, removeUser(s, 'u2'))).toBe('Removed the user');
  });

  it('says when a change of type empties a group', () => {
    const s = toggleMember(full(), 'g1', 'd1');
    expect(removedBy(s, updateGroup(s, 'g1', { kind: 'user' }))).toBe('Emptied Device group 1');
    // An empty group loses nothing, and a renamed one neither.
    expect(removedBy(full(), updateGroup(full(), 'g1', { kind: 'user' }))).toBeNull();
    expect(removedBy(s, updateGroup(s, 'g1', { name: 'Kiosks' }))).toBeNull();
  });
});

describe('what an edit added', () => {
  it('names everything that is new, for a screen reader', () => {
    const s = blankScenario();
    expect(addedBy(s, addUser(s, 'u2'))).toBe('Added User 2');
    expect(addedBy(s, addDevice(addUser(s, 'u2'), 'u2', 'd2'))).toBe('Added User 2 and DEVICE-02');
    expect(addedBy(s, addGroup(addDevice(addUser(s, 'u2'), 'u2', 'd2'), 'user', 'g1'))).toBe('Added User 2, DEVICE-02 and User group 1');
  });

  it('says nothing when nothing is new', () => {
    const s = blankScenario();
    expect(addedBy(s, s)).toBeNull();
    expect(addedBy(s, removeDevice(s, 'd1'))).toBeNull();
    expect(addedBy(s, updateUser(s, 'u1', { name: 'Kim' }))).toBeNull();
  });
});
