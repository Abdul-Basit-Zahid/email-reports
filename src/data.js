// Pure data helpers: flatten items, filter them, and work out which ones are new.

import crypto from 'node:crypto';

/** Flattens nested objects into "a/b" columns, the same convention as Apify's CSV export. */
export function flattenItem(item) {
    const out = {};
    if (item === null || typeof item !== 'object' || Array.isArray(item)) return { value: item };
    const walk = (value, path) => {
        if (value === null || value === undefined) {
            out[path] = '';
        } else if (Array.isArray(value)) {
            if (value.every((v) => v === null || typeof v !== 'object')) out[path] = value.map((v) => (v ?? '')).join(', ');
            else value.forEach((v, i) => walk(v, `${path}/${i}`));
        } else if (typeof value === 'object') {
            const keys = Object.keys(value);
            if (keys.length === 0) out[path] = '';
            for (const k of keys) walk(value[k], `${path}/${k}`);
        } else {
            out[path] = value;
        }
    };
    for (const k of Object.keys(item)) walk(item[k], k);
    return out;
}

const OPS = ['not contains', 'contains', '>=', '<=', '!=', '=', '>', '<', 'is empty', 'is not empty'];

/**
 * Parses a filter like "price < 100", "title contains laptop" or "email is not empty".
 * @returns {{ field: string, op: string, value: string }}
 */
export function parseFilter(text) {
    const s = String(text).trim();
    const lower = s.toLowerCase();
    for (const op of OPS) {
        const isWord = /[a-z]/.test(op);
        const idx = isWord ? lower.indexOf(` ${op}`) : s.indexOf(op);
        if (idx <= 0) continue;
        const field = s.slice(0, idx).trim();
        const value = s.slice(idx + (isWord ? op.length + 1 : op.length)).trim().replace(/^["']|["']$/g, '');
        if (!field) continue;
        if (!op.startsWith('is ') && value === '') continue;
        return { field, op, value };
    }
    throw new Error(`Couldn't understand the filter "${s}". Use forms like "price < 100", "title contains laptop", "rating >= 4.5" or "email is not empty".`);
}

/** For < and >: reads the number inside text such as "$1,299". Text with no digits is not a number. */
const num = (v) => {
    if (typeof v === 'number') return v;
    const digits = String(v).replace(/[^0-9.\-]/g, '');
    return /\d/.test(digits) ? Number(digits) : NaN;
};

/** For = and !=: only text that is nothing but a number (a currency sign, commas or % are allowed). */
const wholeNumber = (v) => {
    const s = String(v).trim().replace(/^[$€£]\s*|\s*[$€£%]$/g, '');
    return /^-?(\d+|\d{1,3}(,\d{3})+)(\.\d+)?$/.test(s) ? Number(s.replace(/,/g, '')) : NaN;
};

/** Equal as text (ignoring capitals), or as the same number written differently. */
const equals = (str, value) => str.toLowerCase() === value.toLowerCase() || wholeNumber(str) === wholeNumber(value);

/** True if a flattened item passes one parsed filter. */
export function matches(flat, { field, op, value }) {
    const raw = flat[field];
    const str = raw === undefined || raw === null ? '' : String(raw);
    switch (op) {
        case 'is empty': return str.trim() === '';
        case 'is not empty': return str.trim() !== '';
        case 'contains': return str.toLowerCase().includes(value.toLowerCase());
        case 'not contains': return !str.toLowerCase().includes(value.toLowerCase());
        case '=': return equals(str, value);
        case '!=': return !equals(str, value);
        default: {
            if (str === '') return false;
            const a = num(str);
            const b = num(value);
            if (Number.isNaN(a) || Number.isNaN(b)) return false;
            if (op === '>') return a > b;
            if (op === '<') return a < b;
            if (op === '>=') return a >= b;
            return a <= b;
        }
    }
}

/** A stable identity for an item: its key columns if given, otherwise a hash of the whole item. */
export function itemKey(flat, keyFields) {
    const base = keyFields && keyFields.length
        ? keyFields.map((k) => String(flat[k] ?? '')).join('\u0001')
        : JSON.stringify(Object.keys(flat).sort().map((k) => [k, flat[k]]));
    return crypto.createHash('sha1').update(base).digest('base64url').slice(0, 16);
}

/** Picks a sensible default set of columns: preferred names first, then the most filled fields. */
export function defaultColumns(flats, max = 6) {
    const preferred = ['title', 'name', 'url', 'price', 'rating', 'address', 'city', 'phone', 'email', 'date', 'status'];
    const counts = new Map();
    for (const f of flats) for (const [k, v] of Object.entries(f)) if (v !== '' && v !== null && v !== undefined) counts.set(k, (counts.get(k) || 0) + 1);
    const cols = [];
    for (const p of preferred) if (counts.has(p) && cols.length < max) cols.push(p);
    for (const [k] of [...counts].sort((a, b) => b[1] - a[1])) {
        if (cols.length >= max) break;
        if (!cols.includes(k) && !/(^|\/)(id|_id|uuid)$/i.test(k)) cols.push(k);
    }
    return cols;
}
