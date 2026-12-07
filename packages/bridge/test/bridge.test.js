import test from 'node:test';
import assert from 'node:assert/strict';
import { Duplex, PassThrough } from 'node:stream';
import {
  encodeRespCommand,
  RespDecoder,
  parseRedisInfo,
  parseCommandStats
} from '../src/protocols/resp.js';
import { parseMemcachedStats, parseMemcachedDump } from '../src/protocols/memcached.js';
import { createBridgeServer } from '../src/server.js';

function createMockRespSocket(store) {
  const decoder = new RespDecoder();
  const socket = new Duplex({
    read() {},
    write(chunk, _enc, cb) {
      const frames = decoder.push(chunk);
      for (const frame of frames) {
        const args = frame.value;
        const cmd = String(args[0] || '').toUpperCase();
        if (cmd === 'PING') {
          this.push('+PONG\r\n');
        } else if (cmd === 'SCAN') {
          const keys = Array.from(store.keys());
          const bulkKeys = keys.map((k) => `$${Buffer.byteLength(k)}\r\n${k}\r\n`).join('');
          this.push(`*2\r\n$1\r\n0\r\n*${keys.length}\r\n${bulkKeys}`);
        } else if (cmd === 'TYPE') {
          this.push(store.has(args[1]) ? '+string\r\n' : '+none\r\n');
        } else if (cmd === 'TTL') {
          this.push(':-1\r\n');
        } else if (cmd === 'MEMORY') {
          this.push(':64\r\n');
        } else if (cmd === 'DBSIZE') {
          this.push(`:${store.size}\r\n`);
        } else if (cmd === 'GET') {
          const v = store.get(args[1]);
          if (v === undefined) this.push('$-1\r\n');
          else this.push(`$${Buffer.byteLength(v)}\r\n${v}\r\n`);
        } else if (cmd === 'SET') {
          store.set(args[1], args[2]);
          this.push('+OK\r\n');
        } else {
          this.push('-ERR unsupported in mock\r\n');
        }
      }
      cb();
    }
  });
  return socket;
}

async function invokeHandler(handler, { method = 'POST', url, headers = {}, body }) {
  const req = new PassThrough();
  req.method = method;
  req.url = url;
  req.headers = { host: '127.0.0.1:4777', ...headers };

  let statusCode = 200;
  const resHeaders = {};
  const chunks = [];
  let resolveDone;
  const done = new Promise((r) => {
    resolveDone = r;
  });

  const res = {
    setHeader(k, v) {
      resHeaders[k.toLowerCase()] = v;
    },
    writeHead(code, hdrs = {}) {
      statusCode = code;
      for (const [k, v] of Object.entries(hdrs)) {
        resHeaders[k.toLowerCase()] = v;
      }
    },
    end(data) {
      if (data) chunks.push(Buffer.isBuffer(data) ? data : Buffer.from(String(data)));
      resolveDone();
    }
  };

  const pending = handler(req, res);
  if (body !== undefined) {
    req.end(typeof body === 'string' ? body : JSON.stringify(body));
  } else {
    req.end();
  }
  await Promise.all([pending, done]);
  const text = Buffer.concat(chunks).toString('utf8');
  return {
    status: statusCode,
    headers: resHeaders,
    json: text ? JSON.parse(text) : null
  };
}

test('encodeRespCommand encodes RESP2 bulk arrays correctly', () => {
  const buf = encodeRespCommand(['SET', 'user:1', 'Ada']);
  assert.equal(
    buf.toString('utf8'),
    '*3\r\n$3\r\nSET\r\n$6\r\nuser:1\r\n$3\r\nAda\r\n'
  );
});

test('RespDecoder handles chunked packets, nested arrays, nulls, and errors', () => {
  const decoder = new RespDecoder();
  const payload =
    '+PONG\r\n-ERR unknown command\r\n:42\r\n$-1\r\n*2\r\n$1\r\n0\r\n*2\r\n$3\r\nfoo\r\n$3\r\nbar\r\n';
  const part1 = Buffer.from(payload.slice(0, 18), 'utf8');
  const part2 = Buffer.from(payload.slice(18, 45), 'utf8');
  const part3 = Buffer.from(payload.slice(45), 'utf8');

  const frames = [...decoder.push(part1), ...decoder.push(part2), ...decoder.push(part3)];
  assert.equal(frames.length, 5);
  assert.deepEqual(frames[0], { ok: true, value: 'PONG' });
  assert.equal(frames[1].ok, false);
  assert.equal(frames[1].value.message, 'ERR unknown command');
  assert.deepEqual(frames[2], { ok: true, value: 42 });
  assert.deepEqual(frames[3], { ok: true, value: null });
  assert.deepEqual(frames[4], { ok: true, value: ['0', ['foo', 'bar']] });
});

