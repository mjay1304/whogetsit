// The words on the page: each device's status, the finding at the top, the captions under
// the assignment, and the text summary for pasting into a chat. No markup here, so it is testable.

import type { DeviceResult, ScenarioResult } from '../engine/evaluate';
import { parseFilter, type FilterNode } from '../engine/filterParser';
import { INTENT_LABEL, RESOLVED_LABEL } from '../engine/intents';
import type { Id, Scenario } from '../engine/model';
import { getRule, type RuleSource } from '../engine/rules';
import { assignedGroups, listNames, viewGroup, type GroupView } from './groups';

/** gets = normal delivery, surprise = delivered although an exclusion says otherwise, none = not delivered. */
export type Tone = 'gets' | 'surprise' | 'none';

export interface Status {
  label: string;
  tone: Tone;
  /** A few words on why, for rows that need it. */
  reason: string | null;
}

export const isSurprise = (result: DeviceResult): boolean =>
  result.outcome === 'applies' && result.steps.some((step) => step.effect === 'ignored');

const quoted = (name: string): string => `“${name}”`;

/** True when included groups carry different intents, so a status has to say which one won. */
function mixedIntents(scenario: Scenario): boolean {
  if (scenario.payload.kind !== 'app') return false;
  const intents = scenario.payload.assignments.filter((a) => a.mode === 'include').map((a) => a.intent);
  return new Set(intents).size > 1;
}

// ── Why a device is left out ─────────────────────────────────────────────

interface Cause {
  /** Groups devices that share a cause. */
  key: string;
  /** Under a device: "user excluded by Senior Management". */
  short: string;
  /** For a sentence, after the device names: "is excluded by “Kiosks”." */
  sentence: (plural: boolean) => string;
  source: RuleSource | null;
}

function causeOf(result: DeviceResult, scenario: Scenario): Cause | null {
  const step = [...result.steps].reverse().find((s) => s.title !== null);
  if (!step) return null;
  const source = step.ruleId ? (getRule(step.ruleId).source ?? null) : null;
  const group = step.groupIds[0] ? viewGroup(scenario, step.groupIds[0])?.name : undefined;
  switch (step.ruleId) {
    case 'exclude.same-type': {
      const kind = step.groupIds[0] ? viewGroup(scenario, step.groupIds[0])?.kind : undefined;
      // A user group leaves out the user, and the device goes with its user.
      if (kind === 'user')
        return {
          key: `excluded:${group}`,
          short: `user excluded by ${group}`,
          sentence: (plural) =>
            `${plural ? 'are' : 'is'} left out: the excluded group ${quoted(group ?? 'a group')} contains ${plural ? 'their' : 'its'} primary user.`,
          source,
        };
      return {
        key: `excluded:${group}`,
        short: `excluded by ${group}`,
        sentence: (plural) => `${plural ? 'are' : 'is'} excluded by ${quoted(group ?? 'a group')}.`,
        source,
      };
    }
    case 'filter.include-no-match':
      return {
        key: `no-match:${step.detail}`,
        short: `does not match ${step.detail}`,
        sentence: (plural) => `${plural ? 'do' : 'does'} not match the filter ${quoted(step.detail ?? '')}.`,
        source,
      };
    case 'filter.exclude-match': {
      const filter = (step.detail ?? '').replace(/^matches /, '');
      return {
        key: `left-out:${filter}`,
        short: `left out by ${filter}`,
        sentence: (plural) => `${plural ? 'are' : 'is'} left out by the filter ${quoted(filter)}.`,
        source,
      };
    }
    case 'target.none':
      return {
        key: 'not-targeted',
        short: 'not in an included group',
        sentence: (plural) => `${plural ? 'are' : 'is'} not in an included group.`,
        source,
      };
    case 'target.userless':
      return {
        key: 'userless',
        short: 'no primary user',
        sentence: (plural) =>
          `${plural ? 'have' : 'has'} no primary user, so a user group cannot reach ${plural ? 'them' : 'it'}.`,
        source,
      };
    case 'platform.mismatch':
      return {
        key: 'platform',
        short: 'wrong platform',
        sentence: (plural) => `${plural ? 'run' : 'runs'} a different platform.`,
        source,
      };
    default:
      return {
        key: 'error',
        short: 'the filter has a mistake',
        sentence: () => 'cannot be worked out until the filter is fixed.',
        source,
      };
  }
}

