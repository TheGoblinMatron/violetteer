# Catalog, cultivar identity, and registry

Status: **Foundational decisions captured; workflow incomplete**  
Last reviewed: 2026-08-18

## Authority layers

The interface and data model must distinguish:

1. Official AVSA registration and MVL content
2. Verified hybridizer supplemental content
3. Community contributions
4. Private user data

Content from a lower-authority layer must never silently overwrite or visually impersonate a higher-authority layer.

## Requirements

### CAT-001 — Permanent cultivar identity

**Decided.** A cultivar has a permanent platform ID independent of name, legacy `RecNum`, visibility, MVL listing, or registration status.

### CAT-002 — Standing can change

**Decided.** An unregistered recognized listing may later become registered while collections and history continue pointing to the same cultivar.

### CAT-003 — Legacy identifiers

**Decided.** First Class `RecNum` values must be retained only as source provenance and migration references.

### CAT-004 — Name model

**Decided direction.** The system must be able to represent:

- Official sanctioned name
- Original-script name
- Official transliterated name
- Translated name
- Former official names
- Informal search aliases and known label variants

Aliases improve matching but are not official alternatives. Alias records should retain source and review state.

**Decided.** Keep the published AVSA spelling as the primary name. When available, show Cyrillic script and English meaning separately for growers. A spelling in Latin letters can itself be the published listing. Do not repeat it as an alias or infer a translation from it.

**Prototype for review.** Show copyable names under the catalog heading and a personal label preview. Distinguish grower sources from unverified suggestions. When an earlier conversion exchanged the First Class name and alias, use the source spelling for display only after matching both the source record and the original spelling. Preserve the raw fields. This source check does not establish AVSA approval.

### CAT-005 — Official corrections

**Decided.** Known or suspected misspellings in official records remain displayed until the registration committee approves a correction. Search or authoring tools may suggest a correction without changing the official value.

### CAT-006 — NOIDs

**Decided.** A NOID is a personal plant with no catalog relationship. It is not a provisional cultivar, does not notify registry officials, and is not globally searchable. A user may later link it to a cultivar without losing personal history.

### CAT-007 — Search

**Decided.** Signed-in users should be able to find cultivars through intelligent name search, including official names, translations, transliterations, accepted aliases, and common label variants. Matching through an alias must still present the official name as authoritative.

**Prototype for review.** Catalog and add-to-list searches ignore case, spacing, dashes and apostrophes on handwritten labels. Show which additional name matched when the account has access to that field. Identity-only results show the catalog name and registration number while still supporting searches across all names. Return each cultivar once even if several names match, and keep different cultivars with identical labels separate. Require a choice between equally good matches when adding to a list. Unverified spellings may help find a record but must carry a suggestion label.

**Result layout.** Grid results use fixed-width cards. The number of columns adapts to the available space. Short names, missing photos, and incomplete rows keep the same column alignment. A missing photo reserves the same area as a photograph and is clearly labeled.

**Prototype for review.** Show bloom color and photo filters beside the results on wide screens and behind a Filters button on smaller screens. Keep applied filters visible with the results. Collectors can switch between a grid and a list and toggle descriptions in either view.

### CAT-008 — Hybridizer publication

**Proposed.** Verified hybridizers or discoverers may create private drafts and publish a clearly labeled unofficial cultivar. Public visibility and AVSA standing are separate dimensions. Publishing does not make a cultivar MVL-listed or registered.

### CAT-009 — Hybridizer stewardship

**Proposed.** A verified relationship between a user and a hybridizer profile may allow supplemental notes, stories, recommendations, photos, and correction proposals. It must not permit direct editing of locked official fields or self-approval of submissions.

### CAT-010 — Versioning and provenance

**Proposed.** Official changes should create traceable versions with actor, source, date, and rationale. Imported values must retain source file and import-batch provenance. Conflicting sources go through review rather than silent overwrite.

### CAT-011 — API-first access

**Decided direction.** Web, offline, mobile, and future approved clients should use a stable, versioned API that centrally enforces field visibility, permissions, entitlements, publication status, download rights, and audit behavior.

### CAT-012 — Publication control

**Decided direction.** The platform must support catalog releases and prevent premature publication, including AVSA's magazine-first release requirement captured during discovery.

### CAT-013 — Grower name review

**Decided.** Administrators can approve or correct conflicting Cyrillic spellings and proposed English translations independently. These decisions apply to supplemental grower names only. Preserve the AVSA listing, source proposals, grower-owned labels and community contributions. An administrator's review does not imply AVSA approval.

**Prototype for review.** Queue differing Cyrillic pairs and English proposals marked “Possibly:”. Record the reviewer, time, original proposal and successive decisions. An approved name replaces the suggestion in grower displays and label options. Keep original Cyrillic spellings searchable for handwritten labels. A changed proposal requires fresh review. Use the existing admin role for this prototype.

### CAT-014 — Creating and editing cultivars

**Decided.** Keep Cancel and the primary action (Add to Catalog or Save Changes) visible while scrolling through the cultivar form. Show an unsaved changes indicator when editable fields differ from the initial values. Disable saving until something changes and clear the indicator if all changes are reversed. Warn before leaving with unsaved edits. A failed save preserves the draft and shows the error alongside the actions. Community photo uploads are separate from these edits.

### CAT-015 — Community photo submissions

**Decided.** Accept single JPEG, PNG or WebP photos up to 5 MiB. Keep optimized images within 1600 × 1600 pixels and discard originals. Require explicit permission to display a submission. Hold new submissions for review before displaying them in galleries, covers, or offline catalog data. Preserve existing published contributions. Keep private collection material separate (COL-007).

**Prototype for review.** The contributor and administrators can see pending images. Contributors can withdraw them in Settings. Administrators approve or delete submissions in the dashboard. Approval can fill an empty cover. It preserves community attribution and does not confer official status.

### CAT-016 — Community review limits

**Decided.** Allow one editable review per account per cultivar. Allow 10 new reviews per rolling 24 hours, or 25 with full catalog access. Edits do not consume a submission. Deleting a review does not refund one.

## Open areas

- Exact lifecycle for submission, review, correction, approval, and publication
- Handling sports as separate cultivar identities and `sport_of` relationships
- Duplicate merge/redirect workflow
- Public visibility of historical official versions
- Withdrawal, invalidation, obsolete, and duplicate statuses
- Registration documents and official evidence retention
