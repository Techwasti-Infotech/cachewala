import { globToRegex } from '../../../core/src/index.js';

/**
 * Inspects localStorage, sessionStorage, and Cache Storage API in the active Chrome tab.
 */
export class BrowserTabAdapter {
  /** @param {any} profile */
  constructor(profile) {
    this.profile = profile;
  }

  async getActiveTab() {
    if (typeof chrome === 'undefined' || !chrome.tabs) {
      throw new Error('Browser Tab inspection is only available inside the Chrome Extension.');
    }
    const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
    if (!tab?.id || !tab.url || tab.url.startsWith('chrome://') || tab.url.startsWith('chrome-extension://')) {
      throw new Error('Switch to a regular http(s) browser tab to inspect its Web Storage & Cache API.');
    }
    return tab;
  }

  async runInTab(func, args = []) {
    const tab = await this.getActiveTab();
    const results = await chrome.scripting.executeScript({
      target: { tabId: tab.id },
      func,
      args
    });
    return { tab, result: results?.[0]?.result };
  }

  async ping() {
    const started = performance.now();
    const { tab } = await this.runInTab(() => document.location.origin);
    return {
      ok: true,
      reply: `Tab: ${new URL(tab.url).host}`,
      latencyMs: Math.round((performance.now() - started) * 100) / 100
    };
  }

  async getStats() {
    const { tab, result } = await this.runInTab(async () => {
      let lsBytes = 0;
      for (let i = 0; i < localStorage.length; i += 1) {
        const k = localStorage.key(i) || '';
        lsBytes += k.length + (localStorage.getItem(k) || '').length;
      }
      let ssBytes = 0;
      for (let i = 0; i < sessionStorage.length; i += 1) {
        const k = sessionStorage.key(i) || '';
        ssBytes += k.length + (sessionStorage.getItem(k) || '').length;
      }
      let cacheEntries = 0;
      if ('caches' in window) {
        const names = await caches.keys();
        for (const name of names) {
          const cache = await caches.open(name);
          const reqs = await cache.keys();
          cacheEntries += reqs.length;
        }
      }
      return {
        totalKeys: localStorage.length + sessionStorage.length + cacheEntries,
        usedMemoryBytes: (lsBytes + ssBytes) * 2
      };
    });

    return {
      connected: true,
      providerName: `Tab (${new URL(tab.url).host})`,
      version: 'Web Storage + Cache API',
      usedMemoryBytes: result?.usedMemoryBytes,
      totalKeys: result?.totalKeys ?? 0
    };
  }

  async scanKeys({ pattern = '*' } = {}) {
    const { result } = await this.runInTab(async () => {
      const items = [];
      for (let i = 0; i < localStorage.length; i += 1) {
        const k = localStorage.key(i);
        if (k !== null) {
          const v = localStorage.getItem(k) || '';
          items.push({ key: `localStorage:${k}`, type: 'string', ttl: -1, sizeBytes: v.length * 2 });
        }
      }
      for (let i = 0; i < sessionStorage.length; i += 1) {
        const k = sessionStorage.key(i);
        if (k !== null) {
          const v = sessionStorage.getItem(k) || '';
          items.push({ key: `sessionStorage:${k}`, type: 'string', ttl: -1, sizeBytes: v.length * 2 });
        }
      }
      if ('caches' in window) {
        const names = await caches.keys();
        for (const name of names) {
          const cache = await caches.open(name);
          const reqs = await cache.keys();
          for (const req of reqs) {
            items.push({
              key: `cacheApi:${name}:${req.url}`,
              type: 'json',
              ttl: -1,
              sizeBytes: null
            });
          }
        }
      }
      return items;
    });

    const regex = globToRegex(pattern || '*');
    const filtered = (result || []).filter((item) => regex.test(item.key));
    return { cursor: '0', keys: filtered, totalEstimate: filtered.length };
  }

  async getKeyDetail(key) {
    const { result } = await this.runInTab(async (fullKey) => {
      if (fullKey.startsWith('localStorage:')) {
        const k = fullKey.slice('localStorage:'.length);
        const val = localStorage.getItem(k);
        return val === null ? null : { key: fullKey, type: 'string', ttl: -1, value: val };
      }
      if (fullKey.startsWith('sessionStorage:')) {
        const k = fullKey.slice('sessionStorage:'.length);
        const val = sessionStorage.getItem(k);
        return val === null ? null : { key: fullKey, type: 'string', ttl: -1, value: val };
      }
      if (fullKey.startsWith('cacheApi:')) {
        const rest = fullKey.slice('cacheApi:'.length);
        const sep = rest.indexOf(':');
        const cacheName = rest.slice(0, sep);
        const reqUrl = rest.slice(sep + 1);
        const cache = await caches.open(cacheName);
        const resp = await cache.match(reqUrl);
        if (!resp) return null;
        return {
          key: fullKey,
          type: 'json',
          ttl: -1,
          value: JSON.stringify(
            {
              url: reqUrl,
              status: resp.status,
              contentType: resp.headers.get('content-type'),
              cacheControl: resp.headers.get('cache-control')
            },
            null,
            2
          )
        };
      }
      return null;
    }, [key]);
    return result ?? null;
  }

  async setKey({ key, value }) {
    if (this.profile.readOnly) throw new Error('Blocked: connection is in Read-Only Safe Mode');
    const strVal = typeof value === 'string' ? value : JSON.stringify(value);
    await this.runInTab(
      (fullKey, val) => {
        if (fullKey.startsWith('localStorage:')) {
          localStorage.setItem(fullKey.slice('localStorage:'.length), val);
        } else if (fullKey.startsWith('sessionStorage:')) {
          sessionStorage.setItem(fullKey.slice('sessionStorage:'.length), val);
        } else {
          localStorage.setItem(fullKey, val);
        }
      },
      [key, strVal]
    );
    return true;
  }

  async deleteKey(key) {
    if (this.profile.readOnly) throw new Error('Blocked: connection is in Read-Only Safe Mode');
    await this.runInTab(async (fullKey) => {
      if (fullKey.startsWith('localStorage:')) {
        localStorage.removeItem(fullKey.slice('localStorage:'.length));
      } else if (fullKey.startsWith('sessionStorage:')) {
        sessionStorage.removeItem(fullKey.slice('sessionStorage:'.length));
      } else if (fullKey.startsWith('cacheApi:')) {
        const rest = fullKey.slice('cacheApi:'.length);
        const sep = rest.indexOf(':');
        const cache = await caches.open(rest.slice(0, sep));
        await cache.delete(rest.slice(sep + 1));
      }
    }, [key]);
    return 1;
  }

  async updateTtl() {
    throw new Error('Browser Web Storage does not support Redis-style key TTL.');
  }

  async executeCommand() {
    throw new Error('CLI console is not available for Browser Web Storage.');
  }

  async getSlowlog() {
    return [];
  }

  async getMonitorEvents() {
    return [];
  }
}
