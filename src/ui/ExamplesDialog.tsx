import type { RefObject } from 'react';
import { PRESETS } from '../presets';

export const BLANK = '__blank';

export function ExamplesDialog({
  ref,
  current,
  onChoose,
}: {
  ref: RefObject<HTMLDialogElement | null>;
  current: string | null;
  onChoose: (id: string) => void;
}) {
  const choose = (id: string) => {
    ref.current?.close();
    onChoose(id);
  };

  return (
    <dialog
      ref={ref}
      className="examples"
      aria-labelledby="examples-title"
      onClick={(event) => {
        // A click on the dimmed area around the dialog closes it.
        if (event.target === event.currentTarget) event.currentTarget.close();
      }}
    >
      <div className="examples-inner">
        <div className="examples-head">
          <h2 id="examples-title">Examples</h2>
          <button type="button" className="text-btn" onClick={() => ref.current?.close()}>
            Done
          </button>
        </div>
        <div className="pop-list">
          {/* First, so someone who came to build their own does not have to read past the examples. */}
          <button type="button" className="pop-row" onClick={() => choose(BLANK)}>
            <span className="pop-row-text">
              <span>Start from scratch</span>
              <span className="pop-row-note">One user, one laptop and a policy for All users. Add the rest yourself.</span>
            </span>
          </button>
          {PRESETS.map((preset) => (
            <button
              key={preset.id}
              type="button"
              className="pop-row"
              aria-pressed={preset.id === current}
              onClick={() => choose(preset.id)}
            >
              <span className="pop-row-text">
                <span>{preset.title}</span>
                <span className="pop-row-note">{preset.blurb}</span>
              </span>
            </button>
          ))}
        </div>
      </div>
    </dialog>
  );
}
