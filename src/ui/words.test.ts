import { describe, expect, it } from 'vitest';
import { evaluateScenario } from '../engine/evaluate';
import { makeAssignment } from '../engine/model';
import { cloneScenario, PRESETS } from '../presets';
import { createGroup } from '../state/create';
import { duplicateDevice, setRole } from '../state/mutations';
import { assignedGroups, madeGroups } from './groups';
import {
  assignmentSentence,
  describeFilter,
  exclusionFlag,
  findingOf,
  groupCaption,
  roleNote,
  statusOf,
  summaryText,
} from './words';

const preset = (id: string) => PRESETS.find((p) => p.id === id)!;
const run = (id: string) => {
  const scenario = cloneScenario(preset(id).scenario);
  return { scenario, result: evaluateScenario(scenario) };
};

describe('device status', () => {
  it('calls out a device that gets it despite an exclusion', () => {
    const { scenario, result } = run('mixed-exclusion');
    expect(result.devices.map((r) => statusOf(r, scenario))).toEqual([
      { label: 'Gets it', tone: 'gets', reason: null },
      { label: 'Gets it anyway', tone: 'surprise', reason: 'exclusion has no effect' },
      { label: 'Gets it', tone: 'gets', reason: null },
    ]);
  });

  it('names the group or filter that leaves a device out', () => {
    const excluded = run('same-type-exclusion');
    expect(statusOf(excluded.result.devices[2], excluded.scenario)).toEqual({
      label: "Doesn't get it",
      tone: 'none',
      reason: 'user excluded by Senior Management',
    });
    const filtered = run('filter-fix');
    expect(statusOf(filtered.result.devices[1], filtered.scenario).reason).toBe('does not match Corporate devices');
    const dropped = run('filter-precedence');
    expect(statusOf(dropped.result.devices[0], dropped.scenario).reason).toBe('left out by Kiosk category');
  });

  it('names the intent only when included groups carry different ones', () => {
    const one = run('mixed-exclusion');
    expect(statusOf(one.result.devices[0], one.scenario).label).toBe('Gets it');
    const two = run('available-vs-uninstall');
    expect(statusOf(two.result.devices[0], two.scenario).label).toBe('Gets it as Available');
  });

  it('covers userless devices, platform mismatch and a broken filter', () => {
    const { scenario, result } = run('userless-all-users');
    expect(statusOf(result.devices[1], scenario)).toMatchObject({ label: "Doesn't get it", reason: 'no primary user' });
    scenario.payload.platform = 'macOS';
    expect(statusOf(evaluateScenario(scenario).devices[0], scenario)).toMatchObject({
      label: 'Not applicable',
      reason: 'wrong platform',
    });
    const broken = run('filter-fix');
    broken.scenario.filters[0].rule = '(device.model -like "x")';
    expect(statusOf(evaluateScenario(broken.scenario).devices[0], broken.scenario)).toMatchObject({
      label: 'Cannot tell',
      reason: 'the filter has a mistake',
    });
  });
});

