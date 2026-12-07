# Contributing to CacheWala

Thank you for considering contributing to **CacheWala**! CacheWala is an open-source project licensed under the [Apache License 2.0](LICENSE).

## Getting Started

1. Fork and clone the repository.
2. Ensure Node.js `>= 20` is installed.
3. Install dependencies:
   ```bash
   npm install
   ```
4. Build all packages and run tests:
   ```bash
   npm run build
   npm test
   ```
5. Load the built Chrome extension from `packages/extension/dist` at `chrome://extensions` with **Developer mode** enabled.

## Commit Guidelines

We follow [Conventional Commits](https://www.conventionalcommits.org/) with short, focused commits:

- `feat(extension): add namespace tree grouping in key explorer`
- `fix(bridge): handle RESP bulk string null responses`
- `docs: add AWS ElastiCache SSH tunnel guide`
- `test(core): add TTL formatting edge cases`

Keep commits small and single-purpose so reviews are fast and git history stays clean.

## Adding a New Cache Provider

1. Add provider metadata and capabilities in `packages/core/src/providers.ts`.
2. Implement the `CacheProviderAdapter` interface:
   - For HTTP/REST-capable providers, add an adapter in `packages/extension/src/adapters/`.
   - For TCP/TLS/IAM providers, add protocol support in `packages/bridge/src/protocols/`.
3. Add unit tests for parsing, command mapping, and error handling.
4. Update `docs/providers.md` with connection instructions.

## License

By contributing, you agree that your contributions will be licensed under the Apache License, Version 2.0.
