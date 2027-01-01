# Private Violetteer preview

This setup is for invited testers using synthetic data. Keep the preview separate from official AVSA sources, real accounts, personal collections and production storage. Cloudflare Access gates the preview. Application sessions, roles, [catalog grants](product/requirements/access-and-entitlements.md) and [private collection policies](product/requirements/collections-and-wishlists.md) remain separate. This setup does not migrate legacy public photos or authorize a public launch.

## Continuous delivery

[GitHub Actions](../.github/workflows/preview.yml) tests pull requests into `main` and every push to `main`. Four checks run in parallel without hosting credentials.

- **quality** runs repository-wide ESLint and Prettier checks.
- **tests** starts `npm run dev` against an empty disposable PostgreSQL database after the locked install and checks the sync schema and anonymous API rejection. It then exercises the catalog and migrations on disposable PostgreSQL.
- **build** runs strict TypeScript checks, builds the frontend and validates the Worker with a dry run.
- **container** tests the actual release image with TLS.

To require all four checks before merging, an administrator can import [the main branch ruleset](../.github/main-ruleset.json) under **Settings → Rules → Rulesets** after the checks have run. Keep the check names in sync with the workflow matrix.

Only a successful run on the current tip of `main` can move `preview` forward. The promotion job uses the temporary GitHub token and never checks out or executes application code. Configure both hosts to follow **preview only**. Never put provider tokens into GitHub or commit a populated app spec. For this public repository, the workflow fetches the exact GitHub revision without credentials. A private fork needs authenticated checkout.

Promotion confirms the Git ref, not the completion of the two independent builds. Check provider status and the smoke checks below before announcing a release. Keep API changes compatible with the previous frontend during rollout. Retry a failed provider build at the promoted commit. To release an earlier version, revert through a PR to main instead of force-pushing preview.

### Connect the existing hosts

Keep the current app, Worker, database and Access policy. Authorize each provider for `TheGoblinMatron/violetteer` only.

- **DigitalOcean** needs its own GitHub authorization. The generic public Git URL can pull a revision manually. To enable push events, use the `github` source in [app.yaml](../deploy/app.yaml) for **both** `api` and `migrate`. Set the branch to `preview` with `deploy_on_push: true`. Preserve the current encrypted variables, database bindings and instance sizes. Never submit the template over the live spec.
- **Cloudflare** uses the existing Worker's **Settings → Builds → Connect**. Apply the settings below. Keep `API_ORIGIN` set on the Worker at runtime. The [publish script](../deploy/publish-worker.sh) checks the Cloudflare branch and revision against GitHub before running the pinned CLI.
- **Verify** the next successful GitHub promotion by comparing its commit with the DigitalOcean API and migration source revisions and the Cloudflare deployment message. A PR or a failed verification should leave both deployments unchanged.

| Cloudflare Workers Builds setting | Value                                             |
| --------------------------------- | ------------------------------------------------- |
| Production branch                 | `preview`                                         |
| Enable Preview Builds             | Off                                               |
| Root directory                    | Repository root                                   |
| Node version                      | 26                                                |
| Build command                     | `npm ci --ignore-scripts && npm run build:worker` |
| Deploy command                    | `npm run deploy:worker`                           |

The Git branch named `preview` publishes the one Access-protected Worker. Cloudflare's [Preview Builds](https://developers.cloudflare.com/workers/ci-cd/builds/build-branches/) create additional deployments on other branches. If a PR runs `wrangler preview` and asks for a `previews` block, turn off **Enable Preview Builds** under **Branch control**. Leave the production branch set to `preview`. GitHub still builds and tests every PR into `main`.

## What runs where

- [Cloudflare](../wrangler.json) serves only the Vite output in `dist/`, including React Router deep links. The [Worker](../deploy/worker.ts) forwards `/api` and `/api/*` to DigitalOcean. The browser uses one HTTPS origin for session cookies, verification links and requests. The Worker forwards the Access assertion and Better Auth cookies and leaves redirects to the browser.
- [DigitalOcean App Platform](../deploy/app.yaml) runs one fixed 1 GiB shared CPU container. The same [image](../Dockerfile) runs a short pre-deploy migration job. There is no autoscaler, permanent background worker, or provisioning script. The service checks the signature, audience, issuer and expiry of Cloudflare Access tokens at the origin. Only `GET /healthz` and its HEAD equivalent bypass the gate. Health requires PostgreSQL.
- A dedicated, existing managed PostgreSQL cluster holds preview data. [The database wrapper](../deploy/with-db.sh) configures TLS certificate verification and a five-connection Prisma pool. The service and migration job use the same CA binding. They share no local files.
- The API processes uploads with Sharp and writes WebP derivatives to a dedicated private R2 bucket. The database stores stable paths. For each read, the API verifies the session, photo visibility, publication and applicable grant. Only after approval does the Worker stream that exact key via the private MEDIA binding with caching disabled. No reusable R2 URL leaves the app.
- The old Spaces utilities are local legacy tools that set public ACLs. They are excluded from the image. This setup does not copy or privatize legacy objects. Do not point those tools at the preview.

