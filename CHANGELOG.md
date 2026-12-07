# Changelog

All notable changes to **CacheWala** are documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [0.1.0] - 2026-12-07

### Added
- **Apache License 2.0** open-source monorepo (`@cachewala/core`, `@cachewala/bridge`, `@cachewala/extension`).
- **11 Cache Providers**: Redis, AWS ElastiCache (Redis/Valkey/Memcached), Valkey, DragonflyDB, Upstash Redis / Vercel KV, Memcached, Cloudflare Workers KV, GCP Memorystore, Azure Cache for Redis, Active Tab Web Storage (`localStorage`, `sessionStorage`, `Cache API`), and an interactive Demo Sandbox.
- **Zero-Dependency Local Bridge (`@cachewala/bridge`)**: Pure Node.js HTTP-to-RESP2/TLS & Memcached ASCII bridge with bearer token auth, strict CORS, read-only enforcement, and `INFO commandstats` telemetry.
- **Chrome Extension (Manifest V3)**:
  - Quick Popup, Chrome Side Panel, and Full-Tab Explorer.
  - Namespace tree & flat key explorer with cursor `SCAN`, `db0`–`db15` switcher, pattern/type filtering, bulk delete, bulk TTL update, and JSON key export.
  - Smart Value Inspector with JSON pretty-printing, structured Hash/List/Set/ZSet views, **Watch 2s** live polling, **Clone Key**, TTL presets, and `Copy CLI`.
  - Monitor dashboard with KPI cards, **Keyspace Insights** (prefix memory/counts, TTL hygiene, largest keys), `INFO commandstats`, recent operations stream, and Slowlog viewer.
  - Interactive Command Console with history, quick command chips, and destructive-command confirmation.
  - Read-Only Safe Mode lock, connection presets, inline **Test Connection**, and SSH/AWS SSM/GCP IAP tunnel helper.
- **CI/CD & Community Templates**: GitHub Actions CI (`Node 20 & 22`), tagged release zip workflow, Dependabot, `CODEOWNERS`, PR template, and bug/feature issue forms.
