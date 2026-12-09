// Light or dark, before the first paint, so the page does not flash light. The same rule as
// src/ui/theme.ts. It is a file and not an inline script so that the Content-Security-Policy in
// _headers can forbid inline scripts.
try {
  var appearance = localStorage.getItem('whogetsit-appearance');
  if (appearance !== 'light' && appearance !== 'dark') {
    appearance = matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
  }
  if (appearance === 'dark') document.documentElement.dataset.theme = 'dark';
} catch (e) {}
