import test from 'node:test';
import assert from 'node:assert/strict';
import ExcelJS from 'exceljs';

import { defaultColumns, flattenItem, itemKey, matches, parseFilter } from '../src/data.js';
import { renderHtml, toCsv, toXlsx } from '../src/render.js';

test('flattens nested results like Apify CSV export', () => {
    assert.deepEqual(flattenItem({ title: 'A', address: { city: 'Paris' }, tags: ['x', 'y'], imgs: [{ u: 1 }] }), {
        title: 'A', 'address/city': 'Paris', tags: 'x, y', 'imgs/0/u': 1,
    });
});

test('parses and applies filters', () => {
    const item = { title: 'Gaming Laptop 15"', price: '$1,299.00', rating: 4.6, email: '', 'address/city': 'Paris' };
    const ok = (f) => matches(item, parseFilter(f));
    assert.equal(ok('price < 1500'), true);
    assert.equal(ok('price > 1500'), false);
    assert.equal(ok('rating >= 4.5'), true);
    assert.equal(ok('title contains laptop'), true);
    assert.equal(ok('title not contains phone'), true);
    assert.equal(ok('email is empty'), true);
    assert.equal(ok('email is not empty'), false);
    assert.equal(ok('address/city = paris'), true);
    assert.equal(ok('address/city != Paris'), false);
    assert.equal(ok('missing > 3'), false);
    assert.throws(() => parseFilter('price'), /Couldn't understand/);
});

test('item keys are stable and respect key fields', () => {
    const a = { url: 'u1', price: 10 };
    const b = { url: 'u1', price: 12 };
    assert.equal(itemKey(a, ['url']), itemKey(b, ['url']));
    assert.notEqual(itemKey(a, []), itemKey(b, []));
    assert.equal(itemKey({ x: 1, y: 2 }, []), itemKey({ y: 2, x: 1 }, []));
});

test('picks readable default columns', () => {
    const cols = defaultColumns([{ id: 9, title: 'A', url: 'u', price: 1, foo: 'x' }, { title: 'B', foo: 'y' }]);
    assert.deepEqual(cols.slice(0, 3), ['title', 'url', 'price']);
    assert.ok(!cols.includes('id'));
});

test('CSV escapes quotes and blocks spreadsheet formula injection', () => {
    const csv = toCsv(['name', 'note'], [{ name: 'A "quoted", name', note: '=HYPERLINK("http://evil")' }]);
    assert.ok(csv.includes('"A ""quoted"", name"'));
    assert.ok(csv.includes(`"'=HYPERLINK(""http://evil"")"`));
});

test('Excel file has a header and plain values', async () => {
    const buf = await toXlsx(['title', 'price', 'note'], [{ title: 'A', price: 9.5, note: '=1+1' }]);
    const wb = new ExcelJS.Workbook();
    await wb.xlsx.load(buf);
    const ws = wb.getWorksheet('Results');
    assert.equal(ws.getCell('A1').value, 'title');
    assert.equal(ws.getCell('B2').value, 9.5);
    assert.equal(ws.getCell('C2').value, '=1+1'); // text, not a formula
    assert.equal(ws.getCell('C2').formula, undefined);
});

test('HTML report escapes content, links URLs and notes hidden rows', () => {
    const html = renderHtml({
        title: '3 new <results>',
        summaryLines: ['line'],
        columns: ['title', 'url'],
        rows: [{ title: '<script>alert(1)</script>', url: 'https://example.com/a' }],
        hiddenCount: 2,
        links: [{ label: 'Open', url: 'https://console.apify.com/x' }],
    });
    assert.ok(!html.includes('<script>alert'));
    assert.ok(html.includes('&lt;script&gt;'));
    assert.ok(html.includes('href="https://example.com/a"'));
    assert.ok(html.includes('+ 2 more in the attached file'));
});

test('"=" does not treat different words as equal numbers', () => {
    const is = (value, filter) => matches({ shop: value }, parseFilter(filter));
    assert.equal(is('B', 'shop = A'), false);
    assert.equal(is('Item 1', 'shop = Shop 1'), false);
    assert.equal(is('a', 'shop = A'), true);
    assert.equal(is('1,299.00', 'shop = 1299'), true);
    assert.equal(is('$18', 'shop = 18'), true);
    assert.equal(is('B', 'shop != A'), true);
});
