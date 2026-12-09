import { describe, expect, it } from 'vitest';
import { evaluateScenario } from '../engine/evaluate';
import { parseFilter } from '../engine/filterParser';
import { decodeScenario, encodeScenario, sanitizeScenario } from '../state/share';
import { blankScenario, cloneScenario, DEFAULT_PRESET_ID, findPreset, PRESETS } from './index';

describe('example scenarios', () => {
  it('have unique ids and a default', () => {
    expect(new Set(PRESETS.map((p) => p.id)).size).toBe(PRESETS.length);
    expect(findPreset(DEFAULT_PRESET_ID)).toBeDefined();
  });

  for (const preset of PRESETS) {
    describe(preset.id, () => {
      const results = evaluateScenario(preset.scenario).devices;

      it('states an expectation for every device', () => {
        expect(Object.keys(preset.expected).sort()).toEqual(preset.scenario.devices.map((d) => d.id).sort());
      });

      for (const result of results) {
        const expected = preset.expected[result.deviceId];
        it(`${result.deviceId}: ${expected?.outcome}`, () => {
          expect(result.outcome).toBe(expected.outcome);
          expect(result.intent).toBe(expected.intent ?? null);
          if (expected.confidence) expect(result.confidence).toBe(expected.confidence);
        });
      }

      it('has only valid filter rules', () => {
        for (const filter of preset.scenario.filters) expect(parseFilter(filter.rule).ok).toBe(true);
      });

      it('survives a share-link round trip unchanged', () => {
        expect(decodeScenario(encodeScenario(preset.scenario))).toEqual({ ...preset.scenario, title: '' });
      });
    });
  }

  it('cloneScenario returns an independent copy', () => {
    const copy = cloneScenario(PRESETS[0].scenario);
    copy.devices[0].name = 'changed';
    expect(PRESETS[0].scenario.devices[0].name).not.toBe('changed');
  });

  it('blank scenario is valid and evaluates', () => {
    const blank = blankScenario();
    expect(sanitizeScenario(blank)).toEqual(blank);
    expect(evaluateScenario(blank).devices[0].outcome).toBe('applies');
  });
});
