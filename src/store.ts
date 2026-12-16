import { randomBytes } from 'node:crypto';
import { EventEmitter } from 'node:events';
import { openDb } from './db.ts';
import { addrList, parse, type Addr } from './mail.ts';
import { config } from './config.ts';

export interface Inbox {
  id: string;
  name: string;
  smtp_user: string;
  smtp_pass: string;
  api_token: string;
  created_at: number;
}
export interface InboxWithCounts extends Inbox { total: number; unread: number }

export interface Envelope { from?: string; to?: string[]; remote?: string; via?: string }

/** A row of the `messages` table. */
export interface MessageRow {
  id: string;
  inbox_id: string;
  created_at: number;
  from_addr: string;
  from_name: string;
  to_addrs: string;
  subject: string;
  preview: string;
  text: string;
  size: number;
  has_html: number;
  att_count: number;
  is_read: number;
  envelope: string;
  raw: Uint8Array;
}

export interface MessageSummary {
  id: string;
  inbox_id: string;
  created_at: number;
  from: Addr;
  to: Addr[];
  subject: string;
  preview: string;
  size: number;
  has_html: boolean;
  att_count: number;
  read: boolean;
}

export type StoreEvent =
  | { type: 'inbox.changed' }
  | { type: 'inbox.updated'; inbox_id?: string }
  | { type: 'message.new'; inbox_id: string; message: MessageSummary }
  | { type: 'message.updated'; inbox_id: string; id: string; read: boolean }
  | { type: 'message.deleted'; inbox_id: string; id: string };

export const bus = new EventEmitter();
const db = openDb(config.dataDir);
const rid = (n = 9): string => randomBytes(n).toString('base64url');
const emit = (ev: StoreEvent) => bus.emit('event', ev);

