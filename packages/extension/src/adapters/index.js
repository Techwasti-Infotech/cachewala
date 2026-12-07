import { getProviderSpec } from '../../../core/src/index.js';
import { BridgeAdapter } from './bridge.js';
import { UpstashRestAdapter } from './upstash.js';
import { CloudflareKvAdapter } from './cloudflare.js';
import { BrowserTabAdapter } from './browserTab.js';
import { DemoAdapter } from './demo.js';

/**
 * Instantiate the appropriate cache adapter for a saved connection profile.
 * @param {any} profile
 */
export function createCacheAdapter(profile) {
  const spec = getProviderSpec(profile?.provider);
  if (!spec) {
    throw new Error(`Unsupported cache provider: ${profile?.provider}`);
  }
  switch (spec.transport) {
    case 'demo':
      return new DemoAdapter(profile);
    case 'rest-upstash':
      return new UpstashRestAdapter(profile);
    case 'rest-cloudflare':
      return new CloudflareKvAdapter(profile);
    case 'browser-tab':
      return new BrowserTabAdapter(profile);
    case 'bridge-resp':
    case 'bridge-memcached':
      return new BridgeAdapter(profile);
    default:
      throw new Error(`No adapter implemented for transport ${spec.transport}`);
  }
}
