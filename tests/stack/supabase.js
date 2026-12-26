// A stand-in for a Supabase project, over HTTP, on the real migrations. The real supabase-js talks to
// it, from the browser and from the functions, so a whole visit can be played without a live project.
//
// Only what Tend uses is here. The sign-in half follows the source of github.com/supabase/auth at
// 513f514 (adminGenerateLink, verifyUserAndToken, verifyTokenHash, adminUserDelete), including the two
// things that would hurt if they were wrong: 'magiclink' makes an account for an unknown address and
// 'recovery' doesn't. The data half answers like PostgREST: every request runs as anon, authenticated
// or service_role, so Row Level Security is really tested.
import { createHash, createHmac, randomBytes, randomInt } from 'node:crypto';
import { createServer } from 'node:http';
import { as, freshDb } from '../db/harness.js';

export const ANON = 'sb_publishable_test';
export const SECRET = 'sb_secret_test';
const JWT_KEY = 'only for tests';
const HOUR = 3600;

const b64 = (o) => Buffer.from(typeof o === 'string' ? o : JSON.stringify(o)).toString('base64url');
const signature = (s) => createHmac('sha256', JWT_KEY).update(s).digest('base64url');
const makeJwt = (claims) => {
  const head = `${b64({ alg: 'HS256', typ: 'JWT' })}.${b64(claims)}`;
  return `${head}.${signature(head)}`;
};
const readJwt = (jwt) => {
  const [h, p, s] = String(jwt ?? '').split('.');
  if (!s || signature(`${h}.${p}`) !== s) return null;
  const claims = JSON.parse(Buffer.from(p, 'base64url'));
  return claims.exp * 1000 > Date.now() ? claims : null;
};
class Refused extends Error {
  constructor(status, code, message) {
    super(message);
    Object.assign(this, { status, code });
  }
}

