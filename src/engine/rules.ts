// Rule catalogue. Every step the engine takes points at one of these rules, so the UI can
// show where the behaviour comes from and how sure we are about it.
//
//   documented       Microsoft Learn states it (source linked).
//   tenant-verified  Not in the docs, but confirmed in a real tenant (add verifiedOn).
//   unverified       Not in the docs. The playground's best reading; needs a tenant test.
//
// To promote a rule after testing it: change confidence to 'tenant-verified' and set verifiedOn.

export type Confidence = 'documented' | 'tenant-verified' | 'unverified';

export interface RuleSource {
  label: string;
  url: string;
}

export interface Rule {
  title: string;
  /** Paraphrase of the behaviour, in plain words. */
  statement: string;
  confidence: Confidence;
  source?: RuleSource;
  /** Unverified rules: the experiment that would settle it. */
  howToVerify?: string;
  /** Tenant-verified rules: ISO date of the test. */
  verifiedOn?: string;
}

const LEARN = 'https://learn.microsoft.com/en-us/intune';

export const SOURCES = {
  filtersTroubleshoot: {
    label: 'Troubleshoot assignment filters',
    url: `${LEARN}/fundamentals/filters/troubleshoot`,
  },
  filtersOverview: {
    label: 'Assignment filters overview',
    url: `${LEARN}/fundamentals/filters/overview`,
  },
  filterProperties: {
    label: 'Filter properties and operators',
    url: `${LEARN}/fundamentals/filters/ref-device-properties`,
  },
  profileAssign: {
    label: 'Assign device profiles',
    url: `${LEARN}/device-configuration/assign-device-profile`,
  },
  appScope: {
    label: 'Include and exclude app assignments',
    url: `${LEARN}/app-management/deployment/configure-assignment-scope`,
  },
  appAssign: {
    label: 'Assign apps to groups',
    url: `${LEARN}/app-management/deployment/assign-groups`,
  },
  profileCreate: {
    label: 'Create device profiles',
    url: `${LEARN}/device-configuration/create-device-profile`,
  },
} satisfies Record<string, RuleSource>;

