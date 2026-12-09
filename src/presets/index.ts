// Example scenarios. Most are Microsoft's own worked examples, so they double as test
// fixtures: `expected` is what the docs say happens, and presets.test.ts checks the engine
// against it.

import type { Outcome } from '../engine/evaluate';
import type { ResolvedIntent } from '../engine/intents';
import {
  ALL_USERS,
  makeAssignment,
  makeDevice,
  type Device,
  type Id,
  type Scenario,
} from '../engine/model';
import { SOURCES, type Confidence, type RuleSource } from '../engine/rules';

export interface Expected {
  outcome: Outcome;
  intent?: ResolvedIntent;
  confidence?: Confidence;
}

export interface Preset {
  id: string;
  title: string;
  /** What the example shows, in one or two sentences. */
  blurb: string;
  source: RuleSource;
  /** Another example that shows the supported way to get what this one fails to do. */
  fixId?: string;
  expected: Record<Id, Expected>;
  scenario: Scenario;
}

const laptop = (id: Id, name: string, userId: Id | null, extra: Partial<Device> = {}): Device =>
  makeDevice({ id, name, userId, ...extra });

const iphone = (id: Id, name: string, userId: Id | null, extra: Partial<Device> = {}): Device =>
  makeDevice({
    id,
    name,
    userId,
    platform: 'iOS/iPadOS',
    manufacturer: 'Apple',
    model: 'iPhone 15',
    osVersion: '18.1.1',
    sku: null,
    trustType: null,
    cpuArchitecture: null,
    ...extra,
  });

const alex = { id: 'u1', name: 'Alex' };
const sam = { id: 'u2', name: 'Sam' };
const dana = { id: 'u3', name: 'Dana' };

