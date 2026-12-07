import {
  globToRegex,
  isDestructiveCommand,
  isWriteCommand,
  parseCommandLine
} from '../../../core/src/index.js';

function createInitialDemoEntries() {
  return new Map([
    [
      'user:1001:profile',
      {
        type: 'string',
        ttl: 3540,
        value: JSON.stringify({
          id: 1001,
          name: 'Ada Lovelace',
          email: 'ada@cachewala.dev',
          plan: 'pro',
          org: 'Analytical Engines'
        })
      }
    ],
    [
      'user:1001:session',
      {
        type: 'hash',
        ttl: 1780,
        value: {
          ip: '10.24.8.14',
          browser: 'Chrome/131',
          region: 'us-east-1',
          mfaVerified: 'true'
        }
      }
    ],
    [
      'user:1002:profile',
      {
        type: 'string',
        ttl: -1,
        value: JSON.stringify({
          id: 1002,
          name: 'Grace Hopper',
          email: 'grace@cachewala.dev',
          plan: 'enterprise'
        })
      }
    ],
    [
      'feature:flags',
      {
        type: 'hash',
        ttl: -1,
        value: {
          enable_new_checkout: 'true',
          vector_search_v2: 'canary',
          rate_limit_strict: 'false'
        }
      }
    ],
    [
      'queue:emails:pending',
      {
        type: 'list',
        ttl: -1,
        value: [
          '{"to":"dev@example.com","template":"welcome"}',
          '{"to":"ops@example.com","template":"alert-digest"}',
          '{"to":"team@example.com","template":"weekly-report"}'
        ]
      }
    ],
    [
      'leaderboard:weekly',
      {
        type: 'zset',
        ttl: 432000,
        value: [
          { member: 'player:ada', score: 9850 },
          { member: 'player:linus', score: 9120 },
          { member: 'player:margaret', score: 8740 }
        ]
      }
    ],
    [
      'tags:providers',
      {
        type: 'set',
        ttl: -1,
        value: ['redis', 'elasticache', 'valkey', 'dragonfly', 'upstash', 'memcached']
      }
    ],
    [
      'ratelimit:api:203.0.113.9',
      {
        type: 'string',
        ttl: 42,
        value: '47'
      }
    ],
    [
      'catalog:featured',
      {
        type: 'string',
        ttl: 600,
        value: JSON.stringify([
          { sku: 'CW-101', title: 'Edge Cache Node', priceUsd: 29 },
          { sku: 'CW-204', title: 'Cluster Monitor', priceUsd: 49 }
        ])
      }
    ]
  ]);
}

export class DemoAdapter {
  /** @param {any} profile */
  constructor(profile) {
    this.profile = profile;
    this.store = createInitialDemoEntries();
    this.hits = 14820;
    this.misses = 412;
    this.events = [
      {
        id: 'evt-1',
        timestamp: Date.now() - 4500,
        command: 'GET user:1001:profile',
        key: 'user:1001:profile',
        durationMs: 0.42,
        source: 'api-gateway',
        status: 'ok'
      },
      {
        id: 'evt-2',
        timestamp: Date.now() - 2200,
        command: 'HGETALL feature:flags',
        key: 'feature:flags',
        durationMs: 0.61,
        source: 'checkout-svc',
        status: 'ok'
      },
      {
        id: 'evt-3',
        timestamp: Date.now() - 900,
        command: 'ZRANGE leaderboard:weekly 0 10 WITHSCORES',
        key: 'leaderboard:weekly',
        durationMs: 0.85,
        source: 'web-ssr',
        status: 'ok'
      }
    ];
    this.slowlog = [
      {
        id: 104,
        timestamp: Date.now() - 60000,
        durationUs: 18420,
        command: 'SMEMBERS analytics:active_sessions:today'
      },
      {
        id: 103,
        timestamp: Date.now() - 180000,
        durationUs: 12190,
        command: 'HGETALL catalog:full_index'
      }
    ];
  }

  record(command, key, durationMs = 0.5, status = 'ok') {
    this.events.unshift({
      id: `evt-${Date.now()}-${Math.random().toString(16).slice(2, 6)}`,
      timestamp: Date.now(),
      command,
      key,
      durationMs,
      source: this.profile.name || 'demo',
      status
    });
    if (this.events.length > 100) this.events.length = 100;
  }

  async ping() {
    this.record('PING');
    return { ok: true, reply: 'PONG', latencyMs: 0.4 };
  }

