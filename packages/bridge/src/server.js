import http from 'node:http';
import crypto from 'node:crypto';
import { RespClient } from './protocols/resp.js';
import { MemcachedClient } from './protocols/memcached.js';
import {
  isDestructiveCommand,
  isWriteCommand,
  parseCommandLine
} from '../../core/src/index.js';

const MAX_BODY_BYTES = 2 * 1024 * 1024;
const MAX_EVENTS = 200;

/**
 * Create the CacheWala local HTTP Bridge server.
 * @param {{
 *   port?: number,
 *   host?: string,
 *   token?: string,
 *   requireAuth?: boolean
 * }} [options]
 */
export function createBridgeServer(options = {}) {
  const host = options.host || '127.0.0.1';
  const port = options.port ?? 4777;
  const requireAuth = options.requireAuth !== false;
  const token = options.token || crypto.randomBytes(18).toString('hex');

  /** @type {Array<{ id: string, timestamp: number, command: string, key?: string, durationMs: number, source: string, status: 'ok' | 'error' }>} */
  const monitorEvents = [];

  /** @param {Omit<typeof monitorEvents[number], 'id' | 'timestamp'>} evt */
  function recordEvent(evt) {
    monitorEvents.unshift({
      id: crypto.randomUUID(),
      timestamp: Date.now(),
      ...evt
    });
    if (monitorEvents.length > MAX_EVENTS) {
      monitorEvents.length = MAX_EVENTS;
    }
  }

  /**
   * Run a callback with a connected protocol client and close it cleanly.
   * @param {any} connection
   * @param {(client: RespClient | MemcachedClient, kind: 'resp' | 'memcached') => Promise<any>} fn
   */
  async function withClient(connection, fn) {
    if (!connection || typeof connection !== 'object') {
      throw new Error('Missing connection configuration');
    }
    const isMemcached = connection.provider === 'memcached';
    if (isMemcached) {
      const client = new MemcachedClient({
        host: connection.host,
        port: connection.port || 11211
      });
      return fn(client, 'memcached');
    }

    const client = new RespClient({
      host: connection.host,
      port: connection.port || 6379,
      username: connection.username,
      password: connection.password,
      db: connection.db,
      tls: connection.tls,
      createSocket: options.createSocket
    });
    await client.connect();
    try {
      return await fn(client, 'resp');
    } finally {
      client.close();
    }
  }

  async function handleRequest(req, res) {
    setCorsHeaders(req, res);
    if (req.method === 'OPTIONS') {
      res.writeHead(204);
      res.end();
      return;
    }

    const url = new URL(req.url || '/', `http://${req.headers.host || '127.0.0.1'}`);

    if (req.method === 'GET' && url.pathname === '/health') {
      sendJson(res, 200, {
        ok: true,
        service: 'cachewala-bridge',
        version: '0.1.0',
        authRequired: requireAuth,
        protocols: ['resp', 'memcached']
      });
      return;
    }

    if (requireAuth) {
      const authHeader = req.headers.authorization || '';
      const xToken = req.headers['x-cachewala-token'] || '';
      const bearer = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : '';
      if (bearer !== token && xToken !== token) {
        sendJson(res, 401, {
          ok: false,
          error: 'Unauthorized: invalid or missing bridge token'
        });
        return;
      }
    }

    if (req.method === 'GET' && url.pathname === '/api/monitor/events') {
      sendJson(res, 200, { ok: true, events: monitorEvents });
      return;
    }

    if (req.method !== 'POST') {
      sendJson(res, 405, { ok: false, error: 'Method not allowed' });
      return;
    }

    let body;
    try {
      body = await readJsonBody(req);
    } catch (err) {
      sendJson(res, 400, { ok: false, error: err.message });
      return;
    }

    const conn = body.connection || {};
    const started = performance.now();

    try {
      let data;
      if (url.pathname === '/api/ping') {
        data = await withClient(conn, (client) => client.ping());
        recordEvent({
          command: 'PING',
          durationMs: roundMs(performance.now() - started),
          source: conn.name || conn.host || 'bridge',
          status: 'ok'
        });
      } else if (url.pathname === '/api/stats') {
        data = await withClient(conn, (client) => client.getStats(conn.providerName || conn.provider));
        recordEvent({
          command: 'INFO / STATS',
          durationMs: roundMs(performance.now() - started),
          source: conn.name || conn.host || 'bridge',
          status: 'ok'
        });
      } else if (url.pathname === '/api/keys/scan') {
        data = await withClient(conn, (client) =>
          client.scanKeys({
            cursor: body.cursor,
            pattern: body.pattern,
            count: body.count
          })
        );
        recordEvent({
          command: `SCAN ${body.cursor ?? '0'} MATCH ${body.pattern || '*'}`,
          durationMs: roundMs(performance.now() - started),
          source: conn.name || conn.host || 'bridge',
          status: 'ok'
        });
      } else if (url.pathname === '/api/keys/get') {
        if (!body.key) throw new Error('Missing key');
        data = await withClient(conn, (client) => client.getKeyDetail(String(body.key)));
        recordEvent({
          command: `GET ${body.key}`,
          key: String(body.key),
          durationMs: roundMs(performance.now() - started),
          source: conn.name || conn.host || 'bridge',
          status: 'ok'
        });
      } else if (url.pathname === '/api/keys/set') {
        if (conn.readOnly) {
          throw new Error('Blocked: connection is in Read-Only Safe Mode');
        }
        if (!body.key) throw new Error('Missing key');
        data = await withClient(conn, (client) =>
          client.setKey({
            key: String(body.key),
            type: body.type,
            value: body.value,
            ttl: body.ttl
          })
        );
        recordEvent({
          command: `SET ${body.key}`,
          key: String(body.key),
          durationMs: roundMs(performance.now() - started),
          source: conn.name || conn.host || 'bridge',
          status: 'ok'
        });
      } else if (url.pathname === '/api/keys/delete') {
        if (conn.readOnly) {
          throw new Error('Blocked: connection is in Read-Only Safe Mode');
        }
        if (!body.key) throw new Error('Missing key');
        data = await withClient(conn, (client) => client.deleteKey(String(body.key)));
        recordEvent({
          command: `DEL ${body.key}`,
          key: String(body.key),
          durationMs: roundMs(performance.now() - started),
          source: conn.name || conn.host || 'bridge',
          status: 'ok'
        });
      } else if (url.pathname === '/api/keys/ttl') {
        if (conn.readOnly) {
          throw new Error('Blocked: connection is in Read-Only Safe Mode');
        }
        if (!body.key) throw new Error('Missing key');
        data = await withClient(conn, async (client, kind) => {
          if (kind === 'memcached') {
            throw new Error('Memcached requires re-setting the key to change TTL');
          }
          return /** @type {RespClient} */ (client).updateTtl(String(body.key), Number(body.ttl));
        });
        recordEvent({
          command: `EXPIRE ${body.key} ${body.ttl}`,
          key: String(body.key),
          durationMs: roundMs(performance.now() - started),
          source: conn.name || conn.host || 'bridge',
          status: 'ok'
        });
      } else if (url.pathname === '/api/slowlog') {
        data = await withClient(conn, async (client, kind) => {
          if (kind === 'memcached') return [];
          return /** @type {RespClient} */ (client).getSlowlog(Number(body.limit || 25));
        });
      } else if (url.pathname === '/api/command') {
        const raw = String(body.command || '').trim();
        if (!raw) throw new Error('Missing command');
        const tokens = parseCommandLine(raw);
        if (conn.readOnly && isWriteCommand(tokens)) {
          throw new Error(`Blocked in Read-Only Safe Mode: "${tokens[0].toUpperCase()}"`);
        }
        if (!body.allowDestructive && isDestructiveCommand(tokens)) {
          throw new Error(
            `Confirmation required for destructive command "${tokens[0].toUpperCase()}"`
          );
        }
        data = await withClient(conn, (client, kind) => {
          if (kind === 'memcached') {
            return /** @type {MemcachedClient} */ (client).command(tokens);
          }
          return /** @type {RespClient} */ (client).command(tokens);
        });
        recordEvent({
          command: raw,
          durationMs: roundMs(performance.now() - started),
          source: conn.name || conn.host || 'bridge',
          status: 'ok'
        });
      } else {
        sendJson(res, 404, { ok: false, error: `Unknown endpoint: ${url.pathname}` });
        return;
      }

      sendJson(res, 200, {
        ok: true,
        data,
        durationMs: roundMs(performance.now() - started)
      });
    } catch (err) {
      recordEvent({
        command: `${url.pathname}${body?.key ? ` ${body.key}` : ''}`,
        key: body?.key,
        durationMs: roundMs(performance.now() - started),
        source: conn.name || conn.host || 'bridge',
        status: 'error'
      });
      sendJson(res, 400, {
        ok: false,
        error: err?.message || 'Bridge operation failed'
      });
    }
  }

  const server = http.createServer(handleRequest);

  return {
    server,
    handleRequest,
    token,
    host,
    port,
    start() {
      return new Promise((resolve) => {
        server.listen(port, host, () => {
          const addr = server.address();
          const actualPort = typeof addr === 'object' && addr ? addr.port : port;
          resolve({ host, port: actualPort, token });
        });
      });
    },
    stop() {
      return new Promise((resolve) => server.close(() => resolve()));
    }
  };
}

