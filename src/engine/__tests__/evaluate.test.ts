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

// A small tenant reused by most tests.
//   Alex: corporate laptop (d1) and personal PC (d2)
//   Sam:  corporate laptop (d3)
//   Kiosk (d4) has no user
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

function run(scenario: Scenario): Record<string, DeviceResult> {
  return Object.fromEntries(evaluateScenario(scenario).devices.map((r) => [r.deviceId, r]));
}

const ruleIds = (r: DeviceResult): Array<string | null> => r.steps.map((s) => s.ruleId);

const userGroup = (id: string, name: string, memberIds: string[]): Group => ({ id, name, kind: 'user', memberIds });
const deviceGroup = (id: string, name: string, memberIds: string[]): Group => ({ id, name, kind: 'device', memberIds });

describe('platform', () => {
  // The Windows tenant plus one iPhone, with a policy assigned to All devices.
  const mixed = (): Scenario => {
    const s = tenant('policy', [makeAssignment({ id: 'a1', groupId: ALL_DEVICES })]);
    s.devices.push(makeDevice({ id: 'd5', name: 'ALEX-IPHONE', userId: 'u1', platform: 'iOS/iPadOS', trustType: null }));
    return s;
  };

  it('a device on another platform is not applicable, even when it is targeted', () => {
    const r = run(mixed());
    expect(r.d5.outcome).toBe('not-applicable');
    expect(ruleIds(r.d5)).toEqual(['platform.mismatch']);
    expect(r.d5.summary).toBe('Not applicable: this is a Windows policy.');
    expect(r.d1.outcome).toBe('applies');
  });

  it('follows the platform of the app or policy', () => {
    const s = mixed();
    s.payload.platform = 'iOS/iPadOS';
    s.payload.kind = 'app';
    const r = run(s);
    expect(r.d5).toMatchObject({ outcome: 'applies', intent: 'required' });
    expect(r.d1.outcome).toBe('not-applicable');
    expect(r.d1.summary).toBe('Not applicable: this is an iOS/iPadOS app.');
  });

  it('warns when a filter uses a property Intune does not offer on that platform', () => {
    const s = mixed();
    s.payload.platform = 'iOS/iPadOS';
    s.filters = [{ id: 'f1', name: 'Joined', rule: '(device.deviceTrustType -eq "Azure AD joined")' }];
    s.payload.assignments = [makeAssignment({ id: 'a1', groupId: ALL_DEVICES, filterId: 'f1', filterMode: 'include' })];
    const r = run(s);
    expect(r.d5.outcome).toBe('not-applied');
    expect(r.d5.warnings).toEqual([
      'Filter "Joined" uses device.deviceTrustType, which Intune only offers for Windows, not iOS/iPadOS.',
    ]);
  });

  it('does not warn when the property exists on the platform', () => {
    const s = tenant('policy', [makeAssignment({ id: 'a1', groupId: ALL_DEVICES, filterId: 'f1', filterMode: 'include' })], {
      filters: [{ id: 'f1', name: 'Joined', rule: '(device.deviceTrustType -eq "Azure AD joined")' }],
    });
    expect(run(s).d1.warnings).toEqual([]);
  });
});