describe('the finding', () => {
  it('leads with the surprise by name, says why, and says what to do instead', () => {
    const { scenario, result } = run('mixed-exclusion');
    const finding = findingOf(scenario, result);
    expect(finding.headline).toBe("Alex's iPad gets Contoso Expenses anyway.");
    expect(finding.alert).toBe('The exclusion does nothing.');
    expect(finding.body).toBe(
      "“Personal devices” is a device group, and this app goes to a user group. Intune doesn't connect the two.",
    );
    expect(finding.advice).toBe(
      'To leave devices out, use a filter instead: a rule that picks devices by a property such as ownership.',
    );
    expect(finding.source?.url).toMatch(/configure-assignment-scope/);
    expect(finding.documented).toBe(true);
  });

  it('flips the advice when a user group is excluded from a device group', () => {
    const { scenario, result } = run('device-include-user-exclude');
    const finding = findingOf(scenario, result);
    expect(finding.headline).toBe('SAM-LAPTOP gets BitLocker settings anyway.');
    expect(finding.body).toMatch(/^“Contractors” is a user group, and this policy goes to a device group\./);
    expect(finding.advice).toMatch(/exclude a user group/);
  });

  it('otherwise counts, by name and with correct grammar', () => {
    const fix = run('filter-fix');
    expect(findingOf(fix.scenario, fix.result).headline).toBe('2 of 3 devices get Contoso Expenses.');
    const one = run('filter-precedence');
    expect(findingOf(one.scenario, one.result).headline).toBe('1 of 2 devices gets Policy A.');
    const single = run('available-vs-uninstall');
    expect(findingOf(single.scenario, single.result).headline).toBe('ALEX-LAPTOP gets Contoso CRM.');
  });

  it('says "it" when the name is missing or too long for a headline', () => {
    const { scenario } = run('filter-fix');
    scenario.payload.name = '';
    expect(findingOf(scenario, evaluateScenario(scenario)).headline).toBe('2 of 3 devices get it.');
    scenario.payload.name = 'A very long application name that would not fit';
    expect(findingOf(scenario, evaluateScenario(scenario)).headline).toBe('2 of 3 devices get it.');
  });

  it('says who is left out and why, naming devices that share a reason together', () => {
    const { scenario } = run('same-type-exclusion');
    scenario.groups[1].memberIds = ['u2', 'u3'];
    const finding = findingOf(scenario, evaluateScenario(scenario));
    expect(finding.headline).toBe('1 of 3 devices gets Contoso Expenses.');
    expect(finding.body).toBe('SAM-LAPTOP and DANA-LAPTOP are left out: the excluded group “Senior Management” contains their primary user.');
    expect(finding.source?.url).toMatch(/configure-assignment-scope/);
  });

  it('writes a sentence for each kind of reason', () => {
    const filtered = run('filter-fix');
    expect(findingOf(filtered.scenario, filtered.result).body).toBe(
      "Alex's iPad does not match the filter “Corporate devices”.",
    );
    const dropped = run('filter-precedence');
    expect(findingOf(dropped.scenario, dropped.result).body).toBe(
      'KIOSK-01 is left out by the filter “Kiosk category”.',
    );
    const userless = run('userless-all-users');
    expect(findingOf(userless.scenario, userless.result).body).toBe(
      'KIOSK-LOBBY has no primary user, so a user group cannot reach it.',
    );
  });

  it('uses the example text for an unmodified example without a surprise', () => {
    const { scenario, result } = run('include-or');
    expect(findingOf(scenario, result, 'Example text.').body).toBe('Example text.');
    const trap = run('mixed-exclusion');
    expect(findingOf(trap.scenario, trap.result, 'Example text.').body).not.toBe('Example text.');
  });

  it('says so when part of the result is not documented', () => {
    const { scenario, result } = run('userless-all-users');
    expect(findingOf(scenario, result).documented).toBe(false);
  });
});

describe('captions and flags under the assignment', () => {
  it('writes the group type out in words', () => {
    const { included, excluded } = assignedGroups(preset('mixed-exclusion').scenario);
    expect(groupCaption(included[0])).toBe('Built-in user group. Every user is in it.');
    expect(groupCaption(excluded[0])).toBe("Device group with Alex's iPad.");
  });

  it('flags an exclusion of the other group type as ignored', () => {
    const mixed = assignedGroups(preset('mixed-exclusion').scenario);
    expect(exclusionFlag(mixed.excluded[0], mixed.included)).toBe('Ignored');
    const same = assignedGroups(preset('same-type-exclusion').scenario);
    expect(exclusionFlag(same.excluded[0], same.included)).toBeNull();
  });

  it('flags it as partly ignored when only some included groups are of its type', () => {
    const scenario = cloneScenario(preset('mixed-exclusion').scenario);
    scenario.groups.push({ id: 'g2', name: 'Phones', kind: 'device', memberIds: ['d1'] });
    scenario.payload.assignments.push(makeAssignment({ id: 'a3', groupId: 'g2' }));
    const { included, excluded } = assignedGroups(scenario);
    expect(exclusionFlag(excluded[0], included)).toBe('Partly ignored');
  });
});

