// Turns rows into an email-safe HTML report and CSV / Excel / JSON attachments.

import ExcelJS from 'exceljs';

const esc = (s) => String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const short = (s, n) => (s.length > n ? `${s.slice(0, n - 1)}…` : s);

function cellHtml(v) {
    const s = String(v ?? '');
    if (/^https?:\/\/\S+$/i.test(s)) {
        if (/\.(png|jpe?g|webp|gif)(\?|$)/i.test(s)) return `<img src="${esc(s)}" alt="" width="64" style="display:block;max-width:64px;border-radius:4px">`;
        return `<a href="${esc(s)}" style="color:#1a56db;text-decoration:none">${esc(short(s.replace(/^https?:\/\/(www\.)?/, ''), 48))}</a>`;
    }
    return esc(short(s, 140));
}

/**
 * @param {object} p
 * @param {string} p.title
 * @param {string[]} p.summaryLines
 * @param {string[]} p.columns
 * @param {object[]} p.rows Flattened items to show in the email body.
 * @param {number} p.hiddenCount Rows not shown in the body (in the attachment instead).
 * @param {{label:string, url:string}[]} [p.links]
 */
export function renderHtml({ title, summaryLines, columns, rows, hiddenCount, links = [] }) {
    const th = columns.map((c) => `<th align="left" style="padding:8px 10px;border-bottom:2px solid #d0d7de;font:600 12px Arial,sans-serif;color:#57606a;text-transform:uppercase;letter-spacing:.03em">${esc(c)}</th>`).join('');
    const body = rows.map((r, i) => `<tr style="background:${i % 2 ? '#f6f8fa' : '#ffffff'}">${columns.map((c) => `<td valign="top" style="padding:8px 10px;border-bottom:1px solid #eaeef2;font:14px Arial,sans-serif;color:#24292f">${cellHtml(r[c])}</td>`).join('')}</tr>`).join('');
    const more = hiddenCount > 0 ? `<p style="font:14px Arial,sans-serif;color:#57606a;margin:12px 0 0">+ ${hiddenCount.toLocaleString('en-US')} more in the attached file.</p>` : '';
    const linkHtml = links.length ? `<p style="font:14px Arial,sans-serif;margin:16px 0 0">${links.map((l) => `<a href="${esc(l.url)}" style="color:#1a56db">${esc(l.label)}</a>`).join(' &nbsp;·&nbsp; ')}</p>` : '';
    const table = rows.length
        ? `<table role="presentation" cellspacing="0" cellpadding="0" width="100%" style="border-collapse:collapse;margin-top:16px"><thead><tr>${th}</tr></thead><tbody>${body}</tbody></table>${more}`
        : '<p style="font:14px Arial,sans-serif;color:#57606a;margin-top:16px">No results matched this time.</p>';
    return `<!doctype html><html><body style="margin:0;padding:24px;background:#f3f4f6">
<div style="max-width:960px;margin:0 auto;background:#ffffff;border-radius:8px;padding:24px;border:1px solid #e5e7eb">
<h1 style="font:700 20px Arial,sans-serif;color:#111827;margin:0 0 8px">${esc(title)}</h1>
${summaryLines.map((l) => `<p style="font:14px Arial,sans-serif;color:#374151;margin:4px 0">${esc(l)}</p>`).join('')}
${table}${linkHtml}
<p style="font:12px Arial,sans-serif;color:#9ca3af;margin:24px 0 0">Sent by an Apify Actor (Email Reports).</p>
</div></body></html>`;
}

/** Plain-text version for email clients that don't show HTML. */
export function renderText({ title, summaryLines, columns, rows, hiddenCount }) {
    const lines = [title, '', ...summaryLines, ''];
    for (const r of rows) lines.push(columns.map((c) => `${c}: ${String(r[c] ?? '')}`).join(' | '));
    if (hiddenCount > 0) lines.push('', `+ ${hiddenCount} more in the attached file.`);
    return lines.join('\n');
}

export function toCsv(columns, rows) {
    const q = (v) => {
        let s = String(v ?? '');
        // Stop spreadsheet apps from running cell values as formulas (CSV injection).
        if (/^[=+\-@\t\r]/.test(s)) s = `'${s}`;
        return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
    };
    return `﻿${[columns.map(q).join(','), ...rows.map((r) => columns.map((c) => q(r[c])).join(','))].join('\r\n')}\r\n`;
}

export async function toXlsx(columns, rows) {
    const wb = new ExcelJS.Workbook();
    const ws = wb.addWorksheet('Results');
    ws.columns = columns.map((c) => ({ header: c, key: c, width: Math.min(60, Math.max(10, c.length + 2)) }));
    for (const r of rows) {
        const row = {};
        for (const c of columns) {
            const v = r[c];
            // Plain values only: strings are never written as formulas.
            row[c] = typeof v === 'number' || typeof v === 'boolean' ? v : String(v ?? '');
        }
        ws.addRow(row);
    }
    ws.getRow(1).font = { bold: true };
    ws.views = [{ state: 'frozen', ySplit: 1 }];
    return Buffer.from(await wb.xlsx.writeBuffer());
}

export function allColumns(rows) {
    const set = new Set();
    for (const r of rows) for (const k of Object.keys(r)) set.add(k);
    return [...set];
}
