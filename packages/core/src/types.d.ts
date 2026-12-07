export type CacheProviderId =
  | 'redis'
  | 'elasticache'
  | 'valkey'
  | 'dragonfly'
  | 'upstash'
  | 'memcached'
  | 'cloudflare-kv'
  | 'memorystore'
  | 'azure-redis'
  | 'browser-cache'
  | 'demo';

export type TransportType =
  | 'bridge-resp'
  | 'bridge-memcached'
  | 'rest-upstash'
  | 'rest-cloudflare'
  | 'browser-tab'
  | 'demo';

export type CacheValueType =
  | 'string'
  | 'hash'
  | 'list'
  | 'set'
  | 'zset'
  | 'json'
  | 'stream'
  | 'other';

export interface ProviderCapabilities {
  scan: boolean;
  ttl: boolean;
  edit: boolean;
  cli: boolean;
  stats: boolean;
  monitor: boolean;
  flush: boolean;
  databases: boolean;
}

export interface ProviderSpec {
  id: CacheProviderId;
  name: string;
  shortName: string;
  category: 'In-Memory / Self-Hosted' | 'Cloud Managed' | 'Edge / Serverless' | 'Browser & Sandbox';
  transport: TransportType;
  defaultPort?: number;
  defaultTls?: boolean;
  requiresBridge: boolean;
  badgeColor: string;
  description: string;
  capabilities: ProviderCapabilities;
  tunnelHintTemplate?: string;
}

export interface ConnectionProfile {
  id: string;
  name: string;
  provider: CacheProviderId;
  environment?: 'local' | 'dev' | 'staging' | 'production';
  readOnly?: boolean;
  // Bridge TCP / RESP / Memcached
  host?: string;
  port?: number;
  username?: string;
  password?: string;
  db?: number;
  tls?: boolean;
  bridgeUrl?: string;
  bridgeToken?: string;
  // Upstash / Vercel KV
  restUrl?: string;
  restToken?: string;
  // Cloudflare KV
  accountId?: string;
  namespaceId?: string;
  apiToken?: string;
  createdAt: string;
}

export interface CacheKeyEntry {
  key: string;
  type: CacheValueType;
  ttl: number; // -1 no expiry, -2 unknown/missing
  sizeBytes?: number | null;
}

export interface CacheKeyDetail extends CacheKeyEntry {
  value: unknown;
  encoding?: string;
  metadata?: Record<string, unknown>;
}

export interface ScanPageResult {
  cursor: string;
  keys: CacheKeyEntry[];
  totalEstimate?: number;
}

export interface CacheStats {
  connected: boolean;
  providerName: string;
  version?: string;
  uptimeSeconds?: number;
  connectedClients?: number;
  usedMemoryBytes?: number;
  maxMemoryBytes?: number;
  hitRatePercent?: number;
  hits?: number;
  misses?: number;
  opsPerSec?: number;
  totalKeys?: number;
  evictedKeys?: number;
  expiredKeys?: number;
  rawInfo?: Record<string, string>;
}

export interface MonitorEvent {
  id: string;
  timestamp: number;
  command: string;
  key?: string;
  durationMs?: number;
  source?: string;
  status: 'ok' | 'error';
}

export interface SlowlogEntry {
  id: number;
  timestamp: number;
  durationUs: number;
  command: string;
}

export interface CommandResult {
  ok: boolean;
  output: unknown;
  durationMs: number;
  error?: string;
}

export declare const PROVIDER_CATALOG: ReadonlyArray<ProviderSpec>;
export declare function getProviderSpec(id: string): ProviderSpec | null;
export declare function listProvidersByBridgeRequirement(requiresBridge: boolean): ProviderSpec[];
export declare function buildTunnelHint(profile: {
  provider: CacheProviderId;
  host?: string;
  port?: number;
}): string | null;

export declare function formatBytes(bytes: number | null | undefined): string;
export declare function formatTtl(ttlSeconds: number | null | undefined): string;
export declare function tryFormatJson(raw: string): {
  isJson: boolean;
  formatted: string;
  parsed?: unknown;
};
export declare function globToRegex(pattern: string): RegExp;
export declare function formatCliCommand(args: string[]): string;
export declare function buildKeyTree<T extends { key: string }>(
  entries: T[],
  delimiter?: string
): {
  name: string;
  prefix: string;
  count: number;
  children: any[];
  items: T[];
};

export declare function parseCommandLine(input: string): string[];
export declare function isDestructiveCommand(commandOrTokens: string | string[]): boolean;
export declare function isWriteCommand(commandOrTokens: string | string[]): boolean;

export interface PrefixSummary {
  prefix: string;
  count: number;
  bytes: number;
  noExpiryCount: number;
}

export interface KeyspaceAnalysis {
  sampleCount: number;
  totalBytes: number;
  noExpiryCount: number;
  expiringSoonCount: number;
  byType: Record<string, number>;
  topPrefixes: PrefixSummary[];
  largestKeys: CacheKeyEntry[];
}

export declare function analyzeKeyspace(
  entries: CacheKeyEntry[],
  delimiter?: string
): KeyspaceAnalysis;
