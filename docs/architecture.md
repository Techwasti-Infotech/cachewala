# CacheWala Architecture

## Monorepo Layout

CacheWala is organized as an npm workspace monorepo with three focused packages:

```text
cachewala/
├── packages/
│   ├── core/        # @cachewala/core: Provider catalog, formatters, key tree builder, safety guards
│   ├── bridge/      # @cachewala/bridge: Zero-dep local HTTP -> RESP2/TLS & Memcached bridge
│   └── extension/   # @cachewala/extension: Chrome Manifest V3 popup, side panel, explorer, monitor
└── docs/            # Architecture, provider guides, and bridge reference
```

## Why a Hybrid Extension + Local Bridge Model?

Chrome Manifest V3 extensions run in a browser sandbox and only expose `fetch` (HTTP/HTTPS) and `WebSocket` APIs—raw TCP sockets (`net.Socket` / `tls.TLSSocket`) are not available to browser extensions.

CacheWala handles this cleanly without sacrificing ergonomics:

1. **Direct Browser Adapters (Zero Bridge)**
   - **Upstash Redis / Vercel KV** (`UpstashRestAdapter`): Speaks directly over HTTPS `POST` to Upstash's REST API.
   - **Cloudflare Workers KV** (`CloudflareKvAdapter`): Speaks directly to Cloudflare's REST API v4.
   - **Active Tab Web Storage** (`BrowserTabAdapter`): Uses Chrome's privacy-friendly `activeTab` + `scripting` APIs only when triggered by the developer.
   - **Sandbox Demo** (`DemoAdapter`): Runs an in-memory dataset for instant evaluation and UI testing.

2. **Local Bridge Adapter (`BridgeAdapter` + `@cachewala/bridge`)**
   - Speaks HTTP JSON over `127.0.0.1:4777` authenticated by a per-session bearer token.
   - `@cachewala/bridge` translates requests to native **RESP2/TLS** (Redis, AWS ElastiCache, Valkey, DragonflyDB, GCP Memorystore, Azure Redis) and **Memcached ASCII protocol**.
   - Zero third-party runtime dependencies in `@cachewala/bridge` means minimal supply-chain risk and instant startup.

## Security & Production Guardrails

- **Local Secret Storage**: Credentials are stored locally via `chrome.storage.local` and never sent to external CacheWala servers. Exported connection JSON strips all passwords and tokens by default (`stripSecretsForExport`).
- **Read-Only Safe Mode**: Enabling Read-Only on any connection rejects `SET`, `DEL`, `EXPIRE`, `FLUSHDB`, `FLUSHALL`, and write CLI commands both in the extension adapter and inside `@cachewala/bridge`.
- **Destructive Command Confirmation**: Running `FLUSHALL`, `FLUSHDB`, `SHUTDOWN`, `CONFIG SET`, `MIGRATE`, or `ACL` in the Console prompts for explicit confirmation.
- **Cursor-Based `SCAN`**: Key exploration always uses `SCAN <cursor> MATCH <pattern> COUNT <n>` rather than blocking `KEYS *`.