export const RULES = {
  // ── Platform ─────────────────────────────────────────────────────────────
  'platform.mismatch': {
    title: 'One platform per app or policy',
    // The docs state the platform choice. That other platforms are "not applicable" is
    // treated as given there rather than spelled out in one sentence.
    statement:
      'You choose one platform when you create a profile, app or filter. A device on another platform is not applicable, whatever the assignment says.',
    confidence: 'documented',
    source: SOURCES.profileCreate,
  },

  // ── Targeting ────────────────────────────────────────────────────────────
  'target.device-group': {
    title: 'Device group targeting',
    statement: 'An assignment to a device group goes with the device, whoever uses it.',
    confidence: 'documented',
    source: SOURCES.profileAssign,
  },
  'target.user-group': {
    title: 'User group targeting',
    statement:
      'An assignment to a user group goes with the user, onto their devices. The playground links a device to a user through its primary user.',
    confidence: 'documented',
    source: SOURCES.profileAssign,
  },
  'target.all-devices': {
    title: 'All devices',
    statement: 'The built-in All devices group reaches every enrolled device.',
    confidence: 'documented',
    source: SOURCES.profileAssign,
  },
  'target.all-users': {
    title: 'All users',
    statement: 'The built-in All users group reaches the devices of every user.',
    confidence: 'documented',
    source: SOURCES.profileAssign,
  },
  'target.userless': {
    title: 'Userless device and user groups',
    statement:
      'A device with no user is not reached by user-group assignments, including All users. Microsoft recommends device groups for userless devices but does not state this outcome.',
    confidence: 'unverified',
    source: SOURCES.profileAssign,
    howToVerify:
      'Enroll a userless device (kiosk or self-deploying Autopilot). Assign a profile to All users only. Check whether the device receives it.',
  },
  'target.none': {
    title: 'Not targeted',
    statement: 'No included group contains this device or its user, so nothing is delivered.',
    confidence: 'documented',
    source: SOURCES.profileAssign,
  },

  // ── Group exclusions ─────────────────────────────────────────────────────
  'exclude.same-type': {
    title: 'Exclusion wins (same group type)',
    statement:
      'When the included and the excluded group are both user groups, or both device groups, exclusion takes precedence over inclusion.',
    confidence: 'documented',
    source: SOURCES.appScope,
  },
  'exclude.mixed-app-user-device': {
    title: 'Mixed exclusion ignored (app, user group included, device group excluded)',
    statement:
      'Intune does not evaluate user-to-device group relationships. For an app assigned to a user group with a device group excluded, the exclusion does not apply.',
    confidence: 'documented',
    source: SOURCES.appScope,
  },
  'exclude.mixed-profile-device-user': {
    title: 'Mixed exclusion ignored (profile, device group included, user group excluded)',
    statement:
      'Intune does not evaluate user-to-device group relationships. For a profile assigned to a device group with a user group excluded, the devices of the excluded users are not excluded.',
    confidence: 'documented',
    source: SOURCES.profileAssign,
  },
  'exclude.mixed-app-device-user': {
    title: 'Mixed exclusion ignored (app, device group included, user group excluded)',
    statement:
      'Microsoft only documents the opposite mix for apps. The playground assumes this exclusion is ignored too, for the same reason.',
    confidence: 'unverified',
    source: SOURCES.appScope,
    howToVerify:
      'Assign an app as Required to a device group. Exclude a user group containing the primary user of one of those devices. Check whether that device still installs the app.',
  },
  'exclude.mixed-profile-user-device': {
    title: 'Mixed exclusion ignored (profile, user group included, device group excluded)',
    statement:
      'Microsoft lists this combination as not supported and does not state what happens. The playground assumes the exclusion is ignored, as in the documented mixed cases.',
    confidence: 'unverified',
    source: SOURCES.profileAssign,
    howToVerify:
      'Assign a configuration profile to a user group. Exclude a device group containing one device of a member. Check whether that device still receives the profile, right after assignment and again after a day.',
  },
  'exclude.intent-scope': {
    title: 'App exclusions are scoped to their intent',
    statement:
      'An excluded group listed under one intent (for example Required) only cancels inclusions with that same intent. The docs do not say this explicitly.',
    confidence: 'unverified',
    source: SOURCES.appScope,
    howToVerify:
      'Assign an app as Required to group A and Available to group B. Exclude group C under Required only. Check a user who is in A, B and C: do they still see the app as Available?',
  },

  // ── App intents ──────────────────────────────────────────────────────────
  'intent.table': {
    title: 'App intent conflict table',
    statement:
      'When different intents reach the same user or device through different groups, Microsoft resolves the conflict with a fixed table.',
    confidence: 'documented',
    source: SOURCES.appAssign,
  },
  'intent.derived': {
    title: 'Intent conflict not in the table',
    statement:
      'This combination of intents is not a row in Microsoft’s table. The playground applies the pairwise rows one after another.',
    confidence: 'unverified',
    source: SOURCES.appAssign,
    howToVerify:
      'Recreate this exact combination of intents and group types in a tenant and check the resolved intent in the app install status and in Company Portal.',
  },
  'intent.before-filters': {
    title: 'Intent first, filters second',
    statement:
      'App intent is resolved before assignment filters. Only the assignments with the winning intent go on to filter evaluation.',
    confidence: 'documented',
    source: SOURCES.filtersTroubleshoot,
  },
  'intent.merged-filters': {
    title: 'Filters with a merged intent',
    statement:
      'With a merged intent (Required and Available) the device evaluates the filters of both assignments. Microsoft gives no worked example; the playground pools them under the normal filter precedence.',
    confidence: 'unverified',
    source: SOURCES.filtersTroubleshoot,
    howToVerify:
      'Assign an app as Required with an include filter that does not match the device, and as Available with no filter, to two groups the user is in. Check whether the app installs or only shows in Company Portal.',
  },

  // ── Filters ──────────────────────────────────────────────────────────────
  'filter.none': {
    title: 'No filter',
    statement: 'Without a filter, every targeted device receives the app or policy.',
    confidence: 'documented',
    source: SOURCES.filtersOverview,
  },
  'filter.exclude-match': {
    title: 'Exclude mode wins',
    statement:
      'Exclude mode wins over no filter and over include mode. A device that matches an exclude-mode filter does not receive the app or policy.',
    confidence: 'documented',
    source: SOURCES.filtersTroubleshoot,
  },
  'filter.exclude-no-match': {
    title: 'Exclude mode, no match',
    statement: 'A device that does not match an exclude-mode filter receives the app or policy.',
    confidence: 'documented',
    source: SOURCES.filtersTroubleshoot,
  },
  'filter.no-filter-wins': {
    title: 'No filter wins over include mode',
    statement:
      'When one assignment has no filter and another has an include-mode filter, the assignment without a filter wins.',
    confidence: 'documented',
    source: SOURCES.filtersTroubleshoot,
  },
  'filter.include-match': {
    title: 'Include mode, match',
    statement:
      'A device that matches an include-mode filter receives the app or policy. With several include-mode filters, matching one is enough (OR logic).',
    confidence: 'documented',
    source: SOURCES.filtersTroubleshoot,
  },
  'filter.include-no-match': {
    title: 'Include mode, no match',
    statement: 'A device that matches none of the include-mode filters does not receive the app or policy.',
    confidence: 'documented',
    source: SOURCES.filtersTroubleshoot,
  },
  'filter.and-or': {
    title: '"and" / "or" without parentheses',
    statement:
      'The docs do not state the precedence of "and" over "or". The playground evaluates "and" first, as Microsoft Entra dynamic group rules do.',
    confidence: 'unverified',
    source: SOURCES.filterProperties,
    howToVerify:
      'Create a filter like (A) or (B) and (C) without extra parentheses, where a test device matches A only. Use Preview devices to see whether it matches.',
  },
  'filter.version': {
    title: 'OS version comparison',
    statement:
      'The docs do not define how versions are ordered. The playground compares them number by number, so 10.0.9200 is lower than 10.0.22631.',
    confidence: 'unverified',
    source: SOURCES.filterProperties,
    howToVerify:
      'Create a filter with device.operatingSystemVersion -gt 10.0.9999 and check with Preview devices that a 10.0.22631 device matches.',
  },
} satisfies Record<string, Rule>;

export type RuleId = keyof typeof RULES;

export function getRule(id: RuleId): Rule {
  return RULES[id];
}

export function allRules(): Array<Rule & { id: RuleId }> {
  return (Object.keys(RULES) as RuleId[]).map((id) => ({ id, ...getRule(id) }));
}

/** Lowest confidence among a set of rules: unverified beats tenant-verified beats documented. */
export function combineConfidence(ids: Array<RuleId | null>): Confidence {
  let result: Confidence = 'documented';
  for (const id of ids) {
    if (!id) continue;
    const c = getRule(id).confidence;
    if (c === 'unverified') return 'unverified';
    if (c === 'tenant-verified') result = 'tenant-verified';
  }
  return result;
}
