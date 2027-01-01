# Offline sync in the prototype

The [product rules](product/requirements/offline-access.md) cover read-only collector access. The browser stores snapshots in IndexedDB and thumbnail files separately in Cache Storage. The production build emits the web manifest, icons and a versioned service worker for static files and supported navigation. Test the built site on localhost or HTTPS. Vite development mode does not install a worker.

## API v1

Authenticated GET requests under `/api/v1/sync/` use the existing session and X-Catalog-Scope checks. The server derives ownership from that session. The `access` resource returns account, full and expiresAt separately from the snapshots.

| Resource    | Items                                                                                          |
| ----------- | ---------------------------------------------------------------------------------------------- |
| catalog     | Published records, normalized searchKeys and permitted display fields                          |
| collections | Lists other than Wishlist, plus a top-level plants array of all personal plants                |
| wishlist    | Wishlist with references into the personal plants array                                        |
| photos      | Primary thumbnail inventory with credit, version, URL and cultivar key for authorized accounts |

Store [version 1 snapshots](offline-snapshot.schema.json) with their ETag. Send If-None-Match for the same resource. Reuse the complete copy on 304. Replace on 200. A field addition must be optional for existing clients. Incompatible changes need a new API version and local migration or fresh download. The UUID publicId is stable. Numeric IDs support current links and write routes only.

Apply the new Prisma migration before starting the API. It assigns UUIDs to existing rows and invalidates the shared server cache when catalog tables change. Personal snapshots are calculated per request. A deployment must forward If-None-Match and ETag. Keep generic HTTP caches disabled for account data.

## Operations and checks

- In an authorized environment with a configured bucket, `node scripts/backfill-thumbnails.ts` checks primary files without writing. Only use `--apply` after confirming the storage and database targets and receiving write approval. It skips unavailable originals and rechecks the primary relationship before saving a new URL.
- Run `CATALOG_ROUTE_TESTS=1 npm test` with PostgreSQL tools on PATH. The route test creates its own cluster. Run `npm run build` and `npm run lint`.
- After building, run `OFFLINE_BROWSER=chromium CATALOG_ROUTE_TESTS=1 npm test` for the browser lifecycle. Repeat with `firefox` and `webkit`. This optional check uses an existing `playwright-core` installation on the Node module path and matching browser binaries. It serves the production assets on a temporary loopback port and injects storage failures in an isolated browser context.
- With synthetic accounts, check both download modes, change one photo and confirm only the replacement is downloaded. Disconnect, reopen a list, search by alias and open a detail link. Sign out offline, reconnect and check the previous account cannot return. Test storage exhaustion, retry, grant expiry and removal of browser data.
