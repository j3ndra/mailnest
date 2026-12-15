import { randomBytes } from 'node:crypto';
import { EventEmitter } from 'node:events';
import { openDb } from './db.js';
import { addrList, parse } from './mail.js';
import { config } from './config.js';

export const bus = new EventEmitter();
const db = openDb(config.dataDir);
const rid = (n = 9) => randomBytes(n).toString('base64url');
const emit = (type, data) => bus.emit('event', { type, ...data });

// ---------- inboxes ----------
export function createInbox(name) {
  const inbox = {
    id: rid(6),
    name: String(name || '').trim().slice(0, 60) || 'Untitled inbox',
    smtp_user: 'mn_' + randomBytes(5).toString('hex'),
    smtp_pass: rid(12),
    api_token: 'mnt_' + rid(24),
    created_at: Date.now(),
  };
  db.prepare(
    'INSERT INTO inboxes (id,name,smtp_user,smtp_pass,api_token,created_at) VALUES (?,?,?,?,?,?)',
  ).run(inbox.id, inbox.name, inbox.smtp_user, inbox.smtp_pass, inbox.api_token, inbox.created_at);
  emit('inbox.changed', {});
  return inbox;
}

export const listInboxes = () =>
  db
    .prepare(
      `SELECT i.*,
        (SELECT COUNT(*) FROM messages m WHERE m.inbox_id = i.id) AS total,
        (SELECT COUNT(*) FROM messages m WHERE m.inbox_id = i.id AND m.is_read = 0) AS unread
       FROM inboxes i ORDER BY i.created_at`,
    )
    .all();

export const getInbox = (id) => db.prepare('SELECT * FROM inboxes WHERE id = ?').get(id);
export const inboxByCreds = (u, p) => {
  const row = db.prepare('SELECT * FROM inboxes WHERE smtp_user = ?').get(String(u));
  return row && row.smtp_pass === String(p) ? row : null;
};
export const inboxByToken = (t) => db.prepare('SELECT * FROM inboxes WHERE api_token = ?').get(String(t));

export function renameInbox(id, name) {
  const r = db.prepare('UPDATE inboxes SET name = ? WHERE id = ?').run(String(name).trim().slice(0, 60) || 'Untitled inbox', id);
  emit('inbox.changed', {});
  return r.changes > 0;
}

export function rotateInbox(id) {
  const r = db
    .prepare('UPDATE inboxes SET smtp_pass = ?, api_token = ? WHERE id = ?')
    .run(rid(12), 'mnt_' + rid(24), id);
  emit('inbox.changed', {});
  return r.changes > 0;
}

export function deleteInbox(id) {
  const r = db.prepare('DELETE FROM inboxes WHERE id = ?').run(id);
  emit('inbox.changed', {});
  return r.changes > 0;
}

// ---------- messages ----------
const summary = (r) => ({
  id: r.id,
  inbox_id: r.inbox_id,
  created_at: r.created_at,
  from: { name: r.from_name, address: r.from_addr },
  to: JSON.parse(r.to_addrs),
  subject: r.subject,
  preview: r.preview,
  size: r.size,
  has_html: !!r.has_html,
  att_count: r.att_count,
  read: !!r.is_read,
});