describe('targeting', () => {
  it('device group reaches its member devices only', () => {
    const r = run(tenant('policy', [makeAssignment({ id: 'a1', groupId: 'g1' })], { groups: [deviceGroup('g1', 'Laptops', ['d1', 'd3'])] }));
    expect(r.d1.outcome).toBe('applies');
    expect(r.d2.outcome).toBe('not-targeted');
    expect(r.d3.outcome).toBe('applies');
    expect(r.d4.outcome).toBe('not-targeted');
    expect(ruleIds(r.d1)).toEqual(['target.device-group', 'filter.none']);
  });

  it('user group follows the user onto all of their devices', () => {
    const r = run(tenant('policy', [makeAssignment({ id: 'a1', groupId: 'g1' })], { groups: [userGroup('g1', 'Sales', ['u1'])] }));
    expect(r.d1.outcome).toBe('applies');
    expect(r.d2.outcome).toBe('applies');
    expect(r.d3.outcome).toBe('not-targeted');
  });

  it('All devices reaches every device, including userless ones', () => {
    const r = run(tenant('policy', [makeAssignment({ id: 'a1', groupId: ALL_DEVICES })]));
    expect(Object.values(r).every((d) => d.outcome === 'applies')).toBe(true);
    expect(r.d4.confidence).toBe('documented');
  });

  it('All users skips a userless device, flagged as unverified', () => {
    const r = run(tenant('policy', [makeAssignment({ id: 'a1', groupId: ALL_USERS })]));
    expect(r.d1.outcome).toBe('applies');
    expect(r.d4.outcome).toBe('not-targeted');
    expect(ruleIds(r.d4)).toEqual(['target.userless']);
    expect(r.d4.confidence).toBe('unverified');
  });

  it('a userless device can still be reached through a device group', () => {
    const r = run(
      tenant('policy', [makeAssignment({ id: 'a1', groupId: ALL_USERS }), makeAssignment({ id: 'a2', groupId: 'g1' })], {
        groups: [deviceGroup('g1', 'Kiosks', ['d4'])],
      }),
    );
    expect(r.d4.outcome).toBe('applies');
    expect(ruleIds(r.d4)).toContain('target.userless');
  });

  it('ignores assignments whose group no longer exists', () => {
    const r = run(tenant('policy', [makeAssignment({ id: 'a1', groupId: 'gone' })]));
    expect(r.d1.outcome).toBe('not-targeted');
  });

  it('with no assignments nothing is targeted', () => {
    const r = run(tenant('policy', []));
    expect(Object.values(r).every((d) => d.outcome === 'not-targeted')).toBe(true);
  });
});

