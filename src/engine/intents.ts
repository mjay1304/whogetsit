// App intent conflict resolution.
// Source: "How conflicts between app intents are resolved",
// https://learn.microsoft.com/en-us/intune/app-management/deployment/assign-groups

import type { GroupKind, Intent } from './model';

export type Channel = GroupKind;

export type ResolvedIntent =
  | Intent
  | 'requiredAndAvailable'
  | 'requiredAndAvailableWithoutEnrollment'
  | 'uninstallAndAvailableWithoutEnrollment';

export const INTENT_LABEL: Record<Intent, string> = {
  required: 'Required',
  available: 'Available',
  availableWithoutEnrollment: 'Available without enrollment',
  uninstall: 'Uninstall',
};

export const RESOLVED_LABEL: Record<ResolvedIntent, string> = {
  ...INTENT_LABEL,
  requiredAndAvailable: 'Required and Available',
  requiredAndAvailableWithoutEnrollment: 'Required and Available without enrollment',
  uninstallAndAvailableWithoutEnrollment: 'Uninstall and Available without enrollment',
};

export interface IntentToken {
  channel: Channel;
  intent: Intent;
}

type TableSide = { channel: Channel; intent: Intent | 'requiredAndAvailable' };

export interface IntentTableRow {
  row: number;
  a: TableSide;
  b: TableSide;
  result: ResolvedIntent;
}

const U = (intent: TableSide['intent']): TableSide => ({ channel: 'user', intent });
const D = (intent: TableSide['intent']): TableSide => ({ channel: 'device', intent });
const AWE = 'availableWithoutEnrollment' as const;
const RA = 'requiredAndAvailable' as const;

/** Microsoft's table, row for row. */
export const INTENT_TABLE: IntentTableRow[] = [
  { row: 1, a: U('required'), b: U('available'), result: RA },
  { row: 2, a: U('required'), b: U('uninstall'), result: 'required' },
  { row: 3, a: U('available'), b: U('uninstall'), result: 'uninstall' },
  { row: 4, a: U('required'), b: D('required'), result: 'required' },
  { row: 5, a: U('required'), b: D('uninstall'), result: 'required' },
  { row: 6, a: U('available'), b: D('required'), result: RA },
  { row: 7, a: U('available'), b: D('uninstall'), result: 'available' },
  { row: 8, a: U('uninstall'), b: D('required'), result: 'required' },
  { row: 9, a: U('uninstall'), b: D('uninstall'), result: 'uninstall' },
  { row: 10, a: D('required'), b: D('uninstall'), result: 'required' },
  { row: 11, a: D('required'), b: D('available'), result: RA },
  { row: 12, a: D('available'), b: D('uninstall'), result: 'uninstall' },
  { row: 13, a: U(RA), b: U('available'), result: RA },
  { row: 14, a: U(RA), b: U('uninstall'), result: RA },
  { row: 15, a: U(RA), b: D('required'), result: RA },
  { row: 16, a: U(RA), b: D('uninstall'), result: RA },
  { row: 17, a: U(AWE), b: U(RA), result: RA },
  { row: 18, a: U(AWE), b: U('required'), result: 'required' },
  { row: 19, a: U(AWE), b: U('available'), result: 'available' },
  { row: 20, a: U(AWE), b: D('required'), result: 'requiredAndAvailableWithoutEnrollment' },
  { row: 21, a: U(AWE), b: D('uninstall'), result: 'uninstallAndAvailableWithoutEnrollment' },
];

const key = (channel: Channel, intent: Intent): string => `${channel}:${intent}`;

function sideKeys(side: TableSide): string[] {
  return side.intent === 'requiredAndAvailable'
    ? [key(side.channel, 'required'), key(side.channel, 'available')]
    : [key(side.channel, side.intent)];
}

/** The base intents a table row is made of ("Required and Available" counts as both). */
export function rowTokens(row: IntentTableRow): IntentToken[] {
  return [row.a, row.b].flatMap((side) =>
    side.intent === 'requiredAndAvailable'
      ? [
          { channel: side.channel, intent: 'required' as const },
          { channel: side.channel, intent: 'available' as const },
        ]
      : [{ channel: side.channel, intent: side.intent }],
  );
}

const ROW_KEYS = INTENT_TABLE.map((row) => ({
  row: row.row,
  keys: new Set([...sideKeys(row.a), ...sideKeys(row.b)]),
}));

function findRow(keys: Set<string>): number | null {
  const hit = ROW_KEYS.find((r) => r.keys.size === keys.size && [...keys].every((k) => r.keys.has(k)));
  return hit ? hit.row : null;
}

export interface IntentResolution {
  resolved: ResolvedIntent;
  /** Intents whose assignments go on to filter evaluation. */
  winners: Intent[];
  /** True when more than one distinct intent reached the device. */
  conflict: boolean;
  /** Matching row in Microsoft's table, or null when the combination is not listed. */
  row: number | null;
  /** Extra behaviour Microsoft describes for this outcome. */
  note: string | null;
}

/**
 * Resolves the intents that reach one device. With two inputs this reproduces Microsoft's
 * table; with more it applies the same pairwise rules, which the docs do not cover.
 */
export function resolveIntents(tokens: IntentToken[]): IntentResolution {
  if (tokens.length === 0) throw new Error('resolveIntents needs at least one intent');

  const keys = new Set(tokens.map((t) => key(t.channel, t.intent)));
  const has = (channel: Channel, intent: Intent): boolean => keys.has(key(channel, intent));
  const any = (intent: Intent): boolean => has('user', intent) || has('device', intent);

  const required = any('required');
  const available = any('available');
  const awe = any(AWE);
  const uninstall = any('uninstall');
  // Row 7 and row 21: an "available" offer to the user survives an uninstall aimed only at the device.
  const uninstallOnlyOnDevice = has('device', 'uninstall') && !has('user', 'uninstall');

  let resolved: ResolvedIntent;
  let winners: Intent[];
  let note: string | null = null;

  if (required) {
    if (available) {
      resolved = RA;
      winners = awe ? ['required', 'available', AWE] : ['required', 'available'];
    } else if (awe && !has('user', 'required')) {
      resolved = 'requiredAndAvailableWithoutEnrollment';
      winners = ['required', AWE];
    } else {
      resolved = 'required';
      winners = ['required'];
    }
  } else if (available) {
    if (uninstall && !(has('user', 'available') && uninstallOnlyOnDevice)) {
      resolved = 'uninstall';
      winners = ['uninstall'];
    } else {
      resolved = 'available';
      winners = awe ? ['available', AWE] : ['available'];
      if (uninstall) {
        note =
          'The app shows in Company Portal. If it was installed earlier as a required app, it is uninstalled. If the user installs it from Company Portal, the uninstall is not honored.';
      }
    }
  } else if (awe) {
    if (uninstall && uninstallOnlyOnDevice) {
      resolved = 'uninstallAndAvailableWithoutEnrollment';
      winners = ['uninstall', AWE];
      note = 'The uninstall is honored unless the user installs the app from Company Portal.';
    } else if (uninstall) {
      resolved = 'uninstall';
      winners = ['uninstall'];
    } else {
      resolved = AWE;
      winners = [AWE];
    }
  } else {
    resolved = 'uninstall';
    winners = ['uninstall'];
  }

  const distinctIntents = new Set(tokens.map((t) => t.intent)).size;
  return {
    resolved,
    winners,
    conflict: distinctIntents > 1,
    row: keys.size > 1 ? findRow(keys) : null,
    note,
  };
}
