import net from 'node:net';
import tls from 'node:tls';

const CRLF = '\r\n';

/**
 * Encode an array of command arguments into a RESP2 array buffer.
 * @param {Array<string | number | Buffer>} args
 * @returns {Buffer}
 */
export function encodeRespCommand(args) {
  const chunks = [Buffer.from(`*${args.length}${CRLF}`, 'utf8')];
  for (const raw of args) {
    const buf = Buffer.isBuffer(raw) ? raw : Buffer.from(String(raw), 'utf8');
    chunks.push(Buffer.from(`$${buf.length}${CRLF}`, 'utf8'));
    chunks.push(buf);
    chunks.push(Buffer.from(CRLF, 'utf8'));
  }
  return Buffer.concat(chunks);
}

/**
 * Incremental RESP2 protocol parser supporting chunked TCP frames.
 */
export class RespDecoder {
  constructor() {
    /** @type {Buffer} */
    this.buffer = Buffer.alloc(0);
  }

  /**
   * Append incoming bytes and extract all complete RESP frames.
   * @param {Buffer} chunk
   * @returns {Array<{ ok: boolean, value: any }>}
   */
  push(chunk) {
    this.buffer = this.buffer.length === 0 ? chunk : Buffer.concat([this.buffer, chunk]);
    const results = [];
    while (this.buffer.length > 0) {
      const parsed = this.tryParseAt(0);
      if (!parsed) break;
      this.buffer = this.buffer.subarray(parsed.nextOffset);
      results.push(parsed.frame);
    }
    return results;
  }

  /**
   * @param {number} offset
   * @returns {{ frame: { ok: boolean, value: any }, nextOffset: number } | null}
   */
  tryParseAt(offset) {
    if (offset >= this.buffer.length) return null;
    const prefix = String.fromCharCode(this.buffer[offset]);
    const lineEnd = this.buffer.indexOf(CRLF, offset + 1);
    if (lineEnd === -1) return null;

    const line = this.buffer.toString('utf8', offset + 1, lineEnd);
    const afterLine = lineEnd + 2;

    if (prefix === '+') {
      return { frame: { ok: true, value: line }, nextOffset: afterLine };
    }
    if (prefix === '-') {
      return { frame: { ok: false, value: new Error(line) }, nextOffset: afterLine };
    }
    if (prefix === ':') {
      return { frame: { ok: true, value: Number(line) }, nextOffset: afterLine };
    }
    if (prefix === '$') {
      const len = Number.parseInt(line, 10);
      if (len === -1) {
        return { frame: { ok: true, value: null }, nextOffset: afterLine };
      }
      const endOfData = afterLine + len;
      if (this.buffer.length < endOfData + 2) return null;
      const value = this.buffer.toString('utf8', afterLine, endOfData);
      return { frame: { ok: true, value }, nextOffset: endOfData + 2 };
    }
    if (prefix === '*') {
      const count = Number.parseInt(line, 10);
      if (count === -1) {
        return { frame: { ok: true, value: null }, nextOffset: afterLine };
      }
      const items = [];
      let cursor = afterLine;
      for (let i = 0; i < count; i += 1) {
        const elem = this.tryParseAt(cursor);
        if (!elem) return null;
        items.push(elem.frame.ok ? elem.frame.value : elem.frame.value.message);
        cursor = elem.nextOffset;
      }
      return { frame: { ok: true, value: items }, nextOffset: cursor };
    }

    // Inline fallback (rare)
    const inlineEnd = this.buffer.indexOf(CRLF, offset);
    if (inlineEnd === -1) return null;
    return {
      frame: { ok: true, value: this.buffer.toString('utf8', offset, inlineEnd) },
      nextOffset: inlineEnd + 2
    };
  }
}

/**
 * Parse Redis INFO output into a flat key-value map.
 * @param {string} rawInfo
 * @returns {Record<string, string>}
 */
export function parseRedisInfo(rawInfo) {
  /** @type {Record<string, string>} */
  const map = {};
  if (!rawInfo) return map;
  for (const rawLine of rawInfo.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || line.startsWith('#')) continue;
    const idx = line.indexOf(':');
    if (idx === -1) continue;
    map[line.slice(0, idx)] = line.slice(idx + 1);
  }
  return map;
}

/**
 * Parse Redis `INFO commandstats` lines (`cmdstat_get:calls=10,usec=25,usec_per_call=2.50`).
 * @param {string} raw
 */
