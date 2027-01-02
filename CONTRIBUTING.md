# Contributing to Violetteer

Violetteer is a reference prototype. The [product documentation](docs/product/README.md) describes the intended African Violet Society of America (AVSA) platform and collector experience. The prototype implements only part of that direction.

Start with [AGENTS.md](AGENTS.md) for the requirements map, code entry points, data safeguards and verification checklist. See [Azure staging and production](docs/deployment.md) for offline Bicep checks, private preview access and recovery. Local development needs no Azure account.

## Local setup

Run `nvm use` from the repository root to select Node.js 26.x. Use npm 11.10.0 or newer for the seven-day release age filter in `.npmrc`. The API uses PostgreSQL. The frontend build and automated tests work without a database or credentials.

1. Review dependencies with the [dependency review skill](.agents/skills/secure-installer/SKILL.md) before running `npm run install:safe` from the repository root. Plain `npm i` keeps lifecycle scripts disabled. Review locked versions against the same seven-day minimum when updating dependencies. The setup command runs `npm install`, rebuilds only the allowlisted packages and generates the Prisma client. For a locked install, use `npm ci`. Review any lockfile changes.
2. For the API, copy `.env.example` to `.env` if absent. Create a dedicated local PostgreSQL database and point `DATABASE_URL` at it. Check for a shell override, which takes precedence over `.env`. Keep credentials local.
3. Run `npm run dev` and open the **Local** URL it prints. Startup checks the database connection, applies pending Prisma migrations, generates the client and starts Vite and the API. Ctrl+C stops both servers. Restart after pulling new migrations. Startup never resets or seeds the database.

Use a direct PostgreSQL connection to `localhost`, `127.0.0.1` or `[::1]` with an explicit database name. The only supported query options are `schema` and `host` for an absolute Unix socket directory such as `?host=/tmp`. Startup stops before serving requests if it cannot verify a direct local connection or apply migrations. Check that PostgreSQL is running and that your URL points to the intended database. Tunnels, connection poolers and container port forwarding can fail the direct connection check. Never point development at a proxy to a live database.

Run the same command in each configured worktree. The primary checkout prefers UI port 5173 and API port 3001. Linked worktrees start with a random UI port from 12000 through 29999 and an OS-assigned API port. The launcher remembers the UI port in each worktree's ignored `.dev-port.local` so the browser URL survives restarts. If that port is busy, it remembers a new free port. The internal API port can change. Each Vite server proxies `/api` to its own API. The launcher sets the frontend and auth URLs for that process and gives each worktree its own sign-in cookies. No port edits are needed in `.env`.

For a one-off URL, use `npm run dev -- --port 5190 --strictPort`. This keeps the remembered port unchanged and refuses to switch ports if 5190 is busy. Vite handles UI edits. Nodemon watches server and shared source files, so regenerating Prisma during tests or builds leaves the running server alone. Restart after schema changes to load the new client.

Worktrees using the same `DATABASE_URL` share records. Use a separate local database per worktree when testing schema changes. Worktree setup alone leaves the database untouched. Starting any worktree with `npm run dev` applies its migrations to the shared database.

For separate terminals, first verify the target and run `npm run db:deploy` and `./node_modules/.bin/prisma generate` manually. The explicit deploy command has no local-only guard. Then `npm run server` and `npm run dev:ui -- --strictPort` retain the original API and UI defaults (3001 and 5173).

Leave `RESEND_API_KEY` unset for local development. Verification and password reset links appear in the server console and should stay private. Local development saves profile pictures under `~/.violetteer/avatars/` and plant photos under `~/.violetteer/photos/` on this machine. Worktrees pointing at the same PostgreSQL host, port, database and schema share those pictures. Local plant photos use the same sign-in, publication and catalog access checks as hosted photos. The hosted preview stores media in a private Azure Blob container.

The npm overrides select patched versions of `effect` and `mysql2` where Prisma 7.10.1 pins earlier releases. Recheck both overrides on the next Prisma update.

## Checks

| Command                               | Coverage                                                                                                                                 |
| ------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------- |
| `npm test`                            | Prisma client generation, Node tests under `test/**/*.test.ts` and the authorization helper smoke checks                                 |
| `CATALOG_ROUTE_TESTS=1 npm test`      | Also runs HTTP checks with a temporary PostgreSQL cluster. Requires `initdb` and `pg_ctl` on PATH and permission to create local sockets |
| `node scripts/test-auth-helpers.ts`   | Authorization helpers alone, with no dependency setup                                                                                    |
| `npm run typecheck`                   | Generate the Prisma client and check the whole repository with strict TypeScript                                                         |
| `npm run build`                       | Run the type check and build the frontend with Vite                                                                                      |
| `npm run lint`                        | Repository-wide ESLint checks with zero warnings allowed                                                                                 |
| `npm run format:check`                | Check formatting with Prettier                                                                                                           |
| `npm run format`                      | Apply Prettier formatting                                                                                                                |
| `./node_modules/.bin/prisma validate` | Prisma schema validation with `DATABASE_URL` set                                                                                         |

Keep database inspection scripts separate from automated tests. In particular, `test-prisma.ts` reads and prints every plant.

## TypeScript

Node runs the server, tests and maintenance scripts directly from `.ts` files. Use explicit extensions for relative imports, `import type` for types and TypeScript syntax that Node can strip. Vite handles the React `.tsx` files. The shared JSON response types live in `shared/api.ts`.

