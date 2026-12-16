import { randomBytes } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';

const env = process.env;
const num = (v: string | undefined, d: number): number => (v === undefined || v === '' || Number.isNaN(+v) ? d : +v);

const dataDir = path.resolve(env.DATA_DIR || './data');
mkdirSync(dataDir, { recursive: true });

// Persisted secrets so sessions & generated password survive restarts.
function persisted(name: string, make: () => string): string {
  const file = path.join(dataDir, name);
  if (existsSync(file)) return readFileSync(file, 'utf8').trim();
  const value = make();
  writeFileSync(file, value + '\n', { mode: 0o600 });
  return value;
}

const smtpPort = num(env.SMTP_PORT, 2525);

export const config = {
  dataDir,
  port: num(env.PORT, 3000),
  smtpPort,
  smtpRequireAuth: (env.SMTP_REQUIRE_AUTH ?? 'true') !== 'false',
  tlsKey: env.SMTP_TLS_KEY || '',
  tlsCert: env.SMTP_TLS_CERT || '',
  // What the UI shows in the "Integration" snippets:
  publicSmtpHost: env.PUBLIC_SMTP_HOST || '',
  publicSmtpPort: num(env.SMTP_PUBLIC_PORT, smtpPort),
  maxMessageBytes: num(env.MAX_MESSAGE_MB, 25) * 1024 * 1024,
  maxPerInbox: num(env.MAX_MESSAGES_PER_INBOX, 500),
  retentionDays: num(env.RETENTION_DAYS, 14),
  adminPassword: env.ADMIN_PASSWORD || persisted('.admin_password', () => randomBytes(9).toString('base64url')),
  adminPasswordGenerated: !env.ADMIN_PASSWORD,
  secret: env.SESSION_SECRET || persisted('.secret', () => randomBytes(32).toString('hex')),
  sessionHours: num(env.SESSION_HOURS, 24 * 14),
};
