// Each step can carry a short title. The titled steps are the stops on a device's tracking
// line; untitled steps are side notes that only show in the full list of reasons.

import { describe, expect, it } from 'vitest';
import { evaluateScenario } from '../evaluate';
import { PRESETS } from '../../presets';

function stops(presetId: string): Record<string, string[]> {
  const preset = PRESETS.find((p) => p.id === presetId)!;
  return Object.fromEntries(
    evaluateScenario(preset.scenario).devices.map((r) => [
      r.deviceId,
      r.steps.filter((s) => s.title !== null).map((s) => (s.detail ? `${s.title} (${s.detail})` : s.title!)),
    ]),
  );
}

describe('short titles for the tracking line', () => {
  it('names the group that reaches the device and how', () => {
    expect(stops('mixed-exclusion').d1).toEqual(['Through All users (Required, via Alex)']);
  });

  it('says when an exclusion is ignored, and why', () => {
    expect(stops('mixed-exclusion').d2).toEqual([
      'Through All users (Required, via Alex)',
      'Exclusion ignored (Personal devices is a device group)',
    ]);
  });

  it('says which group excludes', () => {
    expect(stops('same-type-exclusion').d3).toEqual([
      'Through All corporate users (Required, via Dana)',
      'Excluded by Senior Management (both are user groups)',
    ]);
  });

  it('says whether a filter matches', () => {
    const s = stops('filter-fix');
    expect(s.d1.at(-1)).toBe('Filter matches (Corporate devices)');
    expect(s.d2.at(-1)).toBe('Filter does not match (Corporate devices)');
  });

  it('covers exclude-mode filters and the no-filter rule', () => {
    const s = stops('filter-precedence');
    expect(s.d1.at(-1)).toBe('Filtered out (matches Kiosk category)');
    expect(s.d2.at(-1)).toBe('Passes the filter (does not match Kiosk category)');
    expect(s.d1.slice(0, 3)).toEqual([
      'Through Group A (device group)',
      'Through Group B (device group)',
      'Through Group C (device group)',
    ]);
  });

  it('says which intent wins', () => {
    expect(stops('intent-before-filters').d1).toEqual([
      'Through Group A (Required, device group)',
      'Through Group B (Uninstall, device group)',
      'Required wins (over Uninstall)',
      'Filter matches (Corporate devices)',
    ]);
    expect(stops('available-vs-uninstall').d1).toContain('Available wins (over Uninstall)');
  });

  it('ends at "No primary user" when nothing else reaches a userless device', () => {
    expect(stops('userless-all-users').d2).toEqual(['No primary user (user groups cannot reach it)']);
  });

  it('gives every decisive step a title, so no tracking line is empty', () => {
    for (const preset of PRESETS) {
      for (const result of evaluateScenario(preset.scenario).devices) {
        expect(result.steps.some((s) => s.title !== null)).toBe(true);
      }
    }
  });
});
