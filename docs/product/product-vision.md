# Product vision and boundaries

Status: **Decided direction**  
Last reviewed: 2026-08-18

## Purpose

Build the next generation of software for the African Violet Society of America (AVSA), violet collectors, growers, hybridizers, and registry officials.

The current product direction succeeds the catalog and collection capabilities of First Class and FCViewer while establishing an AVSA-controlled database, versioned API, modern collector experience, and registry-maintenance tools.

Entries-style capabilities—club administration, shows, entries, judging, awards, competition cards, and show-site offline operation—are a separate, later product area. The shared platform should avoid blocking that future work, but the Violetteer and registry milestones do not depend on delivering an Entries replacement.

## Product center

The daily-use core is helping collectors track their collections and wishlists. Accurate cultivar discovery makes that experience possible. Registry operations are the next important institutional capability. Hybridizer workflows and broader social features extend the platform but should not distort the simple collector experience.

Priority order:

1. Collection and wishlist management
2. Accurate cultivar search and identification
3. Personal labels and collection reports
4. Registry maintenance and approval tools
5. Hybridizer publishing, claims, and notes
6. Broader social features
7. Separate Entries-style club and show product, including competition cards and offline operation

## Product principles

- **Simple first, expandable later.** A casual collector should be able to search for a cultivar and mark that they grow it without configuring an inventory system.
- **Authority must be visible.** Official AVSA facts, hybridizer-supplied material, community contributions, and private user data are different kinds of information.
- **Personal history belongs to the user.** Losing paid access must not delete collections, wishlists, notes, photos, or history.
- **The API is a product boundary.** AVSA web, offline, mobile, and future approved clients should consume a stable, versioned interface.
- **Entries is a separate future product area.** Show operation without reliable internet remains an important future requirement, but it must not expand or delay the collector and registry milestones.
- **Legacy data is evidence.** Preserve and trace recovered sources; do not silently treat the most convenient copy as definitive.
- **AVSA must control continuity.** Source, documentation, service access, deployments, and recovery knowledge must not depend on one volunteer or personal computer.

## Intended product areas

- Public landing and editorial experience
- Catalog search and paid MVL detail access
- Personal collections, wishlists, notes, photos, and printing
- Clearly attributed community contributions
- Hybridizer profiles and limited stewardship
- AVSA registry and MVL review, correction, approval, and publication
- Versioned API and reproducible catalog releases

Separate later Entries-style product area:

- Club administration
- Shows, entries, judging, awards, and results
- Competition card and show-document printing
- Downloadable offline show application and synchronization

## Current implementation stance

The existing Violetteer codebase is a functional prototype and requirements laboratory. Useful concepts, import knowledge, workflows, and tests may be carried forward, but the current React components, Express routes, and Prisma schema are not presumed to be the production foundation.

Particularly valuable existing concepts include the separation of catalog `Plant` records from users' physical `UserPlant` records, catalog-linked and custom plants, list/archive lifecycles, photo provenance, privacy controls, printing, and legacy import-cleaning knowledge.

Major areas requiring deliberate redesign for the current direction include authoritative registry modeling, roles and permissions, paid entitlements, audit history, API versioning, and the frontend information architecture. Show management and offline show synchronization belong to the separate later Entries-style product area.
