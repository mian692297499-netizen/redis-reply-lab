// SPDX-License-Identifier: Apache-2.0
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { basename, join } from 'node:path';
import { mountKnowledgeImageV5 } from '@knolo/core';
import { cards, schedules } from './model.mjs';
import { root, command, withMcp } from './local.mjs';
import { selectCard, sha } from './select-card.mjs';

const out = mkdtempSync(join(root, 'run-'));
const save = (file, body) => writeFileSync(join(out, file), body, {flag: 'wx'});
const json = (file, value) => save(file, JSON.stringify(value, null, 2) + '\n');
const read = file => readFileSync(join(out, file));
const receipt = (...args) => command(out, 'cli', ['receipt', ...args]);

// Use only fresh, generated files. Explicitly disable every default input.
mkdirSync(join(out, 'cards'));
for (const [slug, text] of cards) save(`cards/${slug}.txt`, text + '\n');
json('schedules.json', schedules);
json('box.json', {
  grokHome: out, output: join(out, 'build'), agents: ['reader'],
  agentId: 'reader', sessionId: 'local-example', autoRebuild: false,
  scopes: {files: {roots: [join(out, 'cards')]}, skills: {roots: []},
    memory: {roots: []}, transcripts: {roots: []}}
});
command(out, 'box', ['build', '--config', 'box.json']);
const exported = command(out, 'box', ['export', '--config', 'box.json',
  '--scope', 'files', '--license', 'Apache-2.0', '--out', 'share']);
assert.equal(exported.ok, true);
assert.deepEqual(exported.findings, []);
assert.deepEqual(exported.overrides, []);
assert.equal(exported.images.length, 1);
const {sha256, stateRoot} = exported.images[0];
const pin = {sha256, stateRoot};
assert.deepEqual(pin, JSON.parse(readFileSync(join(root, 'evidence/pin.json'))));
const pack = 'share/files.v5';
const bytes = read(pack);
const image = mountKnowledgeImageV5(bytes);
assert.equal(sha(bytes), sha256);
assert.equal(image.stateRoot, stateRoot);
assert.equal(image.objects.length, cards.length);
for (const [slug, body] of cards) {
  const obj = image.objects.find(o => o.meta.path === `cards/${slug}.txt`);
  assert.equal(obj?.kind, 'chunk');
  assert.equal(Buffer.from(obj.bytes).toString('utf8').split('\n\n').slice(1).join('\n\n'), body);
}
json('pin.json', pin);
console.log(JSON.stringify(pin));

function mount(file, maxExcerptBytes) {
  json(file, {agentId: 'reader', sessionId: 'local-example', maxExcerptBytes,
    auditDir: join(out, 'audit'), mounts: [{
      id: 'redis', path: join(out, pack), sha256, stateRoot,
      policyPath: join(out, 'build', 'policy.json'),
      agents: ['reader'], principal: 'box:reader'
    }]});
  return join(out, file);
}
const main = mount('local.json', 1600);
const clipped = mount('clipped-mount.json', 48);
const cases = [
  ['write', 'redis set timeout', 'all', 'set'],
  ['delete', 'redis del timeout', 'all', 'del'],
  ['lifetime', 'keepttl compatibility', 'all', 'ttl'],
  ['guard', 'version fencing', 'all', 'guard'],
  ['partial', 'redis set timeout sentinelcluster', 'partial', null],
  ['empty', 'quasar', 'none', null],
  ['ambiguous', 'redis timeout', 'all', null],
  ['disjunction', 'keepttl OR fencing', 'any', null],
  ['limited', 'redis set timeout', 'all', null, 1]
];
const results = {};
async function exercise(config, requests) {
  await withMcp(config, async call => {
    const {results: [verified]} = await call('knolo_verify', {imageId: 'redis'});
    assert.equal(verified.valid, true);
    assert.equal(verified.stateRoot, pin.stateRoot);
    for (const [id, query, match, expected, limit = 8] of requests) {
      const response = await call('knolo_search', {query, limit, imageIds: ['redis']});
      assert.equal(response.receipts.length, 1);
      const [audit] = response.receipts;
      assert.equal(audit.match, match, id);
      const file = `${id}.json`;
      receipt('export', audit.receiptId, '--config', config, '--redact', '--out', file);
      const verify = receipt('verify', file, '--pack', pack);
      const cite = receipt('cite', file, '--pack', pack);
      const raw = read(file);
      assert.equal(verify.ok, true);
      assert.equal(verify.redactedCaller, true);
      assert.equal(verify.receiptId, audit.receiptId);
      assert.equal(cite.bundleSha256, 'sha256-' + sha(raw));
      assert.equal(Object.hasOwn(JSON.parse(raw).receipt, 'caller'), false);
      const request = {query, slug: expected || 'set'};
      const card = selectCard(bytes, pin, raw, cite, request);
      if (expected) {
        assert.equal(card.text, response.hits[0].excerpt);
        assert.equal(card.objectId, response.hits[0].objectId);
        assert.equal(card.source, `cards/${expected}.txt`);
      } else {
        assert.equal(card, null, id);
      }
      results[id] = {request, match, hits: response.hits.length,
        shown: card?.source ?? null, verify, cite};
      console.log(id, match, response.hits.length, card?.source ?? 'abstain');
    }
  });
}
await exercise(main, cases);
await exercise(clipped, [['clipped', 'redis set timeout', 'all', null]]);

const w = results.write, d = results.delete;
const raw = read('write.json');
assert.equal(selectCard(bytes, pin, raw, w.cite, d.request), null);
assert.equal(selectCard(bytes, pin, raw, d.cite, w.request), null);
assert.equal(selectCard(bytes, pin, raw, w.cite, {...w.request, slug: 'del'}), null);
const changed = Buffer.from(bytes);
changed[changed.length - 1] ^= 1;
save('changed.v5', changed);
assert.throws(() => selectCard(changed, pin, raw, w.cite, w.request), /Unapproved image/);
for (const action of ['verify', 'cite']) {
  command(out, 'cli', ['receipt', action, 'write.json', '--pack', 'changed.v5'],
    /pack byte digest mismatch/i);
}
json('results.json', results);
console.log('10 verified queries, 4 cards shown, 6 abstentions. Cross-checks passed.');
console.log('Run directory', basename(out));
