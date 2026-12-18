// SPDX-License-Identifier: Apache-2.0
import { createHash } from 'node:crypto';
import { mountKnowledgeImageV5, verifyKnoloReceiptBundleV1 } from '@knolo/core';

export const sha = bytes => createHash('sha256').update(bytes).digest('hex');

// This example accepts literal lowercase words only. The host supplies both
// the request and its expected document independently of the receipt.
// Invalid evidence throws. Valid evidence can still be insufficient (null).
export function selectCard(bytes, pin, raw, cite, {query, slug}) {
  if (sha(bytes) !== pin.sha256) throw new Error('Unapproved image');
  const image = mountKnowledgeImageV5(bytes);
  if (image.stateRoot !== pin.stateRoot) throw new Error('Unapproved state');
  const bundle = JSON.parse(raw);
  const report = verifyKnoloReceiptBundleV1(bundle, bytes);
  const r = bundle.receipt;
  if (cite.version !== 'knolo-verified-answer-v1' ||
      cite.bundleSha256 !== `sha256-${sha(raw)}` ||
      cite.pack.byteSha256 !== pin.sha256 || cite.pack.stateRoot !== pin.stateRoot ||
      report.integrity !== 'record-and-replay' || report.decision !== 'allow' ||
      report.principal !== 'box:reader' || r.query !== query ||
      r.match !== 'all' || r.returned.length !== 1) return null;
  const plan = r.queryResult.plan;
  if (!/^[a-z]+( [a-z]+)*$/.test(query) || plan.kind !== 'chunk' ||
      plan.limit < image.objects.length || plan.filters.length ||
      plan.search !== null || plan.textQuery.mode !== 'all' ||
      plan.textQuery.terms.some(term => term.phrase) ||
      plan.textQuery.terms.map(term => term.text).join(' ') !== query) return null;
  const {objectId, start, end} = r.returned[0];
  const obj = image.objects.find(o => o.id === objectId);
  if (!obj || obj.meta.path !== `cards/${slug}.txt` ||
      start !== 0 || end !== obj.bytes.length) return null;
  return {source: obj.meta.path, objectId, text: Buffer.from(obj.bytes).toString('utf8')};
}
