# Security Policy

## Reporting a Vulnerability

Please **do not** report security vulnerabilities through public GitHub issues.
Report vulnerabilities privately to the maintainers with reproduction details and affected versions.

## Security Design Principles in CacheWala

- **Local-First Secrets**: Connection tokens and passwords are stored locally in `chrome.storage.local` and are never transmitted to any third-party CacheWala server.
- **Bridge Auth & Origin Isolation**: The local `cachewala-bridge` requires a bearer token generated on startup and enforces strict CORS headers.
- **Read-Only / Safe Mode**: Connections can be locked in Read-Only mode in the UI to prevent accidental writes, deletes, or `FLUSHDB`/`FLUSHALL` operations against production caches (such as AWS ElastiCache).
- **Non-Blocking Scanning**: Key exploration uses cursor-based `SCAN` with explicit `COUNT` limits instead of blocking `KEYS *` commands.
