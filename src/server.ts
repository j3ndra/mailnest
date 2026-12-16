import http, { type IncomingMessage, type ServerResponse } from 'node:http';
import { createHash, createHmac, timingSafeEqual } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { config } from './config.ts';
import * as store from './store.ts';
import type { Inbox, MessageRow, StoreEvent } from './store.ts';
import { addrList, compose, parse } from './mail.ts';
import { startSmtp } from './smtp.ts';
import { welcomeMail } from './welcome.ts';

const PUBLIC_DIR = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'public');
const MIME: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.svg': 'image/svg+xml',
};

class HttpError extends Error {
  constructor(public status: number, message: string) { super(message); }
}

interface Auth { admin?: true; inbox?: Inbox }

interface Ctx {
  req: IncomingMessage;
  res: ServerResponse;
  url: URL;
  params: Record<string, string>;
  auth: Auth;
}

type Handler = (c: Ctx) => unknown | Promise<unknown>;

interface Route { method: string; re: RegExp; keys: string[]; handler: Handler }

// Request bodies are untrusted JSON; every field is validated where it is used.
type Json = Record<string, any>;

// ---------- sessions ----------
const b64 = (s: string) => Buffer.from(s).toString('base64url');
const hmac = (s: string) => createHmac('sha256', config.secret).update(s).digest('base64url');
const sha = (s: unknown) => createHash('sha256').update(String(s)).digest();

function makeSession() {
  const body = b64(JSON.stringify({ exp: Date.now() + config.sessionHours * 3_600_000 }));
  return `${body}.${hmac(body)}`;
}
function validSession(token: string | undefined): boolean {
  if (!token) return false;
  const [body, sig] = token.split('.');
  if (!body || !sig) return false;
  const a = Buffer.from(sig), b = Buffer.from(hmac(body));
  if (a.length !== b.length || !timingSafeEqual(a, b)) return false;
  try { return JSON.parse(Buffer.from(body, 'base64url').toString()).exp > Date.now(); } catch { return false; }
}
const parseCookies = (h = ''): Record<string, string> =>
  Object.fromEntries(
    h.split(';').map((c) => c.trim().split(/=(.*)/s).slice(0, 2) as [string, string]).filter(([k]) => k),
  );

const failures = new Map<string, { n: number; until: number }>(); // ip -> {n, until}
const clientIp = (req: IncomingMessage): string => (String(req.headers['x-forwarded-for'] || req.socket.remoteAddress || '')).split(',')[0]!.trim();

// ---------- helpers ----------
function send(res: ServerResponse, status: number, body?: unknown, headers: Record<string, string> = {}): void {
  const isObj = body !== null && typeof body === 'object' && !Buffer.isBuffer(body);
  const payload = isObj ? JSON.stringify(body) : ((body ?? '') as string | Buffer);
  res.writeHead(status, {
    'Content-Type': isObj ? 'application/json; charset=utf-8' : 'text/plain; charset=utf-8',
    'X-Content-Type-Options': 'nosniff',
    'Referrer-Policy': 'no-referrer',
    ...headers,
  });
  res.end(payload);
}

function readBody(req: IncomingMessage, limit: number): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = [];
    let size = 0;
    req.on('data', (c) => {
      size += c.length;
      if (size > limit) { reject(new HttpError(413, 'Payload too large')); req.destroy(); return; }
      chunks.push(c);
    });
    req.on('end', () => resolve(Buffer.concat(chunks)));
    req.on('error', reject);
  });
}

const jsonBody = async (req: IncomingMessage): Promise<Json> => {
  const buf = await readBody(req, 1_000_000);
  if (!buf.length) return {};
  try { return JSON.parse(buf.toString()); } catch { throw new HttpError(400, 'Invalid JSON'); }
};

