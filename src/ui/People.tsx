// The display: every device, drawn as a device, standing on a shelf under its primary user. A lit
// screen gets the app. Under it: the buttons that add a user, a device or a group, and every group as a
// key. Tapping a device opens its card: the reasons in order, then the device described in two
// lines whose keys can be pressed.

import { useEffect, useRef, useState, type CSSProperties, type RefObject } from 'react';
import type { Update } from '../App';
import type { DeviceResult, ScenarioResult } from '../engine/evaluate';
import { OWNERSHIPS, type Device, type Id, type Ownership, type Scenario, type User } from '../engine/model';
import { getRule, type Rule, type RuleSource } from '../engine/rules';
import { copyDevice } from '../state/create';
import { changeDevice, kindOf, renameUser, setKind } from '../state/kinds';
import * as edit from '../state/mutations';
import { AddDeviceForm, AddGroupForm, AddUserForm, KindPicker, PlatformNote } from './AddForms';
import { DevicePicture } from './DevicePicture';
import { formOf, screenOf, shelfUnits } from './devices';
import { GroupKey } from './GroupKey';
import { assignedGroups, madeGroups } from './groups';
import { PopCheck, PopField, PopName, PopRow, PopSection, PopTitle, Popover } from './Popover';
import { exclusionFlag, kindWords, roleNote, statusOf, whyPhrase, type Status } from './words';

const TRUST_TYPES = ['Azure AD joined', 'Azure AD registered', 'Hybrid Azure AD joined', 'Unknown'];
const CPU_TYPES = ['amd64', 'x86', 'arm64', 'x64', 'unknown'];
const OWNERSHIP_WORD: Record<Ownership, string> = { Corporate: 'corporate', Personal: 'personal', Unknown: 'unknown' };

const orNull = (value: string): string | null => (value === '' ? null : value);
const withCurrent = (options: string[], current: string | null): string[] =>
  current && !options.includes(current) ? [...options, current] : options;

/** The status of a device. When an edit changes it, the new answer fades in. */
function StatusLabel({ status }: { status: Status }) {
  const element = useRef<HTMLSpanElement>(null);
  const shown = useRef(status.label);
  useEffect(() => {
    if (shown.current === status.label) return;
    shown.current = status.label;
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    element.current?.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 250, easing: 'ease' });
  }, [status.label]);
  return (
    <span ref={element} className={`status status-${status.tone}`}>
      {status.label}
    </span>
  );
}

function PropertiesPanel({ device, update, close }: { device: Device; update: Update; close: () => void }) {
  // Typing in one field is one step to undo.
  const set = (patch: Partial<Device>) => update((s) => changeDevice(s, device.id, patch), `${Object.keys(patch).join()}:${device.id}`);
  const isWindows = device.platform === 'Windows';
  const hasCpu = isWindows || device.platform === 'macOS';
  return (
    <>
      <PopTitle close={close}>More properties</PopTitle>
      <p className="pop-note pop-note-lead">Filters read these. The grey name is how a filter rule refers to each one.</p>
      <div className="pop-form">
        <PopField label="Manufacturer" hint="manufacturer">
          <input value={device.manufacturer} maxLength={120} onChange={(e) => set({ manufacturer: e.target.value })} />
        </PopField>
        <PopField label="Model" hint="model">
          <input value={device.model} maxLength={120} onChange={(e) => set({ model: e.target.value })} />
        </PopField>
        <PopField label="Category" hint="deviceCategory">
          <input value={device.category ?? ''} placeholder="None" maxLength={120} onChange={(e) => set({ category: orNull(e.target.value) })} />
        </PopField>
        <PopField label="Enrollment profile" hint="enrollmentProfileName">
          <input
            value={device.enrollmentProfileName ?? ''}
            placeholder="None"
            maxLength={120}
            onChange={(e) => set({ enrollmentProfileName: orNull(e.target.value) })}
          />
        </PopField>
        <PopField label="OS version" hint="operatingSystemVersion">
          <input value={device.osVersion} maxLength={40} onChange={(e) => set({ osVersion: e.target.value })} />
        </PopField>
        {hasCpu && (
          <PopField label="Processor" hint="cpuArchitecture">
            <select value={device.cpuArchitecture ?? ''} onChange={(e) => set({ cpuArchitecture: orNull(e.target.value) })}>
              <option value="">Not set</option>
              {withCurrent(CPU_TYPES, device.cpuArchitecture).map((c) => (
                <option key={c}>{c}</option>
              ))}
            </select>
          </PopField>
        )}
        {isWindows && (
          <PopField label="Edition" hint="operatingSystemSKU">
            <input value={device.sku ?? ''} placeholder="None" maxLength={120} onChange={(e) => set({ sku: orNull(e.target.value) })} />
          </PopField>
        )}
        {isWindows && (
          <PopField label="Join type" hint="deviceTrustType">
            <select value={device.trustType ?? ''} onChange={(e) => set({ trustType: orNull(e.target.value) })}>
              <option value="">Not set</option>
              {withCurrent(TRUST_TYPES, device.trustType).map((t) => (
                <option key={t}>{t}</option>
              ))}
            </select>
          </PopField>
        )}
      </div>
    </>
  );
}

