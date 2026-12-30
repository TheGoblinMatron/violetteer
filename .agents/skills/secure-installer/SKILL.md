---
name: secure-installer
description: Review dependency and plugin safety before installing, updating, rebuilding, or enabling packages or running downloaded code in Violetteer. Includes npm ci, install:safe, npx downloads, and new transitive dependencies. Skip ordinary use of already installed tools.
---

# Secure installer

Complete the review before executing new code, including lifecycle scripts.

## Stage and identify

- Identify the exact versions or commits, source, integrity information and transitive dependencies in scope. For updates, compare the proposed lockfile with the previous one. For a fresh install, review the resolved tree.
- Inspect metadata and stage source without activating it. For npm, keep `ignore-scripts=true` and use a temporary directory with copies of `package.json`, `package-lock.json` and `.npmrc`. Use `npm ci --ignore-scripts` there for a locked install. Running `npm ci` in an existing checkout removes its installed dependencies.
- Avoid automatic downloads by runners such as `npx`. Use installed local binaries for routine tasks. Defer `npm run install:safe` until review is complete because it runs lifecycle scripts for selected packages.

## Review

1. Check each exact release against registry publication dates. Require at least seven days of release history. For a newer release, select the newest compatible version at least seven days old and review it. Surface any required change to a requested pin or the committed lockfile before substituting it.
2. Check the upstream repository and maintainers, usage signals, advisories, CVEs, and reports of malicious packages, typosquatting or abandonment. Record sources. Run `npm audit` for npm dependencies when available. `npm run audit:weekly` always exits successfully, so inspect the actual results.
3. Inspect lifecycle scripts, hooks and auto-loaded entry points. Trace suspicious network calls or downloads, obfuscation, dynamic execution, subprocesses, access to credentials or private files, persistence and unexpected dependencies. For large trees, search first and read hits in context. Distinguish expected behavior from actual risk.

## Decide and report

- Report the versions, release-age checks, research and any gaps. Include severity, impact and `file:line` or advisory evidence for every HIGH or CRITICAL finding.
- Stop before installation or activation for HIGH or CRITICAL findings, malicious or misleading packages, unmaintained dependencies, failed verification or no eligible release. Explain the issue and wait for an explicit decision on the affected package. Continue unrelated work.
- For a clean or low-risk result, state the verdict and proceed within the requested scope. Keep npm rebuilds limited to the existing allowlist in `package.json`. Verify the resulting versions against the review and inspect manifest and lockfile changes.
