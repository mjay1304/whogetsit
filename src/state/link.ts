// The short link (#c=...). A scenario is packed into a few bytes, squeezed against a fixed
// dictionary of the examples and of common Intune words, and written in URL-safe letters.
// Nothing is sent to a server: the link still holds the whole scenario.
//
// FROZEN. A link made today has to open for as long as the site exists, so the tables, the
// field order and the dictionary below must never change. To change the format, add a second
// one beside this under a new link key (see readHash in share.ts) and keep this one for reading.
//
// What a link does not carry: ids (they are numbered again on opening) and the scenario's
// title (the page does not show it).
//
// The last byte of a link is a check on the rest, so a link that was cut off or mistyped is
// reported as unreadable instead of opening as a slightly different scenario.

import { ALL_DEVICES, ALL_USERS, type Scenario } from '../engine/model';
import { DICTIONARY_V1 } from './linkDictionary';

// ── Frozen tables ────────────────────────────────────────────────────────

const PLATFORMS = ['Windows', 'iOS/iPadOS', 'macOS', 'Android'] as const;
const OWNERSHIPS = ['Corporate', 'Personal', 'Unknown'] as const;
const INTENTS = ['required', 'available', 'availableWithoutEnrollment', 'uninstall'] as const;
const PAYLOAD_KINDS = ['policy', 'app'] as const;
const GROUP_KINDS = ['user', 'device'] as const;

/** The device properties a link can carry. The position is the property's bit in the mask. */
const PROPS = [
  'manufacturer',
  'model',
  'category',
  'enrollmentProfileName',
  'osVersion',
  'sku',
  'trustType',
  'cpuArchitecture',
] as const;
type Prop = (typeof PROPS)[number];

/** What a device has when the link says nothing about a property. '' stands for "none". */
const DEFAULTS: ReadonlyArray<Readonly<Record<Prop, string>>> = [
  {
    manufacturer: 'Microsoft Corporation',
    model: 'Surface Laptop 6',
    category: '',
    enrollmentProfileName: '',
    osVersion: '10.0.26100.2314',
    sku: 'Enterprise',
    trustType: 'Azure AD joined',
    cpuArchitecture: 'amd64',
  },
  {
    manufacturer: 'Apple',
    model: 'iPhone 15',
    category: '',
    enrollmentProfileName: '',
    osVersion: '18.1.1',
    sku: '',
    trustType: '',
    cpuArchitecture: '',
  },
  {
    manufacturer: 'Apple',
    model: 'MacBook Air',
    category: '',
    enrollmentProfileName: '',
    osVersion: '15.1.1',
    sku: '',
    trustType: '',
    cpuArchitecture: 'arm64',
  },
  {
    manufacturer: 'Samsung',
    model: 'Galaxy S24',
    category: '',
    enrollmentProfileName: '',
    osVersion: '15.0',
    sku: '',
    trustType: '',
    cpuArchitecture: '',
  },
];

const HAS_PROPS = 16;
const HAS_FILTER = 16;
/** More entries than this in a list means the link is not one of ours. */
const MAX_COUNT = 1000;
/** A link may not unfold into more than this many bytes. */
const MAX_UNFOLDED = 1 << 19;
/** Shorter repeats are cheaper to write out than to point at. */
const MIN_MATCH = 4;

const indexIn = (options: readonly string[], value: string): number => Math.max(0, options.indexOf(value));

// ── Bytes ────────────────────────────────────────────────────────────────

const utf8 = new TextEncoder();
const fromUtf8 = new TextDecoder();

class Writer {
  private readonly bytes: number[] = [];

  /** A whole number, seven bits to a byte, smallest first. */
  u(value: number): void {
    let v = Math.max(0, Math.floor(value));
    while (v > 0x7f) {
      this.bytes.push((v % 128) | 0x80);
      v = Math.floor(v / 128);
    }
    this.bytes.push(v);
  }

  /** Text: its length in bytes, then UTF-8. */
  s(text: string): void {
    const encoded = utf8.encode(text);
    this.u(encoded.length);
    this.raw(encoded);
  }

  raw(bytes: Uint8Array): void {
    for (const b of bytes) this.bytes.push(b);
  }

  done(): Uint8Array {
    return Uint8Array.from(this.bytes);
  }
}

class Reader {
  private at = 0;
  private readonly bytes: Uint8Array;

  constructor(bytes: Uint8Array) {
    this.bytes = bytes;
  }

