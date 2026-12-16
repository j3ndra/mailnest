// End-to-end smoke test against a running server.
// Usage: BASE=http://localhost:3000 SMTP_PORT=2525 ADMIN_PASSWORD=x bun scripts/smoke.ts
import assert from 'node:assert/strict';
import nodemailer from 'nodemailer';

const BASE = process.env.BASE || 'http://localhost:3000';
const SMTP_HOST = process.env.SMTP_HOST || 'localhost';
const SMTP_PORT = +(process.env.SMTP_PORT || 2525);
const H = { 'X-Requested-With': 'mailnest', 'Content-Type': 'application/json' };

interface Inbox { id: string; smtp_user: string; smtp_pass: string; api_token: string; name: string }
interface Summary { id: string; subject: string }

const login = await fetch(`${BASE}/api/login`, { method: 'POST', headers: H, body: JSON.stringify({ password: process.env.ADMIN_PASSWORD }) });
assert.equal(login.status, 200, 'login');
const cookie = login.headers.get('set-cookie')!.split(';')[0]!;
const api = async <T = any>(path: string, init: RequestInit = {}): Promise<T> => {
  const r = await fetch(BASE + path, { ...init, headers: { ...H, cookie, ...(init.headers as Record<string, string>) } });
  assert.ok(r.ok, `${init.method || 'GET'} ${path} -> ${r.status}`);
  return r.json() as Promise<T>;
};

const [inbox] = await api<Inbox[]>('/api/inboxes') as [Inbox, ...Inbox[]];
const subject = `smoke-${Date.now()}`;

// 1) SMTP with credentials
const t = nodemailer.createTransport({ host: SMTP_HOST, port: SMTP_PORT, ignoreTLS: true, auth: { user: inbox.smtp_user, pass: inbox.smtp_pass } });
await t.sendMail({ from: 'a@smoke.test', to: 'b@smoke.test', subject, text: 'hi', html: '<b>hi</b>', attachments: [{ filename: 'x.txt', content: 'x' }] });
// 2) SMTP with wrong credentials must fail
const bad = nodemailer.createTransport({ host: SMTP_HOST, port: SMTP_PORT, ignoreTLS: true, auth: { user: inbox.smtp_user, pass: 'wrong' } });
await assert.rejects(bad.sendMail({ from: 'a@smoke.test', to: 'b@smoke.test', subject: 'nope', text: 'x' }), 'bad creds rejected');
// 3) HTTP ingest with the inbox token
const ing = await fetch(`${BASE}/api/inboxes/${inbox.id}/ingest`, { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${inbox.api_token}` }, body: JSON.stringify({ from: 'c@smoke.test', to: 'd@smoke.test', subject: subject + '-http', text: 'via http' }) });
assert.equal(ing.status, 201, 'ingest');

const { messages } = await api<{ messages: Summary[] }>(`/api/inboxes/${inbox.id}/messages?q=${subject}`);
assert.equal(messages.length, 2, 'both messages stored');
const smtpMsg = messages.find((m) => m.subject === subject)!;
const detail = await api(`/api/messages/${smtpMsg.id}`);
assert.equal(detail.attachments.length, 1, 'attachment parsed');
assert.ok(detail.html.includes('<b>hi</b>'), 'html parsed');

// 4) Bulk move + bulk delete
const other = await api<Inbox>('/api/inboxes', { method: 'POST', body: JSON.stringify({ name: 'smoke-target' }) });
const ids = messages.map((m) => m.id);
await api('/api/messages/bulk', { method: 'POST', body: JSON.stringify({ action: 'move', ids, to: other.id }) });
assert.equal((await api<{ total: number }>(`/api/inboxes/${other.id}/messages`)).total, 2, 'messages moved');
assert.equal((await api<{ total: number }>(`/api/inboxes/${inbox.id}/messages?q=${subject}`)).total, 0, 'moved out of source');
await api('/api/messages/bulk', { method: 'POST', body: JSON.stringify({ action: 'delete', ids }) });
assert.equal((await api<{ total: number }>(`/api/inboxes/${other.id}/messages`)).total, 0, 'messages deleted');
await api(`/api/inboxes/${other.id}`, { method: 'DELETE' });

// 5) The TypeScript UI is served to browsers as JavaScript
const ui = await fetch(`${BASE}/app.js`);
assert.equal(ui.status, 200, 'ui script');
assert.match(ui.headers.get('content-type') || '', /javascript/);
assert.equal((await fetch(`${BASE}/app.ts`)).status, 404, 'ts source is not served');

// 6) Unauthenticated access is refused
assert.equal((await fetch(`${BASE}/api/inboxes`)).status, 401, 'api requires auth');
console.log('smoke OK');
