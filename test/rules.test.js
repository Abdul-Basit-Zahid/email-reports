import test from 'node:test';
import assert from 'node:assert/strict';

import { MAX_RECIPIENTS, SAMPLE_ITEMS, onlyExampleAddresses, recipientAddresses } from '../src/rules.js';

test('recipients are counted once each across To, CC and BCC', () => {
    assert.deepEqual(
        recipientAddresses('Doe, Jane <jane@acme.com>; bob@acme.com', 'BOB@acme.com', 'eve@acme.org.'),
        ['jane@acme.com', 'bob@acme.com', 'eve@acme.org'],
    );
    assert.equal(recipientAddresses(Array.from({ length: 25 }, (_, i) => `u${i}@acme.com`).join(',')).length, 25);
    assert.equal(MAX_RECIPIENTS, 20);
});

test('only reserved example domains count as the untouched example', () => {
    assert.equal(onlyExampleAddresses(['you@example.com']), true);
    assert.equal(onlyExampleAddresses(['a@mail.example.org', 'b@example.net']), true);
    for (const real of ['you@gmail.com', 'you@myexample.com', 'you@example.com.au', 'you@example.co']) {
        assert.equal(onlyExampleAddresses([real]), false, real);
    }
    assert.equal(onlyExampleAddresses(['you@example.com', 'boss@acme.com']), false);
    assert.equal(onlyExampleAddresses([]), false);
    assert.ok(SAMPLE_ITEMS.every((i) => i.url.includes('example.com')));
});