  get more(): boolean {
    return this.at < this.bytes.length;
  }

  u(): number {
    let value = 0;
    let scale = 1;
    for (let i = 0; i < 5; i++) {
      const b = this.bytes[this.at++];
      if (b === undefined) throw new Error('The link ends early.');
      value += (b & 0x7f) * scale;
      if (b < 0x80) return value;
      scale *= 128;
    }
    throw new Error('A number in the link is too long.');
  }

  raw(length: number): Uint8Array {
    if (length < 0 || this.at + length > this.bytes.length) throw new Error('The link ends early.');
    const part = this.bytes.subarray(this.at, this.at + length);
    this.at += length;
    return part;
  }

  s(): string {
    return fromUtf8.decode(this.raw(this.u()));
  }

  list<T>(read: (index: number) => T): T[] {
    const count = this.u();
    if (count > MAX_COUNT) throw new Error('A list in the link is too long.');
    const items: T[] = [];
    for (let i = 0; i < count; i++) items.push(read(i));
    return items;
  }
}

// ── Scenario ⇄ bytes ─────────────────────────────────────────────────────

/** The scenario as bytes, before squeezing. Exported for the dictionary and the tests. */
export function packScenario(scenario: Scenario): Uint8Array {
  const w = new Writer();
  const { payload, users, devices, groups, filters } = scenario;

  w.s(payload.name);
  w.u(indexIn(PAYLOAD_KINDS, payload.kind) | (indexIn(PLATFORMS, payload.platform) << 1));

  const userAt = new Map(users.map((u, i) => [u.id, i]));
  w.u(users.length);
  for (const user of users) w.s(user.name);

  const deviceAt = new Map(devices.map((d, i) => [d.id, i]));
  w.u(devices.length);
  for (const device of devices) {
    const platform = indexIn(PLATFORMS, device.platform);
    const defaults = DEFAULTS[platform]!;
    let mask = 0;
    PROPS.forEach((prop, bit) => {
      if ((device[prop] ?? '') !== defaults[prop]) mask |= 1 << bit;
    });
    w.s(device.name);
    w.u(device.userId === null ? 0 : (userAt.get(device.userId) ?? -1) + 1);
    w.u(platform | (indexIn(OWNERSHIPS, device.ownership) << 2) | (mask ? HAS_PROPS : 0));
    if (mask) {
      w.u(mask);
      PROPS.forEach((prop, bit) => {
        if (mask & (1 << bit)) w.s(device[prop] ?? '');
      });
    }
  }

  const groupAt = new Map(groups.map((g, i) => [g.id, i]));
  w.u(groups.length);
  for (const group of groups) {
    const memberAt = group.kind === 'user' ? userAt : deviceAt;
    const members = group.memberIds.map((id) => memberAt.get(id)).filter((i): i is number => i !== undefined);
    w.s(group.name);
    w.u(indexIn(GROUP_KINDS, group.kind));
    w.u(members.length);
    for (const member of members) w.u(member);
  }

  const filterAt = new Map(filters.map((f, i) => [f.id, i]));
  w.u(filters.length);
  for (const filter of filters) {
    w.s(filter.name);
    w.s(filter.rule);
  }

  // 0 and 1 are the built-in groups; a real group follows at its position plus two.
  const groupRef = (id: string): number | undefined =>
    id === ALL_USERS ? 0 : id === ALL_DEVICES ? 1 : groupAt.has(id) ? groupAt.get(id)! + 2 : undefined;
  const assignments = payload.assignments.filter((a) => groupRef(a.groupId) !== undefined);
  w.u(assignments.length);
  for (const a of assignments) {
    const filter = a.filterId === null ? undefined : filterAt.get(a.filterId);
    w.u(groupRef(a.groupId)!);
    w.u(
      (a.mode === 'exclude' ? 1 : 0) |
        (indexIn(INTENTS, a.intent) << 1) |
        (a.filterMode === 'exclude' ? 8 : 0) |
        (filter === undefined ? 0 : HAS_FILTER),
    );
    if (filter !== undefined) w.u(filter);
  }

  return w.done();
}

