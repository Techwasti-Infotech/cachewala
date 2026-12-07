import test from 'node:test';
import assert from 'node:assert/strict';
import {
  PROVIDER_CATALOG,
  getProviderSpec,
  listProvidersByBridgeRequirement,
  buildTunnelHint,
  formatBytes,
  formatTtl,
  tryFormatJson,
  globToRegex,
  formatCliCommand,
  buildKeyTree,
  parseCommandLine,
  isDestructiveCommand,
  isWriteCommand,
  analyzeKeyspace
} from '../src/index.js';

test('provider catalog includes Redis, ElastiCache, Memcached, Upstash, and Demo', () => {
  const ids = PROVIDER_CATALOG.map((p) => p.id);
  assert.ok(ids.includes('redis'));
  assert.ok(ids.includes('elasticache'));
  assert.ok(ids.includes('memcached'));
  assert.ok(ids.includes('upstash'));
  assert.ok(ids.includes('cloudflare-kv'));
  assert.ok(ids.includes('demo'));
  assert.equal(getProviderSpec('elasticache')?.defaultTls, true);
  assert.equal(getProviderSpec('unknown'), null);
});

test('listProvidersByBridgeRequirement splits direct REST vs bridge providers', () => {
  const direct = listProvidersByBridgeRequirement(false).map((p) => p.id);
  assert.ok(direct.includes('upstash'));
  assert.ok(direct.includes('cloudflare-kv'));
  assert.ok(direct.includes('demo'));
  const bridged = listProvidersByBridgeRequirement(true).map((p) => p.id);
  assert.ok(bridged.includes('redis'));
  assert.ok(bridged.includes('elasticache'));
});

test('buildTunnelHint generates SSH and IAP tunnel commands', () => {
  const awsHint = buildTunnelHint({
    provider: 'elasticache',
    host: 'prod-cache.xyz.ng.0001.use1.cache.amazonaws.com',
    port: 6379
  });
  assert.ok(awsHint?.includes('ssh -N -L 6379:prod-cache.xyz.ng.0001.use1.cache.amazonaws.com:6379'));
  assert.equal(buildTunnelHint({ provider: 'redis', host: 'localhost' }), null);
});

test('formatBytes and formatTtl produce human-friendly strings', () => {
  assert.equal(formatBytes(512), '512 B');
  assert.equal(formatBytes(1536), '1.50 KB');
  assert.equal(formatBytes(null), '—');

  assert.equal(formatTtl(-1), 'No expiry (∞)');
  assert.equal(formatTtl(-2), 'Expired / Missing');
  assert.equal(formatTtl(45), '45s');
  assert.equal(formatTtl(3665), '1h 1m 5s');
});

test('tryFormatJson detects and pretty-prints valid JSON', () => {
  const valid = tryFormatJson('{"user":"ada","roles":["admin"]}');
  assert.equal(valid.isJson, true);
  assert.ok(valid.formatted.includes('\n'));

  const invalid = tryFormatJson('{not-json');
  assert.equal(invalid.isJson, false);
  assert.equal(invalid.formatted, '{not-json');
});

test('globToRegex matches cache key patterns safely', () => {
  const re = globToRegex('user:*:session?');
  assert.equal(re.test('user:123:session1'), true);
  assert.equal(re.test('user:123:session12'), false);
  assert.equal(re.test('order:123:session1'), false);
});

test('buildKeyTree groups hierarchical keys by delimiter', () => {
  const tree = buildKeyTree([
    { key: 'user:100:profile' },
    { key: 'user:100:prefs' },
    { key: 'session:abc' },
    { key: 'standalone' }
  ]);
  assert.equal(tree.count, 4);
  assert.equal(tree.items.length, 1);
  assert.equal(tree.items[0].key, 'standalone');
  const userNode = tree.children.find((c) => c.name === 'user');
  assert.equal(userNode?.count, 2);
  assert.equal(userNode?.children[0].name, '100');
  assert.equal(userNode?.children[0].items.length, 2);
});

test('parseCommandLine handles quoted strings and escapes', () => {
  const tokens = parseCommandLine('SET "user:1" "{\\"ok\\":true}" EX 300');
  assert.deepEqual(tokens, ['SET', 'user:1', '{"ok":true}', 'EX', '300']);
  assert.throws(() => parseCommandLine('SET "unterminated'));
  assert.equal(formatCliCommand(['SET', 'hello world']), 'SET "hello world"');
});

test('safety guards detect write and destructive commands', () => {
  assert.equal(isWriteCommand('GET user:1'), false);
  assert.equal(isWriteCommand('CONFIG GET maxmemory'), false);
  assert.equal(isWriteCommand('SET user:1 ok'), true);
  assert.equal(isDestructiveCommand('DEL user:1'), false);
  assert.equal(isDestructiveCommand('FLUSHALL'), true);
  assert.equal(isDestructiveCommand('CONFIG SET maxmemory 0'), true);
});

test('analyzeKeyspace summarizes prefixes, TTL hygiene, and largest keys', () => {
  const analysis = analyzeKeyspace([
    { key: 'user:1:profile', type: 'string', ttl: -1, sizeBytes: 512 },
    { key: 'user:2:profile', type: 'string', ttl: 120, sizeBytes: 256 },
    { key: 'session:abc', type: 'hash', ttl: 900, sizeBytes: 1024 },
    { key: 'standalone', type: 'set', ttl: -1, sizeBytes: 64 }
  ]);
  assert.equal(analysis.sampleCount, 4);
  assert.equal(analysis.totalBytes, 1856);
  assert.equal(analysis.noExpiryCount, 2);
  assert.equal(analysis.expiringSoonCount, 1);
  assert.equal(analysis.byType.string, 2);
  assert.equal(analysis.topPrefixes[0].prefix, 'session');
  assert.equal(analysis.largestKeys[0].key, 'session:abc');
});
