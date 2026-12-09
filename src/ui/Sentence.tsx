// The scenario, written as a sentence: "Assign [Contoso Expenses] to [All users] as [Required]
// with [no filter], except [Personal devices]." Every raised word is a key that opens a card.
// Each part has a line of its own. Its first word stands in a margin, so all keys start on one
// line, and one plain line under it says what the key holds: a group's type, because the type
// decides whether an exclusion works, and who is in it. A group has the same key, with the same
// card, in the row of groups under the shelf.

import type { Update } from '../App';
import { FILTER_PROPERTIES, formatOp, parseFilter } from '../engine/filterParser';
import { INTENT_LABEL } from '../engine/intents';
import { useState, type ReactNode } from 'react';
import { ALL_DEVICES, ALL_USERS, INTENTS, PLATFORMS, type Id, type Intent, type PayloadKind, type Platform, type Scenario } from '../engine/model';
import * as edit from '../state/mutations';
import { AddGroupForm } from './AddForms';
import { AppIcon } from './DevicePicture';
import { GroupKey } from './GroupKey';
import { assignedGroups, viewGroup, type GroupView } from './groups';
import { Choices, PopName, PopRow, PopSection, PopTitle, Popover, onEnter } from './Popover';
import { describeFilter, exclusionFlag, groupCaption, kindWords } from './words';

const KIND_OPTIONS: Array<{ value: PayloadKind; label: string }> = [
  { value: 'app', label: 'App' },
  { value: 'policy', label: 'Policy' },
];
const PLATFORM_OPTIONS: Array<{ value: Platform; label: string }> = PLATFORMS.map((platform) => ({ value: platform, label: platform }));

const INTENT_MEANS: Record<Intent, string> = {
  required: 'Installs on its own.',
  available: 'Shows in Company Portal. The user chooses.',
  availableWithoutEnrollment: 'Offered to users whose devices are not enrolled.',
  uninstall: 'Removes the app.',
};

function membersNote(view: GroupView): string {
  if (view.builtIn) return `${kindWords(view)}, every ${view.kind}`;
  const count = view.members.length;
  const noun = view.kind === 'user' ? (count === 1 ? 'user' : 'users') : count === 1 ? 'device' : 'devices';
  return `${kindWords(view)}, ${count} ${noun}`;
}

/** Groups that can be put on a line: the built-in ones (included lines only) and any group not used yet. */
function candidates(scenario: Scenario, role: 'include' | 'exclude'): GroupView[] {
  const ids = [...(role === 'include' ? [ALL_USERS, ALL_DEVICES] : []), ...scenario.groups.map((g) => g.id)];
  return ids
    .map((id) => viewGroup(scenario, id))
    .filter((view): view is GroupView => view !== null && view.assignment === null);
}

function PayloadPanel({ scenario, update, close }: { scenario: Scenario; update: Update; close: () => void }) {
  const { payload } = scenario;
  return (
    <>
      <PopName
        value={payload.name}
        label={payload.kind === 'app' ? 'App name' : 'Policy name'}
        close={close}
        onChange={(name) => update((s) => edit.updatePayload(s, { name }), 'name:payload')}
      />
      <PopSection title="Kind">
        <Choices label="Kind" value={payload.kind} options={KIND_OPTIONS} onChange={(kind) => update((s) => edit.updatePayload(s, { kind }))} />
      </PopSection>
      <PopSection title="Platform">
        <Choices
          label="Platform"
          value={payload.platform}
          options={PLATFORM_OPTIONS}
          onChange={(platform) => update((s) => edit.updatePayload(s, { platform }))}
        />
      </PopSection>
    </>
  );
}

