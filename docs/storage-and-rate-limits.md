# Storage and rate limits

Edit [shared/limits.ts](../shared/limits.ts) for application limits. Changes ship with the build. The server enforces them even when a browser has an older bundle. For user-visible policy, update [ACC-013](product/requirements/access-and-entitlements.md#acc-013--personal-photo-storage), [CAT-015](product/requirements/catalog-and-registry.md#cat-015--community-photo-submissions) and [PD-040](product/decisions.md) together.

## Which counter applies?

The [request middleware](../server/middleware/rateLimits.ts) counts attempts, including failures. Each request must pass every applicable check. The short counters live in each Node process, reset on restart and do not coordinate across replicas. Review the counter store before scaling out. The hosted gate authenticates a tester before these checks. Local development uses the client IP for auth routes.

| Key in `rateLimits` | Scope                                                    | Current allowance                                                                         |
| ------------------- | -------------------------------------------------------- | ----------------------------------------------------------------------------------------- |
| `hosted`            | Signed tester across hosted requests after health checks | 600/min                                                                                   |
| `auth`              | Tester across authentication routes                      | 100/15 min                                                                                |
| `verificationEmail` | Tester requesting another verification link              | 5/15 min                                                                                  |
| `registrationsByIp` | Network across email sign-ups                            | 10/hour                                                                                   |
| `uploadsByIp`       | Network across all uploads, including archive            | 60/min                                                                                    |
| `firstClassClaims`  | Account redeeming a First Class password                 | 10/15 min                                                                                 |
| `uploadAttempts`    | Account across community photos and avatar replacements  | Free 5/min, full 15/min                                                                   |
| `photoSubmissions`  | Account across successful community submissions          | 5 in the first 24 hours after verification, then 25 free or 200 full per rolling 24 hours |

The hosted app trusts one proxy hop. Confirm the ingress appends the client IP before opening registration or changing proxies. The network counter normalizes address ports and groups IPv6 addresses using the library default. Better Auth can also enforce its own provider limits. Verification has a separate one-minute browser cooldown. Offline thumbnail requests share 80% of the hosted budget across workers, leaving room for interactive use.

## What counts toward storage?

- Free accounts get 100 MB and 500 photos. An active full catalog grant, including provisional access, raises these to 1 GB and 5,000 photos. Roles and AVSA membership do not raise personal quotas.
- Administrative archive uploads use a shared 10 GB and 50,000 photo budget. Seeded AVSA records and the single replaceable 200 × 200 avatar are separate.
- Accept a single JPEG, PNG or WebP up to 5 MiB and 50 million pixels. Store WebP output within 1600 × 1600 plus a 300 × 300 thumbnail. Count both outputs once per submission. Storage uses decimal MB and GB. Shared legacy files can count against multiple records.
- Settings warns at 80% of either limit. Expiration preserves photos and stops further submissions above the free allowance. Deleting a photo frees its slot and bytes. Its submission still counts for the rolling window.
- Text inputs have independent limits. Notes and review content allow 10,000 UTF-16 code units, descriptions, bios and attribution notes allow 2,000, and short fields including captions allow 500. Multipart fields also have a 4 KiB byte ceiling.

[Photo enforcement](../server/lib/photoLimits.ts) checks capacity before processing and again with the encoded size. [Photo writes](../server/lib/plantPhotos.ts) serialize the final check, recent upload timestamps and insert under a PostgreSQL transaction lock per account or archive. The two files are written outside that transaction. Failed writes and rejected concurrent submissions trigger cleanup. A process crash, storage failure or a cascading catalog deletion can leave unreferenced files. Compare the storage provider's usage with database totals before investigating discrepancies. Never remove files based only on an estimate.

## Review and withdrawal

1. The contributor confirms authorship. Pending photos count immediately. The contributor can see and withdraw them in **Settings → Photo storage**.
2. Open **Admin Dashboard → Community photo review**. Inspect the full image and caption. Approve or delete the submission. The queue shows the oldest 50 pending photos on published listings, replenishing after each decision.
3. Approval makes the community contribution visible and can fill an empty cover. Existing covers stay in place. A withdrawn cultivar hides its media. Settings still allows the contributor to remove the photo by upload date.

## Rollout and incident response

- Follow the [deployment guide](deployment.md). Apply the [migration](../prisma/migrations/20270102010000_photo_limits/migration.sql) before starting the new version. Existing photos keep their visibility. Existing verified accounts use the creation timestamp as an estimate. The rolling history starts empty. Avoid serving older builds once submissions are pending because they lack publication filters.
- Older photos without recorded sizes reserve 5 MiB each. With an authorized matching database and media store, run `node server/measure-photo-storage.ts` for a read-only inventory. Hosted measurement requires production mode and the app's managed identity. After confirming both targets and obtaining explicit write approval, add `--apply`. It updates only unchanged references with unknown sizes. Missing or unmanaged objects keep their estimate. A repeated run skips measured rows.
- HTTP 429 indicates a rate limit. Honor `Retry-After` where supplied. HTTP 413 indicates excess input size. HTTP 422 indicates an invalid image or insufficient storage. Read the returned message before retrying.
- Set `DISABLE_UPLOADS=true` to pause new uploads with HTTP 503 while preserving reads and deletion. Check that the switch is cleared after the incident.
- The [Azure stack](../deploy/azure/main.bicep) defines alerts for 20 GB stored, 1 GB inbound, 5 GB outbound and 900 CPU seconds for the whole web app over an hour. These notify the existing budget contacts. They require an infrastructure deployment separate from the app release. Alerts do not cap spending. Check storage retention, request volume and processing load before changing thresholds.

## Verification

Run `npm run build` and `CATALOG_ROUTE_TESTS=1 npm test` from the repository root using the [local prerequisites](../CONTRIBUTING.md#local-setup). The tests create temporary PostgreSQL clusters. [Rate tests](../test/rate-limits.test.ts) check identities and thresholds. [Upload tests](../test/local-avatar.test.ts) exercise exact file sizes, shared counters, concurrency, moderation, withdrawal, expiration and inventory measurement. [Media tests](../test/photo-storage.test.ts) cover encoding and cleanup. Run `npm run azure:check` with an installed Bicep compiler to compile the infrastructure offline.
