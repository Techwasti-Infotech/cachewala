# Contributing to CacheWala

Thank you for contributing to **CacheWala**! CacheWala is an open-source project licensed under the [Apache License 2.0](LICENSE).

## Monorepo Structure

| Package | Path | Responsibility |
| --- | --- | --- |
| `@cachewala/core` | `packages/core/` | Provider catalog, key tree builder, formatters, keyspace analytics, safety guards, `.d.ts` types |
| `@cachewala/bridge` | `packages/bridge/` | Zero-dependency Node.js HTTP bridge for RESP2/TLS and Memcached TCP protocols |
| `@cachewala/extension` | `packages/extension/` | Chrome Manifest V3 popup, side panel, explorer, monitor, console, and browser adapters |

## Local Development Setup

1. Fork and clone the repository.
2. Ensure **Node.js `>= 20`** is installed.
3. Install dependencies:
   ```bash
   npm install
   ```
4. Run all tests across workspaces:
   ```bash
   npm test
   ```
5. Build the Chrome Extension bundle into `packages/extension/dist`:
   ```bash
   npm run build
   ```
6. Load the unpacked extension in Chrome:
   - Open `chrome://extensions`
   - Enable **Developer mode**
   - Click **Load unpacked** and select `packages/extension/dist`
7. (Optional) Start the local bridge to test against local Redis, Docker Redis, Memcached, or an SSH/SSM-tunneled cluster:
   ```bash
   npm run bridge
   ```

## Commit & Pull Request Guidelines

We follow [Conventional Commits](https://www.conventionalcommits.org/) with short, atomic commits:

- `feat(extension): add namespace tree grouping in key explorer`
- `fix(bridge): handle RESP bulk string null responses`
- `docs: add AWS ElastiCache SSH tunnel guide`
- `test(core): add keyspace analytics edge cases`

When opening a Pull Request:
- Fill out the [Pull Request Template](.github/PULL_REQUEST_TEMPLATE.md).
- Ensure GitHub Actions CI (`npm test` & `npm run build` on Node 20 and 22) passes.
- Include screenshots in `docs/screenshots/` or in your PR description if you modified UI layouts.
- Never commit secrets, API tokens, or real cluster endpoints.

## Adding a New Cache Provider

1. Add the provider spec and capabilities in [packages/core/src/providers.js](packages/core/src/providers.js) and update [packages/core/src/types.d.ts](packages/core/src/types.d.ts).
2. Implement the adapter / protocol:
   - **Browser-native HTTP/REST providers**: Add an adapter in `packages/extension/src/adapters/` and register it in [packages/extension/src/adapters/index.js](packages/extension/src/adapters/index.js).
   - **TCP/TLS/IAM providers**: Add protocol support in `packages/bridge/src/protocols/` and wire it in [packages/bridge/src/server.js](packages/bridge/src/server.js).
3. Add unit tests in `packages/*/test/` (using mock sockets or mocked `fetch` so tests run offline in CI).
4. Document setup steps in [docs/providers.md](docs/providers.md).

## Community & Security

- Please follow our [Code of Conduct](CODE_OF_CONDUCT.md).
- Report security issues privately per [SECURITY.md](SECURITY.md).
- By submitting a contribution, you agree that your work is licensed under the Apache License 2.0.