Some historical scripts target tables and columns removed by later migrations. Their types in `prisma/legacy.ts` describe those earlier schemas. A successful type check does not make those scripts safe to run against the current database. Keep the stale-schema guards in place.

## Prototype catalog access

Apply the migrations and regenerate the client before starting the API. A signed-in account defaults to free catalog access. Full catalog access requires a server-managed `CatalogGrant` for the account with `startsAt <= now < expiresAt` and no `revokedAt`. Grants are independent of membership and administrator privileges.

### First Class provisional access

Set `FIRST_CLASS_POWER_FILE` on the API server to the absolute path of a private, read-only `power.dat` outside the checkout and web root. Restart the API. Leave the variable unset to hide the form and disable new claims. Existing grants remain valid. Use only synthetic files for tests.

Supply the file to the API at runtime only. Keep it out of Git, Docker build contexts, frontend assets, storage buckets and build variables. The API rejects paths inside the app, including links resolving back into it. The preview uses synthetic data and has no real password file configured by the deployment template.

Vite checks `public/` before serving or building. The local and container builds scan `dist/` for the filename, fixed-width lists and inline data URLs. Container verification scans the packaged app directories. These checks catch accidental copies. Review staged files before pushing to this public repository, especially after working with legacy data.

Signed-in growers can open **Settings → First Class access**. The form sends only `password` in a JSON body to `POST /api/v1/me/first-class`. Keep request bodies out of logs. The API checks the file's expiration month against the current UTC month plus or minus 24 months, inclusive. Matching ignores letter case and surrounding whitespace. Each account can claim once. A claim runs until the same UTC time one calendar year later (February 28 for a leap-day claim). Neither the password nor its expiration month is stored in the grant.

The endpoint returns the exclusive `expiresAt` on success (201). Invalid claims return 400, missing or unverified sessions return 401 or 403, prior claims return 422, and the account limit of ten attempts in 15 minutes returns 429. An unavailable or malformed source returns 503. See [ACC-009](docs/product/requirements/access-and-entitlements.md#acc-009--provisional-first-class-access) for the distinction from verified purchase migration.

### Image delivery

The API filters both original and thumbnail URLs. Existing public-read objects and cached copies remain accessible to anyone with a URL. Before relying on restricted delivery, protect both image sizes at the origin and CDN, replace public links with authorized delivery, and invalidate the old links and caches.

## Working with Codex

To request the [dependency review skill](.agents/skills/secure-installer/SKILL.md) directly, try this prompt.

> Use `$secure-installer` to review the locked dependencies before setup.

### Codex worktrees

Set up a local development `.env` and PostgreSQL database in the primary checkout once (see [local setup](#local-setup), step 2). Keep live credentials out of that file. Use the **Violetteer** local environment in Codex for new worktrees from a branch containing this setup.

Choose `main` as the starting branch. Once Codex creates the worktree, setup runs `git pull --ff-only origin main` inside it. This leaves the primary checkout alone. The pull also runs if you choose another starting branch. If the histories have diverged or the fetch fails, setup stops before installing dependencies.

After the pull succeeds, Codex runs `node scripts/setup-worktree.ts`. It installs locked dependencies with lifecycle scripts disabled, rebuilds only the Prisma packages used by CI, generates the client and copies the primary checkout's `.env` into the worktree with owner-only permissions. Review dependency changes with the installation skill before using them in automatic setup. Choose **Run** or type `npm run dev`.

If the primary checkout has no `.env`, setup warns and skips the copy. After creating it, rerun `node scripts/setup-worktree.ts` in the linked worktree. Reruns preserve existing `.env` files and skip installation when `node_modules` exists. Copies are independent, so later edits do not sync.

For a shared local demo database, keep synthetic catalog images in `demo-photos.local/` at the primary checkout root. Setup links this optional directory into each worktree without replacing existing files. Vite serves these files at `/demo-photos.local/` during development without requiring sign-in. Use only non-sensitive test images here. Git ignores the directory and the production build excludes it.

### Photo storage

Edit [shared/limits.ts](shared/limits.ts) to tune request rates, upload quotas, text limits and client pacing. [Rate middleware](server/middleware/rateLimits.ts) applies the request counters. [Photo enforcement](server/lib/photoLimits.ts) checks stored bytes and rolling submission counts. Use the normal migration process before starting the updated server. Existing verified accounts use their creation date as an estimate of verification time. Older photos with unknown sizes reserve 5 MiB each. In an authorized environment with the matching database and media store, run `node server/measure-photo-storage.ts` for a read-only inventory. After confirming both targets and obtaining explicit write approval, add `--apply` to save measured sizes. Missing or unmanaged files retain the estimate. The hosted store requires production mode and the app's managed identity.

The short upload and registration counters are per server process. The hosted configuration trusts one proxy hop. Verify the ingress appends the client IP before opening registration. Daily usage and storage checks share PostgreSQL across processes.

The Azure template sends hourly usage alerts to the existing budget contacts. Initial thresholds are 20 GB stored, 1 GB inbound, 5 GB outbound and 900 CPU seconds for the whole web app. Investigate growth before adjusting thresholds in [main.bicep](deploy/azure/main.bicep). The existing `DISABLE_UPLOADS=true` switch pauses uploads while preserving reads and deletion.