export function statusOf(result: DeviceResult, scenario: Scenario): Status {
  if (result.outcome === 'applies') {
    if (isSurprise(result)) return { label: 'Gets it anyway', tone: 'surprise', reason: 'exclusion has no effect' };
    if (result.intent === 'uninstall') return { label: 'Uninstalled', tone: 'gets', reason: null };
    const label = result.intent && mixedIntents(scenario) ? `Gets it as ${RESOLVED_LABEL[result.intent]}` : 'Gets it';
    return { label, tone: 'gets', reason: null };
  }
  const reason = causeOf(result, scenario)?.short ?? null;
  if (result.outcome === 'not-applicable') return { label: 'Not applicable', tone: 'none', reason };
  if (result.outcome === 'error') return { label: 'Cannot tell', tone: 'none', reason };
  return { label: "Doesn't get it", tone: 'none', reason };
}

/** "Why Alex's iPad …" */
export function whyPhrase(result: DeviceResult): string {
  if (result.outcome === 'applies') {
    if (isSurprise(result)) return 'gets it anyway';
    return result.intent === 'uninstall' ? 'has it uninstalled' : 'gets it';
  }
  if (result.outcome === 'not-applicable') return 'is not applicable';
  if (result.outcome === 'error') return 'cannot be worked out';
  return "doesn't get it";
}

// ── The finding at the top ───────────────────────────────────────────────

export interface Finding {
  /** Stands on its own, also as the first line of a pasted summary. */
  headline: string;
  /** The sentence that carries the surprise; shown in the attention colour. */
  alert: string | null;
  body: string | null;
  /** What to do instead. */
  advice: string | null;
  source: RuleSource | null;
  /** False when part of the result rests on behaviour Microsoft does not document. */
  documented: boolean;
}

/** The app or policy by name, or "it" when the name is missing or too long for a headline. */
function payloadWord(scenario: Scenario): string {
  const name = scenario.payload.name.trim();
  return name !== '' && name.length <= 28 ? name : 'it';
}

function countHeadline(scenario: Scenario, result: ScenarioResult): string {
  const what = payloadWord(scenario);
  const total = result.devices.length;
  const got = result.devices.filter((r) => r.outcome === 'applies').length;
  if (total === 0) return 'Add a device to see who gets it.';
  if (total === 1) {
    const name = scenario.devices[0]?.name || 'The device';
    return got === 1 ? `${name} gets ${what}.` : `${name} doesn't get ${what}.`;
  }
  if (got === total) return `${total === 2 ? 'Both' : `All ${total}`} devices get ${what}.`;
  if (got === 0) return `No device gets ${what}.`;
  return `${got} of ${total} devices ${got === 1 ? 'gets' : 'get'} ${what}.`;
}