function authOf(req: IncomingMessage): Auth {
  const cookies = parseCookies(req.headers.cookie);
  if (validSession(cookies.mn_session)) return { admin: true };
  const bearer = (req.headers.authorization || '').replace(/^Bearer\s+/i, '') || (req.headers['x-api-token'] as string | undefined);
  if (bearer) {
    const inbox = store.inboxByToken(bearer);
    if (inbox) return { inbox };
  }
  return {};
}
const needAdmin = (c: Ctx) => { if (!c.auth.admin) throw new HttpError(401, 'Unauthorized'); };
function needInbox(c: Ctx, id: string) {
  if (c.auth.admin) return;
  if (c.auth.inbox?.id === id) return;
  throw new HttpError(c.auth.inbox ? 403 : 401, c.auth.inbox ? 'Forbidden' : 'Unauthorized');
}
function loadMessage(c: Ctx): MessageRow {
  const row = store.getMessageRow(c.params.id);
  if (!row) throw new HttpError(404, 'Message not found');
  needInbox(c, row.inbox_id);
  return row;
}

// ---------- SSE ----------
const clients = new Set<ServerResponse>();
store.bus.on('event', (ev: StoreEvent) => {
  const line = `data: ${JSON.stringify(ev)}\n\n`;
  for (const res of clients) res.write(line);
});
setInterval(() => { for (const res of clients) res.write(': ping\n\n'); }, 20_000).unref();

// ---------- routes ----------
const routes: Route[] = [];
const route = (method: string, pattern: string, handler: Handler) => {
  const keys: string[] = [];
  const re = new RegExp('^' + pattern.replace(/:(\w+)/g, (_, k: string) => (keys.push(k), '([^/]+)')) + '$');
  routes.push({ method, re, keys, handler });
};

route('POST', '/api/login', async (c) => {
  const ip = clientIp(c.req);
  const f = failures.get(ip);
  if (f && f.n >= 8 && f.until > Date.now()) throw new HttpError(429, 'Too many attempts, try again later');
  const { password = '' } = await jsonBody(c.req);
  const ok = timingSafeEqual(sha(password), sha(config.adminPassword));
  if (!ok) {
    failures.set(ip, { n: (f?.n || 0) + 1, until: Date.now() + 10 * 60_000 });
    await new Promise((r) => setTimeout(r, 400));
    throw new HttpError(401, 'Wrong password');
  }
  failures.delete(ip);
  const secure = c.req.headers['x-forwarded-proto'] === 'https' ? '; Secure' : '';
  send(c.res, 200, { ok: true }, {
    'Set-Cookie': `mn_session=${makeSession()}; HttpOnly; SameSite=Lax; Path=/; Max-Age=${config.sessionHours * 3600}${secure}`,
  });
});

route('POST', '/api/logout', (c) =>
  send(c.res, 200, { ok: true }, { 'Set-Cookie': 'mn_session=; HttpOnly; SameSite=Lax; Path=/; Max-Age=0' }));

route('GET', '/api/me', (c) => send(c.res, c.auth.admin ? 200 : 401, { admin: !!c.auth.admin }));

route('GET', '/api/config', (c) => {
  needAdmin(c);
  const host = String(c.req.headers['x-forwarded-host'] || c.req.headers.host || 'localhost').split(',')[0]!.replace(/:\d+$/, '');
  const proto = c.req.headers['x-forwarded-proto'] || 'http';
  const origin = `${proto}://${c.req.headers['x-forwarded-host'] || c.req.headers.host}`;
  send(c.res, 200, {
    smtpHost: config.publicSmtpHost || host,
    smtpPort: config.publicSmtpPort,
    smtpRequireAuth: config.smtpRequireAuth,
    origin,
    retentionDays: config.retentionDays,
    maxPerInbox: config.maxPerInbox,
    maxMessageMb: Math.round(config.maxMessageBytes / 1048576),
  });
});

