// The evaluator: scenario in, per-device result and "why" trace out.
// Order of evaluation:
//   0. Platform       a device on another platform is not applicable, full stop
//   1. Targeting      which included groups reach the device
//   2. Exclusions     which of those are cancelled by excluded groups
//   3. App intent     (apps only) which intent wins, before filters
//   4. Filters        exclude mode > no filter > include mode, OR within a mode
// Every step references a rule in rules.ts.

import {
  ALL_DEVICES,
  ALL_USERS,
  type Assignment,
  type Device,
  type FilterMode,
  type GroupKind,
  type Id,
  type Scenario,
} from './model';
import { evaluateFilter, parseFilter, propertiesNotOn, type ParseResult } from './filterParser';
import { INTENT_LABEL, RESOLVED_LABEL, resolveIntents, type ResolvedIntent } from './intents';
import { combineConfidence, type Confidence, type RuleId } from './rules';

export type Outcome = 'applies' | 'not-applied' | 'not-targeted' | 'not-applicable' | 'error';

export type StepEffect = 'reach' | 'cancel' | 'ignored' | 'info' | 'apply' | 'skip' | 'error';

export interface TraceStep {
  /** null for playground messages that are not Intune behaviour (e.g. a syntax error). */
  ruleId: RuleId | null;
  effect: StepEffect;
  text: string;
  /** Groups this step is about, so a UI can point at them. */
  groupIds: Id[];
  /**
   * A few words for a compact view ("Through All users", "Exclusion ignored").
   * null marks a side note that explains the result without being a stop on the way to it.
   */
  title: string | null;
  /** A second short line for the title, e.g. the group or filter it concerns. */
  detail: string | null;
}

/**
 * What one assigned group does for one device.
 *   Included groups: reached, passes, blocked, vetoes, cancelled, outvoted.
 *   Excluded groups: excludes, ignored, idle.
 * A group that does not touch the device has no entry.
 */
export type CellState =
  | 'reached' // included, reached, but evaluation stopped before filters (a filter has an error)
  | 'passes' // included: this assignment delivers on its own
  | 'blocked' // included: its include-mode filter does not match
  | 'vetoes' // included: its exclude-mode filter matches, which leaves the device out entirely
  | 'cancelled' // included: reached, then cancelled by an excluded group
  | 'outvoted' // included (apps): reached, but another intent won
  | 'excludes' // excluded: cancels at least one inclusion
  | 'ignored' // excluded: the device is in it, but the exclusion has no effect
  | 'idle'; // excluded: the device is in it, but there was nothing for it to cancel

export interface DeviceResult {
  deviceId: Id;
  outcome: Outcome;
  /** Apps only, when the app applies. */
  intent: ResolvedIntent | null;
  summary: string;
  steps: TraceStep[];
  warnings: string[];
  confidence: Confidence;
  /** Keyed by group id (including the built-in groups). */
  cells: Record<Id, CellState>;
}

export interface ScenarioResult {
  devices: DeviceResult[];
}

interface ResolvedGroup {
  id: Id;
  name: string;
  kind: GroupKind;
  contains: (device: Device, userId: Id | null) => boolean;
}

interface Reach {
  assignment: Assignment;
  group: ResolvedGroup;
  cancelled: boolean;
}

interface EvaluatedFilter {
  reach: Reach;
  filterName: string;
  mode: FilterMode;
  matches: boolean;
}

const q = (name: string): string => `"${name}"`;

function list(items: string[]): string {
  if (items.length <= 1) return items.join('');
  return `${items.slice(0, -1).join(', ')} and ${items[items.length - 1]}`;
}

function resolveGroup(scenario: Scenario, groupId: Id): ResolvedGroup | null {
  if (groupId === ALL_USERS) {
    return { id: groupId, name: 'All users', kind: 'user', contains: (_d, userId) => userId !== null };
  }
  if (groupId === ALL_DEVICES) {
    return { id: groupId, name: 'All devices', kind: 'device', contains: () => true };
  }
  const group = scenario.groups.find((g) => g.id === groupId);
  if (!group) return null;
  const members = new Set(group.memberIds);
  return {
    id: group.id,
    name: group.name,
    kind: group.kind,
    contains:
      group.kind === 'device'
        ? (device) => members.has(device.id)
        : (_d, userId) => userId !== null && members.has(userId),
  };
}