/** The device groups a device is in: tick boxes, and a way to make a group that starts with it. */
function DeviceGroupsPanel({ device, scenario, update, close }: { device: Device; scenario: Scenario; update: Update; close: () => void }) {
  const [creating, setCreating] = useState(false);
  if (creating) {
    return <AddGroupForm scenario={scenario} update={update} close={close} title="New device group" kind="device" memberIds={[device.id]} />;
  }
  const deviceGroups = scenario.groups.filter((g) => g.kind === 'device');
  return (
    <>
      <PopTitle close={close}>Device groups</PopTitle>
      <PopSection>
        {deviceGroups.length === 0 && <p className="pop-empty">There are no device groups yet.</p>}
        {deviceGroups.map((group) => (
          <PopCheck
            key={group.id}
            checked={group.memberIds.includes(device.id)}
            onChange={() => update((s) => edit.toggleMember(s, group.id, device.id))}
          >
            {group.name || 'Unnamed group'}
          </PopCheck>
        ))}
        <PopRow tone="action" onClick={() => setCreating(true)}>
          New device group
        </PopRow>
      </PopSection>
    </>
  );
}

/** A user's card: their name, their user groups, a device for them, and the way out. */
function UserCard({
  user,
  scenario,
  update,
  close,
  onDeviceAdded,
}: {
  user: User;
  scenario: Scenario;
  update: Update;
  close: () => void;
  onDeviceAdded: (id: Id) => void;
}) {
  const [mode, setMode] = useState<'card' | 'device' | 'group'>('card');
  if (mode === 'device') return <AddDeviceForm scenario={scenario} update={update} close={close} userId={user.id} onAdded={onDeviceAdded} />;
  if (mode === 'group') {
    return <AddGroupForm scenario={scenario} update={update} close={close} title="New user group" kind="user" memberIds={[user.id]} />;
  }
  const userGroups = scenario.groups.filter((g) => g.kind === 'user');
  const hasDevices = scenario.devices.some((d) => d.userId === user.id);
  return (
    <>
      <PopName
        value={user.name}
        label="User's name"
        close={close}
        onChange={(name) => update((s) => renameUser(s, user.id, name), `name:${user.id}`)}
      />
      <PopSection title="User groups">
        {userGroups.length === 0 && <p className="pop-empty">There are no user groups yet.</p>}
        {userGroups.map((group) => (
          <PopCheck key={group.id} checked={group.memberIds.includes(user.id)} onChange={() => update((s) => edit.toggleMember(s, group.id, user.id))}>
            {group.name || 'Unnamed group'}
          </PopCheck>
        ))}
        <PopRow tone="action" onClick={() => setMode('group')}>
          New user group
        </PopRow>
      </PopSection>
      <PopSection>
        <PopRow tone="action" onClick={() => setMode('device')}>
          Add a device for {user.name || 'this user'}
        </PopRow>
        <PopRow
          tone="danger"
          note={hasDevices ? 'Their devices stay, with no primary user.' : undefined}
          onClick={() => {
            close();
            update((s) => edit.removeUser(s, user.id));
          }}
        >
          Remove {user.name || 'this user'}
        </PopRow>
      </PopSection>
    </>
  );
}