function setCorsHeaders(req, res) {
  const origin = req.headers.origin || '';
  if (
    origin.startsWith('chrome-extension://') ||
    origin.startsWith('http://localhost') ||
    origin.startsWith('http://127.0.0.1')
  ) {
    res.setHeader('Access-Control-Allow-Origin', origin);
  } else {
    res.setHeader('Access-Control-Allow-Origin', '*');
  }
  res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
  res.setHeader(
    'Access-Control-Allow-Headers',
    'Content-Type, Authorization, X-CacheWala-Token'
  );
}

function sendJson(res, status, payload) {
  const body = JSON.stringify(payload);
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Content-Length': Buffer.byteLength(body)
  });
  res.end(body);
}

function readJsonBody(req) {
  return new Promise((resolve, reject) => {
    let size = 0;
    const chunks = [];
    req.on('data', (chunk) => {
      size += chunk.length;
      if (size > MAX_BODY_BYTES) {
        reject(new Error('Request body too large'));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => {
      try {
        const raw = Buffer.concat(chunks).toString('utf8').trim();
        resolve(raw ? JSON.parse(raw) : {});
      } catch {
        reject(new Error('Invalid JSON payload'));
      }
    });
    req.on('error', reject);
  });
}

function roundMs(ms) {
  return Math.round(ms * 100) / 100;
}