export function findingOf(scenario: Scenario, result: ScenarioResult, exampleBlurb: string | null = null): Finding {
  const nameOf = (deviceId: Id): string => scenario.devices.find((d) => d.id === deviceId)?.name || 'A device';
  const documented = !result.devices.some((r) => r.confidence === 'unverified');
  const surprises = result.devices.filter(isSurprise);
  const thing = scenario.payload.kind === 'app' ? 'app' : 'policy';
  const what = payloadWord(scenario);

  if (surprises.length > 0) {
    const step = surprises[0].steps.find((s) => s.effect === 'ignored')!;
    const excluded = viewGroup(scenario, step.groupIds[0]);
    const kind = excluded?.kind ?? 'device';
    const other = kind === 'device' ? 'user' : 'device';
    return {
      headline:
        surprises.length === 1
          ? `${nameOf(surprises[0].deviceId)} gets ${what} anyway.`
          : `${surprises.length} devices get ${what} anyway.`,
      alert: 'The exclusion does nothing.',
      body: `${quoted(excluded?.name ?? 'The excluded group')} is a ${kind} group, and this ${thing} goes to a ${other} group. Intune doesn't connect the two.`,
      advice:
        kind === 'device'
          ? 'To leave devices out, use a filter instead: a rule that picks devices by a property such as ownership.'
          : 'To leave users out, assign to a user group and exclude a user group from it.',
      source: step.ruleId ? (getRule(step.ruleId).source ?? null) : null,
      documented,
    };
  }

  const left = result.devices.filter((r) => r.outcome !== 'applies');
  let body: string | null = exampleBlurb;
  let source: RuleSource | null = null;
  if (left.length > 0 && result.devices.length > 1) {
    // Devices left out for the same reason are named together.
    const causes = new Map<string, { cause: Cause; names: string[] }>();
    for (const r of left) {
      const cause = causeOf(r, scenario);
      if (!cause) continue;
      const entry = causes.get(cause.key) ?? { cause, names: [] };
      entry.names.push(nameOf(r.deviceId));
      causes.set(cause.key, entry);
    }
    source = [...causes.values()][0]?.cause.source ?? null;
    if (!body) {
      body =
        left.length <= 3 && causes.size <= 2
          ? [...causes.values()]
              .map(({ cause, names }) => `${listNames(names)} ${cause.sentence(names.length > 1)}`)
              .join(' ')
          : `${left.length} devices don't get it. Open one to see why.`;
    }
  }
  return { headline: countHeadline(scenario, result), alert: null, body, advice: null, source, documented };
}

// ── Captions under the assignment ────────────────────────────────────────

export const kindWords = (view: GroupView): string => (view.kind === 'user' ? 'User group' : 'Device group');

/**
 * A group's part in the assignment and how many are in it, for the line under its key:
 * "Excluded, 1 device". `ignored` is for an exclusion that does nothing.
 */
export function roleNote(view: GroupView, flag: 'Ignored' | 'Partly ignored' | null = null): string {
  const excluded = flag === 'Ignored' ? 'Excluded with no effect' : flag === 'Partly ignored' ? `Excluded from ${view.kind} groups only` : 'Excluded';
  const role = view.assignment ? (view.assignment.mode === 'include' ? 'Included' : excluded) : 'Not used';
  const count = view.members.length;
  const noun = view.kind === 'user' ? (count === 1 ? 'user' : 'users') : count === 1 ? 'device' : 'devices';
  return `${role}, ${count === 0 ? 'empty' : `${count} ${noun}`}`;
}

/** The group's type in a few words, for a screen reader on its key. "All users" is built in, not a group somebody made. */
export const kindTag = (view: GroupView): string => `${view.builtIn ? 'built-in ' : ''}${view.kind} group`;

/**
 * The line under a group's key in the sentence. The type comes first, because it decides what an
 * exclusion can do: "Device group with Alex's iPad."
 */
export function groupCaption(view: GroupView): string {
  if (view.builtIn) return `Built-in ${view.kind} group. Every ${view.kind} is in it.`;
  if (view.members.length === 0) return `${kindWords(view)}. Nothing is in it yet.`;
  return `${kindWords(view)} with ${view.summary}.`;
}

/** An excluded group only works against included groups of its own type. */
export function exclusionFlag(view: GroupView, included: GroupView[]): 'Ignored' | 'Partly ignored' | null {
  const other = included.filter((g) => g.kind !== view.kind);
  if (other.length === 0) return null;
  return included.some((g) => g.kind === view.kind) ? 'Partly ignored' : 'Ignored';
}

const PROPERTY_WORDS: Record<string, string> = {
  deviceName: 'name',
  deviceOwnership: 'ownership',
  manufacturer: 'manufacturer',
  model: 'model',
  deviceCategory: 'category',
  enrollmentProfileName: 'enrollment profile',
  operatingSystemVersion: 'OS version',
  osVersion: 'OS version',
  operatingSystemSKU: 'edition',
  deviceTrustType: 'join type',
  cpuArchitecture: 'processor',
};

