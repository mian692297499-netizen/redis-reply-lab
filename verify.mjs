// SPDX-License-Identifier: Apache-2.0
// Check the shipped pack and the exact bytes of every attached receipt, offline.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { verifyKnoloReceiptBundleV1 } from '@knolo/core';
import { root, command } from './local.mjs';
import { cards, schedules } from './model.mjs';
import { selectCard, sha } from './select-card.mjs';

const dir = join(root, 'evidence');
const read = file => readFileSync(join(dir, file));
const pin = JSON.parse(read('pin.json'));
const image = read('files.v5');
const results = JSON.parse(read('results.json'));
const cases = ['write', 'delete', 'lifetime', 'guard', 'partial',
  'empty', 'ambiguous', 'disjunction', 'limited', 'clipped'];
assert.equal(pin.sha256, 'a6594034fef273887f3a81a635d14fea2e5c27a5ab1f70aa3db5a760e0c395e1');
assert.equal(sha(image), pin.sha256);
assert.deepEqual(JSON.parse(read('schedules.json')), schedules);
assert.deepEqual(Object.keys(results), cases);
const issued = new Set();
for (const [index, id] of cases.entries()) {
  const saved = results[id];
  const file = `${id}.json`;
  const raw = read(file);
  const bundle = JSON.parse(raw);
  assert.deepEqual(bundle.policy, JSON.parse(read('policy.json')));
  assert.deepEqual(verifyKnoloReceiptBundleV1(bundle, image), saved.verify);
  assert.equal(saved.verify.redactedCaller, true);
  assert.equal(Object.hasOwn(bundle.receipt, 'caller'), false);
  assert.equal(saved.verify.stateRoot, pin.stateRoot);
  assert.equal(saved.cite.bundleSha256, 'sha256-' + sha(raw));
  assert.equal(saved.cite.pack.stateRoot, pin.stateRoot);
  assert.equal(saved.cite.pack.byteSha256, pin.sha256);
  assert.equal(saved.hits, bundle.receipt.returned.length);
  assert.equal(saved.match, bundle.receipt.match);
  issued.add(saved.verify.receiptId);
  const card = selectCard(image, pin, raw, saved.cite, saved.request);
  const slug = ['set', 'del', 'ttl', 'guard'][index];
  assert.equal(saved.shown, slug ? `cards/${slug}.txt` : null);
  assert.equal(card?.source ?? null, saved.shown);
  if (card) assert.ok(card.text.endsWith('\n\n' + new Map(cards).get(slug)));
  if (id === 'write' || id === 'partial') {
    for (const action of ['verify', 'cite']) {
      const output = command(dir, 'cli', ['receipt', action, file, '--pack', 'files.v5']);
      assert.deepEqual(output, saved[action]);
    }
  }
  console.log(id, 'verified', saved.shown || 'abstain');
}
assert.equal(issued.size, cases.length);
console.log('Verified all 10 shipped bundles and both CLI reference pairs.');