test('parseRedisInfo and Memcached parsers extract key metrics', () => {
  const info = parseRedisInfo('# Server\r\nredis_version:7.2.4\r\nused_memory:2048\r\n');
  assert.equal(info.redis_version, '7.2.4');
  assert.equal(info.used_memory, '2048');

  const cmdStats = parseCommandStats(
    '# Commandstats\r\ncmdstat_get:calls=120,usec=480,usec_per_call=4.00\r\ncmdstat_set:calls=35,usec=210,usec_per_call=6.00\r\n'
  );
  assert.equal(cmdStats.length, 2);
  assert.equal(cmdStats[0].command, 'GET');
  assert.equal(cmdStats[0].calls, 120);

  const mcStats = parseMemcachedStats('STAT version 1.6.22\r\nSTAT get_hits 150\r\nEND\r\n');
  assert.equal(mcStats.version, '1.6.22');
  assert.equal(mcStats.get_hits, '150');

  const mcDump = parseMemcachedDump('ITEM session:1 [128 b; 0 s]\r\nEND\r\n');
  assert.equal(mcDump.length, 1);
  assert.equal(mcDump[0].key, 'session:1');
  assert.equal(mcDump[0].sizeBytes, 128);
  assert.equal(mcDump[0].ttl, -1);
});

test('createBridgeServer handles auth, ping, scan, get, and read-only guard', async () => {
  const store = new Map([['user:1', '{"name":"Ada"}']]);
  const bridge = createBridgeServer({
    port: 0,
    token: 'test-secret',
    createSocket: () => createMockRespSocket(store)
  });
  const conn = { provider: 'redis', host: '127.0.0.1', port: 6379 };

  const health = await invokeHandler(bridge.handleRequest, {
    method: 'GET',
    url: '/health'
  });
  assert.equal(health.status, 200);
  assert.equal(health.json.ok, true);

  const unauth = await invokeHandler(bridge.handleRequest, {
    url: '/api/ping',
    body: { connection: conn }
  });
  assert.equal(unauth.status, 401);

  const pingRes = await invokeHandler(bridge.handleRequest, {
    url: '/api/ping',
    headers: { authorization: 'Bearer test-secret' },
    body: { connection: conn }
  });
  assert.equal(pingRes.status, 200);
  assert.equal(pingRes.json.data.reply, 'PONG');

  const scanRes = await invokeHandler(bridge.handleRequest, {
    url: '/api/keys/scan',
    headers: { authorization: 'Bearer test-secret' },
    body: { connection: conn, cursor: '0', pattern: '*' }
  });
  assert.equal(scanRes.status, 200);
  assert.equal(scanRes.json.data.keys[0].key, 'user:1');

  const getRes = await invokeHandler(bridge.handleRequest, {
    url: '/api/keys/get',
    headers: { authorization: 'Bearer test-secret' },
    body: { connection: conn, key: 'user:1' }
  });
  assert.equal(getRes.status, 200);
  assert.equal(getRes.json.data.value, '{"name":"Ada"}');

  const blockedSet = await invokeHandler(bridge.handleRequest, {
    url: '/api/keys/set',
    headers: { authorization: 'Bearer test-secret' },
    body: {
      connection: { ...conn, readOnly: true },
      key: 'user:2',
      value: 'Bob'
    }
  });
  assert.equal(blockedSet.status, 400);
  assert.match(blockedSet.json.error, /Read-Only Safe Mode/);

  const eventsRes = await invokeHandler(bridge.handleRequest, {
    method: 'GET',
    url: '/api/monitor/events',
    headers: { authorization: 'Bearer test-secret' }
  });
  assert.equal(eventsRes.status, 200);
  assert.ok(eventsRes.json.events.length >= 3);
});
