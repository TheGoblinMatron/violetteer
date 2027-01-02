# Collections and wishlists

Status: **Core direction decided; details remain open**  
Last reviewed: 2027-01-02

## User outcome

A casual collector can quickly record whether they own or want a cultivar. A power user can retain history, notes, photos, locations, and eventually individual specimens without imposing that complexity on everyone.

## Requirements

### COL-001 — Default lists

**Decided.** Every new account must automatically receive `My Collection` and `Wishlist`. Every account must retain exactly one `Wishlist`. Its name and owner are fixed. Users may change its description, color and visibility.

### COL-002 — Catalog-linked and self-defined plants

**Decided.** A user must be able to track either:

- A plant linked to a canonical cultivar
- A private self-defined plant, including a NOID such as “Purple NOID”

Self-defined plants must not become globally searchable cultivars merely because a user created them.

### COL-003 — Preserve history

**Decided.** Marking a plant as no longer owned must preserve its notes, photos, acquisition information, and removal reason. Reacquiring the cultivar should be capable of reactivating or relating to that history.

### COL-004 — Lightweight default model

**Decided.** The initial experience should support a simple cultivar-level relationship. User-defined tags may represent lifecycle concepts such as propagation, mature, blooming, lost, sold, or gifted.

### COL-005 — Optional organization

**Proposed.** Collection entries may have a freeform location. Individual specimen tracking can be added later and should be opt-in; when enabled, location belongs to the specimen.

### COL-006 — Visibility

**Decided direction.** Collections and wishlists require user-controlled visibility and should begin private. The initial visibility vocabulary remains open. Individual entries may be made more private than their parent list, and private notes must remain private regardless of list visibility.

**Decided.** Public profile counts include only personal plants linked to published cultivars in public lists. Count each personal plant once in the profile total even when it appears in several public lists. Private lists, unidentified plants and unpublished cultivars contribute nothing to public counts.

### COL-007 — Notes and photos

**Decided direction.** Notes and photos begin private. A user may eventually explicitly publish an individual item to a cultivar page without exposing the rest of the collection entry. Published contributions must remain clearly separate from official AVSA content and support attribution, moderation, reporting, editing, and withdrawal.

### COL-008 — Wishlist scope

**Decided.** The initial wishlist is a lightweight set of saved cultivars with optional personal notes or priority. Following, trades, and offers are later features.

### COL-009 — Export and import

**Proposed.** Free users should be able to import and export CSV data for their own collection. Exports must include only catalog fields the user is entitled to view and must not provide a route for extracting the paid catalog.

### COL-010 — Personal label names

**Decided direction.** A grower can include the Cyrillic name and English translation on a personal label without changing the catalog listing. Label choices do not change the cultivar, publication status or access rights.

**Prototype for review.** Require full catalog access for custom label printing and label CSVs. Keep the catalog name first. Offer separate optional lines for Cyrillic, English translation and alias when available. Omit missing and duplicate values. Exclude suggestions unless the grower opts in, then mark them with a question mark. Where suggested spellings differ, let the grower choose one per cultivar. Apply the same name choices to the preview, printout and label CSV. Custom plants retain the grower's own text.

### COL-011 — List creation and editing

**Decided.** Keep Cancel and the primary action (Create List or Save Changes) visible while scrolling. Show when list settings differ from their initial values, warn before leaving unsaved edits and retain the draft after a failed save. For a throttled save, follow the countdown behavior in [ACC-014](access-and-entitlements.md#acc-014--account-abuse-controls). Keep deletion separate from these actions. Owners may delete any list except `Wishlist`, including a populated `My Collection`. Remove its memberships atomically and preserve personal plants, notes, history and all other lists.

### COL-012 — Collection gallery

**Decided.** Keep Browse Plants, Collections and Wishlist as fixed destinations. Show named collections in a searchable gallery with a visible New collection action. Support sorting by recency or name. Show the name, plant count, visibility and available cover photos for each collection, with a fallback when photos are unavailable. Use compact rows on phones. Wishlist opens directly and is excluded from the gallery.

### COL-013 — Personal panel on cultivar details

**Decided.** Place My plants above Community. Keep a one-click Wishlist toggle separate from collection management. Show the collection count and up to three linked memberships, or Add to collection when there are none. Show one private notes editor for the personal plant shared across lists.

Manage opens a searchable checklist, presented as a bottom sheet on phones. Start with memberships first and sort each group alphabetically. Keep the creation action and Save and Cancel visible as the list scrolls. Cancel discards pending choices. Save applies changes, preserves personal history and lets the grower retry failed changes without repeating successful ones.

### COL-014 — Personal record limits

**Decided.** Free accounts can keep 2,500 personal plants, 100 named collections and 10,000 list entries. Full catalog access raises those limits to 25,000, 500 and 100,000 respectively. Count private and unidentified plants. Count Wishlist entries but exclude the Wishlist itself from the named collection count. A plant in three lists uses one plant and three entries. On downgrade, keep existing records editable and removable. Block additions only for the resource at capacity.

## Core acceptance journey

```text
Find cultivar
→ view an allowed search result
→ add to collection or wishlist
→ optionally add a private note, photo, tag, or location
→ optionally print or export according to entitlement
→ later mark no longer owned without losing history
```

## Later capabilities

- Optional specimen and propagation tracking
- Structured growing-condition context for shared notes
- Wishlist following, trades, and offers
- Aggregate collection popularity subject to privacy