route('GET', '/api/events', (c) => {
  needAdmin(c);
  c.res.writeHead(200, {
    'Content-Type': 'text/event-stream',
    'Cache-Control': 'no-cache, no-transform',
    Connection: 'keep-alive',
    'X-Accel-Buffering': 'no',
  });
  c.res.write('retry: 3000\n\n');
  clients.add(c.res);
  c.req.on('close', () => clients.delete(c.res));
});

route('GET', '/api/inboxes', (c) => { needAdmin(c); send(c.res, 200, store.listInboxes()); });
route('POST', '/api/inboxes', async (c) => {
  needAdmin(c);
  const { name } = await jsonBody(c.req);
  send(c.res, 201, store.createInbox(name));
});
route('PATCH', '/api/inboxes/:id', async (c) => {
  needAdmin(c);
  const { name } = await jsonBody(c.req);
  if (!store.renameInbox(c.params.id, name)) throw new HttpError(404, 'Inbox not found');
  send(c.res, 200, { ok: true });
});
route('DELETE', '/api/inboxes/:id', (c) => {
  needAdmin(c);
  if (store.listInboxes().length <= 1) throw new HttpError(400, 'Cannot delete the last inbox');
  if (!store.deleteInbox(c.params.id)) throw new HttpError(404, 'Inbox not found');
  send(c.res, 200, { ok: true });
});
route('POST', '/api/inboxes/:id/rotate', (c) => {
  needAdmin(c);
  if (!store.rotateInbox(c.params.id)) throw new HttpError(404, 'Inbox not found');
  send(c.res, 200, { ok: true });
});
route('POST', '/api/inboxes/:id/purge', (c) => {
  needAdmin(c);
  store.purgeInbox(c.params.id);
  send(c.res, 200, { ok: true });
});
route('POST', '/api/inboxes/:id/read-all', (c) => {
  needAdmin(c);
  store.markAllRead(c.params.id);
  send(c.res, 200, { ok: true });
});

route('GET', '/api/inboxes/:id/messages', (c) => {
  needInbox(c, c.params.id);
  if (!store.getInbox(c.params.id)) throw new HttpError(404, 'Inbox not found');
  const p = c.url.searchParams;
  send(c.res, 200, store.listMessages(c.params.id, {
    q: (p.get('q') || '').slice(0, 200),
    unread: p.get('unread') === '1',
    limit: Number(p.get('limit')) || 50,
    offset: Number(p.get('offset')) || 0,
  }));
});

// HTTP ingest: for NAT/firewalled setups where SMTP isn't reachable.
route('POST', '/api/inboxes/:id/ingest', async (c) => {
  needInbox(c, c.params.id);
  if (!store.getInbox(c.params.id)) throw new HttpError(404, 'Inbox not found');
  const ct = (c.req.headers['content-type'] || '').toLowerCase();
  const body = await readBody(c.req, config.maxMessageBytes * 1.4);
  let raw, envelope = { remote: clientIp(c.req), via: 'http' };
  if (ct.includes('application/json')) {
    let j;
    try { j = JSON.parse(body.toString()); } catch { throw new HttpError(400, 'Invalid JSON'); }
    raw = await compose({
      from: j.from || 'ingest@mailnest.local',
      to: j.to || 'inbox@mailnest.local',
      cc: j.cc, bcc: j.bcc, replyTo: j.replyTo,
      subject: j.subject || '(no subject)',
      text: j.text, html: j.html,
      attachments: (j.attachments || []).map((a: Json) => ({
        filename: a.filename, contentType: a.contentType, content: a.content, encoding: 'base64', cid: a.cid,
      })),
    });
  } else {
    raw = body; // raw RFC822 / .eml
  }
  if (!raw.length) throw new HttpError(400, 'Empty message');
  const m = await store.addMessage(c.params.id, raw, envelope);
  send(c.res, 201, m);
});

