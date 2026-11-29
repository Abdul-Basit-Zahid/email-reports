import { Actor, log } from 'apify';

import { explainAccess, withoutEmpty } from './dataset.js';
import { defaultColumns, flattenItem, itemKey, matches, parseFilter } from './data.js';
import { allColumns, renderHtml, renderText, toCsv, toXlsx } from './render.js';
import { MAX_RECIPIENTS, PREVIEW_REASON, SAMPLE_ITEMS, onlyExampleAddresses, recipientAddresses } from './rules.js';
import { sendViaApify, sendViaSmtp, waitForSendRun } from './send.js';

const EVENT = 'email-sent';
const STATE_KEY = 'SEND_STATE';
const MEMORY_STORE = 'email-reports-memory';
const MAX_ATTACHMENT_BYTES = 7 * 1024 * 1024; // keeps the whole email comfortably under common 10 MB limits
const MAX_MEMORY_KEYS = 200_000;

await Actor.init();

try {
    // Apify can restart a run (for example when it moves it to another server) and you can resurrect
    // one. The code then starts again from the top, so first check whether the email already went out.
    await resumeDelivery();

    const input = (await Actor.getInput()) || {};
    const {
        to,
        cc,
        bcc,
        replyTo,
        subject: subjectInput,
        reportName = 'Apify results',
        datasetId: datasetIdInput,
        items: inlineItems,
        payload,
        onlyNew = true,
        keyFields = [],
        filters = [],
        columns: columnsInput = [],
        maxRowsInEmail = 25,
        attachment = 'csv',
        sendWhenEmpty = false,
        maxItems = 0,
        emailService = 'apify',
        smtpHost,
        smtpPort = 587,
        smtpSecure = false,
        smtpUser,
        smtpPassword,
        smtpFrom,
    } = input;

    if (!to || !String(to).includes('@')) throw new Error('Add at least one recipient in "Send to" (comma-separate several).');
    const addresses = recipientAddresses(to, cc, bcc);
    if (addresses.length > MAX_RECIPIENTS) {
        throw new Error(`This report has ${addresses.length} recipients; the limit is ${MAX_RECIPIENTS} (To, CC and BCC together). Email Reports is for reports to people who expect them, not for mailing lists or marketing.`);
    }
    // The untouched example input (also what Apify's daily test runs) shows a preview and sends nothing.
    const preview = !datasetIdInput && !payload && !inlineItems?.length && onlyExampleAddresses(addresses);
    const useMemory = onlyNew && !preview;
    const subject = subjectInput || (useMemory ? '{newCount} new {results}: {reportName}' : '{newCount} {results}: {reportName}');
    if (!['csv', 'xlsx', 'json', 'none'].includes(attachment)) throw new Error('"attachment" must be csv, xlsx, json or none.');
    if (emailService === 'smtp' && (!smtpHost || !smtpFrom)) throw new Error('For your own SMTP server, fill in "SMTP host" and "From address" (and usually user and password).');
    const parsedFilters = filters.filter((f) => String(f).trim()).map(parseFilter);

    // ---- Load items -------------------------------------------------------------
    const datasetId = datasetIdInput || payload?.resource?.defaultDatasetId;
    let raw = [];
    if (preview) raw = SAMPLE_ITEMS;
    else if (Array.isArray(inlineItems) && inlineItems.length) raw = inlineItems;
    else if (datasetId) {
        const ds = await Actor.openDataset(datasetId);
        await ds.forEach(async (it) => { if (!maxItems || raw.length < maxItems) raw.push(it); });
    } else {
        throw new Error('Nothing to report. Pick a dataset, add items, or connect this Actor as an integration to another Actor.');
    }
    const all = raw.map(flattenItem);
    const matched = all.filter((f) => parsedFilters.every((pf) => matches(f, pf)));

    // ---- Only new results ---------------------------------------------------------
    const memory = await Actor.openKeyValueStore(MEMORY_STORE);
    const memKey = `seen-${String(reportName).replace(/[^a-zA-Z0-9!\-_.'()]/g, '-').slice(0, 200)}`;
    const seen = new Set(useMemory ? (await memory.getValue(memKey)) || [] : []);
    const keyed = matched.map((f) => ({ f, k: itemKey(f, keyFields) }));
    const batchSeen = new Set();
    const fresh = keyed.filter(({ k }) => {
        if (seen.has(k) || batchSeen.has(k)) return false;
        batchSeen.add(k);
        return true;
    });
    const reportRows = useMemory ? fresh.map((x) => x.f) : matched;
    log.info(`${all.length} item(s) read, ${matched.length} matched the filters, ${reportRows.length} ${onlyNew ? 'new' : 'to report'}.`);

    const summary = { itemsRead: all.length, itemsMatched: matched.length, itemsReported: reportRows.length, onlyNew: useMemory, sent: false, recipients: to };

    if (reportRows.length === 0 && !sendWhenEmpty && !preview) {
        summary.reason = onlyNew ? 'Nothing new since the last report, so no email was sent (not charged).' : 'No items matched, so no email was sent (not charged).';
        log.info(summary.reason);
        await Actor.pushData(withoutEmpty(summary));
        await Actor.setValue('OUTPUT', summary);
        await Actor.exit(summary.reason);
    }

    // ---- Spending limit ---------------------------------------------------------
    const cm = Actor.getChargingManager();
    if (cm.getPricingInfo().isPayPerEvent && !preview) {
        const allowed = cm.calculateMaxEventChargeCountWithinLimit(EVENT);
        if (Number.isFinite(allowed) && allowed < 1) throw new Error('Your maximum cost for this run is too low to send the email. Raise it and run again.');
    }

    // ---- Build the email -----------------------------------------------------------
    const tableColumns = columnsInput.length ? columnsInput : defaultColumns(reportRows);
    const shown = reportRows.slice(0, Math.max(0, maxRowsInEmail));
    const fill = (tpl) => String(tpl)
        .replace(/\{newCount\}/g, String(reportRows.length))
        .replace(/\{results\}/g, reportRows.length === 1 ? 'result' : 'results')
        .replace(/\{count\}/g, String(matched.length))
        .replace(/\{reportName\}/g, reportName)
        .replace(/\{date\}/g, new Date().toISOString().slice(0, 10));
    const title = fill(subject);
    const summaryLines = [
        `${reportRows.length.toLocaleString('en-US')} ${useMemory ? 'new ' : ''}result${reportRows.length === 1 ? '' : 's'}${parsedFilters.length ? ` matching ${filters.join(', ')}` : ''}.`,
        `Checked ${all.length.toLocaleString('en-US')} item${all.length === 1 ? '' : 's'} on ${new Date().toUTCString().replace(/ GMT$/, ' UTC')}.`,
    ];
    const links = [];
    if (payload?.resource?.id) links.push({ label: 'Open the run in Apify Console', url: `https://console.apify.com/view/runs/${payload.resource.id}` });
    if (datasetId) links.push({ label: 'Open the full dataset', url: `https://console.apify.com/storage/datasets/${datasetId}` });

    const attachments = [];
    if (attachment !== 'none' && reportRows.length) {
        const cols = columnsInput.length ? columnsInput : allColumns(reportRows);
        const stamp = new Date().toISOString().slice(0, 10);
        const base = `${String(reportName).replace(/[^a-zA-Z0-9\-_]+/g, '-').slice(0, 40)}-${stamp}`;
        let file;
        if (attachment === 'csv') file = { filename: `${base}.csv`, content: Buffer.from(toCsv(cols, reportRows), 'utf8'), contentType: 'text/csv' };
        else if (attachment === 'xlsx') file = { filename: `${base}.xlsx`, content: await toXlsx(cols, reportRows), contentType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' };
        else file = { filename: `${base}.json`, content: Buffer.from(JSON.stringify(reportRows, null, 2)), contentType: 'application/json' };
        if (file.content.length > MAX_ATTACHMENT_BYTES) {
            log.warning(`The ${attachment.toUpperCase()} file would be ${(file.content.length / 1048576).toFixed(1)} MB, too big to email. Sending the report with a link to the dataset instead.`);
            summaryLines.push('The full results were too large to attach. Use the dataset link below.');
        } else {
            attachments.push(file);
        }
    }

    const mail = {
        to,
        cc,
        bcc,
        replyTo,
        subject: title,
        html: renderHtml({ title, summaryLines, columns: tableColumns, rows: shown, hiddenCount: reportRows.length - shown.length, links }),
        text: renderText({ title, summaryLines, columns: tableColumns, rows: shown, hiddenCount: reportRows.length - shown.length }),
        attachments,
    };
    // A copy of the email in the run's storage, so you can preview it in Console.
    await Actor.setValue('email-preview.html', mail.html, { contentType: 'text/html; charset=utf-8' });

    if (preview) {
        Object.assign(summary, { preview: true, subject: title, attachment: attachments[0]?.filename || null, reason: PREVIEW_REASON });
        await Actor.pushData(withoutEmpty(summary));
        await Actor.setValue('OUTPUT', summary);
        log.info(PREVIEW_REASON);
        await Actor.exit('Preview ready. No email was sent.');
    }

    // ---- Send ----------------------------------------------------------------------
    let result;
    const testSink = !Actor.isAtHome() && process.env.EMAIL_REPORTS_TEST_SINK === '1';
    if (emailService === 'smtp') {
        result = await sendViaSmtp({ host: smtpHost, port: smtpPort, secure: smtpSecure, user: smtpUser, password: smtpPassword, from: smtpFrom, allowSelfSigned: testSink }, mail);
    } else if (testSink) {
        // Local tests only: record what would be sent instead of calling apify/send-mail.
        await Actor.setValue('TEST_SENT_EMAIL', { ...mail, attachments: mail.attachments.map((a) => ({ filename: a.filename, bytes: a.content.length })) });
        result = { via: 'test-sink' };
    } else {
        try {
            result = await sendViaApify(Actor, mail, {
                onStarted: (runId) => Actor.setValue(STATE_KEY, { ...delivery({ runId, via: 'apify/send-mail' }), sent: false }),
            });
        } catch (err) {
            // Nothing went out, so a resurrected run may try again from the start.
            if (err.notSent) await Actor.setValue(STATE_KEY, null);
            throw err;
        }
    }
    await finishDelivery(delivery(result));

    /** Everything needed to finish up (charge, remember, report) once the email has gone out. */
    function delivery(sendResult) {
        return {
            sent: true,
            runId: sendResult.runId,
            memKey: onlyNew ? memKey : null,
            keys: onlyNew ? fresh.map((x) => x.k) : [],
            summary: { ...summary, sent: true, subject: title, attachment: attachments[0]?.filename || null, ...sendResult },
            message: `Email sent to ${to} with ${reportRows.length} ${onlyNew ? 'new ' : ''}result(s).`,
        };
    }
} catch (caught) {
    const err = explainAccess(caught);
    log.error(err.message);
    await Actor.fail(err.message);
}

async function resumeDelivery() {
    const state = await Actor.getValue(STATE_KEY);
    if (!state) return;
    if (!state.sent) {
        log.info('This run restarted while the email was being sent. Checking that send instead of sending it again.');
        try {
            await waitForSendRun(Actor, state.runId);
        } catch (err) {
            if (!err.notSent) throw err;
            log.warning('The earlier send did not go through, so the email is sent now.');
            await Actor.setValue(STATE_KEY, null);
            return;
        }
    } else {
        log.info('The email had already been sent before this run restarted, so it is not sent again.');
    }
    await finishDelivery({ ...state, sent: true });
}

/** Charges, remembers and reports a sent email, saving after each step so none happens twice. */
async function finishDelivery(state) {
    const save = () => Actor.setValue(STATE_KEY, state);
    await save();
    if (!state.charged) {
        await Actor.charge({ eventName: EVENT });
        state.charged = true;
        await save();
    }
    // Remember what was sent only after a successful send.
    if (state.memKey && !state.remembered) {
        const memory = await Actor.openKeyValueStore(MEMORY_STORE);
        const known = (await memory.getValue(state.memKey)) || [];
        await memory.setValue(state.memKey, [...new Set([...known, ...state.keys])].slice(-MAX_MEMORY_KEYS));
        state.remembered = true;
        await save();
    }
    if (!state.reported) {
        await Actor.pushData(withoutEmpty(state.summary));
        await Actor.setValue('OUTPUT', state.summary);
        state.reported = true;
        await save();
    }
    log.info(state.message);
    await Actor.exit(state.message);
}