describe('group exclusions', () => {
  it('same type: excluded user group cancels an included user group (documented)', () => {
    const r = run(
      tenant('app', [makeAssignment({ id: 'a1', groupId: 'g1' }), makeAssignment({ id: 'a2', groupId: 'g2', mode: 'exclude' })], {
        groups: [userGroup('g1', 'Everyone', ['u1', 'u2']), userGroup('g2', 'Managers', ['u2'])],
      }),
    );
    expect(r.d1.outcome).toBe('applies');
    expect(r.d3.outcome).toBe('not-applied');
    expect(ruleIds(r.d3)).toEqual(['target.user-group', 'exclude.same-type']);
    expect(r.d3.confidence).toBe('documented');
    expect(r.d3.summary).toMatch(/Excluded through "Managers"/);
  });

  it('same type: excluded device group cancels an included device group', () => {
    const r = run(
      tenant('policy', [makeAssignment({ id: 'a1', groupId: ALL_DEVICES }), makeAssignment({ id: 'a2', groupId: 'g1', mode: 'exclude' })], {
        groups: [deviceGroup('g1', 'Kiosks', ['d4'])],
      }),
    );
    expect(r.d4.outcome).toBe('not-applied');
    expect(r.d1.outcome).toBe('applies');
  });

  it('app, user group included, device group excluded: exclusion ignored (documented)', () => {
    const r = run(
      tenant('app', [makeAssignment({ id: 'a1', groupId: ALL_USERS }), makeAssignment({ id: 'a2', groupId: 'g1', mode: 'exclude' })], {
        groups: [deviceGroup('g1', 'Personal devices', ['d2'])],
      }),
    );
    expect(r.d2.outcome).toBe('applies');
    expect(ruleIds(r.d2)).toContain('exclude.mixed-app-user-device');
    expect(r.d2.confidence).toBe('documented');
    expect(r.d2.warnings).toHaveLength(1);
    expect(r.d2.warnings[0]).toMatch(/Use an assignment filter/);
    expect(r.d1.warnings).toHaveLength(0);
  });

  it('profile, device group included, user group excluded: exclusion ignored (documented)', () => {
    const r = run(
      tenant('policy', [makeAssignment({ id: 'a1', groupId: 'g1' }), makeAssignment({ id: 'a2', groupId: 'g2', mode: 'exclude' })], {
        groups: [deviceGroup('g1', 'Laptops', ['d1', 'd3']), userGroup('g2', 'Contractors', ['u2'])],
      }),
    );
    expect(r.d3.outcome).toBe('applies');
    expect(ruleIds(r.d3)).toContain('exclude.mixed-profile-device-user');
    expect(r.d3.confidence).toBe('documented');
  });

  it('profile, user group included, device group excluded: ignored but unverified', () => {
    const r = run(
      tenant('policy', [makeAssignment({ id: 'a1', groupId: ALL_USERS }), makeAssignment({ id: 'a2', groupId: 'g1', mode: 'exclude' })], {
        groups: [deviceGroup('g1', 'Personal devices', ['d2'])],
      }),
    );
    expect(r.d2.outcome).toBe('applies');
    expect(ruleIds(r.d2)).toContain('exclude.mixed-profile-user-device');
    expect(r.d2.confidence).toBe('unverified');
  });

  it('app, device group included, user group excluded: ignored but unverified', () => {
    const r = run(
      tenant('app', [makeAssignment({ id: 'a1', groupId: ALL_DEVICES }), makeAssignment({ id: 'a2', groupId: 'g1', mode: 'exclude' })], {
        groups: [userGroup('g1', 'Contractors', ['u2'])],
      }),
    );
    expect(r.d3.outcome).toBe('applies');
    expect(ruleIds(r.d3)).toContain('exclude.mixed-app-device-user');
    expect(r.d3.confidence).toBe('unverified');
  });

  it('an exclusion cancels the matching channel and leaves the other one', () => {
    // Reached through a user group AND a device group; the excluded user group only cancels the first.
    const r = run(
      tenant(
        'policy',
        [
          makeAssignment({ id: 'a1', groupId: 'g1' }),
          makeAssignment({ id: 'a2', groupId: 'g2' }),
          makeAssignment({ id: 'a3', groupId: 'g3', mode: 'exclude' }),
        ],
        { groups: [userGroup('g1', 'Sales', ['u1']), deviceGroup('g2', 'Laptops', ['d1']), userGroup('g3', 'Leavers', ['u1'])] },
      ),
    );
    expect(r.d1.outcome).toBe('applies');
    expect(ruleIds(r.d1)).toEqual([
      'target.user-group',
      'target.device-group',
      'exclude.same-type',
      'exclude.mixed-profile-device-user',
      'filter.none',
    ]);
    // The phone was only reached through the user group, so it is excluded.
    expect(r.d2.outcome).toBe('not-applied');
  });

  it('app exclusions only cancel inclusions with the same intent (unverified)', () => {
    const r = run(
      tenant(
        'app',
        [
          makeAssignment({ id: 'a1', groupId: 'g1', intent: 'required' }),
          makeAssignment({ id: 'a2', groupId: 'g2', intent: 'available' }),
          makeAssignment({ id: 'a3', groupId: 'g3', mode: 'exclude', intent: 'required' }),
        ],
        { groups: [userGroup('g1', 'A', ['u1']), userGroup('g2', 'B', ['u1']), userGroup('g3', 'C', ['u1'])] },
      ),
    );
    expect(r.d1.outcome).toBe('applies');
    expect(r.d1.intent).toBe('available');
    expect(ruleIds(r.d1)).toContain('exclude.intent-scope');
    expect(r.d1.confidence).toBe('unverified');
  });

  it('being in an excluded group does nothing when no inclusion reached the device', () => {
    const r = run(
      tenant('policy', [makeAssignment({ id: 'a1', groupId: 'g1' }), makeAssignment({ id: 'a2', groupId: 'g2', mode: 'exclude' })], {
        groups: [deviceGroup('g1', 'Laptops', ['d1']), deviceGroup('g2', 'Kiosks', ['d4'])],
      }),
    );
    expect(r.d4.outcome).toBe('not-targeted');
  });
});