/** Bytes back to a scenario-shaped object. It is untrusted: share.ts rebuilds it field by field. */
function unpackScenario(bytes: Uint8Array): unknown {
  const r = new Reader(bytes);

  const name = r.s();
  const head = r.u();

  const users = r.list((i) => ({ id: `u${i + 1}`, name: r.s() }));

  const devices = r.list((i) => {
    const deviceName = r.s();
    const user = r.u();
    const flags = r.u();
    const platform = flags & 3;
    const props: Record<Prop, string> = { ...DEFAULTS[platform]! };
    if (flags & HAS_PROPS) {
      const mask = r.u();
      PROPS.forEach((prop, bit) => {
        if (mask & (1 << bit)) props[prop] = r.s();
      });
    }
    return {
      id: `d${i + 1}`,
      name: deviceName,
      userId: user === 0 ? null : `u${user}`,
      platform: PLATFORMS[platform],
      ownership: OWNERSHIPS[(flags >> 2) & 3],
      ...props,
    };
  });

  const groups = r.list((i) => {
    const groupName = r.s();
    const kind = GROUP_KINDS[r.u() & 1]!;
    const prefix = kind === 'user' ? 'u' : 'd';
    return { id: `g${i + 1}`, name: groupName, kind, memberIds: r.list(() => `${prefix}${r.u() + 1}`) };
  });

  const filters = r.list((i) => ({ id: `f${i + 1}`, name: r.s(), rule: r.s() }));

  const assignments = r.list((i) => {
    const ref = r.u();
    const flags = r.u();
    return {
      id: `a${i + 1}`,
      groupId: ref === 0 ? ALL_USERS : ref === 1 ? ALL_DEVICES : `g${ref - 1}`,
      mode: flags & 1 ? 'exclude' : 'include',
      intent: INTENTS[(flags >> 1) & 3],
      filterMode: flags & 8 ? 'exclude' : 'include',
      filterId: flags & HAS_FILTER ? `f${r.u() + 1}` : null,
    };
  });

  return {
    v: 1,
    title: '',
    users,
    devices,
    groups,
    filters,
    payload: { name, kind: PAYLOAD_KINDS[head & 1], platform: PLATFORMS[(head >> 1) & 3], assignments },
  };
}

// ── Squeezing ────────────────────────────────────────────────────────────
//
// The bytes are written as a run of steps. A step is either "these bytes as they are" or
// "the same N bytes as the ones D back", where "back" reaches into the dictionary, which both
// sides imagine in front of the data. An edited example is mostly one long reach into the
// dictionary, which is why its link is short.
//
//   even number n:  n / 2 plain bytes follow
//   odd number n:   repeat (n - 1) / 2 + MIN_MATCH bytes; the next number is how far back

let dictionary: Uint8Array | undefined;
let dictionaryIndex: Map<number, number[]> | undefined;

const keyAt = (b: Uint8Array, i: number): number => ((b[i]! << 24) | (b[i + 1]! << 16) | (b[i + 2]! << 8) | b[i + 3]!) >>> 0;

function note(index: Map<number, number[]>, bytes: Uint8Array, at: number): void {
  if (at + MIN_MATCH > bytes.length) return;
  const key = keyAt(bytes, at);
  const list = index.get(key);
  if (list) list.push(at);
  else index.set(key, [at]);
}

function theDictionary(): { bytes: Uint8Array; index: Map<number, number[]> } {
  if (!dictionary || !dictionaryIndex) {
    dictionary = fromText(DICTIONARY_V1) ?? new Uint8Array();
    dictionaryIndex = new Map();
    for (let i = 0; i < dictionary.length; i++) note(dictionaryIndex, dictionary, i);
  }
  return { bytes: dictionary, index: dictionaryIndex };
}

function squeeze(data: Uint8Array): Uint8Array {
  const dict = theDictionary();
  const all = new Uint8Array(dict.bytes.length + data.length);
  all.set(dict.bytes);
  all.set(data, dict.bytes.length);
  const end = all.length;
  const seen = new Map<number, number[]>();
  const out = new Writer();

  let plainFrom = dict.bytes.length;
  const writePlain = (upTo: number): void => {
    if (upTo === plainFrom) return;
    out.u((upTo - plainFrom) << 1);
    out.raw(all.subarray(plainFrom, upTo));
  };

  let i = dict.bytes.length;
  while (i < end) {
    let best = 0;
    let back = 0;
    if (i + MIN_MATCH <= end) {
      const key = keyAt(all, i);
      for (const places of [dict.index.get(key), seen.get(key)]) {
        if (!places) continue;
        // The nearest places last, and at most 256 of them.
        for (let c = places.length - 1; c >= 0 && c >= places.length - 256; c--) {
          const from = places[c]!;
          let length = 0;
          while (i + length < end && all[from + length] === all[i + length]) length++;
          if (length > best || (length === best && i - from < back)) {
            best = length;
            back = i - from;
          }
        }
      }
    }
    if (best >= MIN_MATCH) {
      writePlain(i);
      out.u(((best - MIN_MATCH) << 1) | 1);
      out.u(back);
      for (let j = i; j < i + best; j++) note(seen, all, j);
      i += best;
      plainFrom = i;
    } else {
      note(seen, all, i);
      i++;
    }
  }
  writePlain(end);
  return out.done();
}

