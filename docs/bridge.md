# CacheWala Local Bridge (`@cachewala/bridge`)

`@cachewala/bridge` is a zero-dependency Node.js (>= 20) HTTP server that lets the CacheWala Chrome Extension communicate with TCP/TLS cache engines (`RESP2` and `Memcached`).

## Running the Bridge

From the repository root:

```bash
npm run bridge
```

Or directly via Node:

```bash
node packages/bridge/src/cli.js --port 4777
```

## CLI Options

| Flag | Default | Description |
| --- | --- | --- |
| `-p, --port <number>` | `4777` | Port to listen on |
| `-H, --host <addr>` | `127.0.0.1` | Bind address (keep `127.0.0.1` for local-only security) |
| `-t, --token <secret>` | Random 36-char hex | Static auth token (also reads `CACHEWALA_BRIDGE_TOKEN`) |
| `--no-auth` | `false` | Disable bearer token verification (local throwaway dev only) |
| `-h, --help` | — | Print usage information |

## HTTP API Endpoints

All `/api/*` endpoints expect `Authorization: Bearer <token>` (or `X-CacheWala-Token: <token>`) and a JSON body containing `connection`.

| Method | Path | Purpose |
| --- | --- | --- |
| `GET` | `/health` | Unauthenticated liveness check (`{ ok, service, version, protocols }`) |
| `GET` | `/api/monitor/events` | Recent commands observed by the bridge |
| `POST` | `/api/ping` | Ping cache server and measure round-trip latency |
| `POST` | `/api/stats` | Parse `INFO` / `stats` into normalized telemetry metrics |
| `POST` | `/api/keys/scan` | Non-blocking cursor `SCAN` (or Memcached `cachedump`) |
| `POST` | `/api/keys/get` | Fetch key type, TTL, memory usage, and structured value |
| `POST` | `/api/keys/set` | Create or update key (blocked if `connection.readOnly === true`) |
| `POST` | `/api/keys/delete` | Delete key (blocked if `connection.readOnly === true`) |
| `POST` | `/api/keys/ttl` | Update or clear TTL on RESP providers |
| `POST` | `/api/slowlog` | Fetch `SLOWLOG GET` entries |
| `POST` | `/api/command` | Execute raw CLI command with read-only & destructive guards |