function IntentPanel({ view, title, update, close }: { view: GroupView; title: string; update: Update; close: () => void }) {
  return (
    <>
      <PopTitle close={close}>{title}</PopTitle>
      <PopSection>
        {INTENTS.map((intent) => (
          <PopRow
            key={intent}
            selected={view.assignment?.intent === intent}
            note={INTENT_MEANS[intent]}
            onClick={() => update((s) => edit.patchAssignmentOf(s, view.id, { intent }))}
          >
            {INTENT_LABEL[intent]}
          </PopRow>
        ))}
      </PopSection>
    </>
  );
}

function FilterPanel({
  view,
  scenario,
  update,
  close,
}: {
  view: GroupView;
  scenario: Scenario;
  update: Update;
  close: () => void;
}) {
  const { filter, assignment } = view;
  if (!assignment) return null;
  const parsed = filter ? parseFilter(filter.rule) : null;
  const use = (filterId: Id | null) => update((s) => edit.patchAssignmentOf(s, view.id, { filterId }));
  return (
    <>
      <PopTitle close={close}>Filter</PopTitle>
      <p className="pop-note pop-note-lead">A filter picks devices by a property, such as ownership or model.</p>
      <PopSection>
        <PopRow selected={!filter} note="Every device the group reaches" onClick={() => use(null)}>
          No filter
        </PopRow>
        {scenario.filters.map((option) => (
          <PopRow key={option.id} selected={option.id === filter?.id} note={describeFilter(option.rule) ?? undefined} onClick={() => use(option.id)}>
            {option.name || 'Unnamed filter'}
          </PopRow>
        ))}
      </PopSection>
      <PopSection>
        <PopRow
          tone="action"
          onClick={() => {
            const id = edit.newId('f', scenario.filters);
            update((s) => edit.patchAssignmentOf(edit.addFilter(s, id), view.id, { filterId: id }));
          }}
        >
          New filter
        </PopRow>
      </PopSection>

      {filter && parsed && (
        <>
          <PopSection title="What it does here">
            <PopRow
              selected={assignment.filterMode === 'include'}
              note="Intune: include filtered devices"
              onClick={() => update((s) => edit.patchAssignmentOf(s, view.id, { filterMode: 'include' }))}
            >
              Keeps only devices that match
            </PopRow>
            <PopRow
              selected={assignment.filterMode === 'exclude'}
              note="Intune: exclude filtered devices"
              onClick={() => update((s) => edit.patchAssignmentOf(s, view.id, { filterMode: 'exclude' }))}
            >
              Leaves out devices that match
            </PopRow>
          </PopSection>

          <PopSection title="Name">
            <input
              className="pop-input"
              value={filter.name}
              aria-label="Filter name"
              maxLength={120}
              onKeyDown={onEnter(close)}
              onChange={(e) => update((s) => edit.updateFilter(s, filter.id, { name: e.target.value }), `name:${filter.id}`)}
            />
          </PopSection>

          <PopSection title="Rule">
            <textarea
              className="pop-input pop-rule"
              value={filter.rule}
              rows={3}
              spellCheck={false}
              autoCapitalize="off"
              autoCorrect="off"
              aria-label="Filter rule"
              aria-invalid={!parsed.ok}
              onChange={(e) => update((s) => edit.updateFilter(s, filter.id, { rule: e.target.value }), `rule:${filter.id}`)}
            />
          </PopSection>
          <p className={parsed.ok ? 'pop-note' : 'pop-note pop-note-bad'} aria-live="polite">
            {parsed.ok ? `In words: ${describeFilter(filter.rule)}.` : parsed.error}
          </p>
          <details className="pop-more">
            <summary className="text-btn">
              <span className="pop-more-show">Show properties and operators</span>
              <span className="pop-more-hide">Hide properties and operators</span>
            </summary>
            <table className="reference">
              <tbody>
                {FILTER_PROPERTIES.map((property) => (
                  <tr key={property.name}>
                    <th scope="row">
                      <code>device.{property.name}</code>
                      <span>{property.hint}</span>
                    </th>
                    <td>
                      <code>{property.ops.map(formatOp).join(' ')}</code>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </details>
        </>
      )}
    </>
  );
}

function AddGroupPanel({
  role,
  scenario,
  update,
  close,
}: {
  role: 'include' | 'exclude';
  scenario: Scenario;
  update: Update;
  close: () => void;
}) {
  const [creating, setCreating] = useState(false);
  if (creating) {
    // An exclusion only works against an included group of the same type, so it starts as that type.
    const startKind = role === 'exclude' ? (assignedGroups(scenario).included[0]?.kind ?? 'user') : 'user';
    return <AddGroupForm scenario={scenario} update={update} close={close} title="New group" startKind={startKind} role={role} />;
  }
  const options = candidates(scenario, role);
  const add = (groupId: Id) => {
    close();
    update((s) => edit.setRole(s, groupId, role));
  };
  return (
    <>
      <PopTitle close={close}>{role === 'include' ? 'Include a group' : 'Exclude a group'}</PopTitle>
      <p className="pop-note pop-note-lead">
        {role === 'include' ? 'Its members get what you assign.' : 'An exclusion only works against included groups of the same type.'}
      </p>
      {/* Each group to pick from says at its end what a press does. Making a new one is a button under them. */}
      {options.length > 0 && (
        <PopSection>
          {options.map((option) => (
            <PopRow key={option.id} note={membersNote(option)} does={role === 'include' ? 'Include' : 'Exclude'} onClick={() => add(option.id)}>
              {option.name}
            </PopRow>
          ))}
        </PopSection>
      )}
      <PopSection>
        {options.length === 0 && <p className="pop-empty">{role === 'include' ? 'Every group is in the assignment already.' : 'There is no group to exclude yet.'}</p>}
        <PopRow tone="action" onClick={() => setCreating(true)}>
          New group
        </PopRow>
      </PopSection>
    </>
  );
}

/**
 * One clause of the sentence. Where there is room its first word stands in the margin, so the
 * keys of every clause start on one line; on a narrow screen the word runs in before the keys.
 */
function Clause({ lead, notes, children }: { lead: string; notes?: ReactNode; children: ReactNode }) {
  return (
    <div className="sen-row">
      <div className="sen-words">
        <span className="sen-lead">{lead}</span>
        {children}
      </div>
      {notes}
    </div>
  );
}

export function Sentence({ scenario, update }: { scenario: Scenario; update: Update }) {
  const { payload } = scenario;
  const isApp = payload.kind === 'app';
  const { included, excluded } = assignedGroups(scenario);
  const includedIntents = new Set(included.map((g) => g.assignment?.intent));

  const intentToken = (view: GroupView, title: string) =>
    view.assignment && (
      <Popover trigger={INTENT_LABEL[view.assignment.intent]} triggerClass="token" ariaLabel={`${INTENT_LABEL[view.assignment.intent]}, change intent`}>
        {(close) => <IntentPanel view={view} title={title} update={update} close={close} />}
      </Popover>
    );

  return (
    <section className="sentence" aria-label="The assignment">
      <p className="hint">Press a raised word to change it, and watch the screens.</p>

      <div className="sen">
        <Clause
          lead="Assign"
          notes={
            <p className="sen-note">
              {/^[aeio]/i.test(payload.platform) ? 'An' : 'A'} {payload.platform} {payload.kind}.
            </p>
          }
        >
          <Popover
            trigger={
              <>
                {/* The same icon that shows up on a screen that gets it. */}
                <AppIcon payload={payload} />
                <span>{payload.name || (isApp ? 'an app' : 'a policy')}</span>
              </>
            }
            triggerClass="token token-payload"
            ariaLabel={`${payload.name}, ${payload.platform} ${payload.kind}, change what is assigned`}
          >
            {(close) => <PayloadPanel scenario={scenario} update={update} close={close} />}
          </Popover>
        </Clause>

        {included.length === 0 && (
          <Clause lead="to" notes={<p className="sen-note">Nothing is included yet, so nobody gets it.</p>}>
            <Popover trigger="choose a group" triggerClass="token" ariaLabel="Choose a group to include" wide>
              {(close) => <AddGroupPanel role="include" scenario={scenario} update={update} close={close} />}
            </Popover>
          </Clause>
        )}

        {included.map((view, index) => {
          const filterWords = view.filter ? describeFilter(view.filter.rule) : null;
          return (
            // A group and its filter belong together, so they stand closer than two clauses do.
            <div key={view.assignment?.id ?? view.id} className="sen-set">
              <Clause lead={index === 0 ? 'to' : 'and to'} notes={<p className="sen-note">{groupCaption(view)}</p>}>
                {/* The card of a group's key closes when the group changes sides or leaves. */}
                <GroupKey view={view} scenario={scenario} update={update} inSentence />
                {isApp && (
                  <span className="clause">
                    <span>as</span>
                    {intentToken(view, 'Intent')}
                  </span>
                )}
              </Clause>
              {/* The filter has a line of its own: "with [no filter]", "if [Corporate only] matches". */}
              <Clause
                lead={!view.filter ? 'with' : view.assignment?.filterMode === 'exclude' ? 'unless' : 'if'}
                notes={
                  view.filter && (
                    <p className="sen-note">
                      {filterWords ? (
                        `Filter for devices where ${filterWords}.`
                      ) : (
                        <>
                          Filter with the rule <code>{view.filter.rule}</code>.
                        </>
                      )}
                    </p>
                  )
                }
              >
                <span className="clause">
                  <Popover
                    trigger={view.filter ? view.filter.name || 'a filter' : 'no filter'}
                    triggerClass="token"
                    ariaLabel={view.filter ? `${view.filter.name}, change filter` : 'No filter, add a filter'}
                    wide
                  >
                    {(close) => <FilterPanel view={view} scenario={scenario} update={update} close={close} />}
                  </Popover>
                  {view.filter && <span>matches</span>}
                </span>
              </Clause>
            </div>
          );
        })}

        {excluded.map((view) => {
          const flag = exclusionFlag(view, included);
          const other = view.kind === 'user' ? 'device' : 'user';
          // The intent only needs saying when it could be ambiguous.
          const showIntent = isApp && view.assignment && (includedIntents.size > 1 || !includedIntents.has(view.assignment.intent));
          return (
            <Clause
              key={view.assignment?.id ?? view.id}
              lead="except"
              notes={
                <>
                  {/* What the key holds comes first, like under every other key. Then what is odd about it. */}
                  <p className="sen-note">{groupCaption(view)}</p>
                  {flag && (
                    <p className="sen-note sen-note-odd">
                      {flag === 'Ignored'
                        ? `No effect: a ${view.kind} group cannot be taken out of a ${other} group.`
                        : `No effect on the included ${other} groups: only ${view.kind} groups are narrowed.`}
                    </p>
                  )}
                </>
              }
            >
              {/* When the exclusion does less than it looks like, its key carries a lamp in the odd colour. */}
              <GroupKey view={view} scenario={scenario} update={update} inSentence odd={flag !== null} />
              {showIntent && (
                <span className="clause">
                  <span>from</span>
                  {intentToken(view, 'Excluded from')}
                </span>
              )}
            </Clause>
          );
        })}

        {/* Where the sentence can grow. The buttons stand on the same line as the keys. */}
        <div className="sen-row">
          <div className="sen-add">
            <Popover trigger="Include a group" triggerClass="text-btn" wide>
              {(close) => <AddGroupPanel role="include" scenario={scenario} update={update} close={close} />}
            </Popover>
            <Popover trigger="Exclude a group" triggerClass="text-btn" wide>
              {(close) => <AddGroupPanel role="exclude" scenario={scenario} update={update} close={close} />}
            </Popover>
          </div>
        </div>
      </div>
    </section>
  );
}
