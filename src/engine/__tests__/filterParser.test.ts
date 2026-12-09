import { describe, expect, it } from 'vitest';
import { compareVersions, evaluateFilter, parseFilter, propertiesNotOn } from '../filterParser';
import { makeDevice, type Device } from '../model';

const surface = makeDevice({
  id: 'd1',
  name: 'CONTOSO-001',
  ownership: 'Corporate',
  manufacturer: 'Microsoft Corporation',
  model: 'Surface Book 3',
  category: 'Engineering',
  enrollmentProfileName: 'Autopilot-Standard',
  osVersion: '10.0.22631.4460',
  sku: 'Enterprise',
});

const personalPhone = makeDevice({
  id: 'd2',
  name: "Scott's Device",
  platform: 'iOS/iPadOS',
  ownership: 'Personal',
  manufacturer: 'Apple',
  model: 'iPhone 15',
  category: null,
  enrollmentProfileName: null,
  osVersion: '17.6.1',
  sku: null,
  trustType: null,
  cpuArchitecture: null,
});

function matches(rule: string, device: Device): boolean {
  const parsed = parseFilter(rule);
  if (!parsed.ok) throw new Error(`"${rule}" did not parse: ${parsed.error}`);
  return evaluateFilter(parsed.ast, device);
}

function errorOf(rule: string): string {
  const parsed = parseFilter(rule);
  if (parsed.ok) throw new Error(`"${rule}" parsed, expected an error`);
  return parsed.error;
}

describe('filter rule syntax', () => {
  it('evaluates the basic documented format', () => {
    expect(matches('(device.deviceOwnership -eq "Corporate")', surface)).toBe(true);
    expect(matches('(device.deviceOwnership -eq "Corporate")', personalPhone)).toBe(false);
    expect(matches('(device.model -eq "Surface Book 3")', surface)).toBe(true);
  });

  it('is case insensitive for properties, operators and values', () => {
    expect(matches('(DEVICE.DeviceOwnership -EQ "corporate")', surface)).toBe(true);
    expect(matches('(device.model -startswith "surface")', surface)).toBe(true);
    expect(matches('(device.model -StartsWith "SURFACE")', surface)).toBe(true);
  });

  it('accepts operators with or without the leading dash', () => {
    expect(matches('(device.manufacturer eq "Apple") or (device.manufacturer -eq "Dell")', personalPhone)).toBe(true);
    expect(matches('device.manufacturer -eq "Apple" -and device.model -contains "iPhone"', personalPhone)).toBe(true);
  });

  it('supports -ne, -contains, -notContains and -startsWith', () => {
    expect(matches('(device.manufacturer -ne "Apple")', surface)).toBe(true);
    expect(matches('(device.deviceName -contains "CONTOSO")', surface)).toBe(true);
    expect(matches('(device.deviceName -notContains "CONTOSO")', surface)).toBe(false);
    expect(matches('(device.enrollmentProfileName -startsWith "Autopilot")', surface)).toBe(true);
  });

  it('supports -in and -notIn with lists, with or without spaces', () => {
    expect(matches('(device.manufacturer -in ["Samsung","Lenovo","Microsoft Corporation"])', surface)).toBe(true);
    expect(matches('(device.manufacturer -in ["Samsung", "Lenovo"])', surface)).toBe(false);
    expect(matches('(device.manufacturer -notIn ["Samsung", "Lenovo"])', surface)).toBe(true);
    expect(matches(`(device.deviceName -in ["Scott's device", "Sara's device"])`, personalPhone)).toBe(true);
  });

  it('handles $null and Null with -eq and -ne', () => {
    expect(matches('(device.enrollmentProfileName -ne $null)', surface)).toBe(true);
    expect(matches('(device.enrollmentProfileName -ne $null)', personalPhone)).toBe(false);
    expect(matches('(device.deviceCategory -eq Null)', personalPhone)).toBe(true);
  });

  it('treats a missing property value as "not equal" and "does not contain"', () => {
    // Microsoft's enrollment race example: a null category still passes a -ne rule.
    expect(matches('(device.deviceCategory -ne "Kiosk")', personalPhone)).toBe(true);
    expect(matches('(device.deviceCategory -eq "Kiosk")', personalPhone)).toBe(false);
    expect(matches('(device.deviceCategory -notContains "Kiosk")', personalPhone)).toBe(true);
    expect(matches('(device.deviceCategory -startsWith "K")', personalPhone)).toBe(false);
    expect(matches('(device.deviceCategory -in ["Kiosk"])', personalPhone)).toBe(false);
  });

  it('compares OS versions with unquoted values', () => {
    expect(matches('(device.operatingSystemVersion -gt 10.0.22000.1000)', surface)).toBe(true);
    expect(matches('(device.operatingSystemVersion -lt 10.0.22000.1000)', surface)).toBe(false);
    expect(matches('(device.operatingSystemVersion -ge 10.0.22631.4460)', surface)).toBe(true);
    expect(matches('(device.operatingSystemVersion -le 10.0.22631)', surface)).toBe(false);
    expect(matches('(device.operatingSystemVersion -eq 17.6.1)', personalPhone)).toBe(true);
  });

  it('orders versions numerically, not as text', () => {
    expect(compareVersions('10.0.9200', '10.0.22631')).toBe(-1);
    expect(compareVersions('10.0.22631', '10.0.22631.0')).toBe(0);
    expect(compareVersions('17.10', '17.9')).toBe(1);
  });

  it('supports nested parentheses', () => {
    const rule =
      '((device.manufacturer -eq "Apple") or (device.manufacturer -eq "Microsoft Corporation")) and (device.deviceOwnership -eq "Corporate")';
    expect(matches(rule, surface)).toBe(true);
    expect(matches(rule, personalPhone)).toBe(false);
  });

  it('flags "and" mixed with "or" without parentheses, and evaluates "and" first', () => {
    const rule =
      '(device.manufacturer -eq "Apple") or (device.manufacturer -eq "Dell") and (device.deviceOwnership -eq "Corporate")';
    const parsed = parseFilter(rule);
    expect(parsed.ok && parsed.notes.mixedAndOr).toBe(true);
    expect(matches(rule, personalPhone)).toBe(true);

    const grouped = parseFilter(
      '((device.manufacturer -eq "Apple") or (device.manufacturer -eq "Dell")) and (device.deviceOwnership -eq "Corporate")',
    );
    expect(grouped.ok && grouped.notes.mixedAndOr).toBe(false);
  });

  it('flags version comparisons', () => {
    const ordered = parseFilter('(device.operatingSystemVersion -ge 10.0.26100)');
    expect(ordered.ok && ordered.notes.versionCompare).toBe(true);
    const equal = parseFilter('(device.operatingSystemVersion -eq 10.0.26100)');
    expect(equal.ok && equal.notes.versionCompare).toBe(false);
  });
});

