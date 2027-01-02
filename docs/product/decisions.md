# Product decision log

Last reviewed: 2027-01-02

| ID | Status | Decision | Rationale |
|---|---|---|---|
| PD-001 | Decided | Collection and wishlist management is the product's daily-use core. | Most casual users primarily need to know what they own or want. |
| PD-002 | Decided | New accounts receive a collection and wishlist automatically. | The core workflow should require no setup. |
| PD-003 | Decided | Cultivar identity and a user's personally tracked plant are separate records. | Personal notes, history, and NOIDs must not modify the catalog. |
| PD-004 | Decided | `RecNum` is legacy provenance, not a permanent cultivar identity. | It is an artifact of the First Class database. |
| PD-005 | Decided | Every imported cultivar receives a new permanent platform identifier. | Stable identity must outlive source-system row numbers and status changes. |
| PD-006 | Decided | A recognized unregistered listing may later become registered without changing cultivar identity. | Standing changes; identity does not. |
| PD-007 | Decided | Registrar judgment controls inclusion of recognized-but-unregistered plants in the MVL. | This reflects current AVSA practice. |
| PD-008 | Decided | Official names remain as published until an approved official correction. | Search assistance must not silently rewrite authoritative data. |
| PD-009 | Decided | User-entered synonyms are informal search aliases, not co-equal official names. | They improve discovery without implying AVSA authority. |
| PD-010 | Decided | Original-script, transliterated, and translated names should be modeled distinctly. | International plants may circulate under any of these labels. |
| PD-011 | Decided | A NOID is a personal plant without a catalog relationship and is not globally surfaced. | Uncertainty should not create provisional public catalog records. |
| PD-012 | Proposed | Verified hybridizers may publish clearly unofficial cultivar pages and supplemental notes. | Delegated stewardship enriches the catalog without transferring control of AVSA fields. |
| PD-013 | Decided | Account identity, administrative roles, AVSA membership, and paid catalog entitlements are separate concepts. | One changing status must not accidentally grant or revoke unrelated authority. |
| PD-014 | Decided | Initially offer one paid catalog subscription with member and nonmember pricing. | A single product reduces launch and migration complexity. |
| PD-015 | Decided | Paid access is individual and account-based, with reasonable multi-device use. | Avoid device-bound keys and shared club passwords. |
| PD-016 | Decided | Existing First Class and Entries customers receive a complimentary 12-month catalog subscription immediately after their purchased update period ends. | Customers keep all the time they paid for and get a full year to try the new catalog, covering six of AVSA's two-month update cycles. |
| PD-017 | Decided | A manually assisted beta and customer transition is acceptable. | Current user volume is low enough that imperfect legacy records need not block launch. |
| PD-018 | Decided | The recovered First Class SQLite data is an initial import source, not automatically the definitive registry. | Available sources are fragmented and may later conflict with registrar data. |
| PD-019 | Decided | Violetteer is a reference prototype; a production platform may be built separately and migrate selected concepts/data. | Neither the current frontend nor schema should constrain the intended product. |
| PD-020 | Proposed | Club capabilities should attach to named officers' personal accounts, not a shared login or club laptop. | This improves security, continuity, and device flexibility. |
| PD-021 | Decided | The AVSA data platform and Violetteer collector product are separate logical products connected through a supported API. | Catalog authority, entitlements, and publication rules must support multiple clients without being coupled to one frontend. |
| PD-022 | Decided | The Violetteer frontend will be redesigned from collector journeys rather than visually reskinning the prototype component tree. | The current UI is useful evidence but is not the desired product experience. |
| PD-023 | Proposed | Registry administration and club/show operation use separate workspaces while sharing accounts, platform services, and an appropriate design system. | Specialized operational tools should not burden the everyday collector navigation. |
| PD-024 | Decided | Entries-style club, show, judging, award, competition-card, and offline show functions are a separate later product area; registry maintenance has higher priority. | Show operations should not expand or delay the smallest collector product or the authoritative registry foundation. |
| PD-025 | Decided | The new platform owns a shared account and sign-in system for members and nonmembers; the existing AVSA member area is only a possible membership-verification integration. | Authentication and collection ownership must not depend on an external system that may not provide a usable or reliable integration. |
| PD-026 | Decided | Preserve the published listing and offer available Cyrillic and English forms for search, identification and personal labels. | Handwritten labels can use different scripts or the translated meaning of the same name. |
| PD-027 | Decided | Administrators can approve or correct conflicting Cyrillic spellings and proposed translations independently as grower names. | Growers need reliable supplemental names while official corrections remain subject to AVSA review. |
| PD-028 | Decided | Offer opt-in read-only [offline collector access](requirements/offline-access.md) through the verified subscription end. | Collectors need reliable lookup where connectivity is poor. Optional thumbnails keep storage under user control. Server verification on return preserves account boundaries. |
| PD-029 | Decided | Grant one provisional year per account from redemption of a First Class password expiring within 24 months on either side of the current month (ACC-009). | Customers expected to keep their local catalog indefinitely. The FTP outage has disrupted updates during the move to subscription access. Recent and upcoming expirations give growers a way to continue while purchase records are reconciled. |
| PD-030 | Decided | Track missing catalog thumbnails separately from failed offline downloads (OFF-003). | Collectors cannot repair a missing catalog file. Skip thumbnail 404s for this run and check again on the next sync so a repaired file can be saved automatically. |
| PD-031 | Decided | Offer verification retries and restrict preview resets to administrator-confirmed, empty, unverified test sign-ups (ACC-010). | Lost links should be recoverable. A bounced test registration can block repeated sign-up testing, while a verified account can carry history and subscription rights. |
| PD-032 | Decided | Offer offline access and download choices directly in the header sync panel as well as Settings (OFF-001). | Collectors can adjust downloads and check progress without losing their place. Wait for mode selection to settle so quick changes do not repeatedly clear and download photos. |
| PD-033 | Decided | Keep cultivar edit actions visible and indicate unsaved changes (CAT-014). | Editors can correct a single field without scrolling past unrelated fields and photos. Explicit saving gives them a chance to review catalog changes. |
| PD-034 | Decided | Return visitors to the protected page they requested after sign-in (ACC-011). | A bookmark or shared link should still reach its destination when a session expires. |
| PD-035 | Decided | Use consistent save actions for cultivar, list and profile forms (CAT-014, COL-011, ACC-012). | People editing one field should see how to save it and whether their changes are pending, even on a phone. |
| PD-036 | Decided | Require sign-in by default and explicitly identify public pages (ACC-011). | A new page should automatically bring visitors back after sign-in without requiring a separate return-path entry or a sign-in prompt. |
| PD-037 | Decided | Reserve one permanent `Wishlist` per account and allow deletion of every other list, even when populated (COL-001, COL-011). | Catalog actions and offline sync need a stable wishlist. Removing a grouping must preserve the collector’s plant history. |
| PD-038 | Decided | Group named collections in a gallery and keep Wishlist separate (COL-012). | A tab per collection crowds out navigation as a collection grows. A labeled New collection action distinguishes creating a group from adding plants. |
| PD-039 | Decided | Summarize memberships on cultivar details and manage them in a searchable picker (COL-013). | Showing every collection obscures where a plant belongs. A single note editor makes clear that the note follows the personal plant across lists. |
| PD-040 | Decided | Limit community photo bytes, counts and upload rates (ACC-013), and review submissions before publication (CAT-015). | Open registration creates storage and moderation risks. Separate limits protect processing capacity and preserve collector history through changes in paid access. |
| PD-041 | Decided | Add account and mail controls (ACC-014), personal record ceilings (COL-014) and review limits (CAT-016). | Photo limits alone leave database growth, account abuse and outbound email costs unbounded. Reversible controls preserve collector history and let admins respond without deleting accounts. |
| PD-042 | Decided | Keep sign-in and collection drafts available during a single inline retry countdown (ACC-014, COL-011). | Conflicting errors led users to change valid names. A visible wait and manual retry preserve intent without repeating writes or sending passwords automatically. |
| PD-043 | Decided | Offer optional passkeys alongside email and password for all accounts (ACC-015). | Growers can sign in with a device they already use without a messaging provider or a separate code app. Password access keeps accounts usable after device loss. |
| PD-044 | Decided | Separate session checks from sign-in limits and recover transient failures in place (ACC-016). | Background tabs sharing a request budget could lock growers out and discard drafts. Pausing changes preserves work while the server is unreachable. |
| PD-045 | Decided | Restrict public counts to visible plants, label self-reported membership and allow only HTTPS profile links (COL-006, ACC-012). | Aggregate counts can reveal private activity. Growers cannot verify their own membership. Requiring HTTPS keeps profile links from sending visitors over an unencrypted connection. |
| PD-046 | Decided | Refresh untouched tabs after a verified app update and offer reload in active tabs (OFF-005). | A cached app can hide fixes even after a deployment. Background checks keep offline startup available and let growers finish work before reloading. |

## Open decisions

- Exact subscription price and renewal behavior
- Initial public/member/paid visibility choices for collections and wishlists
- Whether printing is entirely paid or includes a limited free option
- Detailed registry correction and publication workflow
- Club officer privileges and organizational entitlements
- Show rules, judging model, offline multi-device behavior, and conflict handling
- Reporting, appeals and moderation policy beyond initial community photo review, and scope for public grower notes
