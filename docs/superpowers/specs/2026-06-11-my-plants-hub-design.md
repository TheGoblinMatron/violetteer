# My Plants Hub — Design Spec

**Date:** 2026-06-11
**Author:** Sara (with Claude)
**Status:** Approved — ready for implementation planning

## Summary

Introduce `/my-plants` as a dedicated logged-in destination that shows the user's currently-grown plants. Formalize ownership semantics by adding a `kind` enum to `List`, then filter the hub to UserPlants whose membership includes at least one `kind="owned"` list. Add a sectioned per-UserPlant detail page at `/my-plant/:userPlantId` so hub clicks land somewhere reasonable for both catalog-linked and custom plants. Flip the logged-in default home to `/my-plants`.

## Motivation

Today the app has two browsing destinations: the public Catalog (`/`) and per-list views (`/list/:id`). UserPlants that have no list membership are invisible. More fundamentally, even when a UserPlant *is* in a list, the user lacks a "what plants do I currently grow?" question-answering surface — they have to pick a list and remember which plants are in it.

The original memory note framed this as "UserPlants with no list membership are invisible today." Brainstorming surfaced a richer intent: the hub is for currently-grown plants, distinct from wishlist (want-to-grow) and from archive (used-to-grow). Hybridizers in particular benefit from this distinction because they accumulate years of history.

## In scope

1. New `/my-plants` route — the hub view.
2. New `/my-plant/:userPlantId` route — per-UserPlant detail page (sectioned: your record + collapsible catalog encyclopedia when catalog-linked).
3. Logged-in default home flipped to `/my-plants`.
4. Schema: `List.kind` enum with values `"owned" | "wishlist" | "archive" | "other"`, defaulting to `"other"`.
5. Schema: `UserPlant @@unique([userId, catalogPlantId])` constraint for catalog-linked rows.
6. Migration: backfill existing `"My Collection"` lists → `kind="owned"`, existing `"Wishlist"` lists → `kind="wishlist"`, all others → `kind="other"`.
7. API: `collectionCount` increment/decrement in `server/index.js:918-925` switches from name-match `'My Collection'` to `kind="owned"`.
8. UI: filtered grid layout (Option A from brainstorm) with view-mode toggle (cards ↔ dense list).
9. UI: "+ Browse Catalog" CTA in hub header.
10. UI: empty-state for new users with no owned-kind list members.

## Explicitly out of scope (parked separately)

- **Private catalog page** (`/my-catalog`): per-user management view of every UserPlant ever created (owned + wishlist + archive + custom + orphans). Parked in `memory/project_private_catalog_parked.md`. Note: this means orphan UserPlants (in no list, e.g., removed from My Collection but not deleted) temporarily go invisible again, accepted as a known trade-off.
- **Logged-out marketing landing page** + **gating catalog behind login**. Parked in `memory/project_logged_out_experience_parked.md`.
- **Refactor of `PlantDetail.jsx`** to drop double-duty embedding of the user's record. Left as-is for now; `/my-plant/:userPlantId` does not require touching it. Cleanup deferred to a follow-up. **Known temporary duplication:** during this transition, a user can edit their UserPlant record from EITHER `/plant/:catalogPlantId` (existing embedded UI) OR `/my-plant/:userPlantId` (new page). Both write to the same UserPlant row, so there's no data divergence — just a redundant edit surface. The follow-up spec will remove the embedded editing from the catalog page.
- **Archive UI** (move-to-archive action, archive-reason prompt). Schema gets `kind="archive"` value now; the UI flows ship with the private-catalog spec.
- **Hardcoded `localhost:3001` API URL sweep**. Parked in `memory/project_api_base_url_sweep_parked.md`.

## User stories

