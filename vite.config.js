import { defineConfig } from 'vite';
import { fileURLToPath } from 'node:url';

const here = (p) => fileURLToPath(new URL(p, import.meta.url));

// `--mode demo` builds the same app with made-up plants in place of the database and sign-in, plus a bar for
// switching between situations. `--mode try` is what visitors get at /try: the same plants, no bar. The real build
// never touches demo/.
const madeUp = {
  name: 'made-up-plants',
  enforce: 'pre',
  resolveId(id, from) {
    if (from?.endsWith('/src/main.js')) return { './storage.js': here('demo/store.js'), './auth.js': here('demo/auth.js'), './api.js': here('demo/api.js') }[id];
  },
};
const demo = {
  name: 'demo',
  transformIndexHtml: {
    order: 'pre',
    handler: (html) =>
      html
        .replace('</title>', '</title>\n    <meta name="claude:search" content="Tend, a plant-care web app, running with made-up plants. Every house plant stands on the day you next feel its soil; you check it, answer dry or moist, and it moves to its next day. Week, month, shelves, a page per plant and an add form, in warm terracotta. Scan a tag to see how to care for a plant, give one away with a one-time card, or arrive with a card. A bar at the top switches situations." />')
        .replace('</body>', '  <script type="module" src="/demo/bar.js"></script>\n  </body>'),
  },
};

const tryIt = {
  name: 'try-it',
  transformIndexHtml: {
    order: 'pre',
    handler: (html) =>
      html
        .replace('<title>Tend</title>', '<title>Try Tend</title>\n    <meta name="robots" content="noindex" />')
        .replace('</body>', '  <script type="module" src="/demo/try.js"></script>\n  </body>'),
  },
};

const PLUGINS = { demo: [madeUp, demo], try: [madeUp, tryIt] };
const OUT = { demo: 'dist-demo', try: 'dist/try' };
const BASE = { demo: './', try: '/try/' };

export default defineConfig(({ mode }) => ({
  // Plant pictures stay files, so a phone fetches only the ones it shows.
  build: { assetsInlineLimit: 0, outDir: OUT[mode] ?? 'dist' },
  base: BASE[mode] ?? '/',
  plugins: PLUGINS[mode] ?? [],
  define: {
    'import.meta.env.TRY': String(mode === 'try'),
    ...(mode === 'demo' ? { 'import.meta.env.VITE_SITE': '"https://plants.edimaessien.dev"' } : {}),
  },
}));