export function parseCommandStats(raw) {
  if (!raw) return [];
  const rows = [];
  for (const rawLine of raw.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line.startsWith('cmdstat_')) continue;
    const colon = line.indexOf(':');
    if (colon === -1) continue;
    const command = line.slice('cmdstat_'.length, colon).toUpperCase();
    const fields = {};
    for (const part of line.slice(colon + 1).split(',')) {
      const [k, v] = part.split('=');
      if (k && v !== undefined) fields[k] = Number(v);
    }
    rows.push({
      command,
      calls: fields.calls || 0,
      usec: fields.usec || 0,
      usecPerCall: fields.usec_per_call || 0
    });
  }
  return rows.sort((a, b) => b.calls - a.calls).slice(0, 20);
}

/**
 * Lightweight RESP2 TCP/TLS client for Redis, AWS ElastiCache, Valkey, Dragonfly, Memorystore, Azure Redis.
 */
export class RespClient {
  /**
   * @param {{
   *   host?: string,
   *   port?: number,
   *   username?: string,
   *   password?: string,
   *   db?: number,
   *   tls?: boolean,
   *   timeoutMs?: number,
   *   createSocket?: () => any
   * }} config
   */
  constructor(config) {
    this.host = config.host || '127.0.0.1';
    this.port = Number(config.port || 6379);
    this.username = config.username || '';
    this.password = config.password || '';
    this.db = Number.isInteger(config.db) ? Number(config.db) : 0;
    this.tls = Boolean(config.tls);
    this.timeoutMs = config.timeoutMs || 8000;
    this.createSocket = config.createSocket || null;
    /** @type {net.Socket | tls.TLSSocket | null} */
    this.socket = null;
    this.decoder = new RespDecoder();
    /** @type {Array<{ resolve: (v: any) => void, reject: (e: Error) => void, timer: NodeJS.Timeout }>} */
    this.pending = [];
  }

  async connect() {
    await new Promise((resolve, reject) => {
      const onError = (err) => {
        cleanup();
        reject(err);
      };
      const onConnect = () => {
        cleanup();
        resolve();
      };
      const socket = this.createSocket
        ? this.createSocket()
        : this.tls
          ? tls.connect({
              host: this.host,
              port: this.port,
              servername: net.isIP(this.host) ? undefined : this.host,
              rejectUnauthorized: false
            })
          : net.createConnection({ host: this.host, port: this.port });

      const cleanup = () => {
        socket.off('error', onError);
        socket.off(this.tls ? 'secureConnect' : 'connect', onConnect);
      };

      if (typeof socket.setTimeout === 'function') {
        socket.setTimeout(this.timeoutMs);
      }
      socket.once('error', onError);
      if (this.createSocket) {
        queueMicrotask(onConnect);
      } else {
        socket.once(this.tls ? 'secureConnect' : 'connect', onConnect);
      }
      this.socket = socket;

      socket.on('data', (chunk) => {
        const frames = this.decoder.push(chunk);
        for (const frame of frames) {
          const waiter = this.pending.shift();
          if (!waiter) continue;
          clearTimeout(waiter.timer);
          if (frame.ok) {
            waiter.resolve(frame.value);
          } else {
            waiter.reject(frame.value);
          }
        }
      });

      const failAll = (err) => {
        while (this.pending.length > 0) {
          const waiter = this.pending.shift();
          if (!waiter) continue;
          clearTimeout(waiter.timer);
          waiter.reject(err);
        }
      };

      socket.on('error', (err) => failAll(err));
      socket.on('close', () => failAll(new Error('Connection closed')));
      socket.on('timeout', () => {
        failAll(new Error(`Socket timed out after ${this.timeoutMs}ms`));
        socket.destroy();
      });
    });

    if (this.password) {
      if (this.username) {
        await this.command(['AUTH', this.username, this.password]);
      } else {
        await this.command(['AUTH', this.password]);
      }
    }
    if (this.db > 0) {
      await this.command(['SELECT', String(this.db)]);
    }
  }

  close() {
    if (this.socket) {
      this.socket.destroy();
      this.socket = null;
    }
  }

