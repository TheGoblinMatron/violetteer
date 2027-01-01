# Violetteer product documentation

This directory is the canonical, version-controlled description of the intended AVSA next-generation violet platform.

## Start here

- [Product vision and boundaries](product-vision.md)
- [Platform and product boundaries](platform-boundaries.md)
- [Identity, accounts, and product access](identity-and-access.md)
- [Product decisions](decisions.md)
- [Collection and wishlist requirements](requirements/collections-and-wishlists.md)
- [Catalog, identity, and registry requirements](requirements/catalog-and-registry.md)
- [Access and entitlement requirements](requirements/access-and-entitlements.md)
- [Offline collector access](requirements/offline-access.md)
- [Migration and legacy-system context](requirements/migration-and-legacy.md)
- [Source conversation record](sources/codex-thread-01a010f9.md)

## Authority

Requirement labels have these meanings:

- **Decided** — confirmed product direction; implementations should conform.
- **Proposed** — recommended direction that still needs stakeholder confirmation.
- **Open** — intentionally unresolved.
- **Later** — desired direction, but not part of the initial release.

When documents conflict, use this order:

1. The user's explicit instruction in the current task
2. A newer **Decided** requirement in this directory
3. Older product decisions in this directory
4. Historical design and implementation plans under `docs/superpowers/`
5. Existing prototype behavior

## Documentation model

These files describe observable behavior and product policy. Architecture decisions, implementation plans, and transient task notes should remain separate. When a product decision changes, update the relevant requirement and preserve meaningful rationale in `decisions.md`.
