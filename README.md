# ⚡ CacheWala

[![License](https://img.shields.io/badge/License-Apache_2.0-blue.svg)](LICENSE)
[![CI](https://github.com/Techwasti-Infotech/cachewala/actions/workflows/ci.yml/badge.svg)](https://github.com/Techwasti-Infotech/cachewala/actions/workflows/ci.yml)
[![Docs](https://img.shields.io/badge/Docs-GitHub_Pages-38bdf8.svg)](https://techwasti-infotech.github.io/cachewala/)
[![Manifest V3](https://img.shields.io/badge/Chrome-Manifest_V3-4285F4.svg)](packages/extension/public/manifest.json)

**Open-source Chrome Extension (Manifest V3) & zero-dependency local bridge to explore, manage, and monitor all your cache providers from one clean UI.**

Licensed under the [Apache License 2.0](LICENSE).

---

## Screenshots

### Key Explorer & Smart Value Inspector
![CacheWala Key Explorer and Value Inspector](docs/screenshots/explorer.png)

### Live Telemetry, Keyspace Insights & Commandstats Monitor
![CacheWala Monitor and Keyspace Insights](docs/screenshots/monitor.png)

### Bridge Configuration, Cloud Tunnel Helper & Provider Catalog
![CacheWala Bridge and Providers Setup](docs/screenshots/providers.png)

### Chrome Toolbar Quick Popup
![CacheWala Chrome Quick Popup](docs/screenshots/popup.png)

---

## Why CacheWala?

Developers constantly juggle `redis-cli`, AWS console screens, SSH tunnels, Upstash dashboards, Memcached telnet sessions, and browser DevTools just to answer simple questions like *"what is cached right now?"*, *"why did this TTL expire?"*, or *"what is our hit rate?"*.

**CacheWala** puts a fast, developer-first cache workbench directly inside Chrome (as a **Quick Popup**, a **Chrome Side Panel** alongside your app, or a **Full-Tab Explorer**):

- **All Cache Providers in One Place**: Redis, AWS ElastiCache (Redis/Valkey/Memcached), Valkey, DragonflyDB, Upstash Redis / Vercel KV, Memcached, Cloudflare Workers KV, GCP Memorystore, Azure Cache for Redis, Active Tab Web Storage (`localStorage`/`sessionStorage`/`Cache API`), plus a built-in **Interactive Sandbox** for zero-setup exploration.
- **Namespace Tree Explorer & Multi-DB Switcher**: Automatically groups keys by `:` delimiter (`user:1001:profile`, `session:*`) with glob filtering, type filtering, `db0`–`db15` switcher, cursor-based `SCAN` pagination (never blocks production with `KEYS *`), bulk delete, bulk TTL update, and JSON key export.
- **Smart Value Inspector & Live Watch**: Auto-formats JSON strings, displays structured tables for Hashes, Lists, Sets, and Sorted Sets, supports **Watch 2s** live auto-polling, **Clone Key**, 1-click TTL presets (`1m`, `5m`, `1h`, `24h`, `Persist`), and copyable `redis-cli` commands.
- **Keyspace Insights & Telemetry Monitor**: Hit rate %, ops/sec, memory usage bar, prefix memory/count breakdown, TTL hygiene (keys missing TTL / expiring ≤5m), largest keys jump-list, `INFO commandstats` breakdown, recent operations stream, and Slowlog viewer.
- **Production Safety & Fast Onboarding**: Per-connection **Read-Only Safe Mode** lock (`🔒`), destructive CLI confirmation, 1-click connection presets with **Test Connection** ping, and keyboard shortcuts.
- **Zero-Bloat Local Bridge**: Browser extensions cannot open raw TCP sockets directly. `@cachewala/bridge` is a lightweight, **zero-dependency** Node.js HTTP-to-RESP2/TLS & Memcached bridge protected by a startup bearer token.

---

## Architecture

```
┌────────────────────────────────────────────────────────────────────┐
│                   Chrome Extension (Manifest V3)                   │
│   Popup  │  Side Panel  │  Full Explorer  │  Monitor  │  Console   │
└────┬──────────────────────┬───────────────────────┬────────────────┘
     │                      │                       │
     │ Direct HTTPS (fetch) │ Active Tab Scripting  │ HTTP + Bearer Token
     ▼                      ▼                       ▼
Upstash / Vercel KV    Web Storage &         ┌──────────────────────────┐
Cloudflare Workers KV  Cache Storage API     │  @cachewala/bridge       │
                                             │  (127.0.0.1:4777)        │
                                             └─────────┬────────────────┘
                                                       │ Native TCP / TLS
                                                       ▼
                                          Redis · AWS ElastiCache · Valkey
                                          DragonflyDB · Memcached · Azure
                                          GCP Memorystore (via SSH/SSM)
```

---

## Supported Providers

| Provider | Transport | Bridge Needed? | Capabilities |
| --- | --- | --- | --- |
| **Redis (Local / Docker / Cloud)** | RESP2 / TLS | Yes | Scan, CRUD, TTL, CLI, Stats, Slowlog |
| **AWS ElastiCache** | RESP2 / TLS (SSH / SSM tunnel) | Yes | Scan, CRUD, TTL, CLI, Stats, Slowlog |
| **Valkey** | RESP2 / TLS | Yes | Scan, CRUD, TTL, CLI, Stats, Slowlog |
| **DragonflyDB** | RESP2 / TLS | Yes | Scan, CRUD, TTL, CLI, Stats, Slowlog |
| **Memcached** | ASCII TCP (`stats cachedump`) | Yes | Scan, CRUD, CLI, Stats |
| **GCP Memorystore** | RESP2 / TLS (IAP tunnel) | Yes | Scan, CRUD, TTL, CLI, Stats, Slowlog |
| **Azure Cache for Redis** | RESP2 / TLS (port 6380) | Yes | Scan, CRUD, TTL, CLI, Stats, Slowlog |
| **Upstash Redis / Vercel KV** | HTTPS REST API | **No** | Scan, CRUD, TTL, CLI, Stats |
| **Cloudflare Workers KV** | Cloudflare REST API v4 | **No** | List, Read, Put, Delete |
| **Active Tab Web Storage** | `chrome.scripting` (`activeTab`) | **No** | `localStorage`, `sessionStorage`, `Cache API` |
| **CacheWala Sandbox (Demo)** | In-Memory Simulator | **No** | Full Explorer, Monitor & CLI Demo |

---

## Quick Start (2 Minutes)

### 1. Build the Extension

Requires **Node.js 20+**:

```bash
git clone https://github.com/Techwasti-Infotech/cachewala.git
cd cachewala
npm install
npm run build
```

### 2. Load in Google Chrome

1. Open `chrome://extensions` in Chrome.
2. Enable **Developer mode** (top right).
3. Click **Load unpacked** and select `packages/extension/dist`.
4. Pin **CacheWala** and click the extension icon!
   - You can explore the built-in **Sandbox Cache (Demo)** or **Active Tab Web Storage** immediately without running anything else.

### 3. Connect to Redis, ElastiCache, Valkey, Dragonfly, or Memcached

Start the zero-dependency local bridge:

```bash
npm run bridge
# or: node packages/bridge/src/cli.js
```

Copy the printed **Auth Token** into **Bridge & Providers** inside CacheWala, then add your Redis / ElastiCache / Memcached connection.

---

## Keyboard Shortcuts

| Shortcut | Action |
| --- | --- |
| `/` | Focus key pattern search filter (in Explorer) |
| `Ctrl+S` / `Cmd+S` | Save changes to the active key in Value Editor |
| `Esc` | Close open modal |
| `↑` / `↓` | Navigate command history in Interactive Console |

---

## Development & Tests

```bash
# Run all unit & integration tests across core, bridge, and extension
npm test

# Build extension bundle into packages/extension/dist
npm run build
```

---

## Documentation & Community

- [GitHub Pages Documentation Site](https://techwasti-infotech.github.io/cachewala/)
- [Architecture & Security Model](docs/architecture.md)
- [Provider Setup Guides (Redis, AWS ElastiCache, Upstash, Cloudflare KV, Memcached)](docs/providers.md)
- [Local Bridge CLI & API Reference](docs/bridge.md)
- [Changelog](CHANGELOG.md)
- [Contributing Guide](CONTRIBUTING.md)
- [Pull Request Template](.github/PULL_REQUEST_TEMPLATE.md)
- [Code of Conduct](CODE_OF_CONDUCT.md)
- [Security Policy](SECURITY.md)

---

## License

Copyright 2026 CacheWala Contributors.  
Licensed under the **Apache License 2.0**. See [LICENSE](LICENSE) and [NOTICE](NOTICE).
