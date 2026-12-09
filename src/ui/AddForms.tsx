// The cards that add a user, a device or a group. Each collects its choices first and adds the
// thing when "Add" is pressed (or Enter), so nothing half-made ever stands on the page.

import { useId, useState } from 'react';
import type { Update } from '../App';
import type { GroupKind, Id, Ownership, Scenario } from '../engine/model';
import {
  createDevice,
  createGroup,
  createUser,
  draftName,
  firstDeviceName,
  suggestedGroupName,
  suggestedUserName,
  takenName,
  type DeviceDraft,
} from '../state/create';
import { defaultKind, kindOf, KINDS, type Kind } from '../state/kinds';
import { newId, type Role } from '../state/mutations';
import { DevicePicture } from './DevicePicture';
import { assignedGroups } from './groups';
import { Choices, PopActions, PopCheck, PopSection, PopTitle, canType, onEnter } from './Popover';

const NO_PAYLOAD = { name: '', kind: 'app' } as const;

const toggled = (ids: Id[], id: Id, on: boolean): Id[] => (on ? [...ids.filter((other) => other !== id), id] : ids.filter((other) => other !== id));

/** The six kinds of device, each drawn the way it stands on the shelf. */
export function KindPicker({
  label,
  value,
  allowNone = false,
  onChange,
}: {
  label: string;
  value: Kind | null;
  /** Adds "No device yet" as a seventh choice. */
  allowNone?: boolean;
  onChange: (kind: Kind | null) => void;
}) {
  const name = useId();
  return (
    <div className="kinds" role="radiogroup" aria-label={label}>
      {KINDS.map((kind) => (
        <label key={kind.label} className="kind">
          <input type="radio" name={name} value={kind.label} checked={value === kind} onChange={() => onChange(kind)} />
          <DevicePicture form={kind.form} screen="off" payload={NO_PAYLOAD} />
          <span>{kind.label}</span>
        </label>
      ))}
      {allowNone && (
        <label className="kind kind-none">
          <input type="radio" name={name} value="No device yet" checked={value === null} onChange={() => onChange(null)} />
          <span>No device yet</span>
        </label>
      )}
    </div>
  );
}

/** Said when the picked kind runs another platform than the app or policy is made for. */
export function PlatformNote({ kind, scenario }: { kind: Kind | null; scenario: Scenario }) {
  const { payload } = scenario;
  if (!kind || kind.platform === payload.platform) return null;
  const article = /^[aeio]/i.test(payload.platform) ? 'an' : 'a';
  return (
    <p className="pop-note">
      {payload.name || (payload.kind === 'app' ? 'The app' : 'The policy')} is {article} {payload.platform} {payload.kind}, so{' '}
      {kind.phrase} shows as not applicable.
    </p>
  );
}

/**
 * Two things may share a name, in Intune as here. It is rarely what someone means, so the card
 * says so and leaves the choice to them.
 */
function TakenNote({ what, name, items }: { what: string; name: string; items: Array<{ name: string }> }) {
  const taken = takenName(items, name);
  if (taken === null) return null;
  return (
    <p className="pop-note" role="status">
      There is already a {what} called {taken}. A different name keeps them apart.
    </p>
  );
}

// A new device is one or the other. "Unknown" stays a choice on the device's own card.
const OWNERSHIP_OPTIONS: Array<{ value: Ownership; label: string }> = [
  { value: 'Corporate', label: 'Corporate' },
  { value: 'Personal', label: 'Personal' },
];

