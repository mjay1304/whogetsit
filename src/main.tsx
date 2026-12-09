import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
// One typeface, bundled with the site so no font is fetched from a third party. It is a
// variable font: the same file is narrow and heavy for the headline and regular for text.
import '@fontsource-variable/bricolage-grotesque/standard.css';
import App from './App';
import './ui/styles.css';

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
