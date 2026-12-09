// How a device is drawn: its shape, and what its screen shows. No markup here, so it is testable.

import type { DeviceResult } from '../engine/evaluate';
import type { Scenario } from '../engine/model';
import { formOf, type Form } from '../state/kinds';
import { isSurprise } from './words';

// The shape of a device is decided in state/kinds.ts, where devices are made and changed.
export { formOf, type Form };

/**
 * What the screen shows.
 * lit = it has the app or policy. surprise = it has it although an exclusion says otherwise.
 * off = it does not. removed = the app is uninstalled from it. unknown = it cannot be worked out.
 */
export type Screen = 'lit' | 'surprise' | 'off' | 'removed' | 'unknown';

/** How wide each shape's place on the shelf is, in drawing units. styles.css uses the same numbers. */
export const PLACE: Record<Form, number> = { phone: 96, tablet: 116, laptop: 164 };

/** The room all devices need side by side, in drawing units. A user with no device keeps one empty place. */
export function shelfUnits(scenario: Pick<Scenario, 'users' | 'devices'>): number {
  const devices = scenario.devices.reduce((sum, device) => sum + PLACE[formOf(device)], 0);
  const empty = scenario.users.filter((user) => !scenario.devices.some((device) => device.userId === user.id)).length;
  return Math.max(PLACE.phone, devices + empty * PLACE.phone);
}

export function screenOf(result: DeviceResult): Screen {
  if (result.outcome === 'applies') {
    if (isSurprise(result)) return 'surprise';
    return result.intent === 'uninstall' ? 'removed' : 'lit';
  }
  return result.outcome === 'error' ? 'unknown' : 'off';
}

/** Up to two letters for an app's icon: "Contoso Expenses" gives "CE", "Teams" gives "TE". */
export function initialsOf(name: string): string {
  const words = name
    .trim()
    .split(/\s+/)
    .map((word) => Array.from(word.replace(/[^\p{L}\p{N}]/gu, '')))
    .filter((letters) => letters.length > 0);
  if (words.length === 0) return '';
  const letters = words.length === 1 ? words[0].slice(0, 2) : [words[0][0], words[1][0]];
  return letters.join('').toUpperCase();
}