function unsqueeze(squeezed: Uint8Array): Uint8Array {
  const dict = theDictionary().bytes;
  const r = new Reader(squeezed);
  const out: number[] = [];
  while (r.more) {
    const step = r.u();
    if (step & 1) {
      const length = (step >> 1) + MIN_MATCH;
      const back = r.u();
      if (back < 1 || back > dict.length + out.length) throw new Error('The link points outside itself.');
      if (out.length + length > MAX_UNFOLDED) throw new Error('The link unfolds into too much.');
      for (let k = 0; k < length; k++) {
        const at = out.length - back;
        out.push(at >= 0 ? out[at]! : dict[dict.length + at]!);
      }
    } else {
      const plain = r.raw(step >> 1);
      if (plain.length === 0) throw new Error('The link has an empty step.');
      if (out.length + plain.length > MAX_UNFOLDED) throw new Error('The link unfolds into too much.');
      for (const b of plain) out.push(b);
    }
  }
  return Uint8Array.from(out);
}

// ── Bytes ⇄ URL-safe text ────────────────────────────────────────────────

const LETTERS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_';
const VALUE_OF = new Map([...LETTERS].map((letter, value) => [letter, value]));

function toText(bytes: Uint8Array): string {
  let text = '';
  for (let i = 0; i < bytes.length; i += 3) {
    const a = bytes[i]!;
    const b = bytes[i + 1];
    const c = bytes[i + 2];
    text += LETTERS[a >> 2]! + LETTERS[((a & 3) << 4) | ((b ?? 0) >> 4)]!;
    if (b !== undefined) text += LETTERS[((b & 15) << 2) | ((c ?? 0) >> 6)]!;
    if (c !== undefined) text += LETTERS[c & 63]!;
  }
  return text;
}

function fromText(text: string): Uint8Array | null {
  if (text.length % 4 === 1) return null;
  const bytes: number[] = [];
  for (let i = 0; i < text.length; i += 4) {
    const values = [text[i], text[i + 1], text[i + 2], text[i + 3]].map((letter) =>
      letter === undefined ? undefined : VALUE_OF.get(letter),
    );
    const [a, b, c, d] = values;
    if (a === undefined || b === undefined) return null;
    if (text[i + 2] !== undefined && c === undefined) return null;
    if (text[i + 3] !== undefined && d === undefined) return null;
    bytes.push((a << 2) | (b >> 4));
    if (c !== undefined) bytes.push(((b & 15) << 4) | (c >> 2));
    if (c !== undefined && d !== undefined) bytes.push(((c & 3) << 6) | d);
  }
  return Uint8Array.from(bytes);
}

// ── The link ─────────────────────────────────────────────────────────────

/** One byte that changes when the packed scenario does. */
function checkOf(packed: Uint8Array): number {
  let h = 0x811c9dc5;
  for (const b of packed) {
    h ^= b;
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return (h ^ (h >>> 8) ^ (h >>> 16) ^ (h >>> 24)) & 0xff;
}

/** The text after "#c=". Letters, digits, "-" and "_" only. */
export function encodeLink(scenario: Scenario): string {
  const packed = packScenario(scenario);
  const squeezed = squeeze(packed);
  const bytes = new Uint8Array(squeezed.length + 1);
  bytes.set(squeezed);
  bytes[squeezed.length] = checkOf(packed);
  return toText(bytes);
}

/** A scenario-shaped object from the text after "#c=", or null if it cannot be read. Untrusted. */
export function decodeLink(text: string): unknown {
  try {
    const bytes = fromText(text);
    if (!bytes || bytes.length < 2) return null;
    const packed = unsqueeze(bytes.subarray(0, bytes.length - 1));
    if (checkOf(packed) !== bytes[bytes.length - 1]) return null;
    return unpackScenario(packed);
  } catch {
    return null;
  }
}

/** For building the dictionary: bytes to the text it is stored as. */
export const bytesToText = toText;
