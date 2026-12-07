/**
 * Direct Cloudflare Workers KV REST API v4 adapter.
 */
export class CloudflareKvAdapter {
  /** @param {any} profile */
  constructor(profile) {
    this.profile = profile;
    this.accountId = String(profile.accountId || '').trim();
    this.namespaceId = String(profile.namespaceId || '').trim();
    this.apiToken = String(profile.apiToken || '').trim();
  }

  baseUrl() {
    if (!this.accountId || !this.namespaceId || !this.apiToken) {
      throw new Error('Cloudflare Account ID, Namespace ID, and API Token are required');
    }
    return `https://api.cloudflare.com/client/v4/accounts/${this.accountId}/storage/kv/namespaces/${this.namespaceId}`;
  }

  headers() {
    return {
      Authorization: `Bearer ${this.apiToken}`
    };
  }

  async ping() {
    const started = performance.now();
    const res = await fetch(`${this.baseUrl()}/keys?limit=1`, { headers: this.headers() });
    const json = await res.json();
    if (!res.ok || !json.success) {
      throw new Error(json.errors?.[0]?.message || `Cloudflare HTTP ${res.status}`);
    }
    return {
      ok: true,
      reply: 'Cloudflare KV Connected',
      latencyMs: Math.round((performance.now() - started) * 100) / 100
    };
  }

  async getStats() {
    const res = await fetch(`${this.baseUrl()}/keys?limit=100`, { headers: this.headers() });
    const json = await res.json();
    return {
      connected: Boolean(json.success),
      providerName: 'Cloudflare Workers KV',
      version: 'API v4',
      totalKeys: Array.isArray(json.result) ? json.result.length : undefined
    };
  }

  async scanKeys({ cursor = '', pattern = '*', count = 100 } = {}) {
    const params = new URLSearchParams();
    params.set('limit', String(Math.min(Math.max(count, 10), 1000)));
    if (cursor && cursor !== '0') params.set('cursor', cursor);
    const prefix = pattern && pattern !== '*' ? pattern.replace(/\*.*$/, '') : '';
    if (prefix) params.set('prefix', prefix);

    const res = await fetch(`${this.baseUrl()}/keys?${params.toString()}`, {
      headers: this.headers()
    });
    const json = await res.json();
    if (!res.ok || !json.success) {
      throw new Error(json.errors?.[0]?.message || `Cloudflare HTTP ${res.status}`);
    }

    const nowSec = Math.floor(Date.now() / 1000);
    const keys = (json.result || []).map((item) => ({
      key: item.name,
      type: 'string',
      ttl: item.expiration ? Math.max(0, item.expiration - nowSec) : -1,
      sizeBytes: null
    }));

    return {
      cursor: json.result_info?.cursor || '0',
      keys
    };
  }

  async getKeyDetail(key) {
    const encoded = encodeURIComponent(key);
    const res = await fetch(`${this.baseUrl()}/values/${encoded}`, {
      headers: this.headers()
    });
    if (res.status === 404) return null;
    if (!res.ok) throw new Error(`Cloudflare GET failed (${res.status})`);
    const text = await res.text();
    return {
      key,
      type: 'string',
      ttl: -1,
      sizeBytes: new TextEncoder().encode(text).length,
      value: text
    };
  }

  async setKey({ key, value, ttl }) {
    if (this.profile.readOnly) throw new Error('Blocked: connection is in Read-Only Safe Mode');
    const encoded = encodeURIComponent(key);
    const params = new URLSearchParams();
    if (ttl && ttl > 0) params.set('expiration_ttl', String(Math.max(60, Math.floor(ttl))));
    const qs = params.toString() ? `?${params.toString()}` : '';
    const strVal = typeof value === 'string' ? value : JSON.stringify(value);
    const res = await fetch(`${this.baseUrl()}/values/${encoded}${qs}`, {
      method: 'PUT',
      headers: {
        ...this.headers(),
        'Content-Type': 'text/plain; charset=utf-8'
      },
      body: strVal
    });
    const json = await res.json();
    if (!res.ok || !json.success) {
      throw new Error(json.errors?.[0]?.message || `Cloudflare PUT failed (${res.status})`);
    }
    return true;
  }

  async deleteKey(key) {
    if (this.profile.readOnly) throw new Error('Blocked: connection is in Read-Only Safe Mode');
    const encoded = encodeURIComponent(key);
    const res = await fetch(`${this.baseUrl()}/values/${encoded}`, {
      method: 'DELETE',
      headers: this.headers()
    });
    const json = await res.json();
    if (!res.ok || !json.success) {
      throw new Error(json.errors?.[0]?.message || `Cloudflare DELETE failed (${res.status})`);
    }
    return 1;
  }

  async updateTtl() {
    throw new Error('Cloudflare KV requires re-saving the value to update expiration_ttl.');
  }

  async executeCommand() {
    throw new Error('Raw CLI console is not supported for Cloudflare Workers KV.');
  }

  async getSlowlog() {
    return [];
  }

  async getMonitorEvents() {
    return [];
  }
}
