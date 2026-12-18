# Did the Redis write land?

An on-call assistant sees a timeout followed by `GET = B`. Did the first write run? Both histories below give the assistant exactly the same observation.

| Before the peer writes B | What the caller sees | Leave the key alone | Replay `SET key A` |
| --- | --- | --- | --- |
| The server applied A | Timeout, then B | B | A |
| The server never applied A | Timeout, then B | B | A |

The first outcome is **unknown**. Replaying `DEL key` in the same schedules removes B. This four-card Knolo pack lets an assistant explain that ambiguity and withhold a citation when a verified retrieval is incomplete. It never issues a repair.

## Check the shipped example

Use Node.js 20 or later. Install the pinned dependencies once. Both checks then run locally without a model, network service, or Redis installation.

```sh
npm ci --ignore-scripts --no-audit --no-fund
npm run verify
npm test
```

`npm run verify` checks the ten saved receipts against [the image](evidence/files.v5) and compares fresh CLI output to the saved `verify` and `cite` output for a complete result and a partial result. Run a single pair directly with the installed CLI.

```sh
node node_modules/@knolo/cli/bin/knolo.mjs receipt verify evidence/write.json --pack evidence/files.v5
node node_modules/@knolo/cli/bin/knolo.mjs receipt cite evidence/write.json --pack evidence/files.v5
```

Substitute `evidence/partial.json` for `evidence/write.json`. Both receipts verify. Only the first supplies a complete answer to its own question.

| Input | MCP match | Hits | Host action |
| --- | --- | ---: | --- |
| `redis set timeout` | all | 1 | Show the write trace |
| `redis del timeout` | all | 1 | Show the delete trace |
| `keepttl compatibility` | all | 1 | Show the TTL caution |
| `version fencing` | all | 1 | Show the version check |
| `redis set timeout sentinelcluster` | partial | 4 | Abstain |
| `quasar` | none | 0 | Abstain |
| `redis timeout` | all | 3 | Abstain |
| `keepttl OR fencing` | any | 2 | Abstain |
| `redis set timeout` with limit 1 | all | 1 | Abstain because this search can hide competing hits |
| `redis set timeout` with a 48-byte excerpt | all | 1 | Abstain because the trace is incomplete |

The host supplies a literal query and the expected source independently. [The selector](select-card.mjs) checks the approved pin, replay, principal, citation digest, search plan, hit count, expected document and returned byte range. A caller can display `card.text` with `card.source` and `card.objectId` or abstain on `null`. Invalid evidence raises an error. A receipt checks retrieval integrity. It cannot establish a real incident's history or authorize a write.

## Rebuild and inspect

`npm test` generates [eight schedules](evidence/schedules.json), writes four original text files to a fresh directory and builds them with `@knolo/box` 0.1.2. It enables only those files and exports with Apache-2.0 and no overrides. It mounts the exported bytes in `@knolo/mcp` 0.2.4 over stdio, calls `knolo_verify` and `knolo_search`, then runs `@knolo/cli` 6.2.11 `receipt export --redact`, `verify` and `cite` for every case. Tests also swap questions, citations and source labels, and check that both CLI commands reject a changed image.

The final line identifies a new `run-*` folder. Read `cards/set.txt` there for the full trace. Keep the local config and raw audit records in that folder. The [published results](evidence/results.json) refer to the included redacted receipts. Fresh receipt IDs, times and bundle digests vary. Rebuilding must reproduce the [image pin](evidence/pin.json).

| Pin | Value |
| --- | --- |
| SHA-256 | `a6594034fef273887f3a81a635d14fea2e5c27a5ab1f70aa3db5a760e0c395e1` |
| State root | `sha256-30653a511199ac297086f9224dd5082d5e1693df5ed5280a0b159c9572cd60ee` |

## Optional check with Redis

On a POSIX system with Python 3, `redis-server` and `redis-cli` in `PATH`, run `python3 check-redis.py evidence/schedules.json`. The check launches a disposable server on a private Unix socket with TCP and persistence disabled. It validates the states before the peer write, after it, and after the replay decision. It models response loss by executing or omitting the first command. It does not delay packets. Late arrival, expiry, failover and automatic client retries are outside this model.

The image was byte-identical on Windows with Node 24.16.0 and Ubuntu with Node 22.22.1. All eight schedules matched Redis 5.0.14 and 7.2.12. The optional test uses plain `SET` and `DEL`, so neither version needs `KEEPTTL`.

## Sources and license

The traces are synthetic and the cards are original. Redis documents [SET](https://redis.io/docs/latest/commands/set/), [DEL](https://redis.io/docs/latest/commands/del/) and [PTTL](https://redis.io/docs/latest/commands/pttl/). The example follows the Knolo [pack sharing](https://github.com/HiveForensics-AI/knolo-core/blob/main/docs/guides/pack-share-mount.md), [receipt](https://github.com/HiveForensics-AI/knolo-core/blob/main/docs/guides/receipt-bundle.md) and [verified answer](https://github.com/HiveForensics-AI/knolo-core/blob/main/docs/guides/verified-answer.md) guides.

Codex designed, wrote and tested this example, including the generated pack and verification scripts. The source, original cards and example artifacts are licensed under [Apache-2.0](LICENSE).
