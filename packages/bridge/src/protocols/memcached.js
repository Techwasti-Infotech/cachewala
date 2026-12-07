import net from 'node:net';
import { globToRegex } from '../../../core/src/index.js';

/**
 * Parse Memcached `stats` output lines ("STAT <key> <value>") into a map.
 * @param {string} raw
 * @returns {Record<string, string>}
 */
export function parseMemcachedStats(raw) {
  /** @type {Record<string, string>} */
  const map = {};
  for (const line of raw.split(/\r?\n/)) {
    if (!line.startsWith('STAT ')) continue;
    const parts = line.slice(5).trim().split(/\s+/);
    if (parts.length >= 2) {
      map[parts[0]] = parts.slice(1).join(' ');
    }
  }
  return map;
}

/**
 * Parse Memcached `stats cachedump` output lines ("ITEM <key> [<size> b; <exp> s]").
 * @param {string} raw
 */
export function parseMemcachedDump(raw) {
  const nowSec = Math.floor(Date.now() / 1000);
  const entries = [];
  for (const line of raw.split(/\r?\n/)) {
    const match = /^ITEM\s+(\S+)\s+\[(\d+)\s+b;\s+(\d+)\s+s\]/.exec(line.trim());
    if (!match) continue;
    const key = match[1];
    const sizeBytes = Number(match[2]);
    const expEpoch = Number(match[3]);
    const ttl = expEpoch === 0 ? -1 : Math.max(0, expEpoch - nowSec);
    entries.push({ key, type: 'string', ttl, sizeBytes });
  }
  return entries;
}

/**
 * Lightweight Memcached ASCII protocol TCP client.
 */
export class MemcachedClient {
  /**
   * @param {{ host?: string, port?: number, timeoutMs?: number }} config
   */
  constructor(config) {
    this.host = config.host || '127.0.0.1';
    this.port = Number(config.port || 11211);
    this.timeoutMs = config.timeoutMs || 6000;
  }

  /**
   * Execute a single ASCII command terminated by END or single status line.
   * @param {string} line
   * @param {boolean} [multiLine]
   * @returns {Promise<string>}
   */
  async rawCommand(line, multiLine = true) {
    return new Promise((resolve, reject) => {
      const socket = net.createConnection({ host: this.host, port: this.port });
      let buffer = Buffer.alloc(0);
      let settled = false;

      const finish = (err, data) => {
        if (settled) return;
        settled = true;
        socket.destroy();
        if (err) reject(err);
        else resolve(data);
      };

      socket.setTimeout(this.timeoutMs);
      socket.on('timeout', () => finish(new Error(`Memcached timeout after ${this.timeoutMs}ms`)));
      socket.on('error', (err) => finish(err));

      socket.on('connect', () => {
        socket.write(`${line}\r\n`);
      });

      socket.on('data', (chunk) => {
        buffer = Buffer.concat([buffer, chunk]);
        const text = buffer.toString('utf8');
        if (!multiLine) {
          const idx = text.indexOf('\r\n');
          if (idx !== -1) finish(null, text.slice(0, idx));
          return;
        }
        if (text.endsWith('END\r\n') || text === 'END\r\n') {
          finish(null, text);
          return;
        }
        if (/^(ERROR|CLIENT_ERROR|SERVER_ERROR|STORED|NOT_STORED|EXISTS|NOT_FOUND|DELETED|OK)\b/m.test(text)) {
          if (text.endsWith('\r\n')) finish(null, text.trim());
        }
      });
    });
  }

  async ping() {
    const started = performance.now();
    const version = await this.rawCommand('version', false);
    return {
      ok: version.startsWith('VERSION '),
      reply: version,
      latencyMs: Math.round((performance.now() - started) * 100) / 100
    };
  }

