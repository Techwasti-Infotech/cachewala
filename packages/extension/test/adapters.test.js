import test from 'node:test';
import assert from 'node:assert/strict';
import { createCacheAdapter } from '../src/adapters/index.js';
import { stripSecretsForExport } from '../src/storage.js';

test('createCacheAdapter routes providers to the right adapter', () => {
  const demo = createCacheAdapter({ id: '1', name: 'Sandbox', provider: 'demo' });
  assert.equal(demo.constructor.name, 'DemoAdapter');

  const aws = createCacheAdapter({ id: '2', name: 'ElastiCache', provider: 'elasticache' });
  assert.equal(aws.constructor.name, 'BridgeAdapter');

  const upstash = createCacheAdapter({ id: '3', name: 'Upstash', provider: 'upstash' });
  assert.equal(upstash.constructor.name, 'UpstashRestAdapter');

  const cf = createCacheAdapter({ id: '4', name: 'CF', provider: 'cloudflare-kv' });
  assert.equal(cf.constructor.name, 'CloudflareKvAdapter');
});

test('DemoAdapter supports scanning, reading, writing, TTL, CLI, and Read-Only guard', async () => {
  const adapter = createCacheAdapter({ id: 'demo', name: 'Sandbox', provider: 'demo' });
  const ping = await adapter.ping();
  assert.equal(ping.ok, true);

  const scan = await adapter.scanKeys({ pattern: 'user:*' });
  assert.ok(scan.keys.length >= 3);

  await adapter.setKey({ key: 'test:key', type: 'string', value: '{"ok":true}', ttl: 120 });
  const detail = await adapter.getKeyDetail('test:key');
  assert.equal(detail.value, '{"ok":true}');
  assert.equal(detail.ttl, 120);

  await adapter.updateTtl('test:key', -1);
  const updated = await adapter.getKeyDetail('test:key');
  assert.equal(updated.ttl, -1);

  const cliSet = await adapter.executeCommand('SET cli:item hello');
  assert.equal(cliSet.output, 'OK');

  await assert.rejects(
    () => adapter.executeCommand('FLUSHDB'),
    /Confirmation required/
  );

  const roAdapter = createCacheAdapter({
    id: 'ro',
    name: 'Prod Readonly',
    provider: 'demo',
    readOnly: true
  });
  await assert.rejects(
    () => roAdapter.setKey({ key: 'x', value: '1' }),
    /Read-Only Safe Mode/
  );
  await assert.rejects(
    () => roAdapter.executeCommand('DEL user:1001:profile'),
    /Read-Only Safe Mode/
  );
});

test('UpstashRestAdapter executes REST commands cleanly', async () => {
  const originalFetch = globalThis.fetch;
  const calls = [];
  globalThis.fetch = async (url, init) => {
    calls.push({ url, body: JSON.parse(init.body) });
    const cmd = JSON.parse(init.body)[0];
    let result = 'OK';
    if (cmd === 'PING') result = 'PONG';
    if (cmd === 'SCAN') result = ['0', ['session:1']];
    if (cmd === 'TYPE') result = 'string';
    if (cmd === 'TTL') result = 90;
    return {
      ok: true,
      status: 200,
      json: async () => ({ result })
    };
  };

  try {
    const upstash = createCacheAdapter({
      id: 'u1',
      name: 'Upstash Prod',
      provider: 'upstash',
      restUrl: 'https://example.upstash.io/',
      restToken: 'secret-token'
    });
    const ping = await upstash.ping();
    assert.equal(ping.ok, true);
    const scan = await upstash.scanKeys({ pattern: 'session:*' });
    assert.equal(scan.keys[0].key, 'session:1');
    assert.equal(scan.keys[0].ttl, 90);
    assert.equal(calls[0].url, 'https://example.upstash.io');
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test('CloudflareKvAdapter lists and reads keys via Cloudflare API v4', async () => {
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async (url) => {
    if (String(url).includes('/keys')) {
      return {
        ok: true,
        status: 200,
        json: async () => ({
          success: true,
          result: [{ name: 'cfg:banner', expiration: null }],
          result_info: { cursor: '' }
        })
      };
    }
    return {
      ok: true,
      status: 200,
      text: async () => '{"enabled":true}'
    };
  };

  try {
    const cf = createCacheAdapter({
      id: 'cf1',
      name: 'Edge KV',
      provider: 'cloudflare-kv',
      accountId: 'acc123',
      namespaceId: 'ns456',
      apiToken: 'cf-tok'
    });
    const page = await cf.scanKeys();
    assert.equal(page.keys[0].key, 'cfg:banner');
    const detail = await cf.getKeyDetail('cfg:banner');
    assert.equal(detail.value, '{"enabled":true}');
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test('DemoAdapter reports commandStats and stripSecretsForExport masks credentials', async () => {
  const demo = createCacheAdapter({ id: 'demo', name: 'Sandbox', provider: 'demo' });
  const stats = await demo.getStats();
  assert.ok(Array.isArray(stats.commandStats) && stats.commandStats.length > 0);

  const sanitized = stripSecretsForExport([
    {
      id: '1',
      name: 'Prod',
      provider: 'elasticache',
      password: 'secret',
      bridgeToken: 'btok',
      restToken: 'rtok',
      apiToken: 'atok'
    }
  ]);
  assert.equal(sanitized[0].password, '');
  assert.equal(sanitized[0].bridgeToken, '');
  assert.equal(sanitized[0].restToken, '');
  assert.equal(sanitized[0].apiToken, '');
});