function describeNode(node: FilterNode, nested: boolean): string {
  if (node.type !== 'cmp') {
    const text = node.children.map((child) => describeNode(child, true)).join(node.type === 'and' ? ' and ' : ' or ');
    return nested ? `(${text})` : text;
  }
  const property = PROPERTY_WORDS[node.property] ?? node.property;
  const value =
    node.value.kind === 'null' ? 'empty' : node.value.kind === 'list' ? listNames(node.value.values).replace(/ and /, ' or ') : node.value.value;
  switch (node.op) {
    case 'eq':
      return `${property} is ${value}`;
    case 'ne':
      return `${property} is not ${value}`;
    case 'startsWith':
      return `${property} starts with ${value}`;
    case 'contains':
      return `${property} contains ${value}`;
    case 'notContains':
      return `${property} does not contain ${value}`;
    case 'in':
      return `${property} is ${value}`;
    case 'notIn':
      return `${property} is not ${value}`;
    case 'gt':
      return `${property} is above ${value}`;
    case 'ge':
      return `${property} is ${value} or above`;
    case 'lt':
      return `${property} is below ${value}`;
    case 'le':
      return `${property} is ${value} or below`;
  }
}

/** A filter rule in plain words, or null when the rule cannot be read. */
export function describeFilter(rule: string): string | null {
  const parsed = parseFilter(rule);
  return parsed.ok ? describeNode(parsed.ast, false) : null;
}

/** The assignment as one plain sentence. */
export function assignmentSentence(scenario: Scenario): string {
  const { payload } = scenario;
  const isApp = payload.kind === 'app';
  const { included, excluded } = assignedGroups(scenario);
  const name = payload.name || (isApp ? 'An app' : 'A policy');
  const to = included.map((g) => {
    const intent = isApp && g.assignment ? ` as ${INTENT_LABEL[g.assignment.intent]}` : '';
    const filter = g.filter
      ? g.assignment?.filterMode === 'exclude'
        ? ` unless the device matches the filter ${g.filter.name}`
        : ` if the device matches the filter ${g.filter.name}`
      : '';
    return `${g.name} (${g.kind} group)${intent}${filter}`;
  });
  const except = excluded.map((g) => `${g.name} (${g.kind} group)`);
  if (to.length === 0) return `${name} (${payload.platform} ${payload.kind}) is not assigned to any group.`;
  return `${name} (${payload.platform} ${payload.kind}) is assigned to ${listNames(to)}${except.length > 0 ? `, except ${listNames(except)}` : ''}.`;
}

/** Plain text for pasting into a chat or an email. */
export function summaryText(scenario: Scenario, result: ScenarioResult, url: string): string {
  const finding = findingOf(scenario, result);
  const lines: string[] = [finding.headline];
  if (finding.alert || finding.body) lines.push([finding.alert, finding.body].filter(Boolean).join(' '));
  if (finding.advice) lines.push(finding.advice);
  lines.push('', assignmentSentence(scenario), '');
  for (const deviceResult of result.devices) {
    const device = scenario.devices.find((d) => d.id === deviceResult.deviceId);
    if (!device) continue;
    const owner = scenario.users.find((u) => u.id === device.userId)?.name;
    const status = statusOf(deviceResult, scenario);
    const label = status.label.charAt(0).toLowerCase() + status.label.slice(1);
    lines.push(
      `- ${device.name} (${device.ownership.toLowerCase()}, ${owner ?? 'no primary user'}): ${label}${status.reason ? `, ${status.reason}` : ''}`,
    );
  }
  lines.push(
    '',
    finding.documented
      ? "A simulation based on Microsoft's documented rules, with made-up names."
      : 'A simulation with made-up names. Part of this result is not documented by Microsoft: test it in a tenant.',
    url,
  );
  return lines.join('\n');
}