export function evaluateScenario(scenario: Scenario): ScenarioResult {
  const parsed = new Map<Id, ParseResult>();
  for (const filter of scenario.filters) parsed.set(filter.id, parseFilter(filter.rule));
  return { devices: scenario.devices.map((device) => evaluateDevice(scenario, device, parsed)) };
}

export function evaluateDevice(
  scenario: Scenario,
  device: Device,
  parsed: Map<Id, ParseResult> = new Map(),
): DeviceResult {
  const isApp = scenario.payload.kind === 'app';
  const steps: TraceStep[] = [];
  const warnings: string[] = [];
  const cells: Record<Id, CellState> = {};
  const user = device.userId ? (scenario.users.find((u) => u.id === device.userId) ?? null) : null;
  const userId = user?.id ?? null;
  const userName = user?.name || 'The primary user';
  const via = user?.name ? `via ${user.name}` : 'via its user';
  const whose = user?.name ? `${user.name}'s` : "its user's";
  const thing = isApp ? 'app' : 'policy';

  const step = (
    ruleId: RuleId | null,
    effect: StepEffect,
    text: string,
    groupIds: Id[] = [],
    short: [title: string, detail?: string] | null = null,
  ): void => {
    steps.push({ ruleId, effect, text, groupIds, title: short?.[0] ?? null, detail: short?.[1] ?? null });
  };

  const finish = (outcome: Outcome, summary: string, intent: ResolvedIntent | null = null): DeviceResult => ({
    deviceId: device.id,
    outcome,
    intent,
    summary,
    steps,
    warnings: [...new Set(warnings)],
    confidence: combineConfidence(steps.map((s) => s.ruleId)),
    cells,
  });

  // ── 0. Platform ──────────────────────────────────────────────────────────
  const { platform } = scenario.payload;
  if (device.platform !== platform) {
    const what = `${/^[aeio]/i.test(platform) ? 'an' : 'a'} ${platform} ${isApp ? 'app' : 'policy'}`;
    step(
      'platform.mismatch',
      'skip',
      `This is ${what}, and the device runs ${device.platform}. It never applies, whatever the assignment says.`,
      [],
      ['Wrong platform', `${device.platform} device`],
    );
    return finish('not-applicable', `Not applicable: this is ${what}.`);
  }

  const includes = scenario.payload.assignments.filter((a) => a.mode === 'include');
  const excludes = scenario.payload.assignments.filter((a) => a.mode === 'exclude');

  // ── 1. Targeting ─────────────────────────────────────────────────────────
  const reached: Reach[] = [];
  const outOfReach: ResolvedGroup[] = [];
  for (const assignment of includes) {
    const group = resolveGroup(scenario, assignment.groupId);
    if (!group) continue;
    if (group.kind === 'user' && userId === null) {
      outOfReach.push(group);
      continue;
    }
    if (!group.contains(device, userId)) continue;
    reached.push({ assignment, group, cancelled: false });
    cells[group.id] = 'reached';

    const as = isApp ? ` as ${INTENT_LABEL[assignment.intent]}` : '';
    const how = (route: string): string => (isApp ? `${INTENT_LABEL[assignment.intent]}, ${route}` : route);
    const through = `Through ${group.name}`;
    if (assignment.groupId === ALL_DEVICES) {
      step(
        'target.all-devices',
        'reach',
        `The ${thing} goes to All devices${as}, and that is every device.`,
        [group.id],
        [through, how('every device')],
      );
    } else if (assignment.groupId === ALL_USERS) {
      step(
        'target.all-users',
        'reach',
        `The ${thing} goes to All users${as}, and this is ${whose} device.`,
        [group.id],
        [through, how(via)],
      );
    } else if (group.kind === 'device') {
      step(
        'target.device-group',
        'reach',
        `This device is in ${group.name}, which gets the ${thing}${as}.`,
        [group.id],
        [through, how('device group')],
      );
    } else {
      step(
        'target.user-group',
        'reach',
        `${userName} is in ${group.name}, which gets the ${thing}${as}. This is ${whose} device.`,
        [group.id],
        [through, how(via)],
      );
    }
  }

  if (outOfReach.length > 0) {
    step(
      'target.userless',
      'info',
      `Nobody is the primary user of this device, so ${list(outOfReach.map((g) => g.name))} cannot reach it. A user group only reaches a device through its user.`,
      outOfReach.map((g) => g.id),
      // Only the end of the road when nothing else reached the device.
      reached.length === 0 ? ['No primary user', 'user groups cannot reach it'] : null,
    );
  }

  if (reached.length === 0) {
    if (outOfReach.length > 0) {
      return finish('not-targeted', 'No primary user, so user-group assignments cannot reach it.');
    }
    step('target.none', 'skip', `It is not in any included group${user ? `, and neither is ${userName}` : ''}.`, [], [
      'Not in an included group',
    ]);
    return finish('not-targeted', 'No included group reaches this device.');
  }

  // ── 2. Exclusions ────────────────────────────────────────────────────────
  const excludedBy: string[] = [];
  for (const exclusion of excludes) {
    const group = resolveGroup(scenario, exclusion.groupId);
    if (!group || !group.contains(device, userId)) continue;

    const active = reached.filter((r) => !r.cancelled);
    const inScope = isApp ? active.filter((r) => r.assignment.intent === exclusion.intent) : active;
    const otherIntent = isApp
      ? active.filter((r) => r.assignment.intent !== exclusion.intent && r.group.kind === group.kind)
      : [];
    const sameType = inScope.filter((r) => r.group.kind === group.kind);
    const mixed = inScope.filter((r) => r.group.kind !== group.kind);
    const member = group.kind === 'device' ? 'This device is' : `${userName} is`;
    cells[group.id] = sameType.length > 0 ? 'excludes' : mixed.length > 0 ? 'ignored' : 'idle';

    if (sameType.length > 0) {
      for (const r of sameType) {
        r.cancelled = true;
        cells[r.group.id] = 'cancelled';
      }
      excludedBy.push(q(group.name));
      step(
        'exclude.same-type',
        'cancel',
        `${member} also in ${group.name}, which is excluded. Both are ${group.kind} groups, so the exclusion works.`,
        [group.id, ...sameType.map((r) => r.group.id)],
        [`Excluded by ${group.name}`, `both are ${group.kind} groups`],
      );
    }

    if (mixed.length > 0) {
      const includeKind = mixed[0].group.kind;
      const ruleId: RuleId = isApp
        ? includeKind === 'user'
          ? 'exclude.mixed-app-user-device'
          : 'exclude.mixed-app-device-user'
        : includeKind === 'device'
          ? 'exclude.mixed-profile-device-user'
          : 'exclude.mixed-profile-user-device';
      const through = list(mixed.map((r) => q(r.group.name)));
      step(
        ruleId,
        'ignored',
        `${member} in ${group.name}, which is excluded. But ${group.name} is a ${group.kind} group and ${list(mixed.map((r) => r.group.name))} ${mixed.length > 1 ? `are ${includeKind} groups` : `is a ${includeKind} group`}. Intune doesn't connect the two, so the exclusion does nothing.`,
        [group.id, ...mixed.map((r) => r.group.id)],
        ['Exclusion ignored', `${group.name} is a ${group.kind} group`],
      );
      warnings.push(
        `Excluded ${group.kind} group ${q(group.name)} has no effect on included ${includeKind} group ${through}. Mixing user and device groups between include and exclude is not supported.${includeKind === 'user' ? ' Use an assignment filter to leave devices out.' : ''}`,
      );
    }

    if (otherIntent.length > 0) {
      step(
        'exclude.intent-scope',
        'info',
        `${group.name} is only excluded from ${INTENT_LABEL[exclusion.intent]}, so the ${list([...new Set(otherIntent.map((r) => INTENT_LABEL[r.assignment.intent]))])} assignment through ${list(otherIntent.map((r) => r.group.name))} still counts.`,
        [group.id, ...otherIntent.map((r) => r.group.id)],
        ['Exclusion does not apply', `${group.name} only covers ${INTENT_LABEL[exclusion.intent]}`],
      );
    }
  }

  const survivors = reached.filter((r) => !r.cancelled);
  if (survivors.length === 0) {
    return finish('not-applied', `Excluded through ${list([...new Set(excludedBy)])}.`);
  }

  // ── 3. App intent ────────────────────────────────────────────────────────
  let winners = survivors;
  let intent: ResolvedIntent | null = null;
  if (isApp) {
    const resolution = resolveIntents(
      survivors.map((r) => ({ channel: r.group.kind, intent: r.assignment.intent })),
    );
    intent = resolution.resolved;
    winners = survivors.filter((r) => resolution.winners.includes(r.assignment.intent));
    const losers = survivors.filter((r) => !winners.includes(r));
    for (const r of losers) cells[r.group.id] = 'outvoted';

    if (resolution.conflict) {
      const parts = survivors.map(
        (r) => `${INTENT_LABEL[r.assignment.intent]} through ${r.group.name}`,
      );
      const verdict =
        resolution.row !== null
          ? `Microsoft's conflict table (row ${resolution.row}) settles it as`
          : "Microsoft's conflict table has no row for this mix. Applying its rows one pair at a time gives";
      step(
        resolution.row !== null ? 'intent.table' : 'intent.derived',
        'info',
        `More than one intent reaches this device: ${list(parts)}. ${verdict} ${RESOLVED_LABEL[resolution.resolved]}.${resolution.note ? ` ${resolution.note}` : ''}`,
        survivors.map((r) => r.group.id),
        losers.length > 0
          ? [
              `${RESOLVED_LABEL[resolution.resolved]} wins`,
              `over ${list([...new Set(losers.map((r) => INTENT_LABEL[r.assignment.intent]))])}`,
            ]
          : ['Intents combine', RESOLVED_LABEL[resolution.resolved]],
      );
      if (losers.length > 0 && survivors.some((r) => r.assignment.filterId)) {
        const winningLabels = [...new Set(winners.map((r) => INTENT_LABEL[r.assignment.intent]))];
        step(
          'intent.before-filters',
          'info',
          `Intune settles the intent before it looks at filters, so only the filter on the ${list(winningLabels)} assignment${winners.length > 1 ? 's' : ''} counts.`,
          winners.map((r) => r.group.id),
        );
      }
    }

    for (const r of survivors) {
      if (r.group.kind !== 'device') continue;
      if (r.assignment.intent === 'available') {
        warnings.push(
          `Available on device group ${q(r.group.name)} is only valid for Win32 apps and for Android Enterprise fully managed or corporate-owned work profile apps.`,
        );
      }
      if (r.assignment.intent === 'availableWithoutEnrollment') {
        warnings.push(
          `Available without enrollment is meant for user groups, not device group ${q(r.group.name)}.`,
        );
      }
    }
  }

  // ── 4. Filters ───────────────────────────────────────────────────────────
  const evaluated: EvaluatedFilter[] = [];
  const unfiltered: Reach[] = [];
  const noted = new Set<Id>();
  for (const reach of winners) {
    const filter = reach.assignment.filterId
      ? scenario.filters.find((f) => f.id === reach.assignment.filterId)
      : undefined;
    if (!filter) {
      unfiltered.push(reach);
      continue;
    }
    const result = parsed.get(filter.id) ?? parseFilter(filter.rule);
    if (!result.ok) {
      step(null, 'error', `The filter ${filter.name} has a mistake in its rule: ${result.error}`, [reach.group.id], [
        'Filter has an error',
        filter.name,
      ]);
      return finish('error', `Filter ${q(filter.name)} cannot be evaluated.`);
    }
    if (!noted.has(filter.id)) {
      noted.add(filter.id);
      for (const property of propertiesNotOn(result.ast, platform)) {
        warnings.push(
          `Filter ${q(filter.name)} uses device.${property.name}, which Intune only offers for ${list(property.platforms ?? [])}, not ${platform}.`,
        );
      }
      if (result.notes.mixedAndOr) {
        step(
          'filter.and-or',
          'info',
          `Filter ${q(filter.name)} mixes "and" and "or" without parentheses. The playground evaluates "and" first.`,
          [reach.group.id],
        );
      }
      if (result.notes.versionCompare) {
        step(
          'filter.version',
          'info',
          `Filter ${q(filter.name)} compares OS versions. The playground compares them number by number.`,
          [reach.group.id],
        );
      }
    }
    evaluated.push({
      reach,
      filterName: filter.name,
      mode: reach.assignment.filterMode,
      matches: evaluateFilter(result.ast, device),
    });
  }

  // Each assignment's own verdict. The device-level verdict below applies the precedence between them.
  for (const reach of unfiltered) cells[reach.group.id] = 'passes';
  for (const e of evaluated) {
    cells[e.reach.group.id] = e.mode === 'include' ? (e.matches ? 'passes' : 'blocked') : e.matches ? 'vetoes' : 'passes';
  }

  if (isApp && evaluated.length > 0 && new Set(winners.map((r) => r.assignment.intent)).size > 1) {
    step(
      'intent.merged-filters',
      'info',
      'With a merged intent, the filters of all winning assignments are evaluated together.',
      winners.map((r) => r.group.id),
    );
  }

  const names = (items: EvaluatedFilter[]): string => list([...new Set(items.map((e) => q(e.filterName)))]);
  const plain = (items: EvaluatedFilter[]): string => list([...new Set(items.map((e) => e.filterName))]);
  const groupsOf = (items: EvaluatedFilter[]): Id[] => items.map((e) => e.reach.group.id);
  const gets = !isApp
    ? 'Gets the policy'
    : intent === 'uninstall'
      ? 'The app is uninstalled'
      : `Gets the app as ${RESOLVED_LABEL[intent ?? 'required']}`;

  const excludeMode = evaluated.filter((e) => e.mode === 'exclude');
  const includeMode = evaluated.filter((e) => e.mode === 'include');

  if (excludeMode.length > 0) {
    const hits = excludeMode.filter((e) => e.matches);
    if (hits.length > 0) {
      step(
        'filter.exclude-match',
        'skip',
        `It matches the filter ${plain(hits)}, which is set to leave matching devices out. That overrides every other assignment.`,
        groupsOf(hits),
        ['Filtered out', `matches ${plain(hits)}`],
      );
      return finish('not-applied', `Left out by filter ${names(hits)} (exclude mode).`);
    }
    step(
      'filter.exclude-no-match',
      'apply',
      `It does not match the filter ${plain(excludeMode)}, which only leaves matching devices out. So it stays in.`,
      groupsOf(excludeMode),
      ['Passes the filter', `does not match ${plain(excludeMode)}`],
    );
    return finish('applies', `${gets}: filter ${names(excludeMode)} (exclude mode) does not match.`, intent);
  }

  if (unfiltered.length > 0) {
    const through = list(unfiltered.map((r) => q(r.group.name)));
    const ids = unfiltered.map((r) => r.group.id);
    if (includeMode.length > 0) {
      step(
        'filter.no-filter-wins',
        'apply',
        `${list(unfiltered.map((r) => r.group.name))} ${unfiltered.length > 1 ? 'have' : 'has'} no filter. An assignment with no filter wins over one that keeps only matching devices, so the filter ${plain(includeMode)} does not matter.`,
        [...ids, ...groupsOf(includeMode)],
        ['No filter needed', `${list(unfiltered.map((r) => r.group.name))} ${unfiltered.length > 1 ? 'have' : 'has'} none`],
      );
    } else {
      step('filter.none', 'apply', `There is no filter, so nothing holds it back.`, ids);
    }
    return finish('applies', `${gets} through ${through}.`, intent);
  }

  const hits = includeMode.filter((e) => e.matches);
  if (hits.length > 0) {
    step(
      'filter.include-match',
      'apply',
      `It matches the filter ${plain(hits)}, so it gets through.${includeMode.length > 1 ? ' Matching one filter is enough.' : ''}`,
      groupsOf(hits),
      ['Filter matches', plain(hits)],
    );
    return finish('applies', `${gets}: filter ${names(hits)} matches.`, intent);
  }

  step(
    'filter.include-no-match',
    'skip',
    `It does not match the filter ${plain(includeMode)}, so it is left out.`,
    groupsOf(includeMode),
    ['Filter does not match', plain(includeMode)],
  );
  return finish('not-applied', `Filter ${names(includeMode)} (include mode) does not match.`);
}