// ---------- inboxes ----------
export function createInbox(name?: string): Inbox {
  const inbox: Inbox = {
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
  emit({ type: 'inbox.changed' });
  return inbox;
}

export const listInboxes = (): InboxWithCounts[] =>
  db
    .prepare(
      `SELECT i.*,
        (SELECT COUNT(*) FROM messages m WHERE m.inbox_id = i.id) AS total,
        (SELECT COUNT(*) FROM messages m WHERE m.inbox_id = i.id AND m.is_read = 0) AS unread
       FROM inboxes i ORDER BY i.created_at`,
    )
    .all() as InboxWithCounts[];

export const getInbox = (id: string) => db.prepare('SELECT * FROM inboxes WHERE id = ?').get(id) as Inbox | null;
export const inboxByCreds = (u: string, p: string) => {
  const row = db.prepare('SELECT * FROM inboxes WHERE smtp_user = ?').get(String(u)) as Inbox | null;
  return row && row.smtp_pass === String(p) ? row : null;
};
export const inboxByToken = (t: string) => db.prepare('SELECT * FROM inboxes WHERE api_token = ?').get(String(t)) as Inbox | null;

export function renameInbox(id: string, name: unknown): boolean {
  const r = db.prepare('UPDATE inboxes SET name = ? WHERE id = ?').run(String(name).trim().slice(0, 60) || 'Untitled inbox', id);
  emit({ type: 'inbox.changed' });
  return r.changes > 0;
}

export function rotateInbox(id: string): boolean {
  const r = db
    .prepare('UPDATE inboxes SET smtp_pass = ?, api_token = ? WHERE id = ?')
    .run(rid(12), 'mnt_' + rid(24), id);
  emit({ type: 'inbox.changed' });
  return r.changes > 0;
}

export function deleteInbox(id: string): boolean {
  const r = db.prepare('DELETE FROM inboxes WHERE id = ?').run(id);
  emit({ type: 'inbox.changed' });
  return r.changes > 0;
}

// ---------- messages ----------
const summary = (r: MessageRow): MessageSummary => ({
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

export async function addMessage(inboxId: string, raw: Buffer, envelope: Envelope = {}): Promise<MessageSummary> {
  const p = await parse(raw);
  const from = addrList(p.from)[0] || { name: '', address: envelope.from || '' };
  let to = addrList(p.to);
  if (!to.length && envelope.to?.length) to = envelope.to.map((address) => ({ name: '', address }));
  const text = p.text || '';
  const row: MessageRow = {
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
  ).run({ ...row });
  trimInbox(inboxId);
  const s = summary(row);
  emit({ type: 'message.new', inbox_id: inboxId, message: s });
  return s;
}

function trimInbox(inboxId: string) {
  if (config.maxPerInbox <= 0) return;
  db.prepare(
    `DELETE FROM messages WHERE inbox_id = ? AND id IN
     (SELECT id FROM messages WHERE inbox_id = ? ORDER BY created_at DESC LIMIT -1 OFFSET ?)`,
  ).run(inboxId, inboxId, config.maxPerInbox);
}

export function listMessages(
  inboxId: string,
  { q = '', unread = false, limit = 50, offset = 0 }: { q?: string; unread?: boolean; limit?: number; offset?: number } = {},
): { total: number; messages: MessageSummary[] } {
  const where = ['inbox_id = ?'];
  const args: (string | number)[] = [inboxId];
  if (unread) where.push('is_read = 0');
  if (q) {
    where.push('(subject LIKE ? ESCAPE \'\\\' OR from_addr LIKE ? ESCAPE \'\\\' OR from_name LIKE ? ESCAPE \'\\\' OR to_addrs LIKE ? ESCAPE \'\\\' OR text LIKE ? ESCAPE \'\\\')');
    const like = `%${q.replace(/[\\%_]/g, (c) => '\\' + c)}%`;
    args.push(like, like, like, like, like);
  }
  const clause = where.join(' AND ');
  const total = (db.prepare(`SELECT COUNT(*) AS n FROM messages WHERE ${clause}`).get(...args) as { n: number }).n;
  const rows = db
    .prepare(
      `SELECT id,inbox_id,created_at,from_addr,from_name,to_addrs,subject,preview,size,has_html,att_count,is_read
       FROM messages WHERE ${clause} ORDER BY created_at DESC LIMIT ? OFFSET ?`,
    )
    .all(...args, Math.min(limit, 200), offset) as MessageRow[];
  return { total, messages: rows.map(summary) };
}

export const getMessageRow = (id: string) => db.prepare('SELECT * FROM messages WHERE id = ?').get(id) as MessageRow | null;
export const messageSummary = summary;
export const rawOf = (row: MessageRow) => Buffer.from(row.raw);

export function setRead(id: string, read: boolean): boolean {
  const row = getMessageRow(id);
  if (!row) return false;
  db.prepare('UPDATE messages SET is_read = ? WHERE id = ?').run(read ? 1 : 0, id);
  emit({ type: 'message.updated', inbox_id: row.inbox_id, id, read: !!read });
  return true;
}

export function markAllRead(inboxId: string) {
  db.prepare('UPDATE messages SET is_read = 1 WHERE inbox_id = ?').run(inboxId);
  emit({ type: 'inbox.updated', inbox_id: inboxId });
}

export function deleteMessage(id: string): boolean {
  const row = db.prepare('SELECT inbox_id FROM messages WHERE id = ?').get(id) as { inbox_id: string } | null;
  if (!row) return false;
  db.prepare('DELETE FROM messages WHERE id = ?').run(id);
  emit({ type: 'message.deleted', inbox_id: row.inbox_id, id });
  return true;
}

const marks = (ids: string[]) => ids.map(() => '?').join(',');
const sourceInboxes = (ids: string[]): string[] =>
  db.prepare(`SELECT DISTINCT inbox_id FROM messages WHERE id IN (${marks(ids)})`).all(...ids).map((r) => (r as { inbox_id: string }).inbox_id);

export function deleteMessages(ids: string[]): number {
  if (!ids.length) return 0;
  const from = sourceInboxes(ids);
  const r = db.prepare(`DELETE FROM messages WHERE id IN (${marks(ids)})`).run(...ids);
  for (const id of from) emit({ type: 'inbox.updated', inbox_id: id });
  return r.changes;
}

export function moveMessages(ids: string[], toInboxId: string): number {
  if (!ids.length) return 0;
  const from = sourceInboxes(ids);
  const r = db.prepare(`UPDATE messages SET inbox_id = ? WHERE id IN (${marks(ids)})`).run(toInboxId, ...ids);
  trimInbox(toInboxId);
  for (const id of new Set([...from, toInboxId])) emit({ type: 'inbox.updated', inbox_id: id });
  return r.changes;
}

export function purgeInbox(inboxId: string) {
  db.prepare('DELETE FROM messages WHERE inbox_id = ?').run(inboxId);
  emit({ type: 'inbox.updated', inbox_id: inboxId });
}

export function cleanup() {
  if (config.retentionDays > 0) {
    const cutoff = Date.now() - config.retentionDays * 86_400_000;
    const r = db.prepare('DELETE FROM messages WHERE created_at < ?').run(cutoff);
    if (r.changes) emit({ type: 'inbox.updated' });
  }
  db.exec('PRAGMA wal_checkpoint(TRUNCATE)');
}