## Verify without a cloud account

Use Node 26 with npm. The project blocks unreviewed dependency install scripts. Run from the repository root.

```sh
npm ci --ignore-scripts
npm rebuild --ignore-scripts=false @prisma/engines prisma
CATALOG_ROUTE_TESTS=1 npm test
npm run build:worker
WRANGLER_SEND_METRICS=false ./deploy/cloudflare/node_modules/.bin/wrangler deploy --dry-run --outdir .deploy/worker
```

Use the repository dependency review procedure before setup. The Worker build installs the separately locked CLI under `deploy/cloudflare` with lifecycle scripts disabled. The HTTP suite needs initdb and pg_ctl on PATH. Tests use generated Access tokens and mock R2 writes and reads. The dry run bundles the Worker and assets without uploading them. With a Docker engine running, also run the following.

```sh
sh deploy/test-container.sh
```

The test builds the real image, runs migrations against disposable PostgreSQL 16 with TLS, checks readiness and direct-origin denials, and removes its containers and database volume on exit. It pulls base images and packages during setup. Runtime containers share an isolated loopback network and publish no ports.

For normal development, copy `.env.example` to `.env`, set a local PostgreSQL URL, and leave R2, Spaces and mail credentials empty unless specifically testing them. Run `npm run dev` to verify the local connection, apply pending migrations and start both servers. See [local setup](../README.md#local-setup) for supported connections. Open the URL printed by Vite. Vite proxies the same API paths to loopback. Development bypasses Access and can log test email links. Never run development mode on a public host.

## Connect the preview once

These steps require named AVSA administrators and billing authorization. The template uses NYC and a placeholder hostname. Keep secrets in the organization vault and the provider's secret fields. Never put secrets in Vite variables, the Worker bundle or tracked template files.

1. Give two named maintainers recovery access to the repository, DNS, providers and billing alerts. Use the assigned violetteer-preview workers.dev hostname. Protect this one Worker for all traffic using [Workers Access](https://developers.cloudflare.com/workers/configuration/cloudflare-access/) with Zero Trust enabled. Configure [Cloudflare Access](https://developers.cloudflare.com/cloudflare-one/access-controls/applications/http-apps/authorization-cookie/validating-json/) for the entire hostname with an explicit tester allowlist and no bypass rules. Record its team origin and application audience. Apply this before routing any traffic.
2. Create the separate private R2 Standard bucket `violetteer-preview`. Leave public development URLs and public domain access disabled. Issue a bucket-scoped object read/write credential. The API needs the R2 access key ID and secret, separate from any Cloudflare deployment token. Verify the sender domain for the addresses in [email.ts](../server/lib/email.ts) or change them before testing mail.
3. Select a managed PostgreSQL Standard cluster in the app region with fixed storage and storage autoscaling disabled. Create a dedicated preview database and a user with migration rights on that database only. Restrict [trusted sources](https://docs.digitalocean.com/products/databases/postgresql/how-to/secure/) to the preview app and controlled recovery access. The app spec attaches an existing managed cluster. Its `production: true` selects a managed database component, regardless of this environment being a preview.
4. Make a private copy of `deploy/app.yaml` under the ignored `.deploy/` directory with owner-only permissions. Keep both GitHub sources on TheGoblinMatron/violetteer at preview with deploy on push enabled. Match the region, database, user and cluster. Keep the two [database bindings](https://docs.digitalocean.com/products/app-platform/how-to/use-environment-variables/) intact. Replace the sample frontend origin and all placeholders. Set a unique random Better Auth secret of at least 32 bytes. Keep any plaintext spec out of logs and shell history. Validate with `doctl apps spec validate .deploy/app.yaml` before a future authorized release. Use the App Platform spec import for initial creation and store the resulting encrypted spec securely.
5. Check the pre-deploy job succeeded and the service is healthy. No catalog or account seeding runs automatically. Verify the default DigitalOcean origin returns 200 for `/healthz` and 403 for `/api/plants` without an assertion. Never disable the gate to resolve a configuration issue.
6. Set the Worker runtime variable `API_ORIGIN` to the HTTPS DigitalOcean app origin ending in `.ondigitalocean.app`. The checked-in Wrangler config preserves dashboard variables. Connect [Cloudflare Workers Builds](https://developers.cloudflare.com/workers/ci-cd/builds/) as described above. Do not add secrets to frontend build variables.
7. Check signed-out requests require Access. Verify direct DO requests for catalog, auth and images return 403. Sign in through Access, register a synthetic account, verify the email callback, refresh a deep link and search. Test a synthetic community image and confirm an unentitled account cannot read an archive image even with a known path. Record the commit, both deployment IDs and the migration result.

## Testing email verification in preview

Use a disposable alias that delivers to a mailbox you control. From **Check your email**, select **Resend verification email** to request another link. A correct sign-in on a pending account returns to this screen. A failed verification link also offers a retry. The form waits one minute after a successful request. The hosted API limits resends to five per verified tester every 15 minutes. The response does not confirm delivery. Check the mailbox and provider dashboard for delivery failures before retrying.

**Reset test account** is off by default. For a private test window set two runtime variables on the DigitalOcean API service and redeploy.

- Set `VIOLETTEER_ENV=preview`. Keep `NODE_ENV=production` and Cloudflare Access enabled. Both the configured and connected database must be `violetteer_preview`.
- Set `PREVIEW_RESET_EMAILS` as an encrypted runtime secret containing comma-separated full disposable addresses. Use exact aliases without wildcards. Keep the list out of Git, build settings and the frontend.

In **Admin Dashboard → Reset test account**, enter one test address, choose **Check account**, verify the address and confirm deletion. The API rechecks the account ID and eligibility in a transaction. It refuses verified users, administrators, members, profiles with edits, sessions, grants, linked logins, lists, plants and contributions. A successful reset removes the pending account, its password credential and outstanding password reset records. The API logs the administrator ID, deleted ID and time. It does not check for a provider bounce or clear a delivery suppression.

To switch resets off, remove `PREVIEW_RESET_EMAILS` and redeploy the API. Confirm the control disappears on session refresh. Use a fresh alias for each verified signup.

## Cost and incident controls

- Create the private bucket before deploying the Worker. [wrangler.json](../wrangler.json) binds `MEDIA` to `violetteer-preview`. Verify the deployed binding matches the API's `R2_BUCKET`. Keep `DISABLE_UPLOADS=true` until both `R2_ACCESS_KEY_ID` and `R2_SECRET_ACCESS_KEY` are configured as encrypted runtime secrets on the API service. When pausing uploads later, retain the binding and credentials so images remain readable and avatar removal can clean up stored objects.
- Keep one fixed instance. Check [App Platform pricing](https://docs.digitalocean.com/products/app-platform/details/pricing/) before release. Transfer, the migration job, database capacity and backup storage are separate cost considerations. [DigitalOcean spend alerts](https://docs.digitalocean.com/platform/billing/billing-alerts/) send notifications only.
- Static asset requests bypass Worker execution. API proxy requests consume the [Workers quota](https://developers.cloudflare.com/workers/platform/limits/). Start with Free for testing if its limits fit. On Paid, set a [Workers spending limit](https://developers.cloudflare.com/workers/platform/spend-management/) in a dedicated account. It can interrupt all Workers in that account and excludes [R2 storage and operations](https://developers.cloudflare.com/r2/pricing/). Review R2 usage, including unreferenced objects after failed or deleted uploads. No cross-provider hard invoice cap exists here.
- The hosted API allows 600 requests per minute, 100 auth requests per 15 minutes, and 30 upload attempts per minute per verified tester. Counters are in memory and reset on restart. Uploads have a 5 MiB file limit and a 50-megapixel decode limit. Set `DISABLE_UPLOADS=true` in the API runtime settings and redeploy to suspend new uploads without disabling reads. Test this by expecting 503 on an authenticated upload.
- Route notifications to both maintainers. Review combined charges weekly and after each release. The suggested monthly targets are $30 normal, $40 investigate and $50 intervene across providers. Configure individual provider alerts below those totals. At abnormal usage, restrict Access, stop uploads, check transfer and database growth, and pause the responsible component if needed. Suspended services may still incur storage costs.

## Recovery

Before migrations, verify the provider restore window and keep an encrypted independent PostgreSQL export and a separate copy of R2 objects. Store recovery instructions and keys with AVSA. Restore to a fresh database and bucket, check counts, photo references and a sample sign-in, then point the preview at the restored copies. Rehearse after changes to the backup process.

To roll back application code, restore the previous Worker version and compatible App Platform deployment. Application rollback does not reverse migrations. Keep migrations backward-compatible across releases, or stop writes and restore into a fresh cluster before changing bindings. Never run a reset or reseed as a rollback. Rotate affected keys and revoke departing administrators' access.
