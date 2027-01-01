# Migration and legacy-system context

Status: **Strategy decided; inventory incomplete**  
Last reviewed: 2026-12-31

## Known legacy ecosystem

- **First Class / FirstClass 2 / FirstClass for all:** local catalog viewer and label-printing software across legacy platforms.
- **Entries:** separate club show-entry software that consumes the locally updated First Class database.
- **FCViewer:** reportedly an iPhone client that downloads the same catalog, uses the same monthly passcode, and retains the last downloaded snapshot.
- Source, databases, releases, and credentials have historically been fragmented across personal drives and manual backups.

## Existing update-access mechanism

The legacy passcode represents an expiration month, not a person or purchase:

1. AVSA maintains a chronological list of passcodes hard-coded into every installation.
2. A secretary counts forward by the number of purchased months.
3. The customer receives the shared code for that expiration month.
4. Multiple customers expiring in the same month receive the same code.

Possession of a code therefore cannot prove customer identity or purchase ownership. Verified purchase migration still requires customer records, secretary records, receipts, or documented manual attestation. The [provisional year under ACC-009](access-and-entitlements.md#acc-009--provisional-first-class-access) can be granted separately based on a shared password alone after sign-in. Never import that claim as a verified payment or use it to determine the purchased update period.

## Recovered source evidence

Discovery in the referenced planning task found:

- A First Class SQLite database named `avml.db`, approximately 14 MB
- An `ml` table with 19,149 records
- Approximately 10,292 photo files and photo-mapping JSON
- This repository's catalog export with approximately 18,807 records
- Existing import code containing legacy encoding and cleanup knowledge

These counts came from prior discovery and should be reverified before implementation. The SQLite and CSV counts differ, proving that exports cannot be assumed to represent identical snapshots.

## Migration requirements

### MIG-001 — Preserve sources

**Decided.** Preserve immutable copies and checksums of every received source with origin, received date, and custodian metadata.

### MIG-002 — Raw staging

**Decided.** Import original rows into a raw staging area without destructive cleanup. Malformed or contradictory values remain available as evidence.

### MIG-003 — Normalize with new IDs

**Decided.** Normalize source rows into permanent platform cultivar identities. Retain legacy identifiers only as provenance.

### MIG-004 — Trace every import

**Decided.** Every imported value or assertion must be traceable to a named source and import batch.

### MIG-005 — Report exceptions

**Decided.** Produce reviewable reports for probable duplicates, missing required values, registration-number conflicts, date anomalies, type-code anomalies, and source-to-source differences.

### MIG-006 — Reconcile additional sources

**Decided.** Import later registration-committee data as an additional named source. Conflicts require review and must never silently overwrite recovered data.

### MIG-007 — Separate migrations

**Decided direction.** Treat authoritative catalog migration, official asset migration, customer-entitlement migration, and personal user-data migration as separate workstreams with different validation and approval standards.

## Continuity requirement

AVSA-controlled repositories and services must become the authoritative home for maintained software and operational documentation. No critical code, credential, database procedure, release method, or recovery knowledge may exist solely on one volunteer's computer or personal account.

The project should maintain setup, architecture, schema, import, publication, test, deployment, rollback, backup, restoration, onboarding, offboarding, and service-inventory documentation as those systems are created.
