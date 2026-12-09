// Undo. Every edit leaves the scenario as it was on a stack; Undo takes the last one back.

import type { Scenario } from '../engine/model';

export interface Step {
  scenario: Scenario;
  /** Set while the scenario is an unmodified example. */
  presetId: string | null;
  /** The scenario as it was opened, which "was: …" and Reset compare against. */
  shared: Scenario;
  sharedPresetId: string | null;
}

export interface Past {
  steps: Step[];
  /** The last edit that said what it was, and when: typing a name is many edits but one step. */
  last: { tag: string; at: number } | null;
}

export const NO_PAST: Past = { steps: [], last: null };

const LIMIT = 100;
const BURST_MS = 1500;

/**
 * Keeps the scenario as it was before an edit. Edits with the same tag that follow each other
 * closely, such as the letters of a name, count as one step.
 */
export function remember(past: Past, before: Step, tag: string | undefined, now: number): Past {
  const sameBurst = tag !== undefined && past.steps.length > 0 && past.last?.tag === tag && now - past.last.at < BURST_MS;
  return {
    steps: sameBurst ? past.steps : [...past.steps, before].slice(-LIMIT),
    last: tag === undefined ? null : { tag, at: now },
  };
}

/** The step to go back to and what is left of the stack, or null when there is nothing to undo. */
export function stepBack(past: Past): { step: Step; past: Past } | null {
  const step = past.steps[past.steps.length - 1];
  if (!step) return null;
  return { step, past: { steps: past.steps.slice(0, -1), last: null } };
}

/**
 * What an edit took away, in the words of the button that did it: "Removed Alex", "Deleted Pilot
 * users". null when it took nothing away. The page says so and offers Undo.
 */
export function removedBy(before: Scenario, after: Scenario): string | null {
  const [user] = gone(before.users, after.users);
  if (user) return `Removed ${user.name || 'the user'}`;
  const [device] = gone(before.devices, after.devices);
  if (device) return `Removed ${device.name || 'the device'}`;
  const [group] = gone(before.groups, after.groups);
  if (group) return `Deleted ${group.name || 'the group'}`;
  // A group that changes type loses its members: users cannot be in a device group.
  const emptied = before.groups.find((was) => {
    const is = after.groups.find((g) => g.id === was.id);
    return is !== undefined && is.kind !== was.kind && was.memberIds.length > 0 && is.memberIds.length === 0;
  });
  if (emptied) return `Emptied ${emptied.name || 'the group'}`;
  return null;
}

/** What an edit added, for a screen reader: "Added Priya and Priya's tablet". null when it added nothing. */
export function addedBy(before: Scenario, after: Scenario): string | null {
  const names = [...gone(after.users, before.users), ...gone(after.devices, before.devices), ...gone(after.groups, before.groups)].map(
    (item) => item.name || 'something without a name',
  );
  if (names.length === 0) return null;
  return `Added ${names.length === 1 ? names[0] : `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}`}`;
}

/** The things in `was` that are no longer in `is`. */
function gone<T extends { id: string; name: string }>(was: T[], is: T[]): T[] {
  return was.length > is.length ? was.filter((item) => !is.some((other) => other.id === item.id)) : [];
}
