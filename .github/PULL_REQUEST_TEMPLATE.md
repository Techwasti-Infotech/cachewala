## Summary

<!-- Describe what this pull request changes and why. Link any related issue (`Closes #123`). -->

## Type of Change

- [ ] Bug fix (non-breaking change that fixes an issue)
- [ ] New feature / cache provider support (non-breaking change that adds functionality)
- [ ] Breaking change (fix or feature that would cause existing functionality to change)
- [ ] Documentation update
- [ ] CI / build / tooling improvement

## Affected Packages

- [ ] `@cachewala/core`
- [ ] `@cachewala/bridge`
- [ ] `@cachewala/extension`
- [ ] `docs/` or repository config

## Screenshots (if UI changed)

<!-- Attach before/after screenshots or screen recordings for Chrome Extension UI changes. -->

## Verification Checklist

- [ ] `npm test` passes locally across all workspaces
- [ ] `npm run build` succeeds and produces a clean `packages/extension/dist` bundle
- [ ] Tested manually in Chrome (`chrome://extensions` → Load unpacked) if extension UI/behavior changed
- [ ] Added or updated unit tests for new logic or bug fixes
- [ ] Updated relevant documentation (`README.md`, `docs/`, `CONTRIBUTING.md`)
- [ ] Confirmed no secrets, API tokens, or credentials are included in the diff
- [ ] Contributions are licensed under the [Apache License 2.0](../LICENSE)