  /**
   * @param {Array<string | number>} args
   * @returns {Promise<any>}
   */
  command(args) {
    if (!this.socket || this.socket.destroyed) {
      return Promise.reject(new Error('RESP socket is not connected'));
    }
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        const idx = this.pending.findIndex((p) => p.resolve === resolve);
        if (idx !== -1) this.pending.splice(idx, 1);
        reject(new Error(`Command ${args[0]} timed out after ${this.timeoutMs}ms`));
      }, this.timeoutMs);
      this.pending.push({ resolve, reject, timer });
      this.socket.write(encodeRespCommand(args));
    });
  }

  async ping() {
    const started = performance.now();
    const reply = await this.command(['PING']);
    return {
      ok: reply === 'PONG' || reply === 'pong',
      reply,
      latencyMs: Math.round((performance.now() - started) * 100) / 100
    };
  }

  async getStats(providerName = 'Redis') {
    const [rawInfo, dbSize, rawCmdStats] = await Promise.all([
      this.command(['INFO']),
      this.command(['DBSIZE']).catch(() => null),
      this.command(['INFO', 'commandstats']).catch(() => '')
    ]);
    const info = parseRedisInfo(String(rawInfo || ''));
    const commandStats = parseCommandStats(String(rawCmdStats || ''));
    const hits = Number(info.keyspace_hits || 0);
    const misses = Number(info.keyspace_misses || 0);
    const totalLookups = hits + misses;
    const hitRatePercent =
      totalLookups > 0 ? Math.round((hits / totalLookups) * 10000) / 100 : undefined;

    let totalKeys = typeof dbSize === 'number' ? dbSize : 0;
    if (dbSize === null) {
      for (const [k, v] of Object.entries(info)) {
        if (/^db\d+$/.test(k)) {
          const match = /keys=(\d+)/.exec(v);
          if (match) totalKeys += Number(match[1]);
        }
      }
    }

    return {
      connected: true,
      providerName,
      version: info.redis_version || info.valkey_version || info.dragonfly_version,
      uptimeSeconds: info.uptime_in_seconds ? Number(info.uptime_in_seconds) : undefined,
      connectedClients: info.connected_clients ? Number(info.connected_clients) : undefined,
      usedMemoryBytes: info.used_memory ? Number(info.used_memory) : undefined,
      maxMemoryBytes: info.maxmemory && Number(info.maxmemory) > 0 ? Number(info.maxmemory) : undefined,
      hitRatePercent,
      hits,
      misses,
      opsPerSec: info.instantaneous_ops_per_sec ? Number(info.instantaneous_ops_per_sec) : undefined,
      totalKeys,
      evictedKeys: info.evicted_keys ? Number(info.evicted_keys) : undefined,
      expiredKeys: info.expired_keys ? Number(info.expired_keys) : undefined,
      commandStats,
      rawInfo: info
    };
  }

  /**
   * Scan keys safely using SCAN with cursor & count, then resolve TYPE and TTL.
   * @param {{ cursor?: string, pattern?: string, count?: number }} opts
   */
  async scanKeys(opts = {}) {
    const cursor = opts.cursor ?? '0';
    const pattern = opts.pattern?.trim() || '*';
    const count = Math.min(Math.max(Number(opts.count || 100), 10), 500);

    const scanRes = await this.command(['SCAN', cursor, 'MATCH', pattern, 'COUNT', String(count)]);
    const nextCursor = String(scanRes?.[0] ?? '0');
    const rawKeys = Array.isArray(scanRes?.[1]) ? scanRes[1] : [];

    const keys = await Promise.all(
      rawKeys.map(async (key) => {
        const [typeRes, ttlRes, memRes] = await Promise.all([
          this.command(['TYPE', key]).catch(() => 'string'),
          this.command(['TTL', key]).catch(() => -1),
          this.command(['MEMORY', 'USAGE', key]).catch(() => null)
        ]);
        const normalizedType = normalizeRedisType(String(typeRes || 'string'));
        return {
          key,
          type: normalizedType,
          ttl: typeof ttlRes === 'number' ? ttlRes : -1,
          sizeBytes: typeof memRes === 'number' ? memRes : null
        };
      })
    );

    const dbSize = await this.command(['DBSIZE']).catch(() => undefined);
    return {
      cursor: nextCursor,
      keys,
      totalEstimate: typeof dbSize === 'number' ? dbSize : undefined
    };
  }

  async getKeyDetail(key) {
    const [typeRes, ttlRes, memRes] = await Promise.all([
      this.command(['TYPE', key]),
      this.command(['TTL', key]),
      this.command(['MEMORY', 'USAGE', key]).catch(() => null)
    ]);

    const rawType = String(typeRes || 'none');
    if (rawType === 'none') {
      return null;
    }

    const type = normalizeRedisType(rawType);
    let value = null;

    if (type === 'string') {
      value = await this.command(['GET', key]);
    } else if (type === 'hash') {
      const flat = await this.command(['HGETALL', key]);
      /** @type {Record<string, string>} */
      const obj = {};
      if (Array.isArray(flat)) {
        for (let i = 0; i < flat.length; i += 2) {
          obj[String(flat[i])] = String(flat[i + 1] ?? '');
        }
      }
      value = obj;
    } else if (type === 'list') {
      value = await this.command(['LRANGE', key, '0', '499']);
    } else if (type === 'set') {
      value = await this.command(['SMEMBERS', key]);
    } else if (type === 'zset') {
      const flat = await this.command(['ZRANGE', key, '0', '499', 'WITHSCORES']);
      const items = [];
      if (Array.isArray(flat)) {
        for (let i = 0; i < flat.length; i += 2) {
          items.push({ member: String(flat[i]), score: Number(flat[i + 1] ?? 0) });
        }
      }
      value = items;
    } else if (type === 'json') {
      value = await this.command(['JSON.GET', key]).catch(() => null);
    } else {
      value = `[Unsupported inspection for type: ${rawType}]`;
    }

    return {
      key,
      type,
      ttl: typeof ttlRes === 'number' ? ttlRes : -1,
      sizeBytes: typeof memRes === 'number' ? memRes : null,
      value
    };
  }

  /**
   * Create or update a key value and optional TTL.
   * @param {{ key: string, type?: string, value: any, ttl?: number }} payload
   */
  async setKey(payload) {
    const { key, type = 'string', value, ttl } = payload;
    if (type === 'string' || type === 'json') {
      const strVal = typeof value === 'string' ? value : JSON.stringify(value);
      if (ttl && ttl > 0) {
        await this.command(['SET', key, strVal, 'EX', String(Math.floor(ttl))]);
      } else {
        await this.command(['SET', key, strVal]);
        if (ttl === -1) await this.command(['PERSIST', key]).catch(() => {});
      }
      return true;
    }

    if (type === 'hash' && value && typeof value === 'object' && !Array.isArray(value)) {
      await this.command(['DEL', key]);
      const args = ['HSET', key];
      for (const [field, val] of Object.entries(value)) {
        args.push(field, String(val));
      }
      if (args.length > 2) await this.command(args);
    } else if (type === 'list' && Array.isArray(value)) {
      await this.command(['DEL', key]);
      if (value.length > 0) await this.command(['RPUSH', key, ...value.map(String)]);
    } else if (type === 'set' && Array.isArray(value)) {
      await this.command(['DEL', key]);
      if (value.length > 0) await this.command(['SADD', key, ...value.map(String)]);
    } else if (type === 'zset' && Array.isArray(value)) {
      await this.command(['DEL', key]);
      const args = ['ZADD', key];
      for (const item of value) {
        args.push(String(item.score ?? 0), String(item.member ?? ''));
      }
      if (args.length > 2) await this.command(args);
    } else {
      throw new Error(`Unsupported value payload for type "${type}"`);
    }

    if (ttl && ttl > 0) {
      await this.command(['EXPIRE', key, String(Math.floor(ttl))]);
    } else if (ttl === -1) {
      await this.command(['PERSIST', key]).catch(() => {});
    }
    return true;
  }

  async deleteKey(key) {
    return this.command(['DEL', key]);
  }

  async updateTtl(key, ttlSeconds) {
    if (ttlSeconds === -1 || ttlSeconds === null) {
      return this.command(['PERSIST', key]);
    }
    return this.command(['EXPIRE', key, String(Math.floor(ttlSeconds))]);
  }

  async getSlowlog(limit = 25) {
    const rows = await this.command(['SLOWLOG', 'GET', String(limit)]).catch(() => []);
    if (!Array.isArray(rows)) return [];
    return rows.map((row) => ({
      id: Number(row[0] ?? 0),
      timestamp: Number(row[1] ?? 0) * 1000,
      durationUs: Number(row[2] ?? 0),
      command: Array.isArray(row[3]) ? row[3].join(' ') : String(row[3] ?? '')
    }));
  }
}

function normalizeRedisType(raw) {
  const lower = raw.toLowerCase();
  if (lower === 'rejson-rl' || lower === 'json') return 'json';
  if (['string', 'hash', 'list', 'set', 'zset', 'stream'].includes(lower)) return lower;
  return 'other';
}