function DeviceWhy({
  device,
  result,
  scenario,
  reveal,
  update,
  onDuplicate,
  onClose,
}: {
  device: Device;
  result: DeviceResult;
  scenario: Scenario;
  /** The visitor just tapped or added the device, so bring its card into view. */
  reveal: boolean;
  update: Update;
  onDuplicate: () => void;
  onClose: () => void;
}) {
  // The device's name follows these changes for as long as nobody has typed one.
  const set = (patch: Partial<Device>) => update((s) => changeDevice(s, device.id, patch));
  const owner = scenario.users.find((u) => u.id === device.userId);
  const memberOf = scenario.groups.filter((g) => g.kind === 'device' && g.memberIds.includes(device.id));
  const kind = kindOf(device);

  const rules = result.steps.flatMap((step) => (step.ruleId ? [getRule(step.ruleId)] : []));
  const sources = rules
    .map((rule) => rule.source)
    .filter((source, index, all): source is RuleSource => !!source && all.findIndex((s) => s?.url === source.url) === index);
  const unverified = rules.filter((rule, index, all): rule is Rule => rule.confidence === 'unverified' && all.indexOf(rule) === index);

  const card = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const el = card.current;
    if (!reveal || !el) return;
    // Scroll no further than it takes to show the card, so the shelf stays in view where it can.
    // styles.css keeps the card clear of the shelf that is pinned to the top of a phone.
    const calm = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    el.scrollIntoView({ block: 'nearest', behavior: calm ? 'auto' : 'smooth' });
    // Only when the card first appears.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  return (
    <div ref={card} className={`why why-${statusOf(result, scenario).tone}`}>
      <div className="why-head">
        <DevicePicture form={formOf(device)} screen={screenOf(result)} payload={scenario.payload} />
        <h4>
          Why {device.name || 'this device'} {whyPhrase(result)}
        </h4>
        <button type="button" className="text-btn why-close" onClick={onClose}>
          Close
        </button>
      </div>
      <ol className="why-steps">
        {result.steps.map((step, index) => (
          <li key={index}>{step.text}</li>
        ))}
      </ol>
      {sources.length > 0 && (
        <p className="why-source">
          Microsoft Learn:{' '}
          {sources.map((source, index) => (
            <span key={source.url}>
              {index > 0 && ', '}
              <a href={source.url} target="_blank" rel="noreferrer">
                {source.label}
              </a>
            </span>
          ))}
        </p>
      )}
      {unverified.map((rule) => (
        <details key={rule.title} className="why-unverified">
          <summary>Not documented by Microsoft. Test it in a tenant.</summary>
          <p>{rule.statement}</p>
          {rule.howToVerify && <p>{rule.howToVerify}</p>}
        </details>
      ))}

      <h5 className="about-title">Change this device</h5>
      {/* A word and the key after it stay on one line together. */}
      <div className="about">
        <div className="about-line">
          <Popover trigger={device.name || 'Unnamed device'} triggerClass="token" ariaLabel="Rename this device">
            {(close) => (
              // The same top as a user's or a group's card: the name, to type over.
              <PopName
                value={device.name}
                label="Device name"
                select
                close={close}
                onChange={(name) => update((s) => changeDevice(s, device.id, { name }), `name:${device.id}`)}
              />
            )}
          </Popover>
          <span className="clause">
            <span>is</span>
            <Popover trigger={kind.phrase} triggerClass="token" ariaLabel={`${kind.label}, change what kind of device it is`} wide>
              {(close) => (
                <>
                  <PopTitle close={close}>What it is</PopTitle>
                  <KindPicker label="What it is" value={kind} onChange={(next) => next && update((s) => setKind(s, device.id, next))} />
                  <PlatformNote kind={kind} scenario={scenario} />
                  <p className="pop-note">Another kind brings its own model and OS version. They are under More properties.</p>
                </>
              )}
            </Popover>
          </span>
          <span className="clause">
            <span>with</span>
            <Popover trigger={OWNERSHIP_WORD[device.ownership]} triggerClass="token" ariaLabel={`${device.ownership} ownership, change it`}>
              {(close) => (
                <>
                  <PopTitle close={close}>Ownership</PopTitle>
                  <PopSection>
                    {OWNERSHIPS.map((ownership) => (
                      <PopRow key={ownership} selected={device.ownership === ownership} onClick={() => set({ ownership })}>
                        {ownership}
                      </PopRow>
                    ))}
                  </PopSection>
                </>
              )}
            </Popover>
            <span>ownership</span>
          </span>
        </div>
        <div className="about-line">
          <span className="clause">
            <span>Its primary user is</span>
            <Popover trigger={owner ? owner.name || 'Unnamed' : 'nobody'} triggerClass="token" ariaLabel="Change primary user">
              {(close) => (
                <>
                  <PopTitle close={close}>Primary user</PopTitle>
                  <PopSection>
                    {scenario.users.map((user) => (
                      <PopRow key={user.id} selected={device.userId === user.id} onClick={() => set({ userId: user.id })}>
                        {user.name || 'Unnamed'}
                      </PopRow>
                    ))}
                    <PopRow selected={!owner} note="A kiosk, shared or self-deploying device" onClick={() => set({ userId: null })}>
                      Nobody
                    </PopRow>
                  </PopSection>
                </>
              )}
            </Popover>
          </span>
          <span className="clause">
            <span>and it is in</span>
            <Popover
              trigger={memberOf.length > 0 ? memberOf.map((g) => g.name || 'Unnamed group').join(', ') : 'no device group'}
              triggerClass="token"
              ariaLabel="Change device groups"
              wide
            >
              {(close) => <DeviceGroupsPanel device={device} scenario={scenario} update={update} close={close} />}
            </Popover>
          </span>
        </div>
      </div>
      <div className="why-actions">
        <Popover trigger="More properties" triggerClass="text-btn" wide>
          {(close) => <PropertiesPanel device={device} update={update} close={close} />}
        </Popover>
        <button type="button" className="text-btn" onClick={onDuplicate}>
          Duplicate
        </button>
        <button
          type="button"
          className="text-btn"
          onClick={() => {
            onClose();
            update((s) => edit.removeDevice(s, device.id));
          }}
        >
          Remove
        </button>
      </div>
    </div>
  );
}