- **As a logged-in user**, I open the app and immediately see the plants I'm currently growing — not the full catalog and not my wishlist.
- **As a user with a UserPlant orphaned in some `other`-kind list ("Pink violets")**, that plant appears in my hub because it's in at least one non-wishlist list — the implicit assumption is "if you bothered to file it, you probably own it."
- **As a user who clicks a hub card**, I land on a page that's about MY record of that plant — my notes, my photos, my acquisition date. If it's a catalog variety, I can also see the catalog's encyclopedic info on the same page.
- **As a user with a custom (non-catalog) plant**, I have a real detail page for it — not just inline editing in a list view.
- **As a future hybridizer** (post-spec), I will be able to record varieties I used to grow with notes like "didn't bloom well for show" — the `kind="archive"` value reserved by this spec is the data-model handle for that future feature.

## Data model changes

### Schema additions

```prisma
model List {
  // existing fields…
  kind String @default("other")  // "owned" | "wishlist" | "archive" | "other"
}

model UserPlant {
  // existing fields…
  @@unique([userId, catalogPlantId])
  // Custom UserPlants (catalogPlantId = null) intentionally NOT deduped:
  // the unique index allows multiple rows where catalogPlantId is null.
}
```

### Migration plan

A single Prisma migration:

1. Add `kind String NOT NULL DEFAULT 'other'` to `"List"`.
2. Backfill in the same migration:
   ```sql
   UPDATE "List" SET kind = 'owned' WHERE name = 'My Collection';
   UPDATE "List" SET kind = 'wishlist' WHERE name = 'Wishlist';
   ```
3. Add `@@unique([userId, catalogPlantId])` on `UserPlant`. Because the API has been deduping at this key since the UserPlant refactor (`server/index.js:1027-1033`), this is a no-op in practice — but verify with a pre-migration query that no duplicates exist before running:
   ```sql
   SELECT "userId", "catalogPlantId", COUNT(*) FROM "UserPlant"
   WHERE "catalogPlantId" IS NOT NULL
   GROUP BY "userId", "catalogPlantId" HAVING COUNT(*) > 1;
   ```
   If the result is non-empty, dedupe first (keep oldest, reparent ListPlant rows to it, delete duplicates). On local DB at spec-write time this query is expected to return zero rows; verify before running migration on prod.

### Forward-compatibility notes (NOT shipped this spec)

The data model intentionally leaves doors open to:

- **Model B (quantity tracking):** if a user later wants "I have 18 seedlings of this variety," add `quantity Int @default(1)` to `UserPlant`. No conflict with the unique constraint.
- **Model C (instance entity):** if a user later wants "one in the window, three on the plant stand," add a `CollectionItem` child table referencing UserPlant 1:N. The unique constraint still holds — UserPlant becomes "I own this variety," and instances live on the child. Migration: spawn one CollectionItem per UserPlant carrying over `dateAcquired`, `sourceNotes`, `customNotes`.

These are documented in `memory/project_private_catalog_parked.md` and not committed-to here.

## API changes

### New endpoints

- `GET /api/my-plants` — returns UserPlants for the current user filtered by hub rule (see below). Includes catalog data via Prisma relation include. Used by hub view.
  - Optional query: `?listId=<id>` to narrow to a specific owned-kind list (powers filter chips).
  - Optional query: `?customOnly=true` (powers Custom filter chip).
  - Optional query: `?q=<search>` for name/hybridizer search.
  - Optional query: `?sort=name|recent|hybridizer` (defaults to `name`).
- `GET /api/user-plants/:id` — returns a single UserPlant by id, including catalog data when linked, list memberships, and user-owned photos. Used by `/my-plant/:userPlantId` page.

### Modified endpoints

- `POST /api/lists/:listId/user-plants/:userPlantId` (server/index.js:891): replace `if (list.name === 'My Collection' …)` at line 918 with `if (list.kind === 'owned' …)`. The same change applies to the corresponding DELETE handler at line 983.
- `POST /api/lists` and `PUT /api/lists/:id`: accept an optional `kind` parameter, validated against the enum values. UI sets it on list creation when applicable.

