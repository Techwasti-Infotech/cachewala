/**
 * Adapter that connects to CacheWala Local Bridge for TCP/TLS cache providers
 * (Redis, AWS ElastiCache, Valkey, DragonflyDB, Memcached, Memorystore, Azure Redis).
 */
export class BridgeAdapter {
  /** @param {any} profile */
  constructor(profile) {
    this.profile = profile;
    this.bridgeUrl = String(profile.bridgeUrl || 'http://127.0.0.1:4777').replace(/\/+$/, '');
    this.bridgeToken = String(profile.bridgeToken || '');
  }

  async call(path, body = {}, method = 'POST') {
    const headers = { 'Content-Type': 'application/json' };
    if (this.bridgeToken) {
      headers.Authorization = `Bearer ${this.bridgeToken}`;
    }

    let res;
    try {
      res = await fetch(`${this.bridgeUrl}${path}`, {
        method,
        headers,
        body:
          method === 'GET'
            ? undefined
            : JSON.stringify({
                ...body,
                connection: {
                  name: this.profile.name,
                  provider: this.profile.provider,
                  host: this.profile.host || '127.0.0.1',
                  port: this.profile.port,
                  username: this.profile.username,
                  password: this.profile.password,
                  db: this.profile.db ?? 0,
                  tls: Boolean(this.profile.tls),
                  readOnly: Boolean(this.profile.readOnly)
                }
              })
      });
    } catch {
      throw new Error(
        `Cannot reach CacheWala Bridge at ${this.bridgeUrl}. Start it with: npx @cachewala/bridge`
      );
    }

    const json = await res.json();
    if (!res.ok || !json.ok) {
      throw new Error(json.error || `Bridge error (${res.status})`);
    }
    return json;
  }

  async ping() {
    const res = await this.call('/api/ping');
    return res.data;
  }

  async getStats() {
    const res = await this.call('/api/stats');
    return res.data;
  }

  async scanKeys(opts = {}) {
    const res = await this.call('/api/keys/scan', opts);
    return res.data;
  }

  async getKeyDetail(key) {
    const res = await this.call('/api/keys/get', { key });
    return res.data;
  }

  async setKey(payload) {
    const res = await this.call('/api/keys/set', payload);
    return res.data;
  }

  async deleteKey(key) {
    const res = await this.call('/api/keys/delete', { key });
    return res.data;
  }

  async updateTtl(key, ttl) {
    const res = await this.call('/api/keys/ttl', { key, ttl });
    return res.data;
  }

  async executeCommand(command, opts = {}) {
    const res = await this.call('/api/command', {
      command,
      allowDestructive: Boolean(opts.allowDestructive)
    });
    return { ok: true, output: res.data, durationMs: res.durationMs };
  }

  async getSlowlog(limit = 25) {
    const res = await this.call('/api/slowlog', { limit });
    return res.data;
  }

  async getMonitorEvents() {
    const res = await this.call('/api/monitor/events', {}, 'GET');
    return res.events || [];
  }
}