describe('filters (Microsoft worked examples)', () => {
  const groups = [deviceGroup('gA', 'GroupA', ['d1', 'd4']), deviceGroup('gB', 'GroupB', ['d1', 'd4']), deviceGroup('gC', 'GroupC', ['d1', 'd4'])];
  const filters: Filter[] = [
    { id: 'fA', name: 'FilterA', rule: '(device.model -startsWith "Surface")' },
    { id: 'fB', name: 'FilterB', rule: '(device.deviceCategory -eq "Kiosk")' },
    { id: 'fN', name: 'Never', rule: '(device.manufacturer -eq "Nobody")' },
  ];

  it('example 1: exclude wins over include and no filter', () => {
    const r = run(
      tenant(
        'policy',
        [
          makeAssignment({ id: 'a1', groupId: 'gA', filterId: 'fA', filterMode: 'include' }),
          makeAssignment({ id: 'a2', groupId: 'gB', filterId: 'fB', filterMode: 'exclude' }),
          makeAssignment({ id: 'a3', groupId: 'gC' }),
        ],
        { groups, filters },
      ),
    );
    // 1a: the kiosk matches FilterB → excluded.
    expect(r.d4.outcome).toBe('not-applied');
    expect(ruleIds(r.d4).at(-1)).toBe('filter.exclude-match');
    // 1b: the laptop does not match FilterB → policy applies.
    expect(r.d1.outcome).toBe('applies');
    expect(ruleIds(r.d1).at(-1)).toBe('filter.exclude-no-match');
    expect(r.d1.confidence).toBe('documented');
  });

  it('example 2: two include filters use OR logic', () => {
    const scenario = (fA: string, fB: string): Scenario =>
      tenant(
        'policy',
        [
          makeAssignment({ id: 'a1', groupId: 'gA', filterId: fA, filterMode: 'include' }),
          makeAssignment({ id: 'a2', groupId: 'gB', filterId: fB, filterMode: 'include' }),
        ],
        { groups, filters },
      );
    // 2a: matches FilterA only. 2b: matches FilterB only. 2c: matches neither.
    expect(run(scenario('fA', 'fN')).d1.outcome).toBe('applies');
    expect(run(scenario('fN', 'fA')).d1.outcome).toBe('applies');
    const neither = run(scenario('fN', 'fB')).d1;
    expect(neither.outcome).toBe('not-applied');
    expect(ruleIds(neither).at(-1)).toBe('filter.include-no-match');
  });

  it('no filter wins over include mode', () => {
    const r = run(
      tenant(
        'policy',
        [makeAssignment({ id: 'a1', groupId: 'gA', filterId: 'fN', filterMode: 'include' }), makeAssignment({ id: 'a2', groupId: 'gC' })],
        { groups, filters },
      ),
    );
    expect(r.d1.outcome).toBe('applies');
    expect(ruleIds(r.d1).at(-1)).toBe('filter.no-filter-wins');
  });

  it('single assignment: the four mode/result combinations', () => {
    const one = (filterId: string, filterMode: 'include' | 'exclude') =>
      run(tenant('policy', [makeAssignment({ id: 'a1', groupId: 'gA', filterId, filterMode })], { groups, filters })).d1.outcome;
    expect(one('fA', 'include')).toBe('applies'); // include + match
    expect(one('fN', 'include')).toBe('not-applied'); // include + no match
    expect(one('fA', 'exclude')).toBe('not-applied'); // exclude + match
    expect(one('fN', 'exclude')).toBe('applies'); // exclude + no match
  });

  it('user group plus a device filter evaluates each of the user’s devices', () => {
    const r = run(
      tenant('policy', [makeAssignment({ id: 'a1', groupId: ALL_USERS, filterId: 'f1', filterMode: 'include' })], {
        filters: [{ id: 'f1', name: 'Corporate', rule: '(device.deviceOwnership -eq "Corporate")' }],
      }),
    );
    expect(r.d1.outcome).toBe('applies');
    expect(r.d2.outcome).toBe('not-applied');
  });

  it('a filter with a syntax error stops the evaluation with an error', () => {
    const r = run(
      tenant('policy', [makeAssignment({ id: 'a1', groupId: ALL_DEVICES, filterId: 'bad', filterMode: 'include' })], {
        filters: [{ id: 'bad', name: 'Broken', rule: '(device.model -like "x")' }],
      }),
    );
    expect(r.d1.outcome).toBe('error');
    expect(r.d1.steps.at(-1)).toMatchObject({ ruleId: null, effect: 'error' });
  });

  it('a deleted filter counts as no filter', () => {
    const r = run(tenant('policy', [makeAssignment({ id: 'a1', groupId: ALL_DEVICES, filterId: 'gone', filterMode: 'include' })]));
    expect(r.d1.outcome).toBe('applies');
  });

  it('flags version comparisons and unparenthesised and/or as unverified', () => {
    const r = run(
      tenant('policy', [makeAssignment({ id: 'a1', groupId: ALL_DEVICES, filterId: 'f1', filterMode: 'include' })], {
        filters: [{ id: 'f1', name: 'Win11', rule: '(device.operatingSystemVersion -ge 10.0.22000)' }],
      }),
    );
    expect(r.d1.outcome).toBe('applies');
    expect(ruleIds(r.d1)).toContain('filter.version');
    expect(r.d1.confidence).toBe('unverified');
  });
});