### Unchanged endpoints

- `GET /api/user-plants` (no path filter) continues to return all the user's UserPlants — this will be used by the future private catalog page, not by the hub.
- `GET /api/plants/:id` and `GET /api/plants?…` (catalog endpoints) unchanged.

### Hub filter rule (SQL)

The hub query, in Prisma terms:

```js
prisma.userPlant.findMany({
  where: {
    userId: req.user.id,
    listEntries: { some: { list: { kind: 'owned' } } },
  },
  include: {
    catalogPlant: { include: { primaryPhoto: { select: { thumbnailUrl: true, imageUrl: true } } } },
    listEntries: { include: { list: { select: { id: true, name: true, kind: true, color: true } } } },
  },
  orderBy: <derived from ?sort param>,
});
```

Custom-only filter adds `catalogPlantId: null` to the where clause. List-chip filter adds `listEntries: { some: { listId: <id>, list: { kind: 'owned' } } }`.

## Routes & pages

| Route | Purpose | Auth |
|---|---|---|
| `/` | Catalog (logged-out landing AND logged-in browse) | public |
| `/my-plants` | Hub view — currently grown plants | required |
| `/my-plant/:userPlantId` | Per-UserPlant detail page (sectioned) | required, must own |
| `/list/:id` | Existing list views — Wishlist, custom lists | required |
| `/plant/:catalogPlantId` | Catalog encyclopedia detail (unchanged) | public |
| `/settings`, `/user/:username`, `/admin`, auth pages | unchanged | as before |

### Navigation behavior

- **Logged-in default home:** `/my-plants`. Behavior is precisely:
  1. After a successful sign-in (better-auth sign-in callback), redirect to `/my-plants` instead of `/`.
  2. After a successful sign-up, redirect to `/my-plants` (new user will see the empty state — which is fine; the CTAs there guide them).
  3. After email verification or password reset success: redirect to `/my-plants` (matches existing pattern of sending the user to a sensible landing post-verify).
  4. Direct navigation to `/` (e.g., bookmark, typed URL, link from elsewhere) continues to show Catalog regardless of auth state — existing logged-in bookmarks do not break.
  5. The "Catalog" tab in the nav still links to `/` for both logged-in and logged-out users.
- **Logged-out default home:** unchanged — Catalog at `/`.
- **Layout tabs (`src/components/Layout.jsx:86`):** add "My Plants" as the first tab (between Catalog and lists). Tab order: Catalog | **My Plants** | each list as today.

## UI design

### Hub view (`/my-plants`)

Layout follows brainstorm Option A (filtered grid). Reference mockup: `.superpowers/brainstorm/.../hub-layout-detailed.html` (gitignored; preserved in session directory).

**Header row:**
- Title: "My Plants"
- Subtitle stats: `N plants · M in My Collection[, K in Show Plants, …]` — one segment per owned-kind list with members.
- Right-aligned "+ Browse Catalog" purple primary button → navigates to `/`.

**Filter row (chips, single-select):**
- `All (N)` — selected by default.
- One chip per owned-kind list the user has, with count: e.g., `★ My Collection (12)`.
- `⊕ Custom (N)` — filters to UserPlants where `catalogPlantId IS NULL`.

**Search + sort row:**
- Free-text search input (`Search by name, hybridizer…`).
- Sort dropdown: `Name A → Z` (default), `Recently added`, `Hybridizer`.
- View-mode toggle (right-aligned): icon button group, cards ↔ dense list. Cards is default; preference persists in localStorage.

**Card view (default):**
- 4-column grid on desktop, 2-column on mobile (matches existing PlantCatalog responsive grid).
- Card content:
  - Thumbnail (`primaryPhoto.thumbnailUrl` or catalog placeholder; "no photo yet" tile for catalog plants without photos; purple "⊕ custom" tile for custom plants).
  - Plant name (bold). Hybridizer (small, muted).
  - List-membership pills (one per list the UserPlant is in, max 3 visible + "+N more" tooltip on hover).
  - Custom plants get a `(custom)` label appended to the name and a purple left-border accent.
