// What happens when Apify restarts a run or a user resurrects one: no second email, no second charge.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';

import { sendViaApify } from '../src/send.js';

const MAIN = fileURLToPath(new URL('../src/main.js', import.meta.url));
const input = { to: 'me@test.invalid', reportName: 'Prices', items: [{ url: 'a', price: 1 }, { url: 'b', price: 2 }], attachment: 'csv' };

function runActor(storage, actorInput, env = {}) {
    const inputDir = path.join(storage, 'key_value_stores', 'default');
    fs.mkdirSync(inputDir, { recursive: true });
    fs.writeFileSync(path.join(inputDir, 'INPUT.json'), JSON.stringify(actorInput));
    return new Promise((resolve, reject) => {
        const child = spawn(process.execPath, [MAIN], {
            env: {
                ...process.env,
                CRAWLEE_STORAGE_DIR: storage,
                CRAWLEE_PURGE_ON_START: '0',
                EMAIL_REPORTS_TEST_SINK: '1',
                ACTOR_TEST_PAY_PER_EVENT: 'true',
                ACTOR_USE_CHARGING_LOG_DATASET: 'true',
                ...env,
            },
        });
        let log = '';
        child.stdout.on('data', (d) => { log += d; });
        child.stderr.on('data', (d) => { log += d; });
        child.on('error', reject);
        child.on('close', (code) => resolve({ code, log }));
    });
}

function readItems(storage, name) {
    const dir = path.join(storage, 'datasets', name);
    if (!fs.existsSync(dir)) return [];
    return fs.readdirSync(dir)
        .filter((f) => /^\d+\.json$/.test(f))
        .sort()
        .map((f) => JSON.parse(fs.readFileSync(path.join(dir, f), 'utf8')));
}

const store = (storage) => path.join(storage, 'key_value_stores', 'default');
const charged = (storage) => readItems(storage, 'charging_log').filter((e) => e.eventName === 'email-sent').reduce((sum, e) => sum + e.chargedCount, 0);
const sentFile = (storage) => path.join(store(storage), 'TEST_SENT_EMAIL.json');
const tempStorage = () => fs.mkdtempSync(path.join(os.tmpdir(), 'email-resume-'));

for (const onlyNew of [true, false]) {
    test(`a run that starts again after sending does not email or charge twice (onlyNew ${onlyNew})`, async () => {
        const storage = tempStorage();
        try {
            const first = await runActor(storage, { ...input, onlyNew });
            assert.equal(first.code, 0, first.log);
            assert.equal(charged(storage), 1);
            fs.rmSync(sentFile(storage));

            const second = await runActor(storage, { ...input, onlyNew });
            assert.equal(second.code, 0, second.log);
            assert.match(second.log, /already been sent/);
            assert.equal(fs.existsSync(sentFile(storage)), false, 'no second email');
            assert.equal(charged(storage), 1);
            assert.equal(readItems(storage, 'default').length, 1, 'one result row');
        } finally {
            fs.rmSync(storage, { recursive: true, force: true });
        }
    });
}

/** Stands in for the Apify API: answers "how did that send-mail run end?". */
async function fakeApi(status) {
    const asked = [];
    const server = http.createServer((req, res) => {
        asked.push(req.url);
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ data: { id: 'sendRun123', status } }));
    });
    await new Promise((r) => server.listen(0, '127.0.0.1', r));
    return { url: `http://127.0.0.1:${server.address().port}`, asked, close: () => new Promise((r) => server.close(r)) };
}

const waiting = {
    sent: false, runId: 'sendRun123', memKey: 'seen-Prices', keys: ['k1'],
    summary: { sent: true, itemsReported: 2, via: 'apify/send-mail' }, message: 'Email sent.',
};

function seedState(storage) {
    fs.mkdirSync(store(storage), { recursive: true });
    fs.writeFileSync(path.join(store(storage), 'SEND_STATE.json'), JSON.stringify(waiting));
}

test('restarted while sending: if that send succeeded, it is charged once and not repeated', async () => {
    const api = await fakeApi('SUCCEEDED');
    const storage = tempStorage();
    try {
        seedState(storage);
        const run = await runActor(storage, input, { APIFY_API_BASE_URL: api.url });
        assert.equal(run.code, 0, run.log);
        assert.ok(api.asked.some((u) => u.includes('/actor-runs/sendRun123')), 'the earlier send is checked');
        assert.equal(fs.existsSync(sentFile(storage)), false, 'no second email');
        assert.equal(charged(storage), 1);
    } finally {
        await api.close();
        fs.rmSync(storage, { recursive: true, force: true });
    }
});

test('restarted while sending: if that send failed, the email is sent now', async () => {
    const api = await fakeApi('FAILED');
    const storage = tempStorage();
    try {
        seedState(storage);
        const run = await runActor(storage, input, { APIFY_API_BASE_URL: api.url });
        assert.equal(run.code, 0, run.log);
        assert.equal(fs.existsSync(sentFile(storage)), true);
        assert.equal(charged(storage), 1);
    } finally {
        await api.close();
        fs.rmSync(storage, { recursive: true, force: true });
    }
});

const fakeActor = (status, events) => ({
    start: async (id) => { events.push(`start ${id}`); return { id: 'sendRun123' }; },
    apifyClient: { run: (id) => ({ waitForFinish: async () => { events.push(`wait ${id}`); return { id, status }; } }) },
});
const mail = { to: 'me@test.invalid', subject: 's', text: 't', html: 'h', attachments: [] };

test('the send run is saved before waiting for it', async () => {
    const events = [];
    const result = await sendViaApify(fakeActor('SUCCEEDED', events), mail, { onStarted: async (id) => events.push(`saved ${id}`) });
    assert.deepEqual(events, ['start apify/send-mail', 'saved sendRun123', 'wait sendRun123']);
    assert.deepEqual(result, { via: 'apify/send-mail', runId: 'sendRun123' });
});

test('only a send that ended without success is treated as not sent', async () => {
    for (const [status, notSent] of [['FAILED', true], ['ABORTED', true], ['TIMED-OUT', true], ['RUNNING', false]]) {
        await assert.rejects(sendViaApify(fakeActor(status, []), mail), (err) => err.notSent === notSent, status);
    }
});