route('GET', '/api/messages/:id', async (c) => {
  const row = loadMessage(c);
  const p = await parse(store.rawOf(row));
  const s = store.messageSummary(row);
  send(c.res, 200, {
    ...s,
    cc: addrList(p.cc),
    replyTo: addrList(p.replyTo),
    envelope: JSON.parse(row.envelope),
    date: p.date ? p.date.toISOString() : null,
    messageId: p.messageId || '',
    html: p.html || '',
    text: p.text || '',
    headers: p.headerLines.map((h) => {
      const i = h.line.indexOf(':');
      return { key: h.key, value: h.line.slice(i + 1).replace(/\r?\n\s+/g, ' ').trim() };
    }),
    attachments: p.attachments.map((a, i) => ({
      index: i,
      filename: a.filename || `attachment-${i + 1}`,
      contentType: a.contentType,
      size: a.size,
      cid: a.cid || '',
      inline: a.contentDisposition === 'inline' || !!a.related,
    })),
  });
});

// Sandboxed HTML preview (loaded inside an iframe).
route('GET', '/api/messages/:id/html', async (c) => {
  const row = loadMessage(c);
  const p = await parse(store.rawOf(row));
  const blockRemote = c.url.searchParams.get('remote') === '0';
  let html = p.html;
  if (!html) {
    const esc = (p.text || '').replace(/[&<>]/g, (ch) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' } as Record<string, string>)[ch]!);
    html = `<pre style="font:14px/1.6 ui-monospace,monospace;white-space:pre-wrap;margin:0;padding:16px">${esc.replace(/(https?:\/\/[^\s<]+)/g, '<a href="$1">$1</a>')}</pre>`;
  }
  const csp = [
    'sandbox allow-popups allow-popups-to-escape-sandbox',
    "default-src 'none'",
    `img-src ${blockRemote ? 'data:' : '* data:'}`,
    "style-src 'unsafe-inline' *",
    'font-src * data:',
    "frame-ancestors 'self'",
  ].join('; ');
  send(c.res, 200, `<!doctype html><meta charset="utf-8"><base target="_blank">${html}`, {
    'Content-Type': 'text/html; charset=utf-8',
    'Content-Security-Policy': csp,
    'Cache-Control': 'no-store',
  });
});

route('GET', '/api/messages/:id/raw', (c) => {
  const row = loadMessage(c);
  const dl = c.url.searchParams.get('download') === '1';
  send(c.res, 200, store.rawOf(row), {
    'Content-Type': dl ? 'message/rfc822' : 'text/plain; charset=utf-8',
    ...(dl ? { 'Content-Disposition': `attachment; filename="${row.id}.eml"` } : {}),
  });
});

route('GET', '/api/messages/:id/attachments/:idx', async (c) => {
  const row = loadMessage(c);
  const p = await parse(store.rawOf(row));
  const a = p.attachments[+c.params.idx];
  if (!a) throw new HttpError(404, 'Attachment not found');
  const name = encodeURIComponent(a.filename || `attachment-${c.params.idx}`);
  send(c.res, 200, a.content, {
    'Content-Type': 'application/octet-stream',
    'Content-Disposition': `attachment; filename*=UTF-8''${name}`,
  });
});

route('POST', '/api/messages/bulk', async (c) => {
  needAdmin(c);
  const { action, ids, to } = await jsonBody(c.req);
  if (!Array.isArray(ids) || !ids.length || ids.length > 500 || !ids.every((i) => typeof i === 'string')) {
    throw new HttpError(400, 'ids must be a list of 1-500 message ids');
  }
  if (action === 'delete') return send(c.res, 200, { ok: true, count: store.deleteMessages(ids) });
  if (action === 'move') {
    if (!store.getInbox(to)) throw new HttpError(404, 'Target inbox not found');
    return send(c.res, 200, { ok: true, count: store.moveMessages(ids, to) });
  }
  throw new HttpError(400, 'Unknown action');
});

route('PATCH', '/api/messages/:id', async (c) => {
  const row = loadMessage(c);
  const { read } = await jsonBody(c.req);
  store.setRead(row.id, read !== false);
  send(c.res, 200, { ok: true });
});
route('DELETE', '/api/messages/:id', (c) => {
  const row = loadMessage(c);
  store.deleteMessage(row.id);
  send(c.res, 200, { ok: true });
});

route('GET', '/healthz', (c) => send(c.res, 200, { ok: true }));

// ---------- static ----------
// The UI is written in TypeScript (public/app.ts). Browsers get it as /app.js,
// transpiled on demand by Bun (no build step) and cached until the file changes.
const transpiler = new Bun.Transpiler({ loader: 'ts' });
let uiCache: { mtime: number; code: string } | null = null;
async function uiScript(): Promise<string> {
  const file = Bun.file(path.join(PUBLIC_DIR, 'app.ts'));
  const mtime = file.lastModified;
  if (!uiCache || uiCache.mtime !== mtime) uiCache = { mtime, code: transpiler.transformSync(await file.text()) };
  return uiCache.code;
}

async function serveStatic(res: ServerResponse, pathname: string): Promise<void> {
  const rel = pathname === '/' ? 'index.html' : pathname.slice(1);
  const file = path.join(PUBLIC_DIR, rel);
  if (!file.startsWith(PUBLIC_DIR + path.sep) || !(path.extname(file) in MIME)) return send(res, 404, 'Not found');
  try {
    const buf = rel === 'app.js' ? await uiScript() : await readFile(file);
    send(res, 200, buf, {
      'Content-Type': MIME[path.extname(file)]!,
      'Cache-Control': 'no-cache',
      'Content-Security-Policy': "default-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; frame-src 'self'; frame-ancestors 'self'",
    });
  } catch {
    send(res, 404, 'Not found');
  }
}

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url || '/', 'http://x');
  const pathname = decodeURIComponent(url.pathname);
  try {
    if (pathname.startsWith('/api/') || pathname === '/healthz') {
      const method = req.method;
      // CSRF guard for cookie-authenticated writes.
      if (method !== 'GET' && method !== 'HEAD' && !req.headers.authorization && !req.headers['x-api-token']
          && req.headers['x-requested-with'] !== 'mailnest') {
        throw new HttpError(403, 'Missing X-Requested-With header');
      }
      for (const r of routes) {
        if (r.method !== method) continue;
        const m = r.re.exec(pathname);
        if (!m) continue;
        const params = Object.fromEntries(r.keys.map((k, i) => [k, decodeURIComponent(m[i + 1])]));
        return await r.handler({ req, res, url, params, auth: authOf(req) });
      }
      throw new HttpError(404, 'Not found');
    }
    if (req.method !== 'GET') throw new HttpError(405, 'Method not allowed');
    await serveStatic(res, pathname);
  } catch (err) {
    if (res.headersSent) return res.end();
    if (err instanceof HttpError) return send(res, err.status, { error: err.message });
    console.error('[http] error:', err);
    send(res, 500, { error: 'Internal server error' });
  }
});

// ---------- boot ----------
let inboxes = store.listInboxes();
if (!inboxes.length) {
  const first = store.createInbox('My First Inbox');
  await store.addMessage(first.id, await welcomeMail(), { from: 'hello@mailnest.local', to: ['you@example.com'] });
  inboxes = store.listInboxes();
}
startSmtp(inboxes[0].id);
server.listen(config.port, '0.0.0.0', () => {
  console.log(`[http] UI + API on :${config.port}`);
  if (config.adminPasswordGenerated) {
    console.log(`[auth] ADMIN_PASSWORD not set — generated one (stored in ${config.dataDir}/.admin_password):\n         ${config.adminPassword}`);
  }
});
store.cleanup();
setInterval(store.cleanup, 3_600_000).unref();

for (const sig of ['SIGTERM', 'SIGINT']) process.on(sig, () => process.exit(0));