describe('app intents', () => {
  const groups = [deviceGroup('gA', 'GroupA', ['d1', 'd2']), deviceGroup('gB', 'GroupB', ['d1', 'd2'])];
  const filters: Filter[] = [
    { id: 'fCorp', name: 'Corporate', rule: '(device.deviceOwnership -eq "Corporate")' },
    { id: 'fPers', name: 'Personal', rule: '(device.deviceOwnership -eq "Personal")' },
  ];

  it('example 3: Required beats Uninstall, then only the Required filter is evaluated', () => {
    const r = run(
      tenant(
        'app',
        [
          makeAssignment({ id: 'a1', groupId: 'gA', intent: 'required', filterId: 'fCorp', filterMode: 'include' }),
          makeAssignment({ id: 'a2', groupId: 'gB', intent: 'uninstall', filterId: 'fPers', filterMode: 'include' }),
        ],
        { groups, filters },
      ),
    );
    // 3a: matches FilterA → required.
    expect(r.d1).toMatchObject({ outcome: 'applies', intent: 'required' });
    expect(ruleIds(r.d1)).toEqual(['target.device-group', 'target.device-group', 'intent.table', 'intent.before-filters', 'filter.include-match']);
    // 3b: does not match FilterA. FilterB (uninstall) would match, but it is never evaluated.
    expect(r.d2).toMatchObject({ outcome: 'not-applied', intent: null });
    expect(r.d2.steps.at(-1)?.text).not.toMatch(/Personal/);
  });

  it('reports the intent when a single intent reaches the device', () => {
    const r = run(tenant('app', [makeAssignment({ id: 'a1', groupId: ALL_USERS, intent: 'available' })]));
    expect(r.d1).toMatchObject({ outcome: 'applies', intent: 'available', confidence: 'documented' });
    expect(r.d1.summary).toBe('Gets the app as Available through "All users".');
  });

  it('merges Required and Available, and flags the filter pooling as unverified', () => {
    const r = run(
      tenant(
        'app',
        [
          makeAssignment({ id: 'a1', groupId: 'gA', intent: 'required', filterId: 'fPers', filterMode: 'include' }),
          makeAssignment({ id: 'a2', groupId: 'gB', intent: 'available' }),
        ],
        { groups, filters },
      ),
    );
    expect(r.d1).toMatchObject({ outcome: 'applies', intent: 'requiredAndAvailable' });
    expect(ruleIds(r.d1)).toContain('intent.merged-filters');
    expect(r.d1.confidence).toBe('unverified');
    expect(r.d1.warnings.some((w) => /only valid for Win32/.test(w))).toBe(true);
  });

  it('marks an intent combination outside the table as unverified', () => {
    const r = run(
      tenant(
        'app',
        [
          makeAssignment({ id: 'a1', groupId: 'gA', intent: 'available' }),
          makeAssignment({ id: 'a2', groupId: ALL_USERS, intent: 'uninstall' }),
        ],
        { groups },
      ),
    );
    expect(r.d1).toMatchObject({ outcome: 'applies', intent: 'uninstall' });
    expect(ruleIds(r.d1)).toContain('intent.derived');
    expect(r.d1.confidence).toBe('unverified');
    expect(r.d1.summary).toMatch(/^The app is uninstalled/);
  });

  it('policies never carry an intent', () => {
    const r = run(tenant('policy', [makeAssignment({ id: 'a1', groupId: ALL_USERS, intent: 'uninstall' })]));
    expect(r.d1).toMatchObject({ outcome: 'applies', intent: null });
    expect(r.d1.summary).toBe('Gets the policy through "All users".');
  });
});
