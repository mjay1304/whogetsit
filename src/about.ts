// The About page. Its words are plain HTML in about.html, so link previews and search engines see
// them without running any script. This only brings the font and the styles, and works the
// light/dark switch with the same rule and the same remembered choice as the playground.
import '@fontsource-variable/bricolage-grotesque/standard.css';
import './ui/styles.css';
import './ui/about.css';

const KEY = 'whogetsit-appearance';
const root = document.documentElement;
const button = document.querySelector<HTMLButtonElement>('[data-appearance]');

function show() {
  const dark = root.dataset.theme === 'dark';
  if (button) button.textContent = dark ? 'Switch to light' : 'Switch to dark';
  const page = getComputedStyle(root).getPropertyValue('--page').trim();
  if (page) document.querySelector('meta[name="theme-color"]')?.setAttribute('content', page);
}

if (button) {
  button.hidden = false;
  button.addEventListener('click', () => {
    const next = root.dataset.theme === 'dark' ? 'light' : 'dark';
    if (next === 'dark') root.dataset.theme = 'dark';
    else delete root.dataset.theme;
    try {
      localStorage.setItem(KEY, next);
    } catch {
      // The choice then lasts for this visit.
    }
    show();
  });
}

show();
