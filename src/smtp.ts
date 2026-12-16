import { readFileSync } from 'node:fs';
import { SMTPServer } from 'smtp-server';
import { config } from './config.ts';
import { addMessage, inboxByCreds } from './store.ts';

export function startSmtp(defaultInboxId: string): SMTPServer {
  const tls = config.tlsKey && config.tlsCert
    ? { key: readFileSync(config.tlsKey), cert: readFileSync(config.tlsCert) }
    : null;

  const server = new SMTPServer({
    name: 'mailnest',
    banner: 'Mailnest sandbox SMTP — mail is captured, never delivered',
    authOptional: !config.smtpRequireAuth,
    allowInsecureAuth: true,
    // Without a real cert, advertising STARTTLS only breaks clients that
    // verify certificates. Offer it only when a cert is configured.
    disabledCommands: tls ? [] : ['STARTTLS'],
    ...(tls || {}),
    size: config.maxMessageBytes,
    maxClients: 100,
    onAuth(auth, session, cb) {
      const inbox = inboxByCreds(auth.username ?? '', auth.password ?? '');
      if (!inbox) return cb(new Error('Invalid SMTP credentials'));
      cb(null, { user: inbox.id });
    },
    onData(stream, session, cb) {
      const chunks: Buffer[] = [];
      stream.on('data', (c) => chunks.push(c));
      stream.on('end', async () => {
        if (stream.sizeExceeded) {
          return cb(Object.assign(new Error('Message exceeds size limit'), { responseCode: 552 }));
        }
        try {
          const inboxId = (session.user as string | undefined) || defaultInboxId;
          const envelope = {
            from: (session.envelope.mailFrom ? session.envelope.mailFrom.address : '') || '',
            to: session.envelope.rcptTo.map((r) => r.address),
            remote: session.remoteAddress,
          };
          await addMessage(inboxId, Buffer.concat(chunks), envelope);
          cb();
        } catch (err) {
          console.error('[smtp] failed to store message:', err);
          cb(new Error('Failed to process message'));
        }
      });
    },
  });
  server.on('error', (err) => console.error('[smtp] error:', err.message));
  server.listen(config.smtpPort, '0.0.0.0', () => console.log(`[smtp] listening on :${config.smtpPort}`));
  return server;
}
