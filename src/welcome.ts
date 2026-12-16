import { compose } from './mail.ts';

export const welcomeMail = () =>
  compose({
    from: { name: 'Mailnest', address: 'hello@mailnest.local' },
    to: 'you@example.com',
    subject: 'Welcome to Mailnest 🪺',
    text: 'Welcome to Mailnest!\n\nPoint your app SMTP settings to this server (see the Integration button) and every email it sends lands here instead of a real inbox.\n\nTip: press j / k to move between messages, d to delete, / to search.',
    html: `<!doctype html><html><body style="margin:0;background:#f4f1ff;font-family:-apple-system,Segoe UI,Roboto,sans-serif">
<table width="100%" cellpadding="0" cellspacing="0" style="padding:32px 12px"><tr><td align="center">
<table width="560" cellpadding="0" cellspacing="0" style="max-width:560px;background:#fff;border-radius:16px;overflow:hidden;box-shadow:0 8px 30px rgba(80,60,200,.12)">
<tr><td style="background:linear-gradient(135deg,#6d5efc,#b45cff);padding:36px 32px;color:#fff">
<div style="font-size:13px;letter-spacing:.14em;text-transform:uppercase;opacity:.85">Mailnest</div>
<h1 style="margin:8px 0 0;font-size:28px;line-height:1.2">Your emails have a nest now.</h1></td></tr>
<tr><td style="padding:28px 32px;color:#2a2740;font-size:15px;line-height:1.65">
<p style="margin:0 0 14px">Point your app's SMTP settings at this server and every email it sends lands <strong>here</strong> — never in a real inbox.</p>
<ul style="padding-left:20px;margin:0 0 20px">
<li>Multiple inboxes, each with its own SMTP credentials</li>
<li>Live updates — no refresh needed</li>
<li>Responsive preview, raw source, headers and an HTML sanity check</li>
<li>HTTP ingest API for networks where SMTP ports are blocked</li></ul>
<a href="https://example.com" style="display:inline-block;background:#6d5efc;color:#fff;text-decoration:none;padding:12px 22px;border-radius:10px;font-weight:600">Open the integration guide</a>
<p style="margin:22px 0 0;font-size:13px;color:#7a7596">Shortcuts: <b>j</b>/<b>k</b> navigate · <b>d</b> delete · <b>/</b> search</p>
</td></tr></table></td></tr></table></body></html>`,
  });
