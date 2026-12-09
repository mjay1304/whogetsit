// A group as the interface shows it: its name, type, who is in it, and its part in the assignment.

import {
  ALL_DEVICES,
  ALL_USERS,
  type Assignment,
  type Filter,
  type Group,
  type GroupKind,
  type Id,
  type Scenario,
} from '../engine/model';

export interface GroupView {
  id: Id;
  name: string;
  kind: GroupKind;
  builtIn: boolean;
  /** null for the built-in groups. */
  group: Group | null;
  assignment: Assignment | null;
  filter: Filter | null;
  members: Array<{ id: Id; name: string }>;
  /** Who is in it, in a few words. */
  summary: string;
}

export function listNames(names: string[]): string {
  if (names.length <= 1) return names.join('');
  return `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}`;
}

function summarise(names: string[]): string {
  if (names.length === 0) return 'Nobody yet';
  if (names.length <= 3) return listNames(names);
  return `${names.slice(0, 3).join(', ')} and ${names.length - 3} more`;
}

export function viewGroup(scenario: Scenario, groupId: Id): GroupView | null {
  const builtIn = groupId === ALL_USERS || groupId === ALL_DEVICES;
  const group = scenario.groups.find((g) => g.id === groupId) ?? null;
  if (!builtIn && !group) return null;
  const kind: GroupKind = group ? group.kind : groupId === ALL_USERS ? 'user' : 'device';
  const pool: Array<{ id: Id; name: string }> = kind === 'user' ? scenario.users : scenario.devices;
  const members = group ? pool.filter((item) => group.memberIds.includes(item.id)) : pool;
  const assignment = scenario.payload.assignments.find((a) => a.groupId === groupId) ?? null;
  return {
    id: groupId,
    name: group ? group.name || 'Unnamed group' : groupId === ALL_USERS ? 'All users' : 'All devices',
    kind,
    builtIn,
    group,
    assignment,
    filter: scenario.filters.find((f) => f.id === assignment?.filterId) ?? null,
    members,
    summary: builtIn
      ? kind === 'user'
        ? 'Every user'
        : 'Every device'
      : summarise(members.map((m) => m.name || 'Unnamed')),
  };
}

export function assignedGroups(scenario: Scenario): { included: GroupView[]; excluded: GroupView[] } {
  const included: GroupView[] = [];
  const excluded: GroupView[] = [];
  for (const assignment of scenario.payload.assignments) {
    const view = viewGroup(scenario, assignment.groupId);
    if (view) (assignment.mode === 'include' ? included : excluded).push(view);
  }
  return { included, excluded };
}

/** Every group somebody made, in the order they were made. The built-in groups are not among them. */
export function madeGroups(scenario: Scenario): GroupView[] {
  return scenario.groups.flatMap((g) => viewGroup(scenario, g.id) ?? []);
}
