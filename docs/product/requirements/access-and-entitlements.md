# Access and entitlements

Status: **Initial consumer policy decided**  
Last reviewed: 2027-01-02

## Model

Keep these independent:

- **Account:** who the person is
- **Role:** what the person may administer or manage
- **AVSA membership:** verified organizational relationship used for eligibility or pricing
- **Entitlement:** paid or granted access to restricted catalog content
- **Temporary beta access:** transitional access with its own source and expiration

An expired subscription must not revoke an administrative role, and an AVSA role must not implicitly grant paid personal access unless policy explicitly says so.

## Initial capability matrix

| Capability | Visitor | Free account | Paid account |
|---|---:|---:|---:|
| Landing/editorial content | Yes | Yes | Yes |
| Search by name, translation, or alias | No | Yes | Yes |
| Official name | No | Yes | Yes |
| Registration number, when applicable | No | Yes | Yes |
| Remaining MVL fields | No | No | Yes |
| Official catalog photos | No | No | Yes |
| Collection and wishlist | No | Yes | Yes |
| Personal CSV import/export | No | Yes | Yes |
| Custom personal-label printing | No | No | Yes |

This is the confirmed initial direction; specific preview and printing policy may be refined later.

Competition-card and show-document printing belong to the separate later Entries-style product area and are not included in this matrix.

## Requirements

### ACC-001 — One initial paid product

**Decided.** Start with one catalog subscription. AVSA members and nonmembers may pay different prices for the same features.

### ACC-002 — Individual access

**Decided.** Paid access attaches to an individual account rather than a computer or shared passcode. Reasonable use on several personal devices should be supported.

### ACC-003 — Expiration behavior

**Decided.** When paid access expires, personal collections, wishlists, notes, photos, links, and history remain intact. Restricted MVL fields and official photos return to the free view.

### ACC-004 — Membership verification

**Proposed.** Verify AVSA membership through an external membership-system integration. Cache the member identifier, verification state, membership expiration when available, last verification time, and source so a temporary integration outage does not cause abrupt access or pricing changes.

### ACC-005 — Transition entitlement

**Decided.** Existing First Class and Entries customers retain access through the end of their purchased update period. A complimentary 12-month catalog subscription begins immediately afterward.

### ACC-006 — Manual exceptions

**Decided.** Beta eligibility and ambiguous legacy claims may be handled manually. Every manually granted entitlement should record who granted it, when, for how long, its source, and the reason.

### ACC-007 — Clubs

**Proposed for later.** Club capabilities should attach to named officers' personal accounts and be reassignable when officers change. Do not require a shared account, shared password, or club-owned laptop. Club-purpose access need not equal a complimentary full personal subscription.

### ACC-008 — Platform-owned accounts

**Decided.** The new platform owns accounts and sign-in for members and nonmembers. The existing AVSA website member area is not required for authentication or launch. It may later be integrated as a membership-verification source; manual verification remains an acceptable fallback.

### ACC-009 — Provisional First Class access

**Decided.** A signed-in grower may claim one provisional year of full catalog access with a First Class update password whose expiration month falls within 24 months before or after the current month, inclusive. The year begins when the account redeems the password. Multiple growers may use the same password. Repeated claims cannot extend or reinstate the grant.

The grant is separate from verified purchases and the ACC-005 transition. It does not establish membership, change roles, or subtract time from a verified subscription. ACC-003 applies when the last active grant expires.

### ACC-010 — Verification and disposable preview sign-ups

**Decided.** A person waiting for email verification can request another link after signing up, after entering the correct credentials or from a failed verification link. Preserve the intended destination. A resend request must give no indication of whether the address is registered or verified.

Only a verified administrator in private preview may reset a disposable sign-up. Require an explicitly approved address, an empty, unverified account and confirmation of the exact account. Preserve verified accounts, privileges, membership, grants, private data and contributions. A reset allows a fresh registration. General account deletion and retention policy remains open.

### ACC-011 — Return after sign-in

