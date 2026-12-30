# Source: Plan violet database platform

Source task: `codex://threads/01a010f9-454e-7831-925b-78b6da6e34bd`  
Imported into project documentation: 2026-08-18

## Purpose of this record

This file records the provenance and scope of the planning conversation used to create the product documents in this directory. It is not itself the canonical requirements specification; the normalized requirements and decisions are linked below.

## Topics captured

- AVSA's approximately 20,000 registered and recognized-unregistered cultivar listings
- First Class, Entries, FCViewer, and their manual catalog-update/passcode process
- Collection and wishlist management as the core user experience
- Separation of cultivar identity, personal plants, registry records, and community contributions
- Cultivar naming, aliases, transliteration, translation, NOIDs, duplicates, sports, and corrections
- Verified hybridizer claims and supplemental content
- Free and paid catalog access, AVSA member pricing, expiration, and legacy-customer transition
- API-first architecture and future offline show operation
- Legacy data recovery, provenance, staging, and reconciliation
- Source-code governance and organizational continuity
- Assessment of the existing Violetteer application as a reference prototype

## Normalized outputs

- [Product vision](../product-vision.md)
- [Decision log](../decisions.md)
- [Collections and wishlists](../requirements/collections-and-wishlists.md)
- [Catalog and registry](../requirements/catalog-and-registry.md)
- [Access and entitlements](../requirements/access-and-entitlements.md)
- [Migration and legacy context](../requirements/migration-and-legacy.md)

## Related external artifacts

The source task also created an AVSA Notion project containing discovery pages, requirements, decisions, tasks, a source-code governance policy, and a GitHub organization setup checklist. Those artifacts were used as context in the conversation. They have not been exported wholesale into this repository; product-relevant conclusions were normalized here so repository work does not depend on external access.

## Caveat

Statements labeled proposed, reportedly, likely, or open in the source conversation remain non-authoritative. Counts and details observed from external legacy files should be reverified from accessible source files before they drive migrations or production logic.
