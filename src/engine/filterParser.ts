// Parser and evaluator for Intune assignment filter rules, e.g.
//   (device.deviceOwnership -eq "Corporate") and (device.model -startsWith "Surface")
// Properties and operators follow Microsoft's filter properties reference.

import type { Device, Platform } from './model';

export type Op =
  | 'eq'
  | 'ne'
  | 'startsWith'
  | 'contains'
  | 'notContains'
  | 'in'
  | 'notIn'
  | 'gt'
  | 'ge'
  | 'lt'
  | 'le';

export type FilterValue =
  | { kind: 'string'; value: string }
  | { kind: 'null' }
  | { kind: 'list'; values: string[] };

export type FilterNode =
  | { type: 'and' | 'or'; children: FilterNode[] }
  | { type: 'cmp'; property: string; op: Op; value: FilterValue };

export interface FilterNotes {
  /** "and" and "or" used at the same level without parentheses. */
  mixedAndOr: boolean;
  /** -gt / -ge / -lt / -le on an OS version. */
  versionCompare: boolean;
}

export type ParseResult =
  | { ok: true; ast: FilterNode; notes: FilterNotes }
  | { ok: false; error: string; position: number };

/** Documented limit: each filter rule is limited to 3,072 characters. */
export const MAX_RULE_LENGTH = 3072;

const STRING_OPS: Op[] = ['eq', 'ne', 'in', 'notIn', 'startsWith', 'contains', 'notContains'];
const SET_OPS: Op[] = ['eq', 'ne', 'in', 'notIn'];
const EQ_OPS: Op[] = ['eq', 'ne'];
const VERSION_OPS: Op[] = ['eq', 'ne', 'gt', 'ge', 'lt', 'le'];

export interface PropertyDef {
  name: string;
  ops: Op[];
  hint: string;
  /** Platforms Intune offers the property for. Omitted = every platform. */
  platforms?: Platform[];
  get: (d: Device) => string | null;
}

const text = (v: string | null): string | null => (v === null || v.trim() === '' ? null : v);

export const FILTER_PROPERTIES: PropertyDef[] = [
  { name: 'deviceName', ops: STRING_OPS, hint: 'Device name', get: (d) => text(d.name) },
  { name: 'deviceOwnership', ops: EQ_OPS, hint: 'Corporate, Personal or Unknown', get: (d) => d.ownership },
  { name: 'manufacturer', ops: STRING_OPS, hint: 'e.g. Microsoft Corporation', get: (d) => text(d.manufacturer) },
  { name: 'model', ops: STRING_OPS, hint: 'e.g. Surface Laptop 6', get: (d) => text(d.model) },
  { name: 'deviceCategory', ops: STRING_OPS, hint: 'Device category', get: (d) => text(d.category) },
  {
    name: 'enrollmentProfileName',
    ops: STRING_OPS,
    hint: 'Enrollment profile name (not macOS)',
    platforms: ['Windows', 'iOS/iPadOS', 'Android'],
    get: (d) => text(d.enrollmentProfileName),
  },
  {
    name: 'operatingSystemVersion',
    ops: VERSION_OPS,
    hint: 'e.g. 10.0.26100.2314 (unquoted)',
    get: (d) => text(d.osVersion),
  },
  {
    name: 'operatingSystemSKU',
    ops: STRING_OPS,
    hint: 'Windows only, e.g. Enterprise',
    platforms: ['Windows'],
    get: (d) => text(d.sku),
  },
  {
    name: 'deviceTrustType',
    ops: SET_OPS,
    hint: 'Windows only, e.g. Azure AD joined',
    platforms: ['Windows'],
    get: (d) => text(d.trustType),
  },
  {
    name: 'cpuArchitecture',
    ops: SET_OPS,
    hint: 'Windows and macOS: amd64, x86, arm64, x64',
    platforms: ['Windows', 'macOS'],
    get: (d) => text(d.cpuArchitecture),
  },
  { name: 'osVersion', ops: STRING_OPS, hint: 'Deprecated, use operatingSystemVersion', get: (d) => text(d.osVersion) },
];

