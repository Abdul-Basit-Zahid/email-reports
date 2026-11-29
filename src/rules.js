// Who a report may go to, and the preview shown when the input is still the untouched example.

/** The limit Apify's Send Email Actor sets for paying users. Applied to SMTP too: this is for reports, not mailing lists. */
export const MAX_RECIPIENTS = 20;

const ADDRESS = /[^\s<>,;"()]+@[^\s<>,;"()]+/g;

/** Every distinct address across To, CC and BCC. */
export function recipientAddresses(...fields) {
    const found = fields.flatMap((f) => String(f || '').match(ADDRESS) || []);
    return [...new Set(found.map((a) => a.toLowerCase().replace(/\.+$/, '')))];
}

/** True when every address is on a domain reserved for examples, which can't receive mail. */
export function onlyExampleAddresses(addresses) {
    return addresses.length > 0 && addresses.every((a) => /@(?:[a-z0-9-]+\.)*example\.(?:com|net|org)$/.test(a));
}

/** Rows used for the preview. */
export const SAMPLE_ITEMS = [
    { product: 'Desk lamp', price: 18, shop: 'Sample Shop A', url: 'https://example.com/1' },
    { product: 'Office chair', price: 99, shop: 'Sample Shop B', url: 'https://example.com/2' },
    { product: 'Notebook set', price: 9, shop: 'Sample Shop A', url: 'https://example.com/3' },
];

export const PREVIEW_REASON = 'Preview only: no email was sent and you weren\'t charged. This is sample data because "Send to" is still an example address and no data was chosen. Open email-preview.html in the key-value store to see the report. To send real reports, enter your email address and pick a dataset, or connect this Actor to another Actor.';
