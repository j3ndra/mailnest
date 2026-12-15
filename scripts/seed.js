// Usage: SMTP_HOST=localhost SMTP_PORT=2525 SMTP_USER=... SMTP_PASS=... node scripts/seed.js
import nodemailer from 'nodemailer';

const t = nodemailer.createTransport({
  host: process.env.SMTP_HOST || 'localhost',
  port: +(process.env.SMTP_PORT || 2525),
  secure: false,
  ignoreTLS: true,
  auth: process.env.SMTP_USER ? { user: process.env.SMTP_USER, pass: process.env.SMTP_PASS } : undefined,
});

const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'base64');

const mails = [
  {
    from: '"Acme Billing" <billing@acme.test>', to: 'jane@example.com', subject: 'Your invoice #1042 is ready',
    text: 'Hi Jane,\n\nYour invoice is attached.\n\nhttp://acme.test/invoices/1042',
    html: '<h2 style="font-family:sans-serif">Invoice #1042</h2><p>Hi Jane, your invoice is ready.</p><p><a href="http://acme.test/invoices/1042">View invoice</a></p><img src="cid:logo" width="48" height="48"><img src="https://example.com/pixel.gif" width="1" height="1">',
    attachments: [{ filename: 'invoice-1042.txt', content: 'Total: $42.00\n' }, { filename: 'logo.png', content: png, cid: 'logo' }],
  },
  {
    from: 'noreply@app.test', to: ['a@example.com', 'b@example.com'], cc: 'boss@example.com', subject: 'Reset your password',
    text: 'Click to reset: https://app.test/reset?token=abc123',
    html: '<div style="font-family:sans-serif;max-width:480px;margin:auto"><h1>Reset password</h1><p>We received a request to reset your password.</p><a href="https://app.test/reset?token=abc123" style="background:#111;color:#fff;padding:12px 20px;border-radius:8px;text-decoration:none">Reset password</a></div>',
  },
  { from: 'plain@text.test', to: 'x@example.com', subject: 'Plain text only', text: 'Nothing fancy here.\nJust text.' },
];
for (const m of mails) console.log('sent', (await t.sendMail(m)).response);