/** Properties a parsed rule uses that Intune does not offer on the given platform. */
export function propertiesNotOn(node: FilterNode, platform: Platform): PropertyDef[] {
  const found = new Map<string, PropertyDef>();
  const walk = (n: FilterNode): void => {
    if (n.type !== 'cmp') {
      n.children.forEach(walk);
      return;
    }
    const def = PROPERTY_BY_NAME.get(n.property.toLowerCase());
    if (def?.platforms && !def.platforms.includes(platform)) found.set(def.name, def);
  };
  walk(node);
  return [...found.values()];
}

const PROPERTY_BY_NAME = new Map(FILTER_PROPERTIES.map((p) => [p.name.toLowerCase(), p]));
const NOT_IN_PLAYGROUND = new Set(['devicemanagementtype', 'isrooted']);

const OP_ALIASES: Record<string, Op> = {
  eq: 'eq',
  equals: 'eq',
  ne: 'ne',
  notequals: 'ne',
  startswith: 'startsWith',
  contains: 'contains',
  notcontains: 'notContains',
  in: 'in',
  notin: 'notIn',
  gt: 'gt',
  ge: 'ge',
  lt: 'lt',
  le: 'le',
};

export function formatOp(op: Op): string {
  return `-${op}`;
}

// ── Tokenizer ──────────────────────────────────────────────────────────────

type Token =
  | { t: 'punct'; v: '(' | ')' | '[' | ']' | ','; pos: number }
  | { t: 'str'; v: string; pos: number }
  | { t: 'word'; v: string; pos: number };

class FilterSyntaxError extends Error {
  constructor(
    message: string,
    public position: number,
  ) {
    super(message);
  }
}