/**
 * On a narrow screen the shelf stays pinned to the top while the rest scrolls, so the screens
 * are in view when a key is pressed further down. Only while it is short enough to leave room.
 */
function usePinnedShelf(shelf: RefObject<HTMLElement | null>) {
  useEffect(() => {
    const el = shelf.current;
    if (!el) return;
    const narrow = window.matchMedia('(max-width: 759px)');
    const check = () => {
      const pin = narrow.matches && el.offsetHeight <= window.innerHeight * 0.5;
      el.dataset.pinned = String(pin);
      document.documentElement.style.setProperty('--pinned', pin ? `${el.offsetHeight}px` : '0px');
    };
    const observer = new ResizeObserver(check);
    observer.observe(el);
    window.addEventListener('resize', check);
    check();
    return () => {
      observer.disconnect();
      window.removeEventListener('resize', check);
      document.documentElement.style.removeProperty('--pinned');
    };
  }, [shelf]);
}

interface Props {
  scenario: Scenario;
  result: ScenarioResult;
  /** Each device's status in the scenario as it was shared, to show what an edit changed. */
  before: Record<Id, string>;
  openId: Id | null;
  update: Update;
  onOpen: (id: Id | null) => void;
}

export function People({ scenario, result, before, openId, update, onOpen }: Props) {
  // The group that was just added: its key arrives with a small movement, so the eye finds it.
  const [fresh, setFresh] = useState<Id | null>(null);
  // The device the visitor just tapped or added, so its card is brought into view.
  const [reveal, setReveal] = useState<Id | null>(null);
  const shelf = useRef<HTMLElement>(null);
  usePinnedShelf(shelf);

  const resultOf = new Map(result.devices.map((r) => [r.deviceId, r]));
  const orderOf = new Map(scenario.devices.map((d, index) => [d.id, index]));
  const userIds = new Set(scenario.users.map((u) => u.id));
  const userless = scenario.devices.filter((d) => !d.userId || !userIds.has(d.userId));
  const userGroups = scenario.groups.filter((g) => g.kind === 'user');
  const groups = madeGroups(scenario);
  const { included } = assignedGroups(scenario);

  const open = (id: Id | null) => {
    setReveal(id);
    onOpen(id);
  };
  const duplicate = (deviceId: Id) => {
    const id = edit.newId('d', scenario.devices);
    update((s) => copyDevice(s, deviceId, id));
    open(id);
  };

  const tile = (device: Device) => {
    const deviceResult = resultOf.get(device.id);
    if (!deviceResult) return null;
    const isOpen = openId === device.id;
    const status = statusOf(deviceResult, scenario);
    const was = before[device.id];
    const form = formOf(device);
    return (
      <li key={device.id} className={`tile tile-${form}${isOpen ? ' is-open' : ''}`}>
        <button type="button" className="tile-btn" aria-expanded={isOpen} onClick={() => open(isOpen ? null : device.id)}>
          <span className="stage">
            <DevicePicture form={form} screen={screenOf(deviceResult)} payload={scenario.payload} order={orderOf.get(device.id) ?? 0} />
          </span>
          <span className="tile-name">{device.name || 'Unnamed device'}</span>
          <StatusLabel status={status} />
          {status.reason && <span className="status-note">{status.reason}</span>}
          {was && was !== status.label && <span className="status-note status-was">was: {was}</span>}
        </button>
      </li>
    );
  };

  const person = (user: User) => {
    const devices = scenario.devices.filter((d) => d.userId === user.id);
    const memberOf = userGroups.filter((g) => g.memberIds.includes(user.id));
    return (
      <div key={user.id} className="person">
        <div className="person-head">
          <Popover trigger={user.name || 'Unnamed user'} triggerClass="token person-name" ariaLabel={`${user.name || 'Unnamed user'}, change user`} wide>
            {(close) => <UserCard user={user} scenario={scenario} update={update} close={close} onDeviceAdded={open} />}
          </Popover>
          {memberOf.length > 0 && <span className="person-note">in {memberOf.map((g) => g.name || 'Unnamed group').join(', ')}</span>}
        </div>
        <ul className="shelf">
          {devices.map(tile)}
          {devices.length === 0 && (
            // An empty place on the shelf, where their first device can stand.
            <li className="tile tile-empty">
              <Popover
                trigger={
                  <>
                    <span className="stage">
                      <span className="slot" aria-hidden="true">
                        +
                      </span>
                    </span>
                    <span className="tile-name">Add a device</span>
                  </>
                }
                triggerClass="tile-btn tile-add"
                ariaLabel={`Add a device for ${user.name || 'this user'}`}
                wide
              >
                {(close) => <AddDeviceForm scenario={scenario} update={update} close={close} userId={user.id} onAdded={open} />}
              </Popover>
            </li>
          )}
        </ul>
      </div>
    );
  };

  const opened = scenario.devices.find((d) => d.id === openId);
  const openedResult = opened && resultOf.get(opened.id);

  return (
    <>
      <p className="hint people-hint">Grouped by primary user. A lit screen gets it. Tap a device to see why, or to change it.</p>

      {/* Every device as big as the row allows: --n is how much room they need at their smallest. */}
      <section ref={shelf} className="people" aria-label="Who gets it" tabIndex={-1} style={{ '--n': shelfUnits(scenario) } as CSSProperties}>
        {scenario.users.map(person)}
        {userless.length > 0 && (
          <div className="person">
            <div className="person-head">
              <h3>No primary user</h3>
            </div>
            <ul className="shelf">{userless.map(tile)}</ul>
          </div>
        )}
      </section>

      <div className="people-actions">
        <Popover trigger="Add a user" triggerClass="text-btn" wide>
          {(close) => <AddUserForm scenario={scenario} update={update} close={close} onAdded={(deviceId) => deviceId && open(deviceId)} />}
        </Popover>
        <Popover trigger="Add a device" triggerClass="text-btn" wide>
          {(close) => <AddDeviceForm scenario={scenario} update={update} close={close} onAdded={open} />}
        </Popover>
        <Popover trigger="Add a group" triggerClass="text-btn" wide>
          {(close) => <AddGroupForm scenario={scenario} update={update} close={close} onAdded={setFresh} />}
        </Popover>
      </div>

      {/* Every group somebody made, used in the assignment or not. The same keys as in the sentence. */}
      {groups.length > 0 && (
        <section className="groups" aria-labelledby="groups-title">
          <h3 id="groups-title" className="groups-title">
            Groups
          </h3>
          <ul className="groups-list">
            {groups.map((view) => {
              // An exclusion that does less than it looks like is said here too, in the colour it has everywhere else.
              const flag = view.assignment?.mode === 'exclude' ? exclusionFlag(view, included) : null;
              return (
                <li key={view.id} className={fresh === view.id ? 'group-item is-new' : 'group-item'}>
                  <GroupKey view={view} scenario={scenario} update={update} odd={flag !== null} />
                  <span className="group-note">
                    <strong>{kindWords(view)}</strong>
                    <span className={flag ? 'group-note-odd' : undefined}>{roleNote(view, flag)}</span>
                  </span>
                </li>
              );
            })}
          </ul>
        </section>
      )}

      {opened && openedResult && (
        <DeviceWhy
          key={opened.id}
          device={opened}
          result={openedResult}
          scenario={scenario}
          reveal={reveal === opened.id}
          update={update}
          onDuplicate={() => duplicate(opened.id)}
          onClose={() => open(null)}
        />
      )}
    </>
  );
}