describe('the row of groups under the shelf', () => {
  it('lists every group somebody made, used or not, and never the built-in ones', () => {
    let scenario = cloneScenario(preset('mixed-exclusion').scenario);
    scenario = createGroup(scenario, { name: 'Pilot', kind: 'user', memberIds: ['u1', 'u2'], role: 'none' }, 'g2');
    scenario = createGroup(scenario, { name: 'Kiosks', kind: 'device', memberIds: [], role: 'none' }, 'g3');
    const groups = madeGroups(scenario);
    expect(groups.map((g) => g.name)).toEqual(['Personal devices', 'Pilot', 'Kiosks']);
    expect(groups.map((g) => roleNote(g))).toEqual(['Excluded, 1 device', 'Not used, 2 users', 'Not used, empty']);
    // The exclusion in this example does nothing, and the line can say so.
    expect(roleNote(groups[0]!, 'Ignored')).toBe('Excluded with no effect, 1 device');
    expect(roleNote(groups[1]!, 'Ignored')).toBe('Not used, 2 users');
    // With a device group included as well, it works against that one only.
    expect(roleNote(groups[0]!, 'Partly ignored')).toBe('Excluded from device groups only, 1 device');
  });

  it('follows the group when its part in the assignment changes', () => {
    let scenario = cloneScenario(preset('mixed-exclusion').scenario);
    scenario = setRole(scenario, 'g1', 'include');
    expect(roleNote(madeGroups(scenario)[0]!)).toBe('Included, 1 device');
    scenario = setRole(scenario, 'g1', 'none');
    expect(roleNote(madeGroups(scenario)[0]!)).toBe('Not used, 1 device');
  });
});

describe('a filter rule in plain words', () => {
  it('reads simple rules', () => {
    expect(describeFilter('(device.deviceOwnership -eq "Corporate")')).toBe('ownership is Corporate');
    expect(describeFilter('(device.model -startsWith "Surface")')).toBe('model starts with Surface');
    expect(describeFilter('(device.deviceCategory -ne $null)')).toBe('category is not empty');
    expect(describeFilter('(device.manufacturer -in ["Dell", "HP", "Lenovo"])')).toBe('manufacturer is Dell, HP or Lenovo');
    expect(describeFilter('(device.operatingSystemVersion -ge 10.0.22000)')).toBe('OS version is 10.0.22000 or above');
  });

  it('joins conditions and brackets nested ones', () => {
    expect(
      describeFilter('(device.deviceOwnership -eq "Corporate") and ((device.model -contains "Pro") or (device.model -contains "Air"))'),
    ).toBe('ownership is Corporate and (model contains Pro or model contains Air)');
  });

  it('gives up on a rule it cannot read', () => {
    expect(describeFilter('(device.model -like "x")')).toBeNull();
  });
});

describe('text for pasting into a chat', () => {
  it('states the assignment as one sentence', () => {
    expect(assignmentSentence(preset('mixed-exclusion').scenario)).toBe(
      'Contoso Expenses (iOS/iPadOS app) is assigned to All users (user group) as Required, except Personal devices (device group).',
    );
    expect(assignmentSentence(preset('filter-fix').scenario)).toBe(
      'Contoso Expenses (iOS/iPadOS app) is assigned to All users (user group) as Required if the device matches the filter Corporate devices.',
    );
    const empty = cloneScenario(preset('mixed-exclusion').scenario);
    empty.payload.assignments = [];
    expect(assignmentSentence(empty)).toBe('Contoso Expenses (iOS/iPadOS app) is not assigned to any group.');
  });

  it('opens with a headline that stands on its own, then the assignment, devices and link', () => {
    const { scenario, result } = run('mixed-exclusion');
    expect(summaryText(scenario, result, 'https://example.test/#x').split('\n')).toEqual([
      "Alex's iPad gets Contoso Expenses anyway.",
      "The exclusion does nothing. “Personal devices” is a device group, and this app goes to a user group. Intune doesn't connect the two.",
      'To leave devices out, use a filter instead: a rule that picks devices by a property such as ownership.',
      '',
      'Contoso Expenses (iOS/iPadOS app) is assigned to All users (user group) as Required, except Personal devices (device group).',
      '',
      "- Alex's iPhone (corporate, Alex): gets it",
      "- Alex's iPad (personal, Alex): gets it anyway, exclusion has no effect",
      "- Sam's iPhone (corporate, Sam): gets it",
      '',
      "A simulation based on Microsoft's documented rules, with made-up names.",
      'https://example.test/#x',
    ]);
  });

  it('warns in the summary when the result is not documented', () => {
    const { scenario, result } = run('userless-all-users');
    expect(summaryText(scenario, result, 'u')).toMatch(/not documented by Microsoft/);
  });
});

describe('duplicating a device', () => {
  it('copies its properties and its device groups', () => {
    const scenario = duplicateDevice(cloneScenario(preset('mixed-exclusion').scenario), 'd2', 'd9');
    expect(scenario.devices.at(-1)).toMatchObject({ id: 'd9', name: "Alex's iPad copy", ownership: 'Personal', userId: 'u1' });
    expect(scenario.groups[0].memberIds).toEqual(['d2', 'd9']);
    expect(duplicateDevice(scenario, 'missing')).toBe(scenario);
  });
});
