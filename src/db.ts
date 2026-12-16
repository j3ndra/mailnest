import { Database } from 'bun:sqlite';
import path from 'node:path';

export function openDb(dir: string): Database {
  const db = new Database(path.join(dir, 'mailnest.db'), { create: true, strict: true });
  db.exec(`
    PRAGMA journal_mode = WAL;
    PRAGMA synchronous = NORMAL;
    PRAGMA foreign_keys = ON;

    CREATE TABLE IF NOT EXISTS inboxes (
      id          TEXT PRIMARY KEY,
      name        TEXT NOT NULL,
      smtp_user   TEXT NOT NULL UNIQUE,
      smtp_pass   TEXT NOT NULL,
      api_token   TEXT NOT NULL UNIQUE,
      created_at  INTEGER NOT NULL
    );

    CREATE TABLE IF NOT EXISTS messages (
      id          TEXT PRIMARY KEY,
      inbox_id    TEXT NOT NULL REFERENCES inboxes(id) ON DELETE CASCADE,
      created_at  INTEGER NOT NULL,
      from_addr   TEXT NOT NULL DEFAULT '',
      from_name   TEXT NOT NULL DEFAULT '',
      to_addrs    TEXT NOT NULL DEFAULT '[]',
      subject     TEXT NOT NULL DEFAULT '',
      preview     TEXT NOT NULL DEFAULT '',
      text        TEXT NOT NULL DEFAULT '',
      size        INTEGER NOT NULL DEFAULT 0,
      has_html    INTEGER NOT NULL DEFAULT 0,
      att_count   INTEGER NOT NULL DEFAULT 0,
      is_read     INTEGER NOT NULL DEFAULT 0,
      envelope    TEXT NOT NULL DEFAULT '{}',
      raw         BLOB NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_messages_inbox ON messages(inbox_id, created_at DESC);
  `);
  return db;
}
