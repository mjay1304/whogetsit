// What kind of device something is, for the card that adds or changes one: the three shapes
// the page draws, the platforms each can run, and the name a device carries until someone
// types their own.

import type { Device, Id, Platform, Scenario } from '../engine/model';
import { addDevice, platformDefaults, updateDevice, updateUser } from './mutations';

export type Form = 'phone' | 'tablet' | 'laptop';
export const FORMS: Form[] = ['phone', 'tablet', 'laptop'];

const TABLET = /ipad|tablet|\btab\b/i;

/**
 * Windows and macOS devices are laptops. On a phone platform the model decides between phone
 * and tablet (iPad, Tab, tablet); a device with no model goes by its name.
 */
export function formOf(device: Pick<Device, 'platform' | 'model' | 'name'>): Form {
  if (device.platform === 'Windows' || device.platform === 'macOS') return 'laptop';
  return TABLET.test(device.model.trim() === '' ? device.name : device.model) ? 'tablet' : 'phone';
}

/** The platforms a shape can run, the usual one first. */
export function platformsFor(form: Form): Platform[] {
  return form === 'laptop' ? ['Windows', 'macOS'] : ['iOS/iPadOS', 'Android'];
}

/** The shape a new device gets when the app or policy is for this platform. */
export function formFor(platform: Platform): Form {
  return platform === 'Windows' || platform === 'macOS' ? 'laptop' : 'phone';
}

const TABLET_MODEL: Partial<Record<Platform, string>> = { 'iOS/iPadOS': 'iPad Air', Android: 'Galaxy Tab S9' };

/** The properties a device takes on when it becomes this shape on this platform. */
export function shapeDefaults(form: Form, platform: Platform): Partial<Device> {
  const defaults = platformDefaults(platform);
  return { platform, ...defaults, model: (form === 'tablet' && TABLET_MODEL[platform]) || defaults.model };
}

// ── Names ────────────────────────────────────────────────────────────────

/**
 * The name a device gets by itself: "Anna's iPhone", "ANNA-LAPTOP", "Shared iPad". A second one
 * of the same kind gets a number.
 */
export function suggestedName(scenario: Scenario, device: Pick<Device, 'id' | 'userId' | 'platform' | 'model' | 'name'>): string {
  // A user whose name is empty is still the primary user: the device is not a shared one.
  const user = scenario.users.find((u) => u.id === device.userId);
  const owner = user ? user.name.trim() || 'Unnamed user' : null;
  const form = formOf(device);
  const windows = device.platform === 'Windows';
  let base: string;
  if (windows) {
    base = owner ? `${owner.toUpperCase().replace(/\s+/g, '-')}-LAPTOP` : 'SHARED-PC';
  } else {
    const thing =
      device.platform === 'macOS'
        ? 'MacBook'
        : device.platform === 'iOS/iPadOS'
          ? form === 'tablet'
            ? 'iPad'
            : 'iPhone'
          : form === 'tablet'
            ? 'tablet'
            : 'Android';
    base = owner ? `${owner}'s ${thing}` : `Shared ${thing}`;
  }
  const taken = new Set(scenario.devices.filter((d) => d.id !== device.id).map((d) => d.name));
  if (!taken.has(base)) return base;
  for (let n = 2; ; n++) {
    const numbered = windows ? `${base}-${n}` : `${base} ${n}`;
    if (!taken.has(numbered)) return numbered;
  }
}

/**
 * True while nobody has typed a name of their own for the device. An emptied name counts, and so
 * does DEVICE-01, the name the page used to give a new device.
 */
export function hasSuggestedName(scenario: Scenario, device: Device): boolean {
  if (device.name.trim() === '') return true;
  return /^DEVICE-\d+$/.test(device.name) || device.name === suggestedName(scenario, device);
}

// ── Edits ────────────────────────────────────────────────────────────────

