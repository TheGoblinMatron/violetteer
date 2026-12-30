# Platform and product boundaries

Status: **Working architecture direction**  
Last reviewed: 2026-08-18

## Decision in plain language

The AVSA data platform and the Violetteer collector product are related, but they are not the same thing.

- **AVSA data platform:** owns authoritative data, identity, permissions, entitlements, publication, history, imports, and the supported API.
- **Violetteer:** a user-facing collector experience that uses the API for cultivar discovery and manages collection workflows through supported application services.
- **Other clients:** registry administration, club/show tools, offline clients, and future mobile or approved third-party experiences also use the API.

Violetteer must not be the only place where catalog rules exist, and it must not access production database tables directly.

```text
Legacy and official sources
          ↓
Import and reconciliation pipeline
          ↓
Canonical AVSA data platform
          ↓
Versioned, entitlement-aware API
   ↙          ↓           ↘
Violetteer  Registry UI  Show/offline clients
```

## Ownership by layer

### Canonical data platform

Owns:

- Permanent cultivar identity
- Official and recognized listing versions
- Names, aliases, translations, and transliterations
- Provenance, evidence, imports, merges, and redirects
- Publication status and catalog releases
- People, organizations, hybridizer profiles, and verified relationships
- Accounts, roles, AVSA membership verification, and paid entitlements
- Audit history
- Media metadata and authority classification
- Stable API contracts and offline synchronization feeds

The platform provides a shared account and access boundary to every first-party product. Product records reference stable account identifiers; individual products do not own passwords or duplicate global membership, role, and entitlement state. See `identity-and-access.md`.

Does not own:

- Violetteer's visual navigation or page composition
- Product-specific presentation copy
- Browser-only interface state
- A single client's assumptions about how catalog data is displayed

### Violetteer product

Owns:

- Collector-oriented navigation and visual design
- Collection and wishlist journeys
- Personal notes, tags, locations, history, and privacy controls
- User-facing search and discovery composition
- Grower profiles and community contribution experiences
- Personal label and collection-export workflows exposed to collectors
- Product-specific onboarding, empty states, guidance, and accessibility

Violetteer consumes stable API resources and capabilities. It must not infer paid access from raw database fields, duplicate publication rules, or depend on Prisma-generated structures as its public contract.

### Registry operations product

Owns the official-facing experience for review queues, evidence, proposed corrections, approval, version comparison, publication, and release preparation. It may share a design system and account system with Violetteer without being embedded in the collector navigation.

### Entries-style club and show product

This is a separate, later product area. It owns club administration, show configuration, entries, judging, awards, competition-card printing, local/offline operation, and synchronization. Club privileges attach to named accounts and organizations rather than shared credentials. Its future needs should inform stable platform identifiers and API boundaries without expanding the first Violetteer or registry releases.

## API boundary requirements

- Clients use explicit versioned contracts rather than production table shapes.
- API responses expose permanent public identifiers, not database row IDs as durable identity.
- Authorization, field-level entitlement, and publication checks occur server-side.
- First-party clients receive no privileged shortcut around paid-content rules.
- API resources separate official assertions, hybridizer content, community content, and private personal data.
- Catalog release and incremental-sync resources are deliberate contracts, not copied database files.
- Changes include compatibility policy, machine-readable schemas, and migration notes.

## Repository direction

The long-term implementation may use one repository or several. The critical requirement is logical separation, not the number of Git repositories.

A suitable initial structure for a new platform would be:

```text
apps/
  violetteer-web/
  registry-admin/
  show-client/
services/
  platform-api/
packages/
  api-contracts/
  domain/
  design-system/
  test-fixtures/
tools/
  catalog-import/
docs/
```

This is a proposed implementation shape, not a technology commitment. The first proof should validate boundaries and user experience before a production migration.

## Frontend direction

The new Violetteer frontend should be designed from the collector's mental model rather than restyling the current component tree.

### Experience goals

- Feel welcoming, botanical, calm, and credible rather than like a generic administration dashboard.
- Make “Do I have this?” and “Do I want this?” immediate from search results and cultivar pages.
- Keep casual use extremely simple while revealing power-user detail progressively.
- Make official AVSA information visually distinct from grower notes and hybridizer contributions.
- Treat photography as meaningful content while supporting records that have no photo.
- Work well on phones at meetings, sales, and greenhouses as well as desktop screens.
- Provide strong loading, empty, error, expired-access, and offline states.
- Meet accessible color contrast, keyboard navigation, focus, text scaling, and reduced-motion expectations.

### Initial information architecture

- **Discover:** search and browse cultivars
- **My Plants:** collection, wishlist, history, tags, and locations
- **Print & Export:** personal labels and collection exports according to entitlement
- **Community:** public grower material when this feature is ready
- **Account:** profile, privacy, membership verification, and subscription

Registry administration and show operation should be separate workspaces, not permanent items in every collector's navigation.

## Prototype reuse policy

Carry forward validated concepts, data-cleaning knowledge, and behavioral test cases. Reuse production code only after reviewing it against the new domain and API boundaries. Do not move prototype React components into the new frontend merely because they already exist.

The prototype remains useful for:

- Evaluating current workflows and usability problems
- Comparing proposed frontend behavior
- Profiling legacy data and extracting import rules
- Identifying migration fields for existing user data
- Creating regression examples for search, lists, printing, and photos

## First architecture milestone

Produce a boundary proof—not a feature-complete rewrite—that demonstrates:

1. A versioned API contract for cultivar search and compact cultivar detail
2. A collector-facing frontend prototype built against that contract
3. Separate account role and catalog-entitlement checks
4. Collection and wishlist actions without direct database coupling
5. Clear visual treatment for official, hybridizer, community, and private content
6. A documented path for later registry and offline clients

## Open decisions

- Whether the new implementation begins in this repository, a new sibling repository, or an AVSA-owned organization repository
- Technology choices for the platform API and frontend
- Whether collection data belongs to the shared platform API or a separately deployable product service
- Exact design language, brand relationship to AVSA, and degree of visual independence
- Initial API versioning and compatibility policy