  async getStats() {
    let bytes = 0;
    for (const [k, entry] of this.store.entries()) {
      bytes += k.length + JSON.stringify(entry.value).length + 48;
    }
    const total = this.hits + this.misses;
    return {
      connected: true,
      providerName: 'CacheWala Sandbox',
      version: '7.2.4-sandbox',
      uptimeSeconds: 86420,
      connectedClients: 6,
      usedMemoryBytes: bytes + 1024 * 1024 * 2,
      maxMemoryBytes: 64 * 1024 * 1024,
      hitRatePercent: Math.round((this.hits / total) * 10000) / 100,
      hits: this.hits,
      misses: this.misses,
      opsPerSec: 124 + Math.floor(Math.random() * 45),
      totalKeys: this.store.size,
      evictedKeys: 3,
      expiredKeys: 91,
      commandStats: [
        { command: 'GET', calls: 11420, usec: 42100, usecPerCall: 3.69 },
        { command: 'HGETALL', calls: 2490, usec: 19920, usecPerCall: 8.0 },
        { command: 'SET', calls: 1180, usec: 7670, usecPerCall: 6.5 },
        { command: 'ZRANGE', calls: 615, usec: 5535, usecPerCall: 9.0 },
        { command: 'SCAN', calls: 142, usec: 2980, usecPerCall: 20.99 }
      ]
    };
  }

  async scanKeys({ cursor = '0', pattern = '*', count = 100 } = {}) {
    const regex = globToRegex(pattern || '*');
    const all = [];
    for (const [key, entry] of this.store.entries()) {
      if (!regex.test(key)) continue;
      all.push({
        key,
        type: entry.type,
        ttl: entry.ttl,
        sizeBytes: BufferLikeSize(entry.value)
      });
    }
    const offset = Number.parseInt(cursor, 10) || 0;
    const slice = all.slice(offset, offset + count);
    const nextCursor = offset + count < all.length ? String(offset + count) : '0';
    this.record(`SCAN ${cursor} MATCH ${pattern}`);
    return {
      cursor: nextCursor,
      keys: slice,
      totalEstimate: this.store.size
    };
  }

  async getKeyDetail(key) {
    const entry = this.store.get(key);
    if (!entry) {
      this.misses += 1;
      this.record(`GET ${key}`, key, 0.3, 'ok');
      return null;
    }
    this.hits += 1;
    this.record(`GET ${key}`, key, 0.45, 'ok');
    return {
      key,
      type: entry.type,
      ttl: entry.ttl,
      sizeBytes: BufferLikeSize(entry.value),
      value: structuredClone(entry.value)
    };
  }

  async setKey({ key, type = 'string', value, ttl = -1 }) {
    if (this.profile.readOnly) {
      throw new Error('Blocked: connection is in Read-Only Safe Mode');
    }
    this.store.set(key, {
      type,
      ttl: ttl && ttl > 0 ? Math.floor(ttl) : -1,
      value
    });
    this.record(`SET ${key}`, key);
    return true;
  }

  async deleteKey(key) {
    if (this.profile.readOnly) {
      throw new Error('Blocked: connection is in Read-Only Safe Mode');
    }
    const deleted = this.store.delete(key) ? 1 : 0;
    this.record(`DEL ${key}`, key);
    return deleted;
  }

  async updateTtl(key, ttl) {
    if (this.profile.readOnly) {
      throw new Error('Blocked: connection is in Read-Only Safe Mode');
    }
    const entry = this.store.get(key);
    if (!entry) return 0;
    entry.ttl = ttl === -1 || ttl === null ? -1 : Math.floor(ttl);
    this.record(`EXPIRE ${key} ${entry.ttl}`, key);
    return 1;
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

    const cmd = tokens[0].toUpperCase();
    let output;
    if (cmd === 'PING') output = tokens[1] || 'PONG';
    else if (cmd === 'DBSIZE') output = this.store.size;
    else if (cmd === 'GET') output = this.store.get(tokens[1])?.value ?? null;
    else if (cmd === 'TTL') output = this.store.get(tokens[1])?.ttl ?? -2;
    else if (cmd === 'SET') {
      await this.setKey({ key: tokens[1], type: 'string', value: tokens[2] ?? '', ttl: -1 });
      output = 'OK';
    } else if (cmd === 'DEL') {
      output = await this.deleteKey(tokens[1]);
    } else if (cmd === 'KEYS') {
      const rx = globToRegex(tokens[1] || '*');
      output = Array.from(this.store.keys()).filter((k) => rx.test(k));
    } else if (cmd === 'FLUSHDB' || cmd === 'FLUSHALL') {
      this.store.clear();
      output = 'OK';
    } else if (cmd === 'INFO') {
      output = await this.getStats();
    } else {
      throw new Error(`Sandbox does not emulate "${cmd}" yet — connect a live provider for full command coverage.`);
    }

    this.record(raw);
    return { ok: true, output, durationMs: 0.45 };
  }

  async getSlowlog() {
    return this.slowlog;
  }

  async getMonitorEvents() {
    return this.events;
  }
}

function BufferLikeSize(value) {
  const str = typeof value === 'string' ? value : JSON.stringify(value);
  return new TextEncoder().encode(str).length;
}
