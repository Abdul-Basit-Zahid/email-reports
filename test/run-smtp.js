// Local SMTP server on port 2525 that saves each received email to test/.inbox/ as JSON.
import fs from 'node:fs';
import { SMTPServer } from 'smtp-server';
import { simpleParser } from 'mailparser';

const dir = new URL('./.inbox/', import.meta.url);
fs.mkdirSync(dir, { recursive: true });
let n = 0;
const server = new SMTPServer({
    authOptional: true,
    disabledCommands: ['AUTH', 'STARTTLS'],
    onData(stream, session, cb) {
        simpleParser(stream).then((m) => {
            n++;
            fs.writeFileSync(new URL(`mail-${n}.json`, dir), JSON.stringify({
                subject: m.subject, from: m.from?.text, to: m.to?.text, html: m.html, text: m.text,
                attachments: m.attachments.map((a) => ({ filename: a.filename, bytes: a.size, contentType: a.contentType })),
            }, null, 1));
            fs.writeFileSync(new URL(`mail-${n}.html`, dir), m.html || '');
            for (const a of m.attachments) fs.writeFileSync(new URL(`mail-${n}-${a.filename}`, dir), a.content);
            cb();
        }).catch(cb);
    },
});
server.listen(2525, '127.0.0.1', () => console.log('Test SMTP inbox ready on port 2525'));