export function AddDeviceForm({
  scenario,
  update,
  close,
  userId,
  onAdded,
}: {
  scenario: Scenario;
  update: Update;
  close: () => void;
  /** Whose device it is to begin with. Left out: the first user's. */
  userId?: Id | null;
  onAdded: (id: Id) => void;
}) {
  const [kind, setKind] = useState<Kind>(() => defaultKind(scenario));
  const [owner, setOwner] = useState<Id | null>(() => (userId !== undefined ? userId : (scenario.users[0]?.id ?? null)));
  // null until someone types: the name then follows the kind and the primary user.
  const [typed, setTyped] = useState<string | null>(null);
  const [ownership, setOwnership] = useState<Ownership>('Corporate');
  const [groupIds, setGroupIds] = useState<Id[]>([]);

  const draft: DeviceDraft = { kind, userId: owner, name: typed ?? '', ownership, groupIds };
  const suggestion = draftName(scenario, draft);
  const deviceGroups = scenario.groups.filter((g) => g.kind === 'device');
  const users = [...scenario.users.map((user) => ({ value: user.id, label: user.name || 'Unnamed user' })), { value: '', label: 'Nobody' }];

  const add = () => {
    const id = newId('d', scenario.devices);
    close();
    update((s) => createDevice(s, draft, id));
    onAdded(id);
  };

  return (
    <form
      onSubmit={(event) => {
        event.preventDefault();
        add();
      }}
    >
      <PopTitle close={close} closeLabel="Cancel">
        Add a device
      </PopTitle>
      <PopSection title="What it is">
        <KindPicker label="What it is" value={kind} onChange={(next) => next && setKind(next)} />
        <PlatformNote kind={kind} scenario={scenario} />
      </PopSection>
      <PopSection title="Primary user">
        <Choices label="Primary user" value={owner ?? ''} options={users} onChange={(value) => setOwner(value || null)} />
        {owner === null && <p className="pop-note">A kiosk, shared or self-deploying device.</p>}
      </PopSection>
      <PopSection title="Name">
        <input
          className="pop-input"
          value={typed ?? suggestion}
          placeholder={suggestion}
          aria-label="Device name"
          maxLength={120}
          onFocus={(event) => event.target.select()}
          onKeyDown={onEnter(add)}
          onChange={(event) => setTyped(event.target.value)}
        />
        <TakenNote what="device" name={typed ?? ''} items={scenario.devices} />
      </PopSection>
      <PopSection title="Ownership">
        <Choices label="Ownership" value={ownership} options={OWNERSHIP_OPTIONS} onChange={setOwnership} />
      </PopSection>
      {deviceGroups.length > 0 && (
        <PopSection title="Device groups">
          {deviceGroups.map((group) => (
            <PopCheck key={group.id} checked={groupIds.includes(group.id)} onChange={(on) => setGroupIds((ids) => toggled(ids, group.id, on))}>
              {group.name || 'Unnamed group'}
            </PopCheck>
          ))}
        </PopSection>
      )}
      <PopActions>
        <button type="submit" className="text-btn text-btn-primary">
          Add device
        </button>
      </PopActions>
    </form>
  );
}

export function AddUserForm({
  scenario,
  update,
  close,
  onAdded,
}: {
  scenario: Scenario;
  update: Update;
  close: () => void;
  /** Gets the id of the user's first device, or null when they were added without one. */
  onAdded: (deviceId: Id | null) => void;
}) {
  const [name, setName] = useState(() => suggestedUserName(scenario));
  const [device, setDevice] = useState<Kind | null>(() => defaultKind(scenario));
  const [groupIds, setGroupIds] = useState<Id[]>([]);

  const draft = { name, device, groupIds };
  const deviceName = firstDeviceName(scenario, draft);
  const userGroups = scenario.groups.filter((g) => g.kind === 'user');

  const add = () => {
    const id = newId('u', scenario.users);
    const deviceId = newId('d', scenario.devices);
    close();
    update((s) => createUser(s, draft, id, deviceId));
    onAdded(device ? deviceId : null);
  };

  return (
    <form
      onSubmit={(event) => {
        event.preventDefault();
        add();
      }}
    >
      <PopTitle close={close} closeLabel="Cancel">
        Add a user
      </PopTitle>
      <PopSection title="Name">
        <input
          className="pop-input"
          value={name}
          placeholder={suggestedUserName(scenario)}
          aria-label="Name"
          maxLength={120}
          autoFocus={canType()}
          onFocus={(event) => event.target.select()}
          onKeyDown={onEnter(add)}
          onChange={(event) => setName(event.target.value)}
        />
        <TakenNote what="user" name={name} items={scenario.users} />
      </PopSection>
      <PopSection title="Their first device">
        <KindPicker label="Their first device" value={device} allowNone onChange={setDevice} />
        {deviceName && <p className="pop-note">It gets the name {deviceName}.</p>}
        <PlatformNote kind={device} scenario={scenario} />
      </PopSection>
      {userGroups.length > 0 && (
        <PopSection title="User groups">
          {userGroups.map((group) => (
            <PopCheck key={group.id} checked={groupIds.includes(group.id)} onChange={(on) => setGroupIds((ids) => toggled(ids, group.id, on))}>
              {group.name || 'Unnamed group'}
            </PopCheck>
          ))}
        </PopSection>
      )}
      <PopActions>
        <button type="submit" className="text-btn text-btn-primary">
          Add user
        </button>
      </PopActions>
    </form>
  );
}

export const GROUP_KIND_OPTIONS: Array<{ value: GroupKind; label: string }> = [
  { value: 'user', label: 'User group' },
  { value: 'device', label: 'Device group' },
];

export const ROLE_OPTIONS: Array<{ value: Role; label: string }> = [
  { value: 'none', label: 'Not used' },
  { value: 'include', label: 'Included' },
  { value: 'exclude', label: 'Excluded' },
];

