// The built site the way Netlify serves it: files from a folder, the redirects in netlify.toml, and the
// functions at the paths they ask for. Emails land in `mail` instead of going out.
import { createServer } from 'node:http';
import { readFile, readdir } from 'node:fs/promises';

const TYPES = { html: 'text/html', js: 'text/javascript', css: 'text/css', webp: 'image/webp', woff2: 'font/woff2', svg: 'image/svg+xml' };
const root = new URL('../../', import.meta.url);

export async function startSite({ dir, supabase, port = 0, log = () => {} }) {
  const mail = [];
  const deps = { supabase, resendKey: 'test', steady: 300, fetch: async (_url, init) => (mail.push(JSON.parse(init.body)), log(mail.at(-1)), new Response('{}')) };
  const fns = [];
  for (const f of await readdir(new URL('netlify/functions/', root))) {
    const { default: handler, config } = await import(new URL(`netlify/functions/${f}`, root));
    if (config.path) fns.push([new RegExp(`^${config.path.replace(/:(\w+)/g, '(?<$1>[^/]+)')}$`), handler]);
  }
  const toml = await readFile(new URL('netlify.toml', root), 'utf8');
  const redirects = [...toml.matchAll(/\[\[redirects\]\]\s+from = "([^"]+)"\s+to = "([^"]+)"\s+status = 200/g)].map(([, from, to]) => [new RegExp(`^${from.replace('*', '.*')}$`), to]);

  const server = createServer(async (req, res) => {
    const { pathname } = new URL(req.url, 'http://x');
    for (const [re, handler] of fns) {
      const m = re.exec(pathname);
      if (!m) continue;
      const chunks = [];
      for await (const c of req) chunks.push(c);
      const body = ['GET', 'HEAD'].includes(req.method) ? undefined : Buffer.concat(chunks);
      const out = await handler(new Request(`${site.url}${req.url}`, { method: req.method, headers: Object.entries(req.headers).filter(([, v]) => typeof v === 'string'), body }), { params: m.groups ?? {} }, { ...deps, appUrl: site.url });
      const headers = Object.fromEntries([...out.headers].filter(([k]) => k !== 'set-cookie'));
      res.writeHead(out.status, { ...headers, 'set-cookie': out.headers.getSetCookie() });
      return res.end(Buffer.from(await out.arrayBuffer()));
    }
    const file = pathname === '/' ? '/index.html' : (redirects.find(([re]) => re.test(pathname))?.[1] ?? pathname);
    try {
      const body = await readFile(new URL(`.${file}`, dir));
      res.writeHead(200, { 'content-type': TYPES[file.split('.').pop()] ?? 'application/octet-stream' }).end(body);
    } catch {
      res.writeHead(404).end();
    }
  });
  await new Promise((r) => server.listen(port, r));
  const site = { url: `http://localhost:${server.address().port}`, mail, close: () => (server.closeAllConnections(), new Promise((r) => server.close(r))) };
  return site;
}
