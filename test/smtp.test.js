import test from 'node:test';
import assert from 'node:assert/strict';
import { SMTPServer } from 'smtp-server';
import { simpleParser } from 'mailparser';

import { sendViaSmtp } from '../src/send.js';

function startSmtp({ requireAuth = false } = {}) {
    const received = [];
    const server = new SMTPServer({
        secure: false,
        authOptional: !requireAuth,
        disabledCommands: requireAuth ? [] : ['AUTH'],
        allowInsecureAuth: true,
        onAuth(auth, session, cb) {
            if (auth.username === 'me@test.local' && auth.password === 'right') return cb(null, { user: 'me' });
            return cb(new Error('535 Invalid login'));
        },
        onData(stream, session, cb) {
            simpleParser(stream).then((m) => { received.push(m); cb(); }).catch(cb);
        },
    });
    return new Promise((resolve) => server.listen(0, '127.0.0.1', () => resolve({ server, port: server.server.address().port, received })));
}

const MAIL = {
    to: 'boss@test.local',
    cc: 'team@test.local',
    replyTo: 'reply@test.local',
    subject: '2 new results: Prices',
    html: '<h1>Report</h1><table><tr><td>Laptop</td></tr></table>',
    text: 'Report\nLaptop',
    attachments: [{ filename: 'prices.csv', content: Buffer.from('title,price\r\nLaptop,999\r\n'), contentType: 'text/csv' }],
};

test('sends a real email through SMTP with HTML, text and attachment', async () => {
    const { server, port, received } = await startSmtp();
    try {
        const r = await sendViaSmtp({ host: '127.0.0.1', port, secure: false, from: 'Alerts <alerts@test.local>', allowSelfSigned: true }, MAIL);
        assert.equal(r.via, 'smtp');
        assert.equal(received.length, 1);
        const m = received[0];
        assert.equal(m.subject, MAIL.subject);
        assert.equal(m.from.value[0].name, 'Alerts');
        assert.equal(m.from.value[0].address, 'alerts@test.local');
        assert.equal(m.to.text, 'boss@test.local');
        assert.equal(m.cc.text, 'team@test.local');
        assert.equal(m.replyTo.text, 'reply@test.local');
        assert.ok(m.html.includes('<h1>Report</h1>'));
        assert.ok(m.text.includes('Laptop'));
        assert.equal(m.attachments.length, 1);
        assert.equal(m.attachments[0].filename, 'prices.csv');
        assert.equal(m.attachments[0].content.toString(), 'title,price\r\nLaptop,999\r\n');
    } finally {
        server.close();
    }
});

test('a wrong SMTP password gives a clear message', async () => {
    const { server, port } = await startSmtp({ requireAuth: true });
    try {
        await assert.rejects(
            sendViaSmtp({ host: '127.0.0.1', port, secure: false, user: 'me@test.local', password: 'wrong', from: 'a@test.local', allowSelfSigned: true }, MAIL),
            /rejected the login.*App Password/,
        );
    } finally {
        server.close();
    }
});
