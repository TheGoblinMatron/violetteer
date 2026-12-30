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

### CAT-005 — Official corrections

**Decided.** Known or suspected misspellings in official records remain displayed until the registration committee approves a correction. Search or authoring tools may suggest a correction without changing the official value.

### CAT-006 — NOIDs

**Decided.** A NOID is a personal plant with no catalog relationship. It is not a provisional cultivar, does not notify registry officials, and is not globally searchable. A user may later link it to a cultivar without losing personal history.

### CAT-007 — Search

**Decided.** Signed-in users should be able to find cultivars through intelligent name search, including official names, translations, transliterations, accepted aliases, and common label variants. Matching through an alias must still present the official name as authoritative.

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

## Open areas

- Exact lifecycle for submission, review, correction, approval, and publication
- Handling sports as separate cultivar identities and `sport_of` relationships
- Duplicate merge/redirect workflow
- Public visibility of historical official versions
- Withdrawal, invalidation, obsolete, and duplicate statuses
- Registration documents and official evidence retention
