---
name: secure-installer
description: Use BEFORE installing or enabling ANY package, dependency, or plugin — npm/pnpm/yarn/pip/uv/cargo/gem/go/brew install, `/plugin install`, adding a dependency, or cloning code to run. Scans the package for HIGH and CRITICAL security issues before it is run, wired up, or allowed to execute install scripts.
---

# Secure Installer

Run this check whenever you install a package/dependency/plugin. Complete it BEFORE the package executes, its install scripts run, or it is enabled.

## Procedure

1. **Stage, don't activate.** Get the code without running it — clone/download to a staging dir; for npm use `--ignore-scripts`. Pin the exact version/commit being installed.
2. **Research the package(s).** For every package being installed (and any added transitive deps), check: the source repo/maintainer reputation, recent CVEs/advisories, known-malicious/typosquat reports, and download/usage signals. Note anything suspicious.
3. **Enforce minimum release age (7 days).** Check the publish date of the exact version. **Do not install any version released within the last 7 days** — pin to the newest version that is ≥7 days old instead (protects against freshly-published compromised releases). If only a <7-day version exists, STOP and ask the user.
4. **Scan the execution surface for HIGH/CRITICAL issues:**
   - **Install/lifecycle scripts** (`preinstall`, `postinstall`, `prepare`) and any hooks that auto-run.
   - **Network egress:** `curl`, `wget`, `fetch`, `Invoke-WebRequest`, raw sockets, hardcoded external hosts/IPs.
   - **Obfuscation / remote payloads:** `eval`, `base64 -d`/`atob`, `certutil`, `bitsadmin`, encoded blobs.
   - **Process exec:** `child_process`, `exec`, `spawn`, `os.system`, shell-outs.
   - **Secret/credential access:** `.ssh`, `.aws`, `.env`, keychains, tokens, password/key files.
   - **Persistence:** startup entries, cron, services, shell-rc edits.
   - **Supply chain:** unexpected/typosquatted/known-malicious dependencies.
5. **Classify by severity.** Report every HIGH and CRITICAL finding with `file:line`, plus research notes and the release-age check.
6. **Gate:**
   - Any HIGH or CRITICAL finding, failed research (malicious/typosquat/unmaintained), or a version <7 days old with no older alternative → **STOP.** Do not install/enable. Report to the user and wait for an explicit decision.
   - Clean (or only low/informational) → state the verdict, then proceed.

Keep it proportional: a few files → read them; a large repo → grep the patterns above, then read every hit and every auto-run entrypoint.
