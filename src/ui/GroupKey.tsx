// A group's key, and the one card behind it. The same key stands in the sentence and in the row
// of groups under the shelf, so a group is changed the same way wherever it is met.

import type { Update } from '../App';
import type { Scenario } from '../engine/model';
import * as edit from '../state/mutations';
import { GROUP_KIND_OPTIONS, ROLE_OPTIONS, exclusionNote, memberNote } from './AddForms';
import type { GroupView } from './groups';
import { Choices, PopCheck, PopName, PopRow, PopSection, PopTitle, Popover } from './Popover';
import { kindTag } from './words';

function GroupCard({
  view,
  scenario,
  update,
  close,
  inSentence,
}: {
  view: GroupView;
  scenario: Scenario;
  update: Update;
  close: () => void;
  inSentence: boolean;
}) {
  const { group } = view;
  const role = edit.roleOf(scenario, view.id);
  const setRole = (next: edit.Role) => {
    // In the sentence the key sits on the line that is about to move or go, so the card goes with it.
    if (inSentence) close();
    update((s) => edit.setRole(s, view.id, next));
  };

  if (!group) {
    return (
      <>
        <PopTitle close={close}>{view.name}</PopTitle>
        <p className="pop-note pop-note-lead">
          Built-in {view.kind} group. Every {view.kind} is in it, and it can be included but not excluded.
        </p>
        <PopSection>
          <PopRow tone="action" onClick={() => setRole('none')}>
            Remove from the assignment
          </PopRow>
        </PopSection>
      </>
    );
  }

  const pool: Array<{ id: string; name: string }> = view.kind === 'user' ? scenario.users : scenario.devices;
  const flag = role === 'exclude' ? exclusionNote(scenario, view.kind, view.id) : null;

  return (
    <>
      <PopName
        value={group.name}
        label="Group name"
        close={close}
        onChange={(name) => update((s) => edit.updateGroup(s, group.id, { name }), `name:${group.id}`)}
      />
      <PopSection title="Type">
        <Choices
          label="Type"
          value={group.kind}
          options={GROUP_KIND_OPTIONS}
          onChange={(kind) => update((s) => edit.updateGroup(s, group.id, { kind }))}
        />
        {/* Always one line, so the list of members under it stays where it is when the first one is ticked. */}
        <p className="pop-note">
          {group.memberIds.length > 0 ? 'Changing the type empties the group.' : view.kind === 'user' ? 'Its members are users.' : 'Its members are devices.'}
        </p>
      </PopSection>
      <PopSection title="Members">
        {pool.length === 0 && <p className="pop-empty">{view.kind === 'user' ? 'There are no users yet.' : 'There are no devices yet.'}</p>}
        {pool.map((item) => (
          <PopCheck
            key={item.id}
            checked={group.memberIds.includes(item.id)}
            note={memberNote(scenario, view.kind, item.id)}
            onChange={() => update((s) => edit.toggleMember(s, group.id, item.id))}
          >
            {item.name || 'Unnamed'}
          </PopCheck>
        ))}
      </PopSection>
      <PopSection title="In the assignment">
        <Choices label="In the assignment" value={role} options={ROLE_OPTIONS} onChange={setRole} />
        {flag && <p className="pop-note pop-note-bad">{flag}</p>}
      </PopSection>
      <PopSection>
        <PopRow
          tone="danger"
          note={role === 'none' ? undefined : 'Also takes it out of the assignment.'}
          onClick={() => {
            close();
            update((s) => edit.removeGroup(s, group.id));
          }}
        >
          Delete group
        </PopRow>
      </PopSection>
    </>
  );
}

/**
 * A group's key. Its type is written in the line under it, because the type decides whether an
 * exclusion works. `odd` is for an exclusion that does nothing: the key gets a lamp in the odd colour.
 */
export function GroupKey({
  view,
  scenario,
  update,
  inSentence = false,
  odd = false,
}: {
  view: GroupView;
  scenario: Scenario;
  update: Update;
  inSentence?: boolean;
  odd?: boolean;
}) {
  return (
    <Popover
      trigger={view.name}
      triggerClass={odd ? 'token is-odd' : 'token'}
      ariaLabel={`${view.name}, ${kindTag(view)}, change group`}
      wide
    >
      {(close) => <GroupCard view={view} scenario={scenario} update={update} close={close} inSentence={inSentence} />}
    </Popover>
  );
}