describe('platform-specific properties', () => {
  const used = (rule: string, platform: 'Windows' | 'iOS/iPadOS' | 'macOS' | 'Android'): string[] => {
    const parsed = parseFilter(rule);
    if (!parsed.ok) throw new Error(parsed.error);
    return propertiesNotOn(parsed.ast, platform).map((p) => p.name);
  };

  it('lists properties Intune does not offer on a platform', () => {
    const rule =
      '(device.deviceTrustType -eq "Azure AD joined") and ((device.operatingSystemSKU -eq "Enterprise") or (device.model -eq "x"))';
    expect(used(rule, 'Windows')).toEqual([]);
    expect(used(rule, 'iOS/iPadOS')).toEqual(['deviceTrustType', 'operatingSystemSKU']);
  });

  it('knows cpuArchitecture is Windows and macOS, and enrollmentProfileName is not macOS', () => {
    expect(used('(device.cpuArchitecture -eq "arm64")', 'macOS')).toEqual([]);
    expect(used('(device.cpuArchitecture -eq "arm64")', 'Android')).toEqual(['cpuArchitecture']);
    expect(used('(device.enrollmentProfileName -ne $null)', 'macOS')).toEqual(['enrollmentProfileName']);
    expect(used('(device.enrollmentProfileName -ne $null)', 'Android')).toEqual([]);
  });
});

describe('filter rule errors', () => {
  it('rejects an empty rule', () => {
    expect(errorOf('   ')).toMatch(/empty/);
  });

  it('rejects unknown properties and names ones Intune has but the playground lacks', () => {
    expect(errorOf('(device.colour -eq "red")')).toMatch(/Unknown property/);
    expect(errorOf('(device.isRooted -eq "True")')).toMatch(/not supported in the playground/);
    expect(errorOf('(app.deviceModel -eq "x")')).toMatch(/Managed app filters/);
  });

  it('rejects operators the property does not support', () => {
    expect(errorOf('(device.deviceOwnership -contains "Corp")')).toMatch(/does not support -contains/);
    expect(errorOf('(device.operatingSystemVersion -startsWith "10")')).toMatch(/does not support -startsWith/);
    expect(errorOf('(device.model -gt "Surface")')).toMatch(/does not support -gt/);
    expect(errorOf('(device.cpuArchitecture -contains "arm")')).toMatch(/does not support -contains/);
  });

  it('rejects unknown operators', () => {
    expect(errorOf('(device.model -like "Surface*")')).toMatch(/Unknown operator/);
  });

  it('rejects mismatched value shapes', () => {
    expect(errorOf('(device.model -in "Surface")')).toMatch(/needs a list/);
    expect(errorOf('(device.model -eq ["Surface"])')).toMatch(/single value/);
    expect(errorOf('(device.model -contains $null)')).toMatch(/\$null only works/);
    expect(errorOf('(device.operatingSystemVersion -gt "Windows 11")')).toMatch(/not a version number/);
  });

  it('reports unbalanced parentheses and quotes', () => {
    expect(errorOf('(device.model -eq "Surface"')).toMatch(/closing parenthesis/);
    expect(errorOf('(device.model -eq "Surface)')).toMatch(/closing quote/);
    expect(errorOf('(device.model -eq “Surface”)')).toMatch(/Curly quotes/);
  });

  it('reports conditions that are not joined', () => {
    expect(errorOf('(device.model -eq "A") (device.model -eq "B")')).toMatch(/Join conditions/);
  });

  it('enforces the documented 3,072 character limit', () => {
    const long = `(device.model -in [${Array.from({ length: 400 }, (_, i) => `"Model ${i}"`).join(',')}])`;
    expect(long.length).toBeGreaterThan(3072);
    expect(errorOf(long)).toMatch(/limits a filter to 3072/);
  });
});