  async getStats() {
    const raw = await this.rawCommand('stats', true);
    const stats = parseMemcachedStats(raw);
    const hits = Number(stats.get_hits || 0);
    const misses = Number(stats.get_misses || 0);
    const total = hits + misses;
    const hitRatePercent = total > 0 ? Math.round((hits / total) * 10000) / 100 : undefined;

    return {
      connected: true,
      providerName: 'Memcached',
      version: stats.version,
      uptimeSeconds: stats.uptime ? Number(stats.uptime) : undefined,
      connectedClients: stats.curr_connections ? Number(stats.curr_connections) : undefined,
      usedMemoryBytes: stats.bytes ? Number(stats.bytes) : undefined,
      maxMemoryBytes: stats.limit_maxbytes ? Number(stats.limit_maxbytes) : undefined,
      hitRatePercent,
      hits,
      misses,
      totalKeys: stats.curr_items ? Number(stats.curr_items) : undefined,
      evictedKeys: stats.evictions ? Number(stats.evictions) : undefined,
      rawInfo: stats
    };
  }

  /**
   * Discover keys via `stats items` + `stats cachedump <slabId> <limit>`.
   * @param {{ pattern?: string, count?: number }} opts
   */
  async scanKeys(opts = {}) {
    const patternRegex = globToRegex(opts.pattern?.trim() || '*');
    const limit = Math.min(Math.max(Number(opts.count || 100), 10), 500);
    const itemsRaw = await this.rawCommand('stats items', true);
    const slabIds = new Set();
    for (const line of itemsRaw.split(/\r?\n/)) {
      const m = /^STAT\s+items:(\d+):/.exec(line.trim());
      if (m) slabIds.add(m[1]);
    }

    const keys = [];
    for (const slabId of slabIds) {
      const dumpRaw = await this.rawCommand(`stats cachedump ${slabId} ${limit}`, true).catch(() => '');
      const parsed = parseMemcachedDump(dumpRaw);
      for (const entry of parsed) {
        if (patternRegex.test(entry.key)) {
          keys.push(entry);
        }
        if (keys.length >= limit) break;
      }
      if (keys.length >= limit) break;
    }

    return {
      cursor: '0',
      keys,
      totalEstimate: keys.length
    };
  }

  async getKeyDetail(key) {
    const raw = await this.rawCommand(`get ${key}`, true);
    const lines = raw.split('\r\n');
    const header = lines[0] || '';
    const match = /^VALUE\s+\S+\s+(\d+)\s+(\d+)/.exec(header);
    if (!match) return null;
    const flags = Number(match[1]);
    const byteLen = Number(match[2]);
    const value = lines.slice(1, -2).join('\r\n');
    return {
      key,
      type: 'string',
      ttl: -1,
      sizeBytes: byteLen,
      value,
      metadata: { flags }
    };
  }

  async setKey({ key, value, ttl = 0 }) {
    const strVal = typeof value === 'string' ? value : JSON.stringify(value);
    const bytes = Buffer.byteLength(strVal, 'utf8');
    const exp = ttl && ttl > 0 ? Math.floor(ttl) : 0;
    return new Promise((resolve, reject) => {
      const socket = net.createConnection({ host: this.host, port: this.port });
      let text = '';
      socket.setTimeout(this.timeoutMs);
      socket.on('error', reject);
      socket.on('connect', () => {
        socket.write(`set ${key} 0 ${exp} ${bytes}\r\n${strVal}\r\n`);
      });
      socket.on('data', (chunk) => {
        text += chunk.toString('utf8');
        if (text.includes('\r\n')) {
          socket.destroy();
          resolve(text.trim() === 'STORED');
        }
      });
    });
  }

  async deleteKey(key) {
    const res = await this.rawCommand(`delete ${key}`, false);
    return res === 'DELETED' ? 1 : 0;
  }

  async command(tokens) {
    const cmdLine = tokens.join(' ');
    const upper = tokens[0]?.toUpperCase();
    const isMulti = upper === 'STATS' || upper === 'GET' || upper === 'GETS';
    return this.rawCommand(cmdLine, isMulti);
  }
}