export const PRESETS: Preset[] = [
  {
    id: 'mixed-exclusion',
    title: 'The classic trap: excluding a device group from All users',
    blurb:
      'An app goes to All users, with the device group "Personal devices" excluded. Intune does not link users to devices, so the exclusion does nothing and the personal iPad still gets the app.',
    source: SOURCES.appScope,
    fixId: 'filter-fix',
    expected: {
      d1: { outcome: 'applies', intent: 'required', confidence: 'documented' },
      d2: { outcome: 'applies', intent: 'required', confidence: 'documented' },
      d3: { outcome: 'applies', intent: 'required', confidence: 'documented' },
    },
    scenario: {
      v: 1,
      title: 'Excluding a device group from All users',
      users: [alex, sam],
      devices: [
        iphone('d1', "Alex's iPhone", 'u1'),
        iphone('d2', "Alex's iPad", 'u1', { ownership: 'Personal', model: 'iPad Air' }),
        iphone('d3', "Sam's iPhone", 'u2'),
      ],
      groups: [{ id: 'g1', name: 'Personal devices', kind: 'device', memberIds: ['d2'] }],
      filters: [],
      payload: {
        name: 'Contoso Expenses',
        kind: 'app',
        platform: 'iOS/iPadOS',
        assignments: [
          makeAssignment({ id: 'a1', groupId: ALL_USERS }),
          makeAssignment({ id: 'a2', groupId: 'g1', mode: 'exclude' }),
        ],
      },
    },
  },
  {
    id: 'filter-fix',
    title: 'The fix: All users plus a filter',
    blurb:
      'The same goal, done the supported way: the app goes to All users with a filter that keeps only corporate devices, so the personal iPad is left out.',
    source: SOURCES.profileAssign,
    expected: {
      d1: { outcome: 'applies', intent: 'required', confidence: 'documented' },
      d2: { outcome: 'not-applied', confidence: 'documented' },
      d3: { outcome: 'applies', intent: 'required', confidence: 'documented' },
    },
    scenario: {
      v: 1,
      title: 'All users with a corporate-only filter',
      users: [alex, sam],
      devices: [
        iphone('d1', "Alex's iPhone", 'u1'),
        iphone('d2', "Alex's iPad", 'u1', { ownership: 'Personal', model: 'iPad Air' }),
        iphone('d3', "Sam's iPhone", 'u2'),
      ],
      groups: [],
      filters: [{ id: 'f1', name: 'Corporate devices', rule: '(device.deviceOwnership -eq "Corporate")' }],
      payload: {
        name: 'Contoso Expenses',
        kind: 'app',
        platform: 'iOS/iPadOS',
        assignments: [makeAssignment({ id: 'a1', groupId: ALL_USERS, filterId: 'f1', filterMode: 'include' })],
      },
    },
  },
  {
    id: 'same-type-exclusion',
    title: 'Exclusion wins when both groups are user groups',
    blurb:
      'Both groups are user groups, so the exclusion works: everyone in All corporate users gets the app, except Senior Management.',
    source: SOURCES.appScope,
    expected: {
      d1: { outcome: 'applies', intent: 'required', confidence: 'documented' },
      d2: { outcome: 'applies', intent: 'required', confidence: 'documented' },
      d3: { outcome: 'not-applied', confidence: 'documented' },
    },
    scenario: {
      v: 1,
      title: 'Excluding a user group from a user group',
      users: [alex, sam, dana],
      devices: [
        laptop('d1', 'ALEX-LAPTOP', 'u1'),
        laptop('d2', 'SAM-LAPTOP', 'u2'),
        laptop('d3', 'DANA-LAPTOP', 'u3'),
      ],
      groups: [
        { id: 'g1', name: 'All corporate users', kind: 'user', memberIds: ['u1', 'u2', 'u3'] },
        { id: 'g2', name: 'Senior Management', kind: 'user', memberIds: ['u3'] },
      ],
      filters: [],
      payload: {
        name: 'Contoso Expenses',
        kind: 'app',
        platform: 'Windows',
        assignments: [
          makeAssignment({ id: 'a1', groupId: 'g1' }),
          makeAssignment({ id: 'a2', groupId: 'g2', mode: 'exclude' }),
        ],
      },
    },
  },
  {
    id: 'device-include-user-exclude',
    title: 'Device group included, user group excluded',
    blurb:
      'A profile goes to the device group "Corporate laptops" with the user group "Contractors" excluded. The contractor’s laptop still gets the profile.',
    source: SOURCES.profileAssign,
    expected: {
      d1: { outcome: 'applies', confidence: 'documented' },
      d2: { outcome: 'applies', confidence: 'documented' },
    },
    scenario: {
      v: 1,
      title: 'Excluding a user group from a device group',
      users: [alex, sam],
      devices: [laptop('d1', 'ALEX-LAPTOP', 'u1'), laptop('d2', 'SAM-LAPTOP', 'u2')],
      groups: [
        { id: 'g1', name: 'Corporate laptops', kind: 'device', memberIds: ['d1', 'd2'] },
        { id: 'g2', name: 'Contractors', kind: 'user', memberIds: ['u2'] },
      ],
      filters: [],
      payload: {
        name: 'BitLocker settings',
        kind: 'policy',
        platform: 'Windows',
        assignments: [
          makeAssignment({ id: 'a1', groupId: 'g1' }),
          makeAssignment({ id: 'a2', groupId: 'g2', mode: 'exclude' }),
        ],
      },
    },
  },
  {
    id: 'filter-precedence',
    title: 'Filter modes: exclude beats no filter beats include',
    blurb:
      'The policy reaches both devices through three groups. The filter on Group B leaves kiosks out, and that beats the other two groups, so the kiosk gets nothing.',
    source: SOURCES.filtersTroubleshoot,
    expected: {
      d1: { outcome: 'not-applied', confidence: 'documented' },
      d2: { outcome: 'applies', confidence: 'documented' },
    },
    scenario: {
      v: 1,
      title: 'Three assignments, three filter modes',
      users: [],
      devices: [
        laptop('d1', 'KIOSK-01', null, { category: 'Kiosk' }),
        laptop('d2', 'DESK-02', null, { model: 'Latitude 7450', manufacturer: 'Dell Inc.' }),
      ],
      groups: [
        { id: 'g1', name: 'Group A', kind: 'device', memberIds: ['d1', 'd2'] },
        { id: 'g2', name: 'Group B', kind: 'device', memberIds: ['d1', 'd2'] },
        { id: 'g3', name: 'Group C', kind: 'device', memberIds: ['d1', 'd2'] },
      ],
      filters: [
        { id: 'f1', name: 'Surface models', rule: '(device.model -startsWith "Surface")' },
        { id: 'f2', name: 'Kiosk category', rule: '(device.deviceCategory -eq "Kiosk")' },
      ],
      payload: {
        name: 'Policy A',
        kind: 'policy',
        platform: 'Windows',
        assignments: [
          makeAssignment({ id: 'a1', groupId: 'g1', filterId: 'f1', filterMode: 'include' }),
          makeAssignment({ id: 'a2', groupId: 'g2', filterId: 'f2', filterMode: 'exclude' }),
          makeAssignment({ id: 'a3', groupId: 'g3' }),
        ],
      },
    },
  },
  {
    id: 'include-or',
    title: 'Two include filters: matching one is enough',
    blurb:
      'Each device is reached through two groups, each with its own filter. Matching one of the two filters is enough.',
    source: SOURCES.filtersTroubleshoot,
    expected: {
      d1: { outcome: 'applies', confidence: 'documented' },
      d2: { outcome: 'applies', confidence: 'documented' },
      d3: { outcome: 'not-applied', confidence: 'documented' },
    },
    scenario: {
      v: 1,
      title: 'OR logic between include filters',
      users: [],
      devices: [
        laptop('d1', 'SURFACE-PRO', null, { sku: 'Professional' }),
        laptop('d2', 'DELL-ENT', null, { manufacturer: 'Dell Inc.', model: 'Latitude 7450' }),
        laptop('d3', 'DELL-PRO', null, { manufacturer: 'Dell Inc.', model: 'Latitude 7450', sku: 'Professional' }),
      ],
      groups: [
        { id: 'g1', name: 'Group A', kind: 'device', memberIds: ['d1', 'd2', 'd3'] },
        { id: 'g2', name: 'Group B', kind: 'device', memberIds: ['d1', 'd2', 'd3'] },
      ],
      filters: [
        { id: 'f1', name: 'Microsoft hardware', rule: '(device.manufacturer -eq "Microsoft Corporation")' },
        { id: 'f2', name: 'Enterprise edition', rule: '(device.operatingSystemSKU -eq "Enterprise")' },
      ],
      payload: {
        name: 'Policy A',
        kind: 'policy',
        platform: 'Windows',
        assignments: [
          makeAssignment({ id: 'a1', groupId: 'g1', filterId: 'f1', filterMode: 'include' }),
          makeAssignment({ id: 'a2', groupId: 'g2', filterId: 'f2', filterMode: 'include' }),
        ],
      },
    },
  },
  {
    id: 'intent-before-filters',
    title: 'App intent is settled before filters',
    blurb:
      'Group A asks for Required and Group B for Uninstall. Required wins before any filter is looked at, so only the filter on Group A counts. BYOD-LAPTOP fails it, so nothing happens there: no install, and no uninstall either.',
    source: SOURCES.filtersTroubleshoot,
    expected: {
      d1: { outcome: 'applies', intent: 'required', confidence: 'documented' },
      d2: { outcome: 'not-applied', confidence: 'documented' },
    },
    scenario: {
      v: 1,
      title: 'Required versus Uninstall, with filters',
      users: [],
      devices: [
        laptop('d1', 'CORP-LAPTOP', null),
        laptop('d2', 'BYOD-LAPTOP', null, { ownership: 'Personal', trustType: 'Azure AD registered' }),
      ],
      groups: [
        { id: 'g1', name: 'Group A', kind: 'device', memberIds: ['d1', 'd2'] },
        { id: 'g2', name: 'Group B', kind: 'device', memberIds: ['d1', 'd2'] },
      ],
      filters: [
        { id: 'f1', name: 'Corporate devices', rule: '(device.deviceOwnership -eq "Corporate")' },
        { id: 'f2', name: 'Personal devices', rule: '(device.deviceOwnership -eq "Personal")' },
      ],
      payload: {
        name: 'App A',
        kind: 'app',
        platform: 'Windows',
        assignments: [
          makeAssignment({ id: 'a1', groupId: 'g1', intent: 'required', filterId: 'f1', filterMode: 'include' }),
          makeAssignment({ id: 'a2', groupId: 'g2', intent: 'uninstall', filterId: 'f2', filterMode: 'include' }),
        ],
      },
    },
  },
  {
    id: 'available-vs-uninstall',
    title: 'Available for the user, Uninstall for the device',
    blurb:
      'Alex is offered the app as Available, while the laptop is in a group set to Uninstall. Microsoft’s rules let Available win here, which surprises most people.',
    source: SOURCES.appAssign,
    expected: {
      d1: { outcome: 'applies', intent: 'available', confidence: 'documented' },
    },
    scenario: {
      v: 1,
      title: 'User Available versus Device Uninstall',
      users: [alex],
      devices: [laptop('d1', 'ALEX-LAPTOP', 'u1')],
      groups: [
        { id: 'g1', name: 'Sales', kind: 'user', memberIds: ['u1'] },
        { id: 'g2', name: 'Retiring laptops', kind: 'device', memberIds: ['d1'] },
      ],
      filters: [],
      payload: {
        name: 'Contoso CRM',
        kind: 'app',
        platform: 'Windows',
        assignments: [
          makeAssignment({ id: 'a1', groupId: 'g1', intent: 'available' }),
          makeAssignment({ id: 'a2', groupId: 'g2', intent: 'uninstall' }),
        ],
      },
    },
  },
  {
    id: 'userless-all-users',
    title: 'Open question: does All users reach a kiosk?',
    blurb:
      'The profile goes to All users only, and the kiosk has no user. Microsoft recommends device groups for such devices but does not say what happens here.',
    source: SOURCES.profileAssign,
    expected: {
      d1: { outcome: 'applies', confidence: 'documented' },
      d2: { outcome: 'not-targeted', confidence: 'unverified' },
    },
    scenario: {
      v: 1,
      title: 'All users and a userless kiosk',
      users: [alex],
      devices: [
        laptop('d1', 'ALEX-LAPTOP', 'u1'),
        laptop('d2', 'KIOSK-LOBBY', null, { category: 'Kiosk', enrollmentProfileName: 'Kiosk self-deploying' }),
      ],
      groups: [],
      filters: [],
      payload: {
        name: 'Wi-Fi profile',
        kind: 'policy',
        platform: 'Windows',
        assignments: [makeAssignment({ id: 'a1', groupId: ALL_USERS })],
      },
    },
  },
];

export const DEFAULT_PRESET_ID = PRESETS[0].id;

export function findPreset(id: string | null | undefined): Preset | undefined {
  return PRESETS.find((p) => p.id === id);
}

/** Deep copy, so editing a loaded example never changes the preset itself. */
export function cloneScenario(scenario: Scenario): Scenario {
  return JSON.parse(JSON.stringify(scenario)) as Scenario;
}

export function blankScenario(): Scenario {
  return {
    v: 1,
    title: 'My scenario',
    users: [{ id: 'u1', name: 'Alex' }],
    devices: [makeDevice({ id: 'd1', name: 'ALEX-LAPTOP', userId: 'u1' })],
    groups: [],
    filters: [],
    payload: {
      name: 'My policy',
      kind: 'policy',
      platform: 'Windows',
      assignments: [makeAssignment({ id: 'a1', groupId: ALL_USERS })],
    },
  };
}
