import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { evaluateScenario } from './engine/evaluate';
import type { Id, Scenario } from './engine/model';
import { blankScenario, cloneScenario, DEFAULT_PRESET_ID, findPreset } from './presets';
import { NO_PAST, addedBy, remember, removedBy, stepBack, type Past, type Step } from './state/history';
import { readHash, writeHash } from './state/share';
import { BLANK, ExamplesDialog } from './ui/ExamplesDialog';
import { People } from './ui/People';
import { PopRow, PopSection, PopTitle, Popover } from './ui/Popover';
import { Sentence } from './ui/Sentence';
import { useTheme } from './ui/theme';
import { findingOf, isSurprise, statusOf, summaryText } from './ui/words';

interface Loaded {
  scenario: Scenario;
  /** Set while the scenario is an unmodified example. */
  presetId: string | null;
  /** The scenario as it was opened, so edits can be shown and undone. */
  shared: Scenario;
  /** The example it was opened as, if any. */
  sharedPresetId: string | null;
  /** The scenario before each edit, for Undo. */
  past: Past;
  /** True when the last change was an edit made on the page, not an undo or a newly opened scenario. */
  edited: boolean;
}

/**
 * Changes the scenario. Typing passes a tag that names the field, so the letters of one name are
 * one step to undo.
 */
export type Update = (fn: (scenario: Scenario) => Scenario, tag?: string) => void;

/** What Undo goes back to. */
const snapshot = ({ scenario, presetId, shared, sharedPresetId }: Loaded): Step => ({ scenario, presetId, shared, sharedPresetId });

const opened = (scenario: Scenario, presetId: string | null): Loaded => ({
  scenario,
  presetId,
  shared: cloneScenario(scenario),
  sharedPresetId: presetId,
  past: NO_PAST,
  edited: false,
});

function loadPreset(id: string): Loaded | null {
  const preset = findPreset(id);
  return preset ? opened(cloneScenario(preset.scenario), preset.id) : null;
}

function loadFromHash(hash: string): Loaded | null {
  const state = readHash(hash);
  if (state.kind === 'scenario') return opened(state.scenario, null);
  if (state.kind === 'example') return loadPreset(state.id);
  return null;
}

/**
 * A shared link opens with the surprising device already explained. Not on a narrow screen:
 * there the card would push the sentence far down, and the paragraph under the headline says why.
 */
function surprisingDevice(scenario: Scenario): Id | null {
  if (!window.matchMedia('(min-width: 760px)').matches) return null;
  return evaluateScenario(scenario).devices.find(isSurprise)?.deviceId ?? null;
}

