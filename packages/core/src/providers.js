/**
 * @typedef {'redis' | 'elasticache' | 'valkey' | 'dragonfly' | 'upstash' | 'memcached' | 'cloudflare-kv' | 'memorystore' | 'azure-redis' | 'browser-cache' | 'demo'} CacheProviderId
 * @typedef {'bridge-resp' | 'bridge-memcached' | 'rest-upstash' | 'rest-cloudflare' | 'browser-tab' | 'demo'} TransportType
 * @typedef {'string' | 'hash' | 'list' | 'set' | 'zset' | 'json' | 'stream' | 'other'} CacheValueType
 */

/** @type {ReadonlyArray<{
 *   id: CacheProviderId,
 *   name: string,
 *   shortName: string,
 *   category: 'In-Memory / Self-Hosted' | 'Cloud Managed' | 'Edge / Serverless' | 'Browser & Sandbox',
 *   transport: TransportType,
 *   defaultPort?: number,
 *   defaultTls?: boolean,
 *   requiresBridge: boolean,
 *   badgeColor: string,
 *   description: string,
 *   capabilities: {
 *     scan: boolean,
 *     ttl: boolean,
 *     edit: boolean,
 *     cli: boolean,
 *     stats: boolean,
 *     monitor: boolean,
 *     flush: boolean,
 *     databases: boolean
 *   },
 *   tunnelHintTemplate?: string
 * }>} */
