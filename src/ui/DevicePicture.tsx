// A device, drawn as a device. Its screen is the answer: lit with the app's icon when the
// device gets it, dark when it does not. The shapes and the light are in styles.css.

import type { CSSProperties } from 'react';
import type { Payload } from '../engine/model';
import { initialsOf, type Form, type Screen } from './devices';

/** What lands on a screen: an app's icon with its initials, or a round "applied" badge for a policy. */
export function AppIcon({ payload }: { payload: Pick<Payload, 'name' | 'kind'> }) {
  if (payload.kind === 'policy') {
    return (
      <span className="app-icon app-icon-policy" aria-hidden="true">
        <svg viewBox="0 0 16 16" width="60%" height="60%">
          <path d="M3 8.5l3.2 3.2L13 4.5" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
      </span>
    );
  }
  return (
    <span className="app-icon" aria-hidden="true">
      {initialsOf(payload.name)}
    </span>
  );
}

export function DevicePicture({
  form,
  screen,
  payload,
  order = 0,
}: {
  form: Form;
  screen: Screen;
  payload: Pick<Payload, 'name' | 'kind'>;
  /** Its place in the row: screens come on one after another. */
  order?: number;
}) {
  const on = screen === 'lit' || screen === 'surprise';
  return (
    <span className={`dev dev-${form} is-${screen}`} style={{ '--i': order } as CSSProperties} aria-hidden="true">
      <span className="dev-screen">
        {on && <AppIcon payload={payload} />}
        {screen === 'removed' && <span className="dev-gone" />}
        {screen === 'unknown' && <span className="dev-unknown">?</span>}
      </span>
      {form === 'laptop' && <span className="dev-base" />}
    </span>
  );
}
