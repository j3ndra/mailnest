import { simpleParser, type AddressObject } from 'mailparser';
import MailComposer from 'nodemailer/lib/mail-composer/index.js';
import type Mail from 'nodemailer/lib/mailer/index.js';

export interface Addr { name: string; address: string }

export const addrList = (a: AddressObject | AddressObject[] | undefined): Addr[] =>
  (Array.isArray(a) ? a : a ? [a] : [])
    .flatMap((x) => x.value || [])
    .map((v) => ({ name: v.name || '', address: v.address || '' }));

// mailparser inlines cid: images as data: URIs by default, which is what we want
// (the preview iframe is sandboxed and cannot send cookies for sub-requests).
export const parse = (raw: Buffer | string) => simpleParser(raw);

export function compose(opts: Mail.Options): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    new MailComposer(opts).compile().build((err, buf) => (err ? reject(err) : resolve(buf)));
  });
}
