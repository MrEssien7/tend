import { defineConfig } from 'vite';
import { fileURLToPath } from 'node:url';

const here = (p) => fileURLToPath(new URL(p, import.meta.url));

// `--mode demo` builds the same app with made-up plants in place of the database and sign-in, plus a bar for
// switching between situations. The real build never touches demo/.
const demo = {
  name: 'demo',
  enforce: 'pre',
  resolveId(id, from) {
    if (from?.endsWith('/src/main.js')) return { './storage.js': here('demo/store.js'), './auth.js': here('demo/auth.js'), './api.js': here('demo/api.js') }[id];
  },
  transformIndexHtml: {
    order: 'pre',
    handler: (html) =>
      html
        .replace('</title>', '</title>\n    <meta name="claude:search" content="Tend, a plant-care web app, running with made-up plants. Every house plant stands on the day you next feel its soil; you check it, answer dry or moist, and it moves to its next day. Week, month, shelves, a page per plant and an add form, in warm terracotta. Scan a tag to see how to care for a plant, give one away with a one-time card, or arrive with a card. A bar at the top switches situations." />')
        .replace('</body>', '  <script type="module" src="/demo/bar.js"></script>\n  </body>'),
  },
};

export default defineConfig(({ mode }) => ({
  // Plant pictures stay files, so a phone fetches only the ones it shows.
  build: { assetsInlineLimit: 0, outDir: mode === 'demo' ? 'dist-demo' : 'dist' },
  base: mode === 'demo' ? './' : '/',
  plugins: mode === 'demo' ? [demo] : [],
  define: mode === 'demo' ? { 'import.meta.env.VITE_SITE': '"https://plants.edimaessien.dev"' } : {},
}));