export default function App() {
  const [brokenLink, setBrokenLink] = useState(
    () => window.location.hash.length > 1 && loadFromHash(window.location.hash) === null,
  );
  const [state, setState] = useState<Loaded>(
    () => loadFromHash(window.location.hash) ?? loadPreset(DEFAULT_PRESET_ID)!,
  );
  const [openId, setOpenId] = useState<Id | null>(() => surprisingDevice(state.scenario));
  const [toast, setToast] = useState<{ text: string; undo: boolean } | null>(null);
  // The last message stays in place while the toast fades out.
  const lastToast = useRef({ text: '', undo: false });
  // Read out by a screen reader: every message, and what was just added.
  const [announced, setAnnounced] = useState('');
  const [theme, toggleTheme] = useTheme();
  const lastHash = useRef('');
  const toastTimer = useRef<number | undefined>(undefined);
  const examples = useRef<HTMLDialogElement>(null);

  const { scenario, presetId, shared } = state;
  const preset = findPreset(presetId);
  const result = useMemo(() => evaluateScenario(scenario), [scenario]);
  const finding = useMemo(() => findingOf(scenario, result, preset?.blurb ?? null), [scenario, result, preset]);
  const source = finding.source ?? preset?.source ?? null;

  const changed = useMemo(() => JSON.stringify(scenario) !== JSON.stringify(shared), [scenario, shared]);
  const before = useMemo<Record<Id, string>>(() => {
    if (!changed) return {};
    return Object.fromEntries(
      evaluateScenario(shared).devices.map((r) => [r.deviceId, statusOf(r, shared).label]),
    );
  }, [shared, changed]);

  const update = useCallback<Update>((fn, tag) => {
    const now = Date.now();
    setState((prev) => {
      const next = fn(prev.scenario);
      if (next === prev.scenario) return prev;
      return { ...prev, scenario: next, presetId: null, past: remember(prev.past, snapshot(prev), tag, now), edited: true };
    });
  }, []);

  const undo = useCallback(() => {
    // The message goes away with its button, so focus moves on to the shelf.
    if (document.activeElement?.closest('.toast')) document.querySelector<HTMLElement>('.people')?.focus({ preventScroll: true });
    setToast(null);
    setState((prev) => {
      const back = stepBack(prev.past);
      return back ? { ...prev, ...back.step, past: back.past, edited: false } : prev;
    });
  }, []);

  const say = useCallback((text: string, withUndo = false) => {
    lastToast.current = { text, undo: withUndo };
    setToast(lastToast.current);
    setAnnounced(text);
    window.clearTimeout(toastTimer.current);
    toastTimer.current = window.setTimeout(() => setToast(null), withUndo ? 10000 : 2400);
  }, []);

  // Taking something away happens at once, so say what went and offer to bring it back.
  const seen = useRef(scenario);
  useEffect(() => {
    const was = seen.current;
    seen.current = scenario;
    if (was === scenario) return;
    const gone = state.edited ? removedBy(was, scenario) : null;
    if (gone) {
      say(gone, true);
      // The button that did it is gone with the card it was on. Focus goes to the shelf, not nowhere.
      if (document.activeElement === document.body) document.querySelector<HTMLElement>('.people')?.focus({ preventScroll: true });
    } else if (state.edited) {
      // An older offer to undo would now undo this edit instead.
      setToast((shown) => (shown?.undo ? null : shown));
      const added = addedBy(was, scenario);
      if (added) setAnnounced(added);
    }
    // Only when the scenario changes.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [scenario]);

  // Ctrl+Z (Cmd+Z on a Mac) takes back the last change. In a text field it stays the field's own undo.
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (!(event.ctrlKey || event.metaKey) || event.shiftKey || event.altKey || event.key.toLowerCase() !== 'z') return;
      const target = event.target instanceof HTMLElement ? event.target : null;
      if (target && (target.isContentEditable || ['INPUT', 'TEXTAREA', 'SELECT'].includes(target.tagName))) return;
      event.preventDefault();
      undo();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [undo]);

  const replace = useCallback((next: Loaded) => {
    setToast(null);
    setState(next);
    setOpenId(surprisingDevice(next.scenario));
    setBrokenLink(false);
  }, []);

  // Keep the link in step with the scenario, so the address bar is always shareable.
  useEffect(() => {
    const hash = writeHash(state);
    lastHash.current = hash;
    const timer = window.setTimeout(() => {
      if (window.location.hash !== hash) window.history.replaceState(null, '', hash);
    }, 200);
    return () => window.clearTimeout(timer);
  }, [state]);

  // Load a scenario when the link changes under us (Back button, pasted link).
  useEffect(() => {
    const onHashChange = () => {
      if (window.location.hash === lastHash.current) return;
      const next = loadFromHash(window.location.hash);
      if (next) replace(next);
      else setBrokenLink(true);
    };
    window.addEventListener('hashchange', onHashChange);
    return () => window.removeEventListener('hashchange', onHashChange);
  }, [replace]);

  useEffect(() => {
    document.title = `${finding.headline} · WhoGetsIt`;
  }, [finding.headline]);

  useEffect(() => () => window.clearTimeout(toastTimer.current), []);

  const choose = (value: string) => {
    const next = value === BLANK ? opened(blankScenario(), null) : loadPreset(value);
    if (!next) return;
    // Leave the current scenario in the history, so Back brings it back.
    window.history.replaceState(null, '', writeHash(state));
    const hash = writeHash(next);
    window.history.pushState(null, '', hash);
    lastHash.current = hash;
    // Undo brings it back as well, with everything that could be undone before.
    replace({ ...next, past: remember(state.past, snapshot(state), undefined, Date.now()) });
    if (changed) say('Opened another scenario', true);
  };

  // Back to the scenario as it was opened. Undo takes this back like any other change.
  const reset = () => {
    const now = Date.now();
    setToast(null);
    setState((prev) => ({
      ...prev,
      scenario: cloneScenario(prev.shared),
      presetId: prev.sharedPresetId,
      past: remember(prev.past, snapshot(prev), undefined, now),
      edited: false,
    }));
    setOpenId(surprisingDevice(shared));
  };

  const copy = async (text: string, done: string) => {
    try {
      await navigator.clipboard.writeText(text);
      say(done);
    } catch {
      window.prompt('Copy this:', text);
    }
  };
  const link = () => `${window.location.origin}${window.location.pathname}${writeHash(state)}`;

  return (
    <div className="app">
      <header className="top">
        <span className="wordmark">
          <span className="wordmark-screen" aria-hidden="true" />
          WhoGetsIt
        </span>
        <nav className="top-actions" aria-label="Scenario">
          {/* Underlined, not a button: it goes to another page. */}
          <a className="top-link" href="about">
            About
          </a>
          <button type="button" className="text-btn" onClick={() => examples.current?.showModal()}>
            Examples
          </button>
          {state.past.steps.length > 0 && (
            <button type="button" className="text-btn" title="Take back the last change (Ctrl+Z)" onClick={undo}>
              Undo
            </button>
          )}
          {changed && (
            <button type="button" className="text-btn" title="Back to how this scenario was opened" onClick={reset}>
              Reset
            </button>
          )}
          <Popover trigger="Share" triggerClass="text-btn">
            {(close) => (
              <>
                <PopTitle close={close}>Share this scenario</PopTitle>
                <PopSection>
                  <PopRow
                    tone="action"
                    note="Opens exactly what you see here."
                    onClick={() => {
                      close();
                      void copy(link(), 'Link copied');
                    }}
                  >
                    Copy link
                  </PopRow>
                  <PopRow
                    tone="action"
                    note="The finding, the assignment and each device as plain text, for a chat or an email."
                    onClick={() => {
                      close();
                      void copy(summaryText(scenario, result, link()), 'Summary copied');
                    }}
                  >
                    Copy summary
                  </PopRow>
                </PopSection>
              </>
            )}
          </Popover>
        </nav>
      </header>

      {brokenLink && (
        <p className="notice" role="status">
          That link could not be read, so an example is shown instead.{' '}
          <button type="button" className="text-btn" onClick={() => setBrokenLink(false)}>
            Dismiss
          </button>
        </p>
      )}

      {/* Two columns on a wide screen: the words on the left, the screens on the right. On a narrow
          one the columns dissolve and the parts are put in reading order (see styles.css). */}
      <main className="layout">
        <div className="col">
          <h1 className="headline" aria-live="polite">
            {finding.headline}
          </h1>

          <section className="lede">
            <p className="finding-body">
              {finding.alert && <strong className="alert">{finding.alert} </strong>}
              {finding.body}
              {finding.advice && <> {finding.advice}</>}
              {!finding.documented && ' Part of this is not documented by Microsoft, so test it in a tenant before you rely on it.'}
            </p>
            {((finding.advice && preset?.fixId) || (finding.documented && source)) && (
              <p className="finding-links">
                {finding.advice && preset?.fixId && (
                  <button type="button" className="text-btn" onClick={() => choose(preset.fixId!)}>
                    See the fix
                  </button>
                )}
                {finding.documented && source && (
                  <a href={source.url} target="_blank" rel="noreferrer">
                    Documented by Microsoft
                  </a>
                )}
              </p>
            )}
          </section>

          <Sentence scenario={scenario} update={update} />
        </div>

        <div className="col">
          <People scenario={scenario} result={result} before={before} openId={openId} update={update} onOpen={setOpenId} />
        </div>
      </main>

      <footer className="foot">
        <p>
          A simulation with made-up names. Nothing here reads a real tenant, and a scenario lives only in its link.
          “Gets it” means Intune assigns it to the device; whether it then installs is a separate matter. The rules
          follow Microsoft Learn as read on 30 November 2026. A community project, not affiliated with Microsoft.
        </p>
        <p>
          Free and open source, version {__APP_VERSION__}. <a href="about">About WhoGetsIt</a>: who made it, how it
          handles your data, what it does not model, and its license.
        </p>
        <button type="button" className="text-btn text-btn-small" onClick={toggleTheme}>
          {theme === 'light' ? 'Switch to dark' : 'Switch to light'}
        </button>
      </footer>

      <ExamplesDialog ref={examples} current={presetId} onChoose={choose} />
      {/* The message as it is seen. A screen reader gets it from the line below, which is always there. */}
      <div className={toast ? 'toast is-shown' : 'toast'} data-outside-click="keep">
        <span>{(toast ?? lastToast.current).text}</span>
        {(toast ?? lastToast.current).undo && (
          <button type="button" className="toast-btn" onClick={undo}>
            Undo
          </button>
        )}
      </div>
      <p className="sr-only" role="status">
        {announced}
      </p>
    </div>
  );
}
