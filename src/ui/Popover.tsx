// The one way to change anything: press a key and a small list opens. On a wide screen it
// is a popover next to the word; on a phone the same panel slides up as a sheet (see styles.css).
// Built on the browser's own popover, so outside clicks and Escape close it without a library.

import { useEffect, useId, useRef, useState, type CSSProperties, type KeyboardEvent, type ReactNode } from 'react';

const NARROW = '(max-width: 640px)';

/** The room a wide card keeps below itself when it opens, in pixels. */
const SPARE = 110;

/** True where typing is the easy thing to do. On a touch screen a focused field brings up the keyboard, which covers the card. */
export const canType = (): boolean => window.matchMedia('(hover: hover) and (pointer: fine)').matches;

/**
 * Enter finishes a card. The key stops here: otherwise it would go on to press the button that
 * focus returns to when the card closes, and open the card again.
 */
export function onEnter(done: () => void) {
  return (event: KeyboardEvent<HTMLElement>) => {
    if (event.key !== 'Enter' || event.nativeEvent.isComposing) return;
    event.preventDefault();
    done();
  };
}

export function Popover({
  trigger,
  triggerClass,
  ariaLabel,
  wide = false,
  autoOpen = false,
  children,
}: {
  trigger: ReactNode;
  triggerClass: string;
  ariaLabel?: string;
  wide?: boolean;
  /** Open as soon as it appears, e.g. to name something that was just added. */
  autoOpen?: boolean;
  /** Receives a function that closes the panel. */
  children: (close: () => void) => ReactNode;
}) {
  const id = useId();
  const button = useRef<HTMLButtonElement>(null);
  const panel = useRef<HTMLDivElement>(null);
  const [open, setOpen] = useState(false);
  // Where and when the key was pressed, to tell a second press on the same spot from a choice.
  const press = useRef({ x: 0, y: 0, at: 0 });
  // A sheet on a phone: the tallest it has been since it opened, how tall it was a moment ago, and
  // how much empty room was added under what is in it.
  const sheet = useRef({ held: 0, height: 0, room: 0 });

  const close = () => panel.current?.hidePopover();

  // Opens just under the word. Once the content is in, fit() lifts it if it would run off the screen.
  const place = () => {
    const el = panel.current;
    const anchor = button.current?.getBoundingClientRect();
    if (!el || !anchor) return;
    delete el.dataset.side;
    el.style.removeProperty('--held');
    el.style.removeProperty('--room');
    sheet.current = { held: 0, height: 0, room: 0 };
    if (window.matchMedia(NARROW).matches) {
      // The stylesheet turns it into a bottom sheet.
      el.style.top = el.style.left = el.style.maxHeight = '';
      return;
    }
    // The widths of .pop and .pop-wide in styles.css. clientWidth leaves out the scrollbar.
    const width = wide ? 410 : 330;
    let left = Math.min(anchor.left, document.documentElement.clientWidth - width - 12);
    // Where the shelf stands to the right of the words, the card of a key among the words stays on
    // their side, so it never covers a screen while a value is changed.
    const shelf = document.querySelector('.people')?.getBoundingClientRect();
    if (shelf && shelf.left >= anchor.right) left = Math.min(left, shelf.left - width - 12);
    el.style.left = `${Math.max(12, left)}px`;
    el.style.top = `${anchor.bottom + 8}px`;
    el.style.maxHeight = `${window.innerHeight - 24}px`;
  };

  // A wide card can grow while it is open: a line of explanation appears, a list becomes a form.
  // So it keeps some room below itself, and what was just pressed stays where it is.
  const fit = (first = false) => {
    const el = panel.current;
    if (!el || window.matchMedia(NARROW).matches) return;
    const spare = wide ? SPARE : 0;
    const floor = window.innerHeight - 12;
    const anchor = button.current?.getBoundingClientRect();
    if (el.offsetTop + el.offsetHeight + (first ? spare : 0) > floor) {
      if (first && anchor && anchor.top - 8 - el.offsetHeight >= 12) {
        // With no room below, it opens above its key if it fits there whole, and the key stays in view.
        el.style.top = `${anchor.top - 8 - el.offsetHeight}px`;
        el.dataset.side = 'above';
      } else {
        el.style.top = `${Math.max(12, Math.min(el.offsetTop, floor - el.offsetHeight - spare))}px`;
      }
    }
    if (first && anchor) dock(el, anchor, floor);
  };

  // The screens are what a change is watched on. Where the shelf stands beside the words, a card
  // that would cover it opens next to it instead, among the words, level with its key. A card
  // that adds something is the exception: nothing changes on the shelf until it is finished.
  const dock = (el: HTMLDivElement, anchor: DOMRect, floor: number) => {
    const shelf = document.querySelector('.people')?.getBoundingClientRect();
    if (!shelf || anchor.left < shelf.left || el.querySelector(':scope > form')) return;
    const left = shelf.left - 12 - el.offsetWidth;
    if (left < 12) return;
    if (el.offsetTop + el.offsetHeight <= shelf.top || el.offsetTop >= shelf.bottom) return;
    el.style.left = `${left}px`;
    el.style.top = `${Math.max(12, Math.min(anchor.top, floor - el.offsetHeight))}px`;
    el.dataset.side = 'beside';
  };

  // A sheet stands on the bottom edge of a phone, so whenever its height changes, everything in it
  // moves under the thumb. Two things keep it still. It does not get shorter while it is open
  // (styles.css reads --held). And when the pinned shelf above grows and takes room from the top
  // of the sheet, what is in the sheet scrolls by as much, so every row stays where it was. Where
  // there is too little to scroll, empty room is added at the end (--room).
  const hold = () => {
    const el = panel.current;
    if (!el || !window.matchMedia(NARROW).matches) return;
    const state = sheet.current;
    if (el.offsetHeight > state.held) {
      state.held = el.offsetHeight;
      el.style.setProperty('--held', `${state.held}px`);
    }
    // It stands on the bottom edge, so its top edge moves by as much as its height changes. (Its
    // place on the screen is no measure: it is still sliding in when this first runs.)
    const height = el.offsetHeight;
    const moved = state.height > 0 ? state.height - height : 0;
    state.height = height;
    if (moved === 0) return;
    const short = moved - (el.scrollHeight - el.clientHeight - el.scrollTop);
    if (short > 0) {
      state.room += short;
      el.style.setProperty('--room', `${state.room}px`);
    }
    el.scrollTop += moved;
  };

  // Focus goes into the card, so Tab carries on inside it and Escape hands focus back to the key.
  const focusInside = () => {
    const el = panel.current;
    if (el && !el.contains(document.activeElement)) el.focus({ preventScroll: true });
  };

  useEffect(() => {
    if (!autoOpen) return;
    place();
    try {
      panel.current?.showPopover();
    } catch {
      // Already open (the effect can run twice while developing).
    }
    // Only when it first appears.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    const el = panel.current;
    if (!open || !el) return;
    fit(true);
    hold();
    focusInside();
    const observer = new ResizeObserver(() => {
      fit();
      hold();
      focusInside();
    });
    observer.observe(el);
    return () => observer.disconnect();
    // Only when it opens or closes.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  // A click outside closes the card and does nothing else. Left alone, the same click would also
  // press whatever is under it: open a device, remove something. Another key is the exception,
  // so one click still goes from one card to the next. So is the message that offers Undo.
  useEffect(() => {
    let swallow = false;
    const onDown = (event: PointerEvent) => {
      const el = panel.current;
      const target = event.target instanceof Element ? event.target : null;
      swallow = !!el && !!target && el.matches(':popover-open') && !el.contains(target) && !target.closest('[popovertarget], [data-outside-click]');
    };
    const onClick = (event: MouseEvent) => {
      if (!swallow) return;
      swallow = false;
      event.preventDefault();
      event.stopPropagation();
    };
    document.addEventListener('pointerdown', onDown, true);
    document.addEventListener('click', onClick, true);
    return () => {
      document.removeEventListener('pointerdown', onDown, true);
      document.removeEventListener('click', onClick, true);
    };
  }, []);

  return (
    <>
      <button
        ref={button}
        type="button"
        className={triggerClass}
        popoverTarget={id}
        aria-label={ariaLabel}
        // A key stays down for as long as its card is open (see .token in styles.css).
        data-open={open || undefined}
        onPointerDown={(event) => {
          press.current = { x: event.clientX, y: event.clientY, at: performance.now() };
        }}
      >
        {trigger}
      </button>
      <div
        ref={panel}
        id={id}
        popover="auto"
        role="dialog"
        aria-label={ariaLabel ?? (typeof trigger === 'string' ? trigger : undefined)}
        tabIndex={-1}
        className={wide ? 'pop pop-wide' : 'pop'}
        onBeforeToggle={(event) => {
          if (event.newState === 'open') place();
        }}
        onToggle={(event) => {
          setOpen(event.newState === 'open');
          if (event.newState === 'open') return;
          // The page may have moved while the card was open: the pinned shelf of a phone grows when
          // a status changes. The key that was changed comes back into view (see styles.css).
          const calm = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
          button.current?.scrollIntoView({ block: 'nearest', behavior: calm ? 'auto' : 'smooth' });
        }}
        onClickCapture={(event) => {
          // A card can open on top of its own key. A second press on the same spot, right after
          // the first, was meant for the key and not for whatever the card put there.
          const { x, y, at } = press.current;
          const again = event.detail > 0 && performance.now() - at < 500 && Math.abs(event.clientX - x) < 8 && Math.abs(event.clientY - y) < 8;
          if (!again) return;
          event.preventDefault();
          event.stopPropagation();
        }}
      >
        {open && children(close)}
      </div>
    </>
  );
}

// ── What goes inside: short lists, the way a settings screen is built ──────

export function PopTitle({
  children,
  close,
  closeLabel = 'Done',
}: {
  children: ReactNode;
  close: () => void;
  /** "Done" where every change has already happened, "Cancel" on a card that adds something. */
  closeLabel?: string;
}) {
  return (
    <div className="pop-top">
      <h3 className="pop-title">{children}</h3>
      <button type="button" className="text-btn" onClick={close}>
        {closeLabel}
      </button>
    </div>
  );
}

/**
 * The top of a card about something that has a name: the name is the title, and it can be typed
 * over where it stands. Enter closes the card.
 */
export function PopName({
  value,
  label,
  placeholder,
  select = false,
  close,
  onChange,
}: {
  value: string;
  /** What the name belongs to, for a screen reader: "Group name". */
  label: string;
  placeholder?: string;
  /** For a card that is only there to rename: the cursor starts in the name, with all of it selected. */
  select?: boolean;
  close: () => void;
  onChange: (value: string) => void;
}) {
  return (
    <div className="pop-top">
      <input
        className="pop-input pop-name"
        value={value}
        aria-label={label}
        placeholder={placeholder ?? label}
        maxLength={120}
        autoFocus={select}
        onFocus={select ? (event) => event.target.select() : undefined}
        onKeyDown={onEnter(close)}
        onChange={(event) => onChange(event.target.value)}
      />
      <button type="button" className="text-btn" onClick={close}>
        Done
      </button>
    </div>
  );
}

export function PopSection({ title, children }: { title?: string; children: ReactNode }) {
  return (
    <div className="pop-section">
      {title && <p className="pop-head">{title}</p>}
      <div className="pop-list">{children}</div>
    </div>
  );
}

/**
 * A row in a list. With `selected` it is one choice out of several, and the chosen one is filled;
 * without, it is something to pick. With a `tone` it is something to do, and looks like every
 * other button on the page: flat and outlined, with its note under it.
 */
export function PopRow({
  children,
  note,
  selected,
  tone,
  does,
  onClick,
}: {
  children: ReactNode;
  note?: ReactNode;
  /** true is the chosen one, false is another choice, undefined is a plain row. */
  selected?: boolean;
  tone?: 'action' | 'danger';
  /** For a plain row: what pressing it does, in a word. It stands at the end of the row. */
  does?: string;
  onClick: () => void;
}) {
  if (tone) {
    return (
      <>
        <button type="button" className="text-btn pop-act" onClick={onClick}>
          {children}
        </button>
        {note && <p className="pop-note pop-act-note">{note}</p>}
      </>
    );
  }
  return (
    <button type="button" className="pop-row" aria-pressed={selected} onClick={onClick}>
      <span className="pop-row-text">
        <span>{children}</span>
        {note && <span className="pop-row-note">{note}</span>}
      </span>
      {does && <span className="pop-row-does">{does}</span>}
    </button>
  );
}

/** A row with a tick box: any number of these can be on. */
export function PopCheck({
  children,
  note,
  checked,
  onChange,
}: {
  children: ReactNode;
  note?: ReactNode;
  checked: boolean;
  onChange: (checked: boolean) => void;
}) {
  return (
    <label className="pop-check">
      <input type="checkbox" checked={checked} onChange={(event) => onChange(event.target.checked)} />
      <span className="pop-row-text">
        <span>{children}</span>
        {note && <span className="pop-row-note">{note}</span>}
      </span>
    </label>
  );
}

/** A few choices side by side, one of which is on. */
export function Choices<T extends string>({
  label,
  value,
  options,
  onChange,
}: {
  /** What is being chosen, for a screen reader. */
  label: string;
  value: T;
  options: Array<{ value: T; label: string }>;
  onChange: (value: T) => void;
}) {
  const name = useId();
  // Up to three stand in one row. More than that fill rows of two or three, so no row ends with a gap.
  const columns = options.length <= 3 ? options.length : options.length === 4 ? 2 : 3;
  return (
    <div className="choices" role="radiogroup" aria-label={label} style={{ '--cols': columns } as CSSProperties}>
      {options.map((option) => (
        <label key={option.value} className="choice">
          <input type="radio" name={name} value={option.label} checked={option.value === value} onChange={() => onChange(option.value)} />
          <span>{option.label}</span>
        </label>
      ))}
    </div>
  );
}

/** The button that finishes a card that adds something. It stays in view while the card scrolls. */
export function PopActions({ children }: { children: ReactNode }) {
  return <div className="pop-actions">{children}</div>;
}

export function PopField({
  label,
  hint,
  children,
}: {
  label: string;
  /** The property's name in a filter rule, for people who write filters. */
  hint?: string;
  children: ReactNode;
}) {
  return (
    <label className="pop-field">
      <span className="pop-field-label">
        {label}
        {hint && <code>{hint}</code>}
      </span>
      {children}
    </label>
  );
}
