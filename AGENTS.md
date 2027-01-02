# Violetteer

This repository is a reference prototype for African Violet Society of America (AVSA) catalog and collection workflows. Use it to evaluate behavior. The React UI, Express routes and Prisma schema are provisional. Keep production design decisions separate from prototype maintenance.

## Product decisions

Before changing behavior, data models, permissions or user-facing UI, read [the product index](docs/product/README.md), then the requirements for every affected area.

| Area | Read |
| --- | --- |
| Collections, wishlists, private plants, notes and sharing | [Collections and wishlists](docs/product/requirements/collections-and-wishlists.md) |
| Cultivar identity, search, names, photos and publication | [Catalog and registry](docs/product/requirements/catalog-and-registry.md) |
| Sign-in, roles, membership, subscriptions, printing and exports | [Identity](docs/product/identity-and-access.md) and [access matrix](docs/product/requirements/access-and-entitlements.md) |
| Imports, legacy IDs, assets and customer migration | [Migration and legacy](docs/product/requirements/migration-and-legacy.md) |
| Product scope, API contracts, ownership and UX | [Vision](docs/product/product-vision.md) and [platform boundaries](docs/product/platform-boundaries.md) |

- Follow explicit instructions in the current task, then newer **Decided** requirements, older [product decisions](docs/product/decisions.md), historical plans in `docs/superpowers/`, and finally prototype behavior. Report conflicts with the relevant requirement IDs. Ask only when the precedence leaves a material choice unresolved.
- Treat **Proposed** and **Open** as unsettled and **Later** as outside the initial release. Use source conversations and `FUTURE_FEATURES.md` as background. Historical plans may contain obsolete commands and personal paths.
- When an approved behavior changes, update the affected requirements and preserve meaningful rationale in `docs/product/decisions.md`. Keep implementation plans and transient notes separate.

## Working in the prototype

- **Language** — Always use TypeScript over JavaScript when viable, including for scripts, deployment tools, tests and workers. Include new files in type checking and linting.
- **Frontend** — Start at `src/main.tsx` and `src/App.tsx`. Follow the affected component into `src/hooks/` for API calls. Use `src/theme.ts` for shared tokens and `src/design-system/` for controls and icons. Check both color modes, keyboard focus and narrow screens.
- **Confirmations** — Use the shared React [ConfirmDialog](src/design-system/ConfirmDialog.tsx) from [the design system](src/design-system/index.ts) for yes/no confirmations. Never use `confirm()` or `window.confirm()`. Name the affected item and action, set `destructive` for removals and keep initial focus on Cancel. Perform the mutation only in `onConfirm`. Return `true` on success or `false` on failure so the dialog stays open with an inline error and a retry. Test cancellation, failure and success.
- **Initial focus** — When adding or reviewing a page, dialog or inline editor with one clear starting field, add `autoFocus` to that field if missing. Verify that it is visible and enabled on open and that typing or tabbing never pulls focus back. Leave focus alone on pages with several possible starting points.
- **API** — Trace requests through `server/index.ts`, `server/middleware/auth.ts` and `server/lib/auth-helpers.ts`. Centralize authorization in server helpers. Enforce ownership, field visibility, publication and entitlements before sending data. Keep identity, roles, AVSA membership and paid access independent. Existing public catalog routes diverge from the access matrix.
- **Data** — In `prisma/schema.prisma`, `ListPlant.userPlantId` points to a personal `UserPlant`, whose optional `catalogPlantId` links to a catalog `Plant`. Keep unidentified plants (NOIDs) private and out of global search. Preserve personal history when ownership or paid access ends.
- **Authority** — Keep official AVSA records, hybridizer material, community contributions and private data distinct in storage, API responses and the UI. Preserve published names pending approved corrections. Legacy `RecNum` is provenance only.

## Local work and safeguards

- Run npm commands from the repository root. See [setup](CONTRIBUTING.md#local-setup) for prerequisites, local services and ports. Worktrees may lack `node_modules` and `.env`. Use existing dependencies when available.
- Before installing, updating, rebuilding or enabling dependencies or plugins, use [$secure-installer](.agents/skills/secure-installer/SKILL.md). Read the file directly if the skill is unavailable. Preserve `.npmrc` and the `install:safe` rebuild allowlist. Avoid implicit downloads.
- Keep secrets, verification and reset links, private records and local environment files out of commits and reports. Use synthetic fixtures and an isolated PostgreSQL database. Preserve original CSVs, legacy import sources and applied migrations.
- Check the target and scope before writes. Require explicit authorization for destructive operations or live email, database and storage changes. `prisma/seed.ts` deletes existing records. Never bypass the stale-schema guards in `generate-all`, `generate-test-users` or `import-real-data`.

## Verification

Choose checks that exercise the change. Add a focused regression test for changed behavior where practical.

| Change | Checks |
| --- | --- |
| Docs or instructions | Verify paths, links and commands against the checkout. Run `git diff --check` and inspect new files. |
| TypeScript or TSX | Run `npm run typecheck`, `npm test`, `npm run lint` and `npm run format:check`. Avoid unrelated cleanup. |
| Frontend | Also run `npm run build` and exercise the affected flow in the browser, including empty and error states. |
| Auth or API | Check allowed and denied cases, including another account's data and restricted fields. `node scripts/test-auth-helpers.ts` runs without dependencies and covers helper logic only. |
| Prisma | Run `./node_modules/.bin/prisma validate` and regenerate the client after schema edits. Review migration SQL and test changes on disposable data. |

Use `npm test` for scoped discovery. Bare `node --test` can run `test-prisma.ts`, which queries and prints catalog records. Report what changed, checks run, failures or skipped checks, and any outstanding product decisions.
