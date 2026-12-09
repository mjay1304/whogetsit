// The per-group "cells" are what the route map draws: for each device, what every assigned
// group does to it.

import { describe, expect, it } from 'vitest';
import { evaluateScenario, type DeviceResult } from '../evaluate';
import {
  ALL_DEVICES,
  ALL_USERS,
  makeAssignment,
  makeDevice,
  type Assignment,
  type Filter,
  type Group,
  type PayloadKind,
  type Scenario,
} from '../model';

// Alex: corporate laptop (d1) and personal PC (d2). Sam: corporate laptop (d3). Kiosk (d4): no user.
function tenant(kind: PayloadKind, assignments: Assignment[], extra: { groups?: Group[]; filters?: Filter[] } = {}): Scenario {
  return {
    v: 1,
    title: 'test',
    users: [
      { id: 'u1', name: 'Alex' },
      { id: 'u2', name: 'Sam' },
    ],
    devices: [
      makeDevice({ id: 'd1', name: 'ALEX-LAPTOP', userId: 'u1' }),
      makeDevice({ id: 'd2', name: 'ALEX-HOME-PC', userId: 'u1', ownership: 'Personal' }),
      makeDevice({ id: 'd3', name: 'SAM-LAPTOP', userId: 'u2' }),
      makeDevice({ id: 'd4', name: 'KIOSK', userId: null, category: 'Kiosk' }),
    ],
    groups: extra.groups ?? [],
    filters: extra.filters ?? [],
    payload: { name: 'Thing', kind, platform: 'Windows', assignments },
  };
}

const run = (scenario: Scenario): Record<string, DeviceResult> =>
  Object.fromEntries(evaluateScenario(scenario).devices.map((r) => [r.deviceId, r]));

const userGroup = (id: string, name: string, memberIds: string[]): Group => ({ id, name, kind: 'user', memberIds });
const deviceGroup = (id: string, name: string, memberIds: string[]): Group => ({ id, name, kind: 'device', memberIds });

describe('per-group cells', () => {
  it('marks the cancelled inclusion and the exclusion that cancelled it', () => {
    const r = run(
      tenant('app', [makeAssignment({ id: 'a1', groupId: 'g1' }), makeAssignment({ id: 'a2', groupId: 'g2', mode: 'exclude' })], {
        groups: [userGroup('g1', 'Everyone', ['u1', 'u2']), userGroup('g2', 'Managers', ['u2'])],
      }),
    );
    expect(r.d3.cells).toEqual({ g1: 'cancelled', g2: 'excludes' });
    expect(r.d1.cells).toEqual({ g1: 'passes' });
  });

  it('marks an exclusion across group types as ignored', () => {
    const r = run(
      tenant('app', [makeAssignment({ id: 'a1', groupId: ALL_USERS }), makeAssignment({ id: 'a2', groupId: 'g1', mode: 'exclude' })], {
        groups: [deviceGroup('g1', 'Personal devices', ['d2'])],
      }),
    );
    expect(r.d2.cells).toEqual({ [ALL_USERS]: 'passes', g1: 'ignored' });
  });

  it('marks an excluded group with nothing to cancel as idle', () => {
    // Excluded under Required, but the only inclusion is Available.
    const r = run(
      tenant(
        'app',
        [
          makeAssignment({ id: 'a1', groupId: 'g1', intent: 'available' }),
          makeAssignment({ id: 'a2', groupId: 'g2', mode: 'exclude', intent: 'required' }),
        ],
        { groups: [deviceGroup('g1', 'A', ['d1']), userGroup('g2', 'B', ['u1'])] },
      ),
    );
    expect(r.d1.cells).toEqual({ g1: 'passes', g2: 'idle' });
  });

  it('gives each filtered assignment its own verdict', () => {
    const groups = [
      deviceGroup('gA', 'GroupA', ['d1', 'd4']),
      deviceGroup('gB', 'GroupB', ['d1', 'd4']),
      deviceGroup('gC', 'GroupC', ['d1', 'd4']),
    ];
    const filters: Filter[] = [
      { id: 'fN', name: 'Never', rule: '(device.manufacturer -eq "Nobody")' },
      { id: 'fK', name: 'Kiosk', rule: '(device.deviceCategory -eq "Kiosk")' },
    ];
    const r = run(
      tenant(
        'policy',
        [
          makeAssignment({ id: 'a1', groupId: 'gA', filterId: 'fN', filterMode: 'include' }),
          makeAssignment({ id: 'a2', groupId: 'gB', filterId: 'fK', filterMode: 'exclude' }),
          makeAssignment({ id: 'a3', groupId: 'gC' }),
        ],
        { groups, filters },
      ),
    );
    expect(r.d4.cells).toEqual({ gA: 'blocked', gB: 'vetoes', gC: 'passes' });
    expect(r.d1.cells).toEqual({ gA: 'blocked', gB: 'passes', gC: 'passes' });
  });

  it('marks the assignment whose intent lost as outvoted', () => {
    const r = run(
      tenant(
        'app',
        [
          makeAssignment({ id: 'a1', groupId: 'gA', intent: 'required' }),
          makeAssignment({ id: 'a2', groupId: 'gB', intent: 'uninstall' }),
        ],
        { groups: [deviceGroup('gA', 'A', ['d1']), deviceGroup('gB', 'B', ['d1'])] },
      ),
    );
    expect(r.d1.cells).toEqual({ gA: 'passes', gB: 'outvoted' });
  });

  it('stays at "reached" when a filter cannot be evaluated', () => {
    const r = run(
      tenant('policy', [makeAssignment({ id: 'a1', groupId: ALL_DEVICES, filterId: 'bad', filterMode: 'include' })], {
        filters: [{ id: 'bad', name: 'Broken', rule: '(device.model -like "x")' }],
      }),
    );
    expect(r.d1.cells).toEqual({ [ALL_DEVICES]: 'reached' });
  });

  it('has no cells for a device that is not applicable or not targeted', () => {
    const s = tenant('policy', [makeAssignment({ id: 'a1', groupId: 'g1' })], {
      groups: [deviceGroup('g1', 'Laptops', ['d1'])],
    });
    s.devices.push(makeDevice({ id: 'd5', name: 'IPHONE', userId: 'u1', platform: 'iOS/iPadOS' }));
    const r = run(s);
    expect(r.d5.cells).toEqual({});
    expect(r.d3.cells).toEqual({});
  });

  it('names the groups each step is about', () => {
    const r = run(
      tenant('app', [makeAssignment({ id: 'a1', groupId: ALL_USERS }), makeAssignment({ id: 'a2', groupId: 'g1', mode: 'exclude' })], {
        groups: [deviceGroup('g1', 'Personal devices', ['d2'])],
      }),
    );
    expect(r.d2.steps.map((s) => s.groupIds)).toEqual([[ALL_USERS], ['g1', ALL_USERS], [ALL_USERS]]);
  });
});