- Click anywhere on the card → navigate to `/my-plant/:userPlantId`.

**Dense list view:**
- Tabular layout. Columns: small thumbnail (50×50), name + hybridizer (stacked), list pills, dateAcquired, actions (View, Remove).
- Same data, denser presentation. Same click behavior (row → detail page).

**Empty state (new user, no owned-kind list members):**
- Friendly placeholder centered on the page.
- Two CTAs: "+ Browse Catalog" (primary) and "+ Create custom plant" (secondary).
- Below: small explanatory text — "Plants you add to 'My Collection' or any other owned list will appear here."

**Filter-empty state (current filter has no matches):**
- "No plants match this filter" with a "Clear filters" link.

### Per-UserPlant detail page (`/my-plant/:userPlantId`)

Sectioned page composing the user's record with optional encyclopedia.

**Section 1 — Your record (always present):**
- Hero: plant name (custom or catalog-derived), hybridizer, primaryPhoto.
- Notes editor (`customNotes`).
- Acquisition info: `dateAcquired`, `sourceNotes`.
- List memberships: chips, with "Add to list" affordance.
- Photos uploaded by the user (source = USER).
- For custom plants: editable custom fields (`customName`, `customHybridizer`, `customBlossom`, `customFoliage`, `customHabit`).
- "Delete this plant record" destructive action (cascades from list memberships).

