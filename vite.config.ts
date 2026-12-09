import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

const version: string = JSON.parse(readFileSync(new URL('./package.json', import.meta.url), 'utf8')).version;
const page = (name: string) => fileURLToPath(new URL(name, import.meta.url));

// Relative base so the built site works from any path (e.g. GitHub Pages project sites).
// Two pages: the playground, and About (who made it, data, limitations, license).
export default defineConfig({
  base: './',
  plugins: [
    react(),
    // The version in package.json, written into the pages where they say %APP_VERSION%.
    { name: 'version-in-html', transformIndexHtml: (html) => html.replaceAll('%APP_VERSION%', version) },
  ],
  define: { __APP_VERSION__: JSON.stringify(version) },
  build: {
    rollupOptions: {
      input: { main: page('./index.html'), about: page('./about.html') },
    },
  },
  server: { port: 5173, strictPort: true },
});
