// Two ways to send: Apify's free Send Email Actor (no setup) or the user's own SMTP server.

import nodemailer from 'nodemailer';

/**
 * Sends through apify/send-mail. Free-plan Apify users can only email their own account address;
 * paid users up to 20 recipients (Apify's limits).
 */
export async function sendViaApify(Actor, mail, { onStarted = async () => {} } = {}) {
    const input = {
        to: mail.to,
        cc: mail.cc || undefined,
        bcc: mail.bcc || undefined,
        replyTo: mail.replyTo || undefined,
        subject: mail.subject,
        text: mail.text,
        html: mail.html,
        attachments: mail.attachments.map((a) => ({ filename: a.filename, data: a.content.toString('base64') })),
    };
    const started = await Actor.start('apify/send-mail', input, { memory: 256 });
    // Saved before waiting: if this run restarts now, it waits for this email instead of sending another.
    await onStarted(started.id);
    return waitForSendRun(Actor, started.id);
}

const FAILED_FOR_GOOD = new Set(['FAILED', 'ABORTED', 'TIMED-OUT']);

/** Waits for a run of Apify's Send Email Actor. `error.notSent` is true only when it ended without success. */
export async function waitForSendRun(Actor, runId) {
    const run = await Actor.apifyClient.run(runId).waitForFinish({ waitSecs: 300 });
    if (!run || run.status !== 'SUCCEEDED') {
        const error = new Error(`Apify's Send Email Actor didn't succeed (status: ${run?.status || 'unknown'}). On Apify's free plan you can only email the address of your own Apify account; for other recipients use a paid plan or your own SMTP server.`);
        error.notSent = FAILED_FOR_GOOD.has(run?.status);
        throw error;
    }
    return { via: 'apify/send-mail', runId };
}

/** Sends through the user's SMTP server (Gmail app password, Outlook, Brevo, Mailgun, etc.). */
export async function sendViaSmtp(smtp, mail) {
    const transport = nodemailer.createTransport({
        host: smtp.host,
        port: smtp.port,
        secure: smtp.secure,
        auth: smtp.user ? { user: smtp.user, pass: smtp.password } : undefined,
        tls: smtp.allowSelfSigned ? { rejectUnauthorized: false } : undefined,
        connectionTimeout: 30_000,
        greetingTimeout: 30_000,
        socketTimeout: 120_000,
    });
    try {
        const info = await transport.sendMail({
            from: smtp.from,
            to: mail.to,
            cc: mail.cc || undefined,
            bcc: mail.bcc || undefined,
            replyTo: mail.replyTo || undefined,
            subject: mail.subject,
            text: mail.text,
            html: mail.html,
            attachments: mail.attachments.map((a) => ({ filename: a.filename, content: a.content, contentType: a.contentType })),
        });
        return { via: 'smtp', messageId: info.messageId, accepted: info.accepted };
    } catch (err) {
        if (/auth|535|534|Invalid login/i.test(err.message)) throw new Error(`Your SMTP server rejected the login (${err.message}). For Gmail, use an App Password, not your normal password.`);
        throw new Error(`Sending through your SMTP server failed: ${err.message}`);
    } finally {
        transport.close();
    }
}
