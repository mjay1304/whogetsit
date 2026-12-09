import { useCallback, useEffect, useState } from 'react';

// Light or dark. It follows the device's setting until the visitor switches; the switch is
// remembered on this device. index.html applies the same rule before the first paint.

export type Theme = 'light' | 'dark';

const KEY = 'whogetsit-appearance';

function initial(): Theme {
  try {
    const stored = window.localStorage.getItem(KEY);
    if (stored === 'light' || stored === 'dark') return stored;
  } catch {
    // Storage can be unavailable (private windows).
  }
  return window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
}

export function useTheme(): [Theme, () => void] {
  const [theme, setTheme] = useState<Theme>(initial);

  useEffect(() => {
    const root = document.documentElement;
    if (theme === 'dark') root.dataset.theme = 'dark';
    else delete root.dataset.theme;
    // The browser's own bars take the page colour.
    const page = getComputedStyle(root).getPropertyValue('--page').trim();
    if (page) document.querySelector('meta[name="theme-color"]')?.setAttribute('content', page);
  }, [theme]);

  const toggle = useCallback(() => {
    setTheme((current) => {
      const next: Theme = current === 'light' ? 'dark' : 'light';
      try {
        window.localStorage.setItem(KEY, next);
      } catch {
        // The choice then lasts for this visit.
      }
      return next;
    });
  }, []);

  return [theme, toggle];
}