function tokenize(rule: string): Token[] {
  const tokens: Token[] = [];
  let i = 0;
  while (i < rule.length) {
    const ch = rule[i];
    if (/\s/.test(ch)) {
      i++;
      continue;
    }
    if (ch === '(' || ch === ')' || ch === '[' || ch === ']' || ch === ',') {
      tokens.push({ t: 'punct', v: ch, pos: i });
      i++;
      continue;
    }
    if ('“”‘’'.includes(ch)) {
      throw new FilterSyntaxError('Curly quotes found. Use straight quotes (").', i);
    }
    if (ch === '"' || ch === "'") {
      const end = rule.indexOf(ch, i + 1);
      if (end === -1) throw new FilterSyntaxError('Text value is missing its closing quote.', i);
      tokens.push({ t: 'str', v: rule.slice(i + 1, end), pos: i });
      i = end + 1;
      continue;
    }
    let j = i;
    while (j < rule.length && !/[\s()[\],"']/.test(rule[j])) j++;
    tokens.push({ t: 'word', v: rule.slice(i, j), pos: i });
    i = j;
  }
  return tokens;
}

// ── Parser ─────────────────────────────────────────────────────────────────

export function parseFilter(rule: string): ParseResult {
  if (rule.trim() === '') return { ok: false, error: 'The filter rule is empty.', position: 0 };
  if (rule.length > MAX_RULE_LENGTH) {
    return {
      ok: false,
      error: `The rule is ${rule.length} characters long. Intune limits a filter to ${MAX_RULE_LENGTH}.`,
      position: MAX_RULE_LENGTH,
    };
  }

  const notes: FilterNotes = { mixedAndOr: false, versionCompare: false };
  const parenthesized = new WeakSet<FilterNode>();
  let tokens: Token[];
  let pos = 0;

  const peek = (): Token | undefined => tokens[pos];
  const endPos = (): number => rule.length;
  const isWord = (tok: Token | undefined, ...names: string[]): boolean =>
    tok?.t === 'word' && names.includes(tok.v.toLowerCase());
  const isPunct = (tok: Token | undefined, v: string): boolean => tok?.t === 'punct' && tok.v === v;

  function parseOr(): FilterNode {
    const terms = [parseAnd()];
    while (isWord(peek(), 'or', '-or')) {
      pos++;
      terms.push(parseAnd());
    }
    if (terms.length === 1) return terms[0];
    if (terms.some((term) => term.type === 'and' && !parenthesized.has(term))) notes.mixedAndOr = true;
    return { type: 'or', children: terms };
  }

  function parseAnd(): FilterNode {
    const terms = [parsePrimary()];
    while (isWord(peek(), 'and', '-and')) {
      pos++;
      terms.push(parsePrimary());
    }
    return terms.length === 1 ? terms[0] : { type: 'and', children: terms };
  }

  function parsePrimary(): FilterNode {
    const tok = peek();
    if (!tok) throw new FilterSyntaxError('The rule ends where a condition was expected.', endPos());
    if (isPunct(tok, '(')) {
      pos++;
      const inner = parseOr();
      const close = peek();
      if (!isPunct(close, ')')) {
        throw new FilterSyntaxError('Missing closing parenthesis ")".', close?.pos ?? endPos());
      }
      pos++;
      parenthesized.add(inner);
      return inner;
    }
    return parseComparison();
  }

  function parseComparison(): FilterNode {
    const propTok = peek();
    if (!propTok || propTok.t !== 'word') {
      throw new FilterSyntaxError(
        'Expected a property such as device.deviceOwnership.',
        propTok?.pos ?? endPos(),
      );
    }
    const match = /^([a-z]+)\.([a-z]+)$/i.exec(propTok.v);
    if (!match) {
      throw new FilterSyntaxError(
        `"${propTok.v}" is not a property. Properties look like device.deviceOwnership.`,
        propTok.pos,
      );
    }
    const [, entity, propName] = match;
    if (entity.toLowerCase() === 'app') {
      throw new FilterSyntaxError('Managed app filters (app.*) are not supported in the playground.', propTok.pos);
    }
    if (entity.toLowerCase() !== 'device') {
      throw new FilterSyntaxError(`Unknown entity "${entity}". Rules start with device.`, propTok.pos);
    }
    const def = PROPERTY_BY_NAME.get(propName.toLowerCase());
    if (!def) {
      const reason = NOT_IN_PLAYGROUND.has(propName.toLowerCase())
        ? `device.${propName} exists in Intune but is not supported in the playground yet.`
        : `Unknown property device.${propName}.`;
      throw new FilterSyntaxError(reason, propTok.pos);
    }
    pos++;

    const opTok = peek();
    if (!opTok || opTok.t !== 'word') {
      throw new FilterSyntaxError(`Expected an operator after device.${def.name}, such as -eq.`, opTok?.pos ?? endPos());
    }
    const op = OP_ALIASES[opTok.v.replace(/^-/, '').toLowerCase()];
    if (!op) throw new FilterSyntaxError(`Unknown operator "${opTok.v}".`, opTok.pos);
    if (!def.ops.includes(op)) {
      throw new FilterSyntaxError(
        `device.${def.name} does not support ${formatOp(op)}. Allowed: ${def.ops.map(formatOp).join(', ')}.`,
        opTok.pos,
      );
    }
    pos++;

    const value = parseValue(def, op);
    if (op === 'gt' || op === 'ge' || op === 'lt' || op === 'le') notes.versionCompare = true;
    return { type: 'cmp', property: def.name, op, value };
  }

  function parseValue(def: PropertyDef, op: Op): FilterValue {
    const tok = peek();
    if (!tok) throw new FilterSyntaxError(`Expected a value after ${formatOp(op)}.`, endPos());
    const wantsList = op === 'in' || op === 'notIn';

    if (isPunct(tok, '[')) {
      if (!wantsList) {
        throw new FilterSyntaxError(`${formatOp(op)} takes a single value, not a list. Use -in for lists.`, tok.pos);
      }
      pos++;
      const values: string[] = [];
      for (;;) {
        const item = peek();
        if (!item) throw new FilterSyntaxError('The list is missing its closing "]".', endPos());
        if (isPunct(item, ']')) {
          pos++;
          break;
        }
        if (item.t === 'punct') throw new FilterSyntaxError(`Unexpected "${item.v}" in the list.`, item.pos);
        values.push(item.v);
        pos++;
        const sep = peek();
        if (isPunct(sep, ',')) {
          pos++;
        } else if (!isPunct(sep, ']')) {
          throw new FilterSyntaxError('List values must be separated by commas.', sep?.pos ?? endPos());
        }
      }
      if (values.length === 0) throw new FilterSyntaxError('The list is empty.', tok.pos);
      return { kind: 'list', values };
    }

    if (tok.t === 'punct') throw new FilterSyntaxError(`Expected a value, found "${tok.v}".`, tok.pos);
    if (wantsList) {
      throw new FilterSyntaxError(`${formatOp(op)} needs a list, for example ["A", "B"].`, tok.pos);
    }
    pos++;
    if (tok.t === 'word' && ['null', '$null'].includes(tok.v.toLowerCase())) {
      if (op !== 'eq' && op !== 'ne') {
        throw new FilterSyntaxError(`$null only works with -eq and -ne, not ${formatOp(op)}.`, tok.pos);
      }
      return { kind: 'null' };
    }
    if (def.name === 'operatingSystemVersion' && !/^\d+(\.\d+)*$/.test(tok.v)) {
      throw new FilterSyntaxError(`"${tok.v}" is not a version number such as 10.0.22631.`, tok.pos);
    }
    return { kind: 'string', value: tok.v };
  }

  try {
    tokens = tokenize(rule);
    const ast = parseOr();
    const extra = peek();
    if (extra) {
      const shown = extra.t === 'str' ? `"${extra.v}"` : extra.v;
      throw new FilterSyntaxError(`Unexpected ${shown}. Join conditions with "and" or "or".`, extra.pos);
    }
    return { ok: true, ast, notes };
  } catch (err) {
    if (err instanceof FilterSyntaxError) return { ok: false, error: err.message, position: err.position };
    throw err;
  }
}

// ── Evaluator ──────────────────────────────────────────────────────────────

const same = (a: string, b: string): boolean => a.toLowerCase() === b.toLowerCase();

/** Compares dotted version numbers segment by segment. Missing segments count as 0. */
export function compareVersions(a: string, b: string): number {
  const pa = a.split('.').map((n) => Number.parseInt(n, 10) || 0);
  const pb = b.split('.').map((n) => Number.parseInt(n, 10) || 0);
  const length = Math.max(pa.length, pb.length);
  for (let i = 0; i < length; i++) {
    const diff = (pa[i] ?? 0) - (pb[i] ?? 0);
    if (diff !== 0) return diff < 0 ? -1 : 1;
  }
  return 0;
}

export function evaluateFilter(node: FilterNode, device: Device): boolean {
  if (node.type !== 'cmp') {
    return node.type === 'and'
      ? node.children.every((child) => evaluateFilter(child, device))
      : node.children.some((child) => evaluateFilter(child, device));
  }

  const def = PROPERTY_BY_NAME.get(node.property.toLowerCase());
  const actual = def ? def.get(device) : null;
  const { op, value } = node;

  const equals = (): boolean => {
    if (value.kind === 'null') return actual === null;
    if (value.kind === 'list') return false;
    return actual !== null && same(actual, value.value);
  };
  const single = value.kind === 'string' ? value.value : '';
  const list = value.kind === 'list' ? value.values : [];

  switch (op) {
    case 'eq':
      return equals();
    case 'ne':
      return !equals();
    case 'startsWith':
      return actual !== null && actual.toLowerCase().startsWith(single.toLowerCase());
    case 'contains':
      return actual !== null && actual.toLowerCase().includes(single.toLowerCase());
    case 'notContains':
      return !(actual !== null && actual.toLowerCase().includes(single.toLowerCase()));
    case 'in':
      return actual !== null && list.some((item) => same(item, actual));
    case 'notIn':
      return !(actual !== null && list.some((item) => same(item, actual)));
    case 'gt':
      return actual !== null && compareVersions(actual, single) > 0;
    case 'ge':
      return actual !== null && compareVersions(actual, single) >= 0;
    case 'lt':
      return actual !== null && compareVersions(actual, single) < 0;
    case 'le':
      return actual !== null && compareVersions(actual, single) <= 0;
  }
}
