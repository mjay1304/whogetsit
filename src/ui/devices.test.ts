import { describe, expect, it } from 'vitest';
import { evaluateScenario } from '../engine/evaluate';
import { makeDevice } from '../engine/model';
import { PRESETS, findPreset } from '../presets';
import { PLACE, formOf, initialsOf, screenOf, shelfUnits } from './devices';

describe('formOf', () => {
  it('draws Windows and macOS devices as laptops', () => {
    expect(formOf(makeDevice({ id: 'd1', name: 'PC-01' }))).toBe('laptop');
    expect(formOf(makeDevice({ id: 'd1', name: 'Mac', platform: 'macOS', model: 'MacBook Air' }))).toBe('laptop');
  });

  it('draws a phone platform as a phone unless the model says tablet', () => {
    const phone = makeDevice({ id: 'd1', name: "Alex's iPhone", platform: 'iOS/iPadOS', model: 'iPhone 15' });
    expect(formOf(phone)).toBe('phone');
    expect(formOf({ ...phone, model: 'iPad Air' })).toBe('tablet');
    // The name only counts when there is no model.
    expect(formOf({ ...phone, name: "Alex's iPad" })).toBe('phone');
    expect(formOf({ ...phone, name: "Alex's iPad", model: '' })).toBe('tablet');
    expect(formOf({ ...phone, platform: 'Android', name: 'Shared', model: 'Galaxy Tab S9' })).toBe('tablet');
    expect(formOf({ ...phone, platform: 'Android', name: 'Stable phone', model: 'Pixel 9' })).toBe('phone');
  });

  it('adds up the room the devices need, with one empty place for a user who has none', () => {
    const scenario = findPreset('mixed-exclusion')!.scenario;
    expect(shelfUnits(scenario)).toBe(PLACE.phone + PLACE.tablet + PLACE.phone);
    expect(shelfUnits({ users: [{ id: 'u1', name: 'Dana' }], devices: [] })).toBe(PLACE.phone);
    expect(shelfUnits({ users: [], devices: [] })).toBe(PLACE.phone);
  });
});

describe('screenOf', () => {
  const screens = (id: string) => {
    const scenario = findPreset(id)!.scenario;
    return Object.fromEntries(evaluateScenario(scenario).devices.map((r) => [r.deviceId, screenOf(r)]));
  };

  it('lights the excluded device in the surprise colour when the exclusion is ignored', () => {
    expect(screens('mixed-exclusion')).toEqual({ d1: 'lit', d2: 'surprise', d3: 'lit' });
  });

  it('leaves the screen dark when a filter keeps the device out', () => {
    expect(screens('filter-fix')).toEqual({ d1: 'lit', d2: 'off', d3: 'lit' });
  });

  it('never lights a screen for a device that does not get it', () => {
    for (const preset of PRESETS) {
      for (const result of evaluateScenario(preset.scenario).devices) {
        const screen = screenOf(result);
        if (result.outcome !== 'applies') expect(['off', 'unknown']).toContain(screen);
        else if (result.intent === 'uninstall') expect(['removed', 'surprise']).toContain(screen);
        else expect(['lit', 'surprise']).toContain(screen);
      }
    }
  });
});

describe('initialsOf', () => {
  it('takes the first letters of the first two words', () => {
    expect(initialsOf('Contoso Expenses')).toBe('CE');
    expect(initialsOf('  company   portal app ')).toBe('CP');
  });

  it('takes two letters of a single word', () => {
    expect(initialsOf('Teams')).toBe('TE');
    expect(initialsOf('X')).toBe('X');
  });

  it('skips punctuation and copes with nothing', () => {
    expect(initialsOf('(Beta) Wi-Fi')).toBe('BW');
    expect(initialsOf('')).toBe('');
    expect(initialsOf(' - ')).toBe('');
  });
});
