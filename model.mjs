// SPDX-License-Identifier: Apache-2.0
import assert from 'node:assert/strict';

// A small sequential model. A timeout hides whether the first command ran.
// The peer always commits B before the original client observes the key.
export const cards = [], schedules = [];
for (const op of ['SET', 'DEL']) {
  const apply = () => op === 'SET' ? 'A' : 'absent';
  const histories = [];
  for (const landed of [false, true]) {
    for (const replay of [false, true]) {
      let key = 'seed';
      if (landed) key = apply();
      const beforePeer = key;
      key = 'B';
      const seen = `timeout, GET=${key}`;
      if (replay) key = apply();
      histories.push({landed, replay, beforePeer, seen, final: key});
      schedules.push({op, landed, replay, beforePeer, observed: 'B', final: key});
    }
  }
  assert.equal(new Set(histories.map(h => h.seen)).size, 1);
  assert.equal(new Set(histories.map(h => h.beforePeer)).size, 2);
  assert.deepEqual(histories.map(h => h.final),
    op === 'SET' ? ['B', 'A', 'B', 'A'] : ['B', 'absent', 'B', 'absent']);
  const consequence = op === 'SET' ? 'overwrites B with A' : 'removes B';
  cards.push([op.toLowerCase(), [
    `Redis ${op} timeout with an intervening writer`,
    `Report the first outcome as unknown. In this model an unconditional replay ${consequence}.`,
    'Keep the operation ID and reconcile against an authoritative record. Do not issue a repair from this trace alone.',
    'First applied | replayed | before peer | client observation | final',
    ...histories.map(h => Object.values(h).join(' | ')),
    'Modeled schedules for one key. This model excludes late command arrival, expiry, failover and transport retries.'
  ].join('\n')]);
}
cards.push(['ttl', `Redis KEEPTTL compatibility
A syntax rejection for the exact unsupported option is different from a lost reply. Check the command and server version. Never infer missing feature support from a timeout.
PTTL reports remaining lifetime or a sentinel. It carries no writer identity. Reading a lifetime and later writing a value leaves an interleaving window.`]);
cards.push(['guard', `Redis version fencing
Use an atomic check and mutation with a generation that advances on every change, including deletion and recreation. Comparing the visible value alone misses an A to B to A history. When the condition fails, reconcile instead of forcing the write.
If using request deduplication, store the request ID and result atomically with the mutation and retain them for the entire retry window.`]);
