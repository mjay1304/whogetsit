// Scenario model: everything the playground needs to answer "who gets it, and why?".
// Pure data, no UI and no browser APIs, so the engine can be reused elsewhere.

export type Id = string;

export type Platform = 'Windows' | 'iOS/iPadOS' | 'macOS' | 'Android';
export const PLATFORMS: Platform[] = ['Windows', 'iOS/iPadOS', 'macOS', 'Android'];

export type Ownership = 'Corporate' | 'Personal' | 'Unknown';
export const OWNERSHIPS: Ownership[] = ['Corporate', 'Personal', 'Unknown'];

export interface User {
  id: Id;
  name: string;
}

export interface Device {
  id: Id;
  /** device.deviceName */
  name: string;
  /** Primary user. null = userless device (kiosk, shared, self-deploying). */
  userId: Id | null;
  platform: Platform;
  /** device.deviceOwnership */
  ownership: Ownership;
  /** device.manufacturer */
  manufacturer: string;
  /** device.model */
  model: string;
  /** device.deviceCategory */
  category: string | null;
  /** device.enrollmentProfileName */
  enrollmentProfileName: string | null;
  /** device.operatingSystemVersion (and the deprecated device.osVersion) */
  osVersion: string;
  /** device.operatingSystemSKU (Windows only) */
  sku: string | null;
  /** device.deviceTrustType (Windows only) */
  trustType: string | null;
  /** device.cpuArchitecture (Windows, macOS) */
  cpuArchitecture: string | null;
}

export type GroupKind = 'user' | 'device';

export interface Group {
  id: Id;
  name: string;
  kind: GroupKind;
  /** User ids for a user group, device ids for a device group. Static membership only. */
  memberIds: Id[];
}

/** Intune's built-in virtual groups. */
export const ALL_USERS: Id = '@all-users';
export const ALL_DEVICES: Id = '@all-devices';

export interface Filter {
  id: Id;
  name: string;
  /** Intune filter rule syntax, e.g. (device.deviceOwnership -eq "Corporate") */
  rule: string;
}

export type Intent = 'required' | 'available' | 'availableWithoutEnrollment' | 'uninstall';
export const INTENTS: Intent[] = ['required', 'available', 'availableWithoutEnrollment', 'uninstall'];

export type FilterMode = 'include' | 'exclude';
export type AssignmentMode = 'include' | 'exclude';

export interface Assignment {
  id: Id;
  /** A group id, ALL_USERS or ALL_DEVICES. */
  groupId: Id;
  /** Included group or excluded group. */
  mode: AssignmentMode;
  /** Apps only. For an excluded group: the intent section it is listed under. */
  intent: Intent;
  /** Included groups only. */
  filterId: Id | null;
  filterMode: FilterMode;
}

export type PayloadKind = 'policy' | 'app';

export interface Payload {
  name: string;
  kind: PayloadKind;
  /** Apps and policies are made for one platform; devices on other platforms never get them. */
  platform: Platform;
  assignments: Assignment[];
}

export interface Scenario {
  v: 1;
  title: string;
  users: User[];
  devices: Device[];
  groups: Group[];
  filters: Filter[];
  payload: Payload;
}

export function makeDevice(partial: Partial<Device> & Pick<Device, 'id' | 'name'>): Device {
  return {
    userId: null,
    platform: 'Windows',
    ownership: 'Corporate',
    manufacturer: 'Microsoft Corporation',
    model: 'Surface Laptop 6',
    category: null,
    enrollmentProfileName: null,
    osVersion: '10.0.26100.2314',
    sku: 'Enterprise',
    trustType: 'Azure AD joined',
    cpuArchitecture: 'amd64',
    ...partial,
  };
}

export function makeAssignment(partial: Partial<Assignment> & Pick<Assignment, 'id' | 'groupId'>): Assignment {
  return {
    mode: 'include',
    intent: 'required',
    filterId: null,
    filterMode: 'include',
    ...partial,
  };
}

/** Group kind for a real or virtual group id; undefined if the group no longer exists. */
export function groupKindOf(scenario: Scenario, groupId: Id): GroupKind | undefined {
  if (groupId === ALL_USERS) return 'user';
  if (groupId === ALL_DEVICES) return 'device';
  return scenario.groups.find((g) => g.id === groupId)?.kind;
}

export function groupNameOf(scenario: Scenario, groupId: Id): string {
  if (groupId === ALL_USERS) return 'All users';
  if (groupId === ALL_DEVICES) return 'All devices';
  return scenario.groups.find((g) => g.id === groupId)?.name ?? '(deleted group)';
}