/**
 * What excluding a group of this type does here, when it does less than it looks like: an
 * exclusion only takes devices out of included groups of the same type.
 */
export function exclusionNote(scenario: Scenario, kind: GroupKind, except: Id | null = null): string | null {
  const included = assignedGroups(scenario).included.filter((view) => view.id !== except);
  const other = kind === 'user' ? 'device' : 'user';
  if (!included.some((view) => view.kind !== kind)) return null;
  return included.some((view) => view.kind === kind)
    ? `No effect on the included ${other} groups: only ${kind} groups are narrowed.`
    : `No effect: a ${kind} group cannot be taken out of a ${other} group.`;
}

/** One line on what a row of members shows, so a ticked box cannot be read the wrong way round. */
export const memberNote = (scenario: Scenario, kind: GroupKind, id: Id): string | undefined => {
  if (kind === 'user') return undefined;
  const device = scenario.devices.find((d) => d.id === id);
  return device ? `${kindOf(device).label}, ${device.ownership.toLowerCase()}` : undefined;
};

export function AddGroupForm({
  scenario,
  update,
  close,
  title = 'Add a group',
  kind: fixedKind,
  startKind = 'user',
  memberIds: firstMembers = [],
  role: firstRole = 'none',
  onAdded,
}: {
  scenario: Scenario;
  update: Update;
  close: () => void;
  title?: string;
  /** Set when only one type makes sense, e.g. a group made from a device's card. */
  kind?: GroupKind;
  /** The type that is picked to begin with. */
  startKind?: GroupKind;
  memberIds?: Id[];
  role?: Role;
  onAdded?: (id: Id) => void;
}) {
  const [kind, setKind] = useState<GroupKind>(fixedKind ?? startKind);
  const [typed, setTyped] = useState<string | null>(null);
  const [memberIds, setMemberIds] = useState<Id[]>(firstMembers);
  const [role, setRole] = useState<Role>(firstRole);

  const suggestion = suggestedGroupName(scenario, kind);
  const pool: Array<{ id: Id; name: string }> = kind === 'user' ? scenario.users : scenario.devices;
  const flag = role === 'exclude' ? exclusionNote(scenario, kind) : null;

  const add = () => {
    const id = newId('g', scenario.groups);
    close();
    update((s) => createGroup(s, { name: typed ?? '', kind, memberIds, role }, id));
    onAdded?.(id);
  };

  return (
    <form
      onSubmit={(event) => {
        event.preventDefault();
        add();
      }}
    >
      <PopTitle close={close} closeLabel="Cancel">
        {title}
      </PopTitle>
      <PopSection title="Name">
        <input
          className="pop-input"
          value={typed ?? suggestion}
          placeholder={suggestion}
          aria-label="Group name"
          maxLength={120}
          autoFocus={canType()}
          onFocus={(event) => event.target.select()}
          onKeyDown={onEnter(add)}
          onChange={(event) => setTyped(event.target.value)}
        />
        <TakenNote what="group" name={typed ?? ''} items={scenario.groups} />
      </PopSection>
      {!fixedKind && (
        <PopSection title="Type">
          <Choices
            label="Type"
            value={kind}
            options={GROUP_KIND_OPTIONS}
            onChange={(next) => {
              setKind(next);
              setMemberIds([]);
            }}
          />
          <p className="pop-note">{kind === 'user' ? 'Its members are users.' : 'Its members are devices.'}</p>
        </PopSection>
      )}
      <PopSection title="Members">
        {pool.length === 0 && <p className="pop-empty">{kind === 'user' ? 'There are no users yet.' : 'There are no devices yet.'}</p>}
        {pool.map((item) => (
          <PopCheck
            key={item.id}
            checked={memberIds.includes(item.id)}
            note={memberNote(scenario, kind, item.id)}
            onChange={(on) => setMemberIds((ids) => toggled(ids, item.id, on))}
          >
            {item.name || 'Unnamed'}
          </PopCheck>
        ))}
      </PopSection>
      <PopSection title="In the assignment">
        <Choices label="In the assignment" value={role} options={ROLE_OPTIONS} onChange={setRole} />
        {role === 'none' && <p className="pop-note">It exists, and the assignment does not use it yet.</p>}
        {role === 'include' && <p className="pop-note">Its members get what you assign.</p>}
        {role === 'exclude' && !flag && <p className="pop-note">Its members are taken out of included {kind} groups.</p>}
        {flag && <p className="pop-note pop-note-bad">{flag}</p>}
      </PopSection>
      <PopActions>
        <button type="submit" className="text-btn text-btn-primary">
          Add group
        </button>
      </PopActions>
    </form>
  );
}
