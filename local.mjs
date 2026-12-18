// SPDX-License-Identifier: Apache-2.0
import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import { once } from 'node:events';
import { join, dirname } from 'node:path';
import { createInterface } from 'node:readline';
import { fileURLToPath } from 'node:url';

export const root = dirname(fileURLToPath(import.meta.url));
const bin = (pkg, name) => join(root, 'node_modules', '@knolo', pkg, 'bin', name + '.mjs');
export function command(cwd, program, args, expectedError) {
  const script = program === 'box' ? bin('box', 'knolo-box') : bin('cli', 'knolo');
  const result = spawnSync(process.execPath, [script, ...args], {
    cwd, encoding: 'utf8', timeout: 30000, windowsHide: true
  });
  if (result.error) throw result.error;
  if (expectedError) {
    assert.equal(result.status, 1);
    assert.match(result.stderr, expectedError);
    return;
  }
  assert.equal(result.status, 0, result.stderr);
  return JSON.parse(result.stdout);
}

// One outstanding call at a time on a private stdio transport.
export async function withMcp(config, body) {
  const child = spawn(process.execPath, [bin('mcp', 'knolo-mcp'), '--config', config], {
    cwd: dirname(config), stdio: ['pipe', 'pipe', 'inherit'], windowsHide: true
  });
  const closed = once(child, 'close');
  const lines = createInterface({input: child.stdout, crlfDelay: Infinity});
  const incoming = lines[Symbol.asyncIterator]();
  const send = value => child.stdin.write(JSON.stringify({jsonrpc: '2.0', ...value}) + '\n');
  let serial = 0;
  async function rpc(method, params) {
    const id = ++serial;
    const timer = setTimeout(() => child.kill(), 30000);
    try {
      send({id, method, params});
      for (;;) {
        const {value, done} = await incoming.next();
        if (done) throw new Error(`MCP stopped during ${method}`);
        const response = JSON.parse(value);
        if (response.id === undefined) continue;
        assert.equal(response.id, id);
        if (response.error) throw new Error(response.error.message);
        return response.result;
      }
    } finally {
      clearTimeout(timer);
    }
  }
  try {
    await rpc('initialize', {
      protocolVersion: '2025-06-18', capabilities: {},
      clientInfo: {name: 'redis-reply-lab', version: '1.0.0'}
    });
    send({method: 'notifications/initialized'});
    await body(async (name, args = {}) => {
      const reply = await rpc('tools/call', {name, arguments: args});
      if (reply.isError) throw new Error(reply.content[0].text);
      return reply.structuredContent;
    });
  } finally {
    child.stdin.end();
    const timer = setTimeout(() => child.kill(), 3000);
    try { await closed; } finally { clearTimeout(timer); lines.close(); }
  }
}
