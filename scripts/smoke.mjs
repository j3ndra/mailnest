// End-to-end smoke test against a running server.
// Usage: BASE=http://localhost:3000 SMTP_PORT=2525 ADMIN_PASSWORD=x node scripts/smoke.mjs
import assert from 'node:assert/strict';
import nodemailer from 'nodemailer';

const BASE = process.env.BASE || 'http://localhost:3000';
const SMTP_HOST = process.env.SMTP_HOST || 'localhost';
const SMTP_PORT = +(process.env.SMTP_PORT || 2525);
const H = { 'X-Requested-With': 'mailnest', 'Content-Type': 'application/json' };

const login = await fetch(`${BASE}/api/login`, { method: 'POST', headers: H, body: JSON.stringify({ password: process.env.ADMIN_PASSWORD }) });
assert.equal(login.status, 200, 'login');
const cookie = login.headers.get('set-cookie').split(';')[0];
const api = async (path, init = {}) => {
  const r = await fetch(BASE + path, { ...init, headers: { ...H, cookie, ...init.headers } });
  assert.ok(r.ok, `${init.method || 'GET'} ${path} -> ${r.status}`);
  return r.json();
};

const [inbox] = await api('/api/inboxes');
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

const { messages } = await api(`/api/inboxes/${inbox.id}/messages?q=${subject}`);
assert.equal(messages.length, 2, 'both messages stored');
const smtpMsg = messages.find((m) => m.subject === subject);
const detail = await api(`/api/messages/${smtpMsg.id}`);
assert.equal(detail.attachments.length, 1, 'attachment parsed');
assert.ok(detail.html.includes('<b>hi</b>'), 'html parsed');

// 4) Unauthenticated access is refused
assert.equal((await fetch(`${BASE}/api/inboxes`)).status, 401, 'api requires auth');
console.log('smoke OK');