**Section 2 — Catalog entry (only when `catalogPlantId IS NOT NULL`):**
- Header: "Catalog entry: [name]" + "View full catalog page →" link to `/plant/:catalogPlantId`.
- Encyclopedic data: registration number, registration date, foliage, blossom, habit, lineage.
- All photos from the catalog (excluding the user's own — those are already in Section 1).
- Reviews from all users.
- Default state: expanded. User can collapse via a section-header toggle. Collapse state is in-memory only (does not persist across navigations).

### Authorization

`/my-plant/:userPlantId` requires the requesting user to own the UserPlant. If `userPlantId` belongs to a different user → 404 (do not leak existence). The same access control applies to the corresponding `GET /api/user-plants/:id` endpoint.

## Components touched / added

**New components:**
- `src/components/MyPlantsHub.jsx` — the hub view, including filter/sort/search/view-mode-toggle.
- `src/components/MyPlantsCard.jsx` — single card for the grid view.
- `src/components/MyPlantsRow.jsx` — single row for the dense list view.
- `src/components/MyPlantDetail.jsx` — sectioned per-UserPlant detail page.
- `src/components/CatalogEntrySection.jsx` — the collapsible "Section 2" sub-component used inside `MyPlantDetail`. (Can be reused later by the catalog page cleanup follow-up.)
- `src/hooks/useMyPlants.js` — wraps `GET /api/my-plants` with filter/sort/search params, returns memoized results.

**Modified components:**
- `src/App.jsx` — add `/my-plants` and `/my-plant/:userPlantId` routes; wire post-auth redirect.
- `src/components/Layout.jsx:86` — add "My Plants" tab; reorder tabs.
- `src/components/PlantCatalog.jsx` — change the "Add to list" path to display owned-kind lists prominently when adding a catalog plant; no change to UI shell.

**Unchanged components:**
- `src/components/PlantDetail.jsx` — keeps current double-duty behavior. Cleanup follow-up will revisit.
- `src/components/ListView.jsx` — unchanged.

## Testing plan

### Manual smoke tests (must all pass before considering done)

1. **Logged-out → Catalog at `/`.** Open in incognito; verify Catalog renders, no "My Plants" tab visible.
2. **Logged-in → My Plants is reachable.** Sign in; verify "My Plants" tab appears; navigate; verify hub renders.
3. **Hub shows owned-list members.** Have at least one plant in My Collection; verify it appears in the hub.
4. **Hub excludes wishlist plants.** Add a plant to Wishlist only; verify it does NOT appear in the hub.
5. **Hub excludes orphans (accepted trade-off).** Add a plant to My Collection, then remove it; verify it does NOT appear in the hub. (This is the known regression of the original gap — verify it behaves as designed.)
6. **Hub includes plants in `other`-kind lists.** Create a custom list "Pink violets"; add a plant to it (and remove from My Collection if necessary); verify hub does NOT show it (no `owned` membership). Then re-add to My Collection; verify it now appears.
7. **Custom plant displays correctly.** Create a custom UserPlant; verify the purple `(custom)` treatment in card and list views; click → land on `/my-plant/:id`; verify Section 1 only, no Section 2.
8. **Catalog-linked plant detail page.** Click a catalog-linked hub card; verify `/my-plant/:id` shows Section 1 with user's notes/photos and Section 2 with catalog encyclopedia.
9. **Filter chips.** Toggle each chip; verify counts match displayed cards.
10. **Search.** Type a partial name; verify only matching cards remain.
11. **Sort.** Switch sort; verify order changes.
12. **View-mode toggle.** Switch to dense list; verify same data, denser rendering; click row → detail page. Persist preference in localStorage; reload; verify it stuck.
13. **Empty state — new user.** Create new account; verify empty-state copy and CTAs.
14. **Empty state — filter no matches.** Apply a filter that has no matches; verify "no matches" message and clear-filters link.
15. **Authorization.** Attempt to visit `/my-plant/:id` for a UserPlant owned by another user; verify 404 / not-found state.
16. **Browse Catalog CTA.** Click "+ Browse Catalog"; verify navigation to `/`.
17. **Migration sanity.** After running the migration on local DB: verify `SELECT name, kind FROM "List"` returns sensible values; verify `collectionCount` updates still work via adding/removing a plant from My Collection.

### Regression checks (existing features must still work)

- Catalog browse + pagination at `/`.
- Existing list views at `/list/:id` — both the standard My Collection / Wishlist behavior and the popularity-count side effects.
- `/plant/:catalogPlantId` page — UserPlant editing inline (the double-duty behavior we're leaving alone).
- `/user/:username` public profile pages.

### Automated tests

No unit-test convention in this repo today; spec does not introduce one. If implementation surfaces logic worth testing (e.g., the hub filter query construction), add a small test file at the same time.

## Open implementation decisions deferred to plan

These are small choices the implementation plan can settle without further design discussion:

- Exact icon set for view-mode toggle (use MUI icons — `GridView` / `ViewList` are obvious picks).
- Pagination on hub view — at MVP, none; users with >100 owned plants is the edge case. Implementation plan should still pick a reasonable upper bound (200? 500?) to avoid unbounded queries; if exceeded, fall back to "show first N + 'view more in the catalog' message" and surface in a follow-up.
- Exact tab visual treatment — defer to existing tab styling in `Layout.jsx`.
- The "Add to list" flow's UI prominence for owned-kind lists — visual polish; implementation can match existing patterns.

## Acceptance criteria

The spec is complete when all 17 manual smoke tests above pass, regression checks pass, and the migration runs cleanly against the local Postgres dev database. Production deploy is gated separately on the pending DO migration step (`prisma migrate deploy`) tracked in `memory/MEMORY.md`.

## Cross-links

- Brainstorm artifacts (not committed): `.superpowers/brainstorm/.../hub-layout.html`, `.../hub-layout-detailed.html`.
- Parked specs: `memory/project_private_catalog_parked.md`, `memory/project_logged_out_experience_parked.md`, `memory/project_api_base_url_sweep_parked.md`.
- Upstream context: `memory/userplant-refactor.md` (the underlying data model), `memory/project_photo_attribution_wip.md` (recent precedent for sectioned schema changes).