/**
 * Changes a device. Its name follows a new primary user or a new kind, as long as nobody has
 * typed their own. Any other change leaves the name alone.
 */
export function changeDevice(s: Scenario, id: Id, patch: Partial<Device>): Scenario {
  const before = s.devices.find((d) => d.id === id);
  if (!before) return s;
  const naming = patch.userId !== undefined || patch.platform !== undefined || patch.model !== undefined;
  const follows = naming && patch.name === undefined && hasSuggestedName(s, before);
  const next = updateDevice(s, id, patch);
  const after = next.devices.find((d) => d.id === id);
  return follows && after ? updateDevice(next, id, { name: suggestedName(next, after) }) : next;
}

/** Makes a device a phone, a tablet or a laptop. It keeps its platform when the shape can run it. */
export function setForm(s: Scenario, id: Id, form: Form, platform?: Platform): Scenario {
  const device = s.devices.find((d) => d.id === id);
  if (!device) return s;
  const options = platformsFor(form);
  const target =
    platform && options.includes(platform)
      ? platform
      : options.includes(device.platform)
        ? device.platform
        : options.includes(s.payload.platform)
          ? s.payload.platform
          : options[0]!;
  return changeDevice(s, id, shapeDefaults(form, target));
}

/** A new device with a name of its own. It starts on the platform of the app or policy. */
export function addNamedDevice(s: Scenario, userId: Id | null, id: Id): Scenario {
  const added = addDevice(s, userId, id);
  const device = added.devices.find((d) => d.id === id);
  return device ? updateDevice(added, id, { name: suggestedName(added, device) }) : added;
}

/** Renames a user. Their devices that still carry a suggested name follow. */
export function renameUser(s: Scenario, id: Id, name: string): Scenario {
  const following = s.devices.filter((d) => d.userId === id && hasSuggestedName(s, d)).map((d) => d.id);
  let next = updateUser(s, id, { name });
  for (const deviceId of following) {
    const device = next.devices.find((d) => d.id === deviceId);
    if (device) next = updateDevice(next, deviceId, { name: suggestedName(next, device) });
  }
  return next;
}

// ── The six kinds a visitor picks from ───────────────────────────────────

export interface Kind {
  form: Form;
  platform: Platform;
  /** On the card: "iPad". */
  label: string;
  /** In a sentence: "an iPad". */
  phrase: string;
}

/** In the order the card shows them, three to a row: a column for each shape. */
export const KINDS: Kind[] = [
  { form: 'laptop', platform: 'Windows', label: 'Windows laptop', phrase: 'a Windows laptop' },
  { form: 'phone', platform: 'iOS/iPadOS', label: 'iPhone', phrase: 'an iPhone' },
  { form: 'tablet', platform: 'iOS/iPadOS', label: 'iPad', phrase: 'an iPad' },
  { form: 'laptop', platform: 'macOS', label: 'Mac', phrase: 'a Mac' },
  { form: 'phone', platform: 'Android', label: 'Android phone', phrase: 'an Android phone' },
  { form: 'tablet', platform: 'Android', label: 'Android tablet', phrase: 'an Android tablet' },
];

const kindFor = (form: Form, platform: Platform): Kind =>
  KINDS.find((kind) => kind.form === form && kind.platform === platform) ?? KINDS[0]!;

export function kindOf(device: Pick<Device, 'platform' | 'model' | 'name'>): Kind {
  return kindFor(formOf(device), device.platform);
}

/** What a new device is unless someone says otherwise: something the app or policy can land on. */
export function defaultKind(scenario: Scenario): Kind {
  return kindFor(formFor(scenario.payload.platform), scenario.payload.platform);
}

/** Makes a device one of the six kinds. Picking the kind it already is changes nothing. */
export function setKind(s: Scenario, id: Id, kind: Kind): Scenario {
  const device = s.devices.find((d) => d.id === id);
  if (!device || kindOf(device) === kind) return s;
  return setForm(s, id, kind.form, kind.platform);
}