export async function startSupabase({ port = 0, digits = 8 } = {}) {
  const db = await freshDb();
  const secrets = new Map(); // user id -> { password, confirmation: { hash, at }, recovery: { hash, at } }
  const refresh = new Map();
  const of = (id) => secrets.get(id) ?? secrets.set(id, {}).get(id);
  const one = async (sql, params) => (await db.query(sql, params)).rows[0];
  const byEmail = (email) => one('select * from auth.users where email = $1', [String(email ?? '').toLowerCase()]);
  const byId = (id) => one('select * from auth.users where id = $1', [id]);

  /* ---------- Sign-in ---------- */

  const publicUser = (u) => ({ id: u.id, aud: 'authenticated', role: 'authenticated', email: u.email, email_confirmed_at: u.email_confirmed_at, created_at: u.created_at, app_metadata: {}, user_metadata: {}, identities: [] });
  const session = (u) => {
    const token = randomBytes(12).toString('hex');
    refresh.set(token, u.id);
    const expires_at = Math.floor(Date.now() / 1000) + HOUR;
    return { access_token: makeJwt({ sub: u.id, role: 'authenticated', email: u.email, exp: expires_at }), token_type: 'bearer', expires_in: HOUR, expires_at, refresh_token: token, user: publicUser(u) };
  };
  const addUser = async (email, password) => {
    const u = await one('insert into auth.users (email, email_confirmed_at) values ($1, $2) returning *', [email.toLowerCase(), password ? new Date() : null]);
    if (password) of(u.id).password = password;
    return u;
  };
  const same = (given, kept) => Boolean(kept?.hash) && kept.hash === given && Date.now() - kept.at < HOUR * 1000;

  const auth = {
    async 'POST admin/generate_link'({ body, service }) {
      if (!service) throw new Refused(403, 'not_admin', 'User not allowed');
      const email = String(body.email ?? '').toLowerCase();
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw new Refused(400, 'validation_failed', 'Unable to validate email address: invalid format');
      let u = await byEmail(email);
      if (!u && body.type === 'recovery') throw new Refused(404, 'user_not_found', 'User with this email not found');
      if (u?.email_confirmed_at && body.type === 'invite') throw new Refused(422, 'email_exists', 'A user with this email address has already been registered');
      u ??= await addUser(email);
      const otp = String(randomInt(10 ** digits)).padStart(digits, '0');
      const hash = createHash('sha224').update(email + otp).digest('hex');
      of(u.id)[body.type === 'recovery' ? 'recovery' : 'confirmation'] = { hash, at: Date.now() };
      return { ...publicUser(u), action_link: `${url}/auth/v1/verify?token=${hash}`, email_otp: otp, hashed_token: hash, verification_type: body.type, redirect_to: '' };
    },
    async 'POST verify'({ body }) {
      const hash = body.token ? createHash('sha224').update(String(body.email).toLowerCase() + body.token).digest('hex') : body.token_hash;
      let u;
      if (body.token) u = await byEmail(body.email);
      else for (const [id, s] of secrets) if (s.confirmation?.hash === hash || s.recovery?.hash === hash) u = await byId(id);
      const s = u && of(u.id);
      const kind = { email: ['confirmation', 'recovery'], invite: ['confirmation'], signup: ['confirmation'], recovery: ['recovery'], magiclink: ['recovery'] }[body.type]?.find((k) => same(hash, s?.[k]));
      if (!kind) throw new Refused(403, 'otp_expired', 'Token has expired or is invalid');
      delete s[kind];
      u = await one('update auth.users set email_confirmed_at = coalesce(email_confirmed_at, now()), last_sign_in_at = now() where id = $1 returning *', [u.id]);
      return session(u);
    },
    async 'POST token'({ body, query }) {
      if (query.get('grant_type') === 'refresh_token') {
        const id = refresh.get(body.refresh_token);
        const u = id && (await byId(id));
        if (!u) throw new Refused(400, 'refresh_token_not_found', 'Invalid Refresh Token: Refresh Token Not Found');
        refresh.delete(body.refresh_token);
        return session(u);
      }
      const u = await byEmail(body.email);
      if (!u || !of(u.id).password || of(u.id).password !== body.password) throw new Refused(400, 'invalid_credentials', 'Invalid login credentials');
      return session(u);
    },
    async 'GET user'({ claims }) {
      const u = claims && (await byId(claims.sub));
      if (!u) throw new Refused(403, 'user_not_found', 'User from sub claim in JWT does not exist');
      return publicUser(u);
    },
    async 'POST logout'({ claims }) {
      for (const [t, id] of refresh) if (id === claims?.sub) refresh.delete(t);
      return null;
    },
    async 'POST admin/users'({ body, service }) {
      if (!service) throw new Refused(403, 'not_admin', 'User not allowed');
      return publicUser(await addUser(body.email, body.password));
    },
    async 'DELETE admin/users'({ id, service }) {
      if (!service) throw new Refused(403, 'not_admin', 'User not allowed');
      if (!(await byId(id))) throw new Refused(404, 'user_not_found', 'User not found');
      await db.query('delete from auth.users where id = $1', [id]).catch(() => {
        throw new Refused(500, 'unexpected_failure', 'Database error deleting user');
      });
      secrets.delete(id);
      return {};
    },
  };

  /* ---------- Data ---------- */

  const name = (s) => {
    if (!/^[a-z_]+$/.test(s)) throw new Refused(400, 'PGRST100', `bad name ${s}`);
    return `"${s}"`;
  };
  const columns = (s) => (!s || s === '*' ? '*' : s.split(',').map((c) => name(c.trim())).join(', '));
  function where(query, params) {
    const parts = [];
    for (const [k, v] of query) {
      if (['select', 'order', 'offset', 'limit', 'columns'].includes(k)) continue;
      if (v === 'is.null') parts.push(`${name(k)} is null`);
      else if (v.startsWith('eq.')) parts.push(`${name(k)}::text = $${params.push(v.slice(3))}`);
      else if (v.startsWith('in.(')) parts.push(`${name(k)}::text = any($${params.push(v.slice(4, -1).split(',').map((x) => x.replaceAll('"', '')))})`);
      else throw new Refused(400, 'PGRST100', `filter ${k}=${v} is not in the stand-in`);
    }
    return parts.length ? ` where ${parts.join(' and ')}` : '';
  }
  const page = (query) =>
    (query.get('order') ? ` order by ${query.get('order').split(',').map((o) => o.split('.')).map(([c, dir]) => `${name(c)} ${dir === 'desc' ? 'desc' : 'asc'}`).join(', ')}` : '') +
    (query.get('limit') ? ` limit ${Number(query.get('limit'))}` : '') + (query.get('offset') ? ` offset ${Number(query.get('offset'))}` : '');

  async function rest(method, path, query, body, run, headers) {
    if (path.startsWith('rpc/')) {
      const fn = path.slice(4);
      const args = Object.entries(body ?? {});
      const kind = await one(`select p.proretset, t.typname from pg_proc p join pg_type t on t.oid = p.prorettype where p.proname = $1 and p.pronamespace = 'public'::regnamespace`, [fn]);
      if (!kind) throw new Refused(404, 'PGRST202', `Could not find the function public.${fn}`);
      const call = `public.${name(fn)}(${args.map(([k], i) => `${name(k)} => $${i + 1}`).join(', ')})`;
      const { rows } = await run(`select * from ${call}${kind.proretset ? page(query) : ''}`, args.map(([, v]) => v));
      return kind.proretset ? rows : kind.typname === 'void' ? undefined : (Object.values(rows[0])[0] ?? null);
    }
    const table = `public.${name(path)}`;
    const params = [];
    const back = /return=representation/.test(headers.prefer ?? '') ? ` returning ${columns(query.get('select'))}` : '';
    let sql;
    if (method === 'GET') sql = `select ${columns(query.get('select'))} from ${table}${where(query, params)}${page(query)}`;
    else if (method === 'DELETE') sql = `delete from ${table}${where(query, params)}${back}`;
    else {
      const row = Array.isArray(body) ? body[0] : body;
      const keys = Object.keys(row);
      const holes = keys.map((k) => `$${params.push(row[k])}`);
      sql = method === 'POST' ? `insert into ${table} (${keys.map(name).join(', ')}) values (${holes.join(', ')})${back}` : `update ${table} set ${keys.map((k, i) => `${name(k)} = ${holes[i]}`).join(', ')}${where(query, params)}${back}`;
    }
    const { rows } = await run(sql, params);
    if (!/vnd\.pgrst\.object/.test(headers.accept ?? '')) return method === 'GET' || back ? rows : undefined;
    if (rows.length !== 1) throw new Refused(406, 'PGRST116', 'Cannot coerce the result to a single JSON object');
    return rows[0];
  }
  const STATUS = { 42501: 403, 23505: 409, 23503: 409, 23514: 400 };

  /* ---------- The server ---------- */

  const server = createServer(async (req, res) => {
    const cors = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*, authorization, apikey, content-type, prefer, x-client-info, x-supabase-api-version, accept-profile, content-profile, range', 'access-control-allow-methods': '*' };
    if (req.method === 'OPTIONS') return res.writeHead(204, cors).end();
    const send = (status, out) => (out === undefined ? res.writeHead(204, cors).end() : res.writeHead(status, { ...cors, 'content-type': 'application/json' }).end(JSON.stringify(out)));
    const { pathname, searchParams } = new URL(req.url, 'http://x');
    let text = '';
    for await (const chunk of req) text += chunk;
    try {
      const body = text ? JSON.parse(text) : undefined;
      const bearer = /^Bearer (.+)$/.exec(req.headers.authorization ?? '')?.[1];
      const claims = readJwt(bearer);
      const service = !claims && req.headers.apikey === SECRET;
      if (pathname.startsWith('/auth/v1/')) {
        const path = pathname.slice(9);
        const user = /^admin\/users\/(.+)$/.exec(path)?.[1];
        const act = auth[`${req.method} ${user ? 'admin/users' : path}`];
        if (!act) throw new Refused(422, 'signup_disabled', 'Signups not allowed for this instance');
        return send(200, await act({ body, query: searchParams, claims, service, id: user }));
      }
      if (pathname.startsWith('/rest/v1/')) {
        const run = as(db, claims ? claims.sub : service ? 'service_role' : 'anon');
        return send(200, await rest(req.method, pathname.slice(9), searchParams, body, run, req.headers));
      }
      send(404, {});
    } catch (ex) {
      const status = ex instanceof Refused ? ex.status : (STATUS[ex.code] ?? 400);
      send(status, pathname.startsWith('/auth/') ? { code: status, error_code: ex.code, msg: ex.message } : { code: String(ex.code ?? 'XX000'), message: ex.message, details: null, hint: null });
    }
  });
  await new Promise((r) => server.listen(port, '127.0.0.1', r));
  const url = `http://127.0.0.1:${server.address().port}`;
  return { url, db, addUser, byEmail, asUser: (id) => as(db, id), close: () => (server.closeAllConnections(), new Promise((r) => server.close(r)).then(() => db.close())) };
}
