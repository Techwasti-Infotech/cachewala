import {
  isDestructiveCommand,
  isWriteCommand,
  parseCommandLine
} from '../../../core/src/index.js';

/**
 * Direct browser-to-Upstash / Vercel KV REST API adapter (no bridge required).
 */
export class UpstashRestAdapter {
  /** @param {any} profile */
  constructor(profile) {
    this.profile = profile;
    this.baseUrl = String(profile.restUrl || '').replace(/\/+$/, '');
    this.token = String(profile.restToken || '');
  }

  async rpc(args) {
    if (!this.baseUrl || !this.token) {
      throw new Error('Upstash REST URL and Token are required');
    }
    const res = await fetch(this.baseUrl, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${this.token}`,
        'Content-Type': 'application/json'
      },
      body: JSON.stringify(args)
    });
    const json = await res.json();
    if (!res.ok || json.error) {
      throw new Error(json.error || `Upstash HTTP ${res.status}`);
    }
    return json.result;
  }

  async ping() {
    const started = performance.now();
    const reply = await this.rpc(['PING']);
    return {
      ok: reply === 'PONG',
      reply,
      latencyMs: Math.round((performance.now() - started) * 100) / 100
    };
  }

  async getStats() {
    const [rawInfo, dbSize] = await Promise.all([
      this.rpc(['INFO']).catch(() => ''),
      this.rpc(['DBSIZE']).catch(() => 0)
    ]);
    const info = {};
    for (const line of String(rawInfo).split(/\r?\n/)) {
      if (!line || line.startsWith('#')) continue;
      const idx = line.indexOf(':');
      if (idx > 0) info[line.slice(0, idx)] = line.slice(idx + 1);
    }
    const hits = Number(info.keyspace_hits || 0);
    const misses = Number(info.keyspace_misses || 0);
    const total = hits + misses;
    return {
      connected: true,
      providerName: 'Upstash Redis',
      version: info.redis_version || 'Upstash REST',
      usedMemoryBytes: info.used_memory ? Number(info.used_memory) : undefined,
      maxMemoryBytes: info.maxmemory && Number(info.maxmemory) > 0 ? Number(info.maxmemory) : undefined,
      hitRatePercent: total > 0 ? Math.round((hits / total) * 10000) / 100 : undefined,
      hits,
      misses,
      opsPerSec: info.instantaneous_ops_per_sec ? Number(info.instantaneous_ops_per_sec) : undefined,
      totalKeys: Number(dbSize || 0)
    };
  }

  async scanKeys({ cursor = '0', pattern = '*', count = 100 } = {}) {
    const res = await this.rpc(['SCAN', cursor, 'MATCH', pattern || '*', 'COUNT', String(count)]);
    const nextCursor = String(res?.[0] ?? '0');
    const rawKeys = Array.isArray(res?.[1]) ? res[1] : [];

    const keys = await Promise.all(
      rawKeys.map(async (key) => {
        const [type, ttl] = await Promise.all([
          this.rpc(['TYPE', key]).catch(() => 'string'),
          this.rpc(['TTL', key]).catch(() => -1)
        ]);
        return { key, type: String(type || 'string'), ttl: Number(ttl ?? -1), sizeBytes: null };
      })
    );
    return { cursor: nextCursor, keys };
  }

  async getKeyDetail(key) {
    const [type, ttl] = await Promise.all([this.rpc(['TYPE', key]), this.rpc(['TTL', key])]);
    if (type === 'none') return null;

    let value = null;
    if (type === 'string') value = await this.rpc(['GET', key]);
    else if (type === 'hash') {
      const flat = await this.rpc(['HGETALL', key]);
      const obj = {};
      if (Array.isArray(flat)) {
        for (let i = 0; i < flat.length; i += 2) obj[flat[i]] = flat[i + 1];
      }
      value = obj;
    } else if (type === 'list') value = await this.rpc(['LRANGE', key, '0', '499']);
    else if (type === 'set') value = await this.rpc(['SMEMBERS', key]);
    else if (type === 'zset') {
      const flat = await this.rpc(['ZRANGE', key, '0', '499', 'WITHSCORES']);
      const arr = [];
      if (Array.isArray(flat)) {
        for (let i = 0; i < flat.length; i += 2) arr.push({ member: flat[i], score: Number(flat[i + 1]) });
      }
      value = arr;
    }

    return { key, type, ttl: Number(ttl ?? -1), sizeBytes: null, value };
  }

  async setKey({ key, type = 'string', value, ttl }) {
    if (this.profile.readOnly) {
      throw new Error('Blocked: connection is in Read-Only Safe Mode');
    }
    if (type === 'string' || type === 'json') {
      const str = typeof value === 'string' ? value : JSON.stringify(value);
      if (ttl && ttl > 0) await this.rpc(['SET', key, str, 'EX', String(Math.floor(ttl))]);
      else await this.rpc(['SET', key, str]);
      return true;
    }
    if (type === 'hash' && value && typeof value === 'object') {
      await this.rpc(['DEL', key]);
      const args = ['HSET', key];
      for (const [f, v] of Object.entries(value)) args.push(f, String(v));
      if (args.length > 2) await this.rpc(args);
    } else if (type === 'list' && Array.isArray(value)) {
      await this.rpc(['DEL', key]);
      if (value.length > 0) await this.rpc(['RPUSH', key, ...value.map(String)]);
    } else if (type === 'set' && Array.isArray(value)) {
      await this.rpc(['DEL', key]);
      if (value.length > 0) await this.rpc(['SADD', key, ...value.map(String)]);
    } else if (type === 'zset' && Array.isArray(value)) {
      await this.rpc(['DEL', key]);
      const args = ['ZADD', key];
      for (const item of value) args.push(String(item.score ?? 0), String(item.member ?? ''));
      if (args.length > 2) await this.rpc(args);
    }
    if (ttl && ttl > 0) await this.rpc(['EXPIRE', key, String(Math.floor(ttl))]);
    return true;
  }

  async deleteKey(key) {
    if (this.profile.readOnly) throw new Error('Blocked: connection is in Read-Only Safe Mode');
    return this.rpc(['DEL', key]);
  }

  async updateTtl(key, ttl) {
    if (this.profile.readOnly) throw new Error('Blocked: connection is in Read-Only Safe Mode');
    if (ttl === -1 || ttl === null) return this.rpc(['PERSIST', key]);
    return this.rpc(['EXPIRE', key, String(Math.floor(ttl))]);
  }

  async executeCommand(raw, { allowDestructive = false } = {}) {
    const tokens = parseCommandLine(raw.trim());
    if (tokens.length === 0) throw new Error('Empty command');
    if (this.profile.readOnly && isWriteCommand(tokens)) {
      throw new Error(`Blocked in Read-Only Safe Mode: "${tokens[0].toUpperCase()}"`);
    }
    if (!allowDestructive && isDestructiveCommand(tokens)) {
      throw new Error(`Confirmation required for destructive command "${tokens[0].toUpperCase()}"`);
    }
    const started = performance.now();
    const output = await this.rpc(tokens);
    return {
      ok: true,
      output,
      durationMs: Math.round((performance.now() - started) * 100) / 100
    };
  }

  async getSlowlog() {
    return [];
  }

  async getMonitorEvents() {
    return [];
  }
}