export const PROVIDER_CATALOG = [
  {
    id: 'redis',
    name: 'Redis (OSS / Enterprise / Docker)',
    shortName: 'Redis',
    category: 'In-Memory / Self-Hosted',
    transport: 'bridge-resp',
    defaultPort: 6379,
    defaultTls: false,
    requiresBridge: true,
    badgeColor: '#dc382d',
    description: 'Connect to local, Docker, or remote Redis instances over RESP2/TLS via CacheWala Bridge.',
    capabilities: {
      scan: true,
      ttl: true,
      edit: true,
      cli: true,
      stats: true,
      monitor: true,
      flush: true,
      databases: true
    }
  },
  {
    id: 'elasticache',
    name: 'AWS ElastiCache (Redis / Valkey / Memcached)',
    shortName: 'ElastiCache',
    category: 'Cloud Managed',
    transport: 'bridge-resp',
    defaultPort: 6379,
    defaultTls: true,
    requiresBridge: true,
    badgeColor: '#ff9900',
    description: 'Explore and monitor AWS ElastiCache clusters via SSH bastion or AWS SSM port-forwarding.',
    capabilities: {
      scan: true,
      ttl: true,
      edit: true,
      cli: true,
      stats: true,
      monitor: true,
      flush: true,
      databases: true
    },
    tunnelHintTemplate: 'ssh -N -L 6379:<ENDPOINT>:<PORT> ec2-user@<BASTION_HOST>'
  },
  {
    id: 'valkey',
    name: 'Valkey',
    shortName: 'Valkey',
    category: 'In-Memory / Self-Hosted',
    transport: 'bridge-resp',
    defaultPort: 6379,
    defaultTls: false,
    requiresBridge: true,
    badgeColor: '#6366f1',
    description: 'Open-source Linux Foundation high-performance key/value store (Redis protocol compatible).',
    capabilities: {
      scan: true,
      ttl: true,
      edit: true,
      cli: true,
      stats: true,
      monitor: true,
      flush: true,
      databases: true
    }
  },
  {
    id: 'dragonfly',
    name: 'DragonflyDB',
    shortName: 'Dragonfly',
    category: 'In-Memory / Self-Hosted',
    transport: 'bridge-resp',
    defaultPort: 6379,
    defaultTls: false,
    requiresBridge: true,
    badgeColor: '#a855f7',
    description: 'Modern multi-threaded Redis & Memcached compatible in-memory datastore.',
    capabilities: {
      scan: true,
      ttl: true,
      edit: true,
      cli: true,
      stats: true,
      monitor: true,
      flush: true,
      databases: true
    }
  },
  {
    id: 'upstash',
    name: 'Upstash Redis / Vercel KV',
    shortName: 'Upstash',
    category: 'Edge / Serverless',
    transport: 'rest-upstash',
    requiresBridge: false,
    badgeColor: '#00e9a3',
    description: 'Direct HTTPS REST connection straight from Chrome — zero local bridge required.',
    capabilities: {
      scan: true,
      ttl: true,
      edit: true,
      cli: true,
      stats: true,
      monitor: false,
      flush: true,
      databases: false
    }
  },
  {
    id: 'memcached',
    name: 'Memcached',
    shortName: 'Memcached',
    category: 'In-Memory / Self-Hosted',
    transport: 'bridge-memcached',
    defaultPort: 11211,
    defaultTls: false,
    requiresBridge: true,
    badgeColor: '#10b981',
    description: 'Inspect slabs, stats, keys (cachedump/lru_crawler), and manage values on Memcached servers.',
    capabilities: {
      scan: true,
      ttl: true,
      edit: true,
      cli: true,
      stats: true,
      monitor: false,
      flush: true,
      databases: false
    }
  },
  {
    id: 'cloudflare-kv',
    name: 'Cloudflare Workers KV',
    shortName: 'CF KV',
    category: 'Edge / Serverless',
    transport: 'rest-cloudflare',
    requiresBridge: false,
    badgeColor: '#f38020',
    description: 'Direct Cloudflare API connection to browse namespaces, keys, metadata, and TTLs.',
    capabilities: {
      scan: true,
      ttl: true,
      edit: true,
      cli: false,
      stats: false,
      monitor: false,
      flush: false,
      databases: false
    }
  },
  {
    id: 'memorystore',
    name: 'Google Cloud Memorystore',
    shortName: 'Memorystore',
    category: 'Cloud Managed',
    transport: 'bridge-resp',
    defaultPort: 6379,
    defaultTls: true,
    requiresBridge: true,
    badgeColor: '#4285f4',
    description: 'Connect to GCP Memorystore for Redis/Valkey via Cloud IAP or bastion SSH tunnel.',
    capabilities: {
      scan: true,
      ttl: true,
      edit: true,
      cli: true,
      stats: true,
      monitor: true,
      flush: true,
      databases: true
    },
    tunnelHintTemplate: 'gcloud compute ssh <BASTION_VM> --tunnel-through-iap -- -N -L 6379:<ENDPOINT>:<PORT>'
  },
  {
    id: 'azure-redis',
    name: 'Azure Managed Redis / Cache for Redis',
    shortName: 'Azure Redis',
    category: 'Cloud Managed',
    transport: 'bridge-resp',
    defaultPort: 6380,
    defaultTls: true,
    requiresBridge: true,
    badgeColor: '#0078d4',
    description: 'TLS-first connection to Azure Cache for Redis or Azure Managed Redis via Bridge.',
    capabilities: {
      scan: true,
      ttl: true,
      edit: true,
      cli: true,
      stats: true,
      monitor: true,
      flush: true,
      databases: true
    }
  },
  {
    id: 'browser-cache',
    name: 'Active Tab Web Cache & Storage',
    shortName: 'Web Storage',
    category: 'Browser & Sandbox',
    transport: 'browser-tab',
    requiresBridge: false,
    badgeColor: '#0ea5e9',
    description: 'Inspect and manage localStorage, sessionStorage, and Cache Storage API in the active browser tab.',
    capabilities: {
      scan: true,
      ttl: false,
      edit: true,
      cli: false,
      stats: true,
      monitor: false,
      flush: true,
      databases: false
    }
  },
  {
    id: 'demo',
    name: 'CacheWala Interactive Sandbox',
    shortName: 'Demo Sandbox',
    category: 'Browser & Sandbox',
    transport: 'demo',
    requiresBridge: false,
    badgeColor: '#8b5cf6',
    description: 'Built-in realistic in-memory cache with sample sessions, feature flags, rate limits, and live telemetry.',
    capabilities: {
      scan: true,
      ttl: true,
      edit: true,
      cli: true,
      stats: true,
      monitor: true,
      flush: true,
      databases: true
    }
  }
];

/**
 * Look up provider metadata by id.
 * @param {string} id
 */
export function getProviderSpec(id) {
  return PROVIDER_CATALOG.find((p) => p.id === id) ?? null;
}

/**
 * Filter providers by whether they require the local bridge.
 * @param {boolean} requiresBridge
 */
export function listProvidersByBridgeRequirement(requiresBridge) {
  return PROVIDER_CATALOG.filter((p) => p.requiresBridge === requiresBridge);
}

/**
 * Build a copy-pasteable tunnel command for cloud VPC caches (ElastiCache, Memorystore).
 * @param {{ provider: CacheProviderId, host?: string, port?: number }} profile
 */
export function buildTunnelHint(profile) {
  const spec = getProviderSpec(profile.provider);
  if (!spec?.tunnelHintTemplate) return null;
  const host = profile.host?.trim() || 'your-cluster.cache.amazonaws.com';
  const port = profile.port || spec.defaultPort || 6379;
  return spec.tunnelHintTemplate
    .replace('<ENDPOINT>', host)
    .replace('<PORT>', String(port));
}