**Decided.** Pages require sign-in by default. Send signed-out visitors directly to sign-in unless the page is explicitly public. After sign-in, return them to the requested application page with its query and fragment intact. Apply the usual role, ownership and access checks. Catalog links with a search, filter, sort or page selection require sign-in. Keep the landing page, public profiles and account entry and recovery pages available without signing in. After successful email verification without an active session, open sign-in with the original destination.

### ACC-012 — Profile edits

**Decided.** Accept only HTTPS links for websites and Facebook profiles and suppress unsafe legacy links on public profiles. Identify grower-entered AVSA membership as self-reported. It grants no permissions or catalog access. Verification remains separate under ACC-004.

**Decided.** Keep profile save and cancel actions visible within the profile form. Indicate unsaved changes, warn before leaving with them and preserve edits after a failed save. Saving establishes the new baseline for further edits. Avatar uploads, offline settings and access claims remain separate actions.

### ACC-013 — Personal photo storage

**Decided.** Require a verified account. Allow five community submissions during the first 24 hours after verification, then apply the usual rolling 24-hour limit. Count pending and published photos against both storage limits. Measure the optimized image and thumbnail together. Keep one replaceable avatar separately. Use a separate administrative archive budget.

| Account | Stored bytes | Photos | Submissions per 24 hours | Upload attempts per minute |
| --- | ---: | ---: | ---: | ---: |
| Free | 100 MB | 500 | 25 | 5 |
| Full catalog access | 1 GB | 5,000 | 200 | 15 |

Show usage in Settings and warn at 80% of either limit. Block uploads that would exceed either limit. Preserve access and deletion when a grant ends, even above the lower limits (ACC-003). Deletion restores storage and photo slots without restoring daily submissions. Apply network limits to registrations and uploads, and bound text fields.

**Prototype for review.** Active catalog grants qualify for the higher tier, including ACC-009. Use decimal storage units. Avatar replacements share the minute limit. Budget 10 GB and 50,000 photos for archive uploads.

### ACC-014 — Account abuse controls

**Decided.** Limit failed password sign-ins by account and network. Limit verification and password reset messages per recipient and across the service. Keep responses generic when suppressing delivery. Limit authenticated application writes to 60 per minute for free accounts and 120 with full catalog access.

When sign-in or a collection save is throttled, show one inline countdown and keep entered values editable. Prevent resubmission until the wait expires. Never retry automatically or persist a password for this purpose.

Verified administrators can pause and resume new registrations without interrupting existing sign-ins. They can suspend and restore non-administrator accounts. Record each change with actor, time and affected account when applicable. Suspension revokes sessions and prevents new ones. Preserve personal records and require a fresh sign-in after restoration. See the [operating guide](../../storage-and-rate-limits.md).

### ACC-015 — Optional passkeys

**Decided.** Any signed-in grower can add and remove passkeys in Settings. Require a recent sign-in to register a passkey and device verification to register or sign in with one. Passkey sign-in opens the same account and follows ACC-011. Email and password sign-in and password recovery remain available to everyone, including administrators. Enrollment is optional and does not change access or require a second step after a password.

### ACC-016 — Recover interrupted session checks

**Decided.** Session checks have a separate request budget from sign-in. Retry temporary failures automatically and respect server cooldowns. Preserve open drafts and the current page while the same verified session and permissions remain valid. Pause changes and administrative actions until verification succeeds. Show a persistent notice for sustained interruptions and a recovery screen on startup when there is no usable session or [offline copy](offline-access.md). Never replay a submission.

Clear private views on confirmed loss of access or account change. Preserve the intended destination for sign-in under ACC-011. A failed check never extends session or subscription deadlines. OFF-002 and OFF-004 still govern downloaded records.

## Legacy distinction

The current system is a perpetual local catalog snapshot with time-limited updates. The proposed system is active/inactive service access: an expired user retains personal data but loses restricted catalog details. This difference must be disclosed clearly during transition.

For [offline collector access](offline-access.md), the last verified subscription end limits access to paid content. Verify changes on reconnect. Time since last connection imposes no additional deadline.