export async function addMessage(inboxId, raw, envelope = {}) {
  const p = await parse(raw);
  const from = addrList(p.from)[0] || { name: '', address: envelope.from || '' };
  let to = addrList(p.to);
  if (!to.length && envelope.to?.length) to = envelope.to.map((address) => ({ name: '', address }));
  const text = p.text || '';
  const row = {
    id: rid(9),
    inbox_id: inboxId,
    created_at: Date.now(),
    from_addr: from.address,
    from_name: from.name,
    to_addrs: JSON.stringify(to),
    subject: p.subject || '(no subject)',
    preview: text.replace(/\s+/g, ' ').trim().slice(0, 180),
    text: text.slice(0, 200_000),
    size: raw.length,
    has_html: p.html ? 1 : 0,
    att_count: p.attachments.length,
    is_read: 0,
    envelope: JSON.stringify(envelope),
    raw,
  };
  db.prepare(
    `INSERT INTO messages (id,inbox_id,created_at,from_addr,from_name,to_addrs,subject,preview,text,size,has_html,att_count,is_read,envelope,raw)
     VALUES (@id,@inbox_id,@created_at,@from_addr,@from_name,@to_addrs,@subject,@preview,@text,@size,@has_html,@att_count,@is_read,@envelope,@raw)`,
  ).run(row);
  if (config.maxPerInbox > 0) {
    db.prepare(
      `DELETE FROM messages WHERE inbox_id = ? AND id IN
       (SELECT id FROM messages WHERE inbox_id = ? ORDER BY created_at DESC LIMIT -1 OFFSET ?)`,
    ).run(inboxId, inboxId, config.maxPerInbox);
  }
  const s = summary(row);
  emit('message.new', { inbox_id: inboxId, message: s });
  return s;
}

export function listMessages(inboxId, { q = '', unread = false, limit = 50, offset = 0 } = {}) {
  const where = ['inbox_id = ?'];
  const args = [inboxId];
  if (unread) where.push('is_read = 0');
  if (q) {
    where.push('(subject LIKE ? ESCAPE \'\\\' OR from_addr LIKE ? ESCAPE \'\\\' OR from_name LIKE ? ESCAPE \'\\\' OR to_addrs LIKE ? ESCAPE \'\\\' OR text LIKE ? ESCAPE \'\\\')');
    const like = `%${q.replace(/[\\%_]/g, (c) => '\\' + c)}%`;
    args.push(like, like, like, like, like);
  }
  const clause = where.join(' AND ');
  const total = db.prepare(`SELECT COUNT(*) AS n FROM messages WHERE ${clause}`).get(...args).n;
  const rows = db
    .prepare(
      `SELECT id,inbox_id,created_at,from_addr,from_name,to_addrs,subject,preview,size,has_html,att_count,is_read
       FROM messages WHERE ${clause} ORDER BY created_at DESC LIMIT ? OFFSET ?`,
    )
    .all(...args, Math.min(limit, 200), offset);
  return { total, messages: rows.map(summary) };
}

export const getMessageRow = (id) => db.prepare('SELECT * FROM messages WHERE id = ?').get(id);
export const messageSummary = summary;
export const rawOf = (row) => Buffer.from(row.raw);

export function setRead(id, read) {
  const row = getMessageRow(id);
  if (!row) return false;
  db.prepare('UPDATE messages SET is_read = ? WHERE id = ?').run(read ? 1 : 0, id);
  emit('message.updated', { inbox_id: row.inbox_id, id, read: !!read });
  return true;
}

export function markAllRead(inboxId) {
  db.prepare('UPDATE messages SET is_read = 1 WHERE inbox_id = ?').run(inboxId);
  emit('inbox.updated', { inbox_id: inboxId });
}

export function deleteMessage(id) {
  const row = db.prepare('SELECT inbox_id FROM messages WHERE id = ?').get(id);
  if (!row) return false;
  db.prepare('DELETE FROM messages WHERE id = ?').run(id);
  emit('message.deleted', { inbox_id: row.inbox_id, id });
  return true;
}

export function purgeInbox(inboxId) {
  db.prepare('DELETE FROM messages WHERE inbox_id = ?').run(inboxId);
  emit('inbox.updated', { inbox_id: inboxId });
}

export function cleanup() {
  if (config.retentionDays > 0) {
    const cutoff = Date.now() - config.retentionDays * 86_400_000;
    const r = db.prepare('DELETE FROM messages WHERE created_at < ?').run(cutoff);
    if (r.changes) emit('inbox.updated', {});
  }
  db.exec('PRAGMA wal_checkpoint(TRUNCATE)');
}
