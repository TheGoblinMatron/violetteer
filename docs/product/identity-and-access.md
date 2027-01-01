# Identity, accounts, and product access

Status: **Account ownership decided; remaining details proposed**  
Last reviewed: 2026-08-18

## Recommendation

Use one shared platform account for AVSA digital products. Violetteer, registry operations, and future products authenticate through the same identity boundary, but each product owns its own domain data and receives only the capabilities and information it is authorized to use.

## Account ownership decision

**Decided.** The new platform will own its account and sign-in system for AVSA members and nonmembers. The existing AVSA website member area is not an authentication dependency for the platform or its launch.

The website member system may later provide membership verification through an API or other supported integration. If that proves unavailable or unreliable, membership can initially be verified through a manual process without changing account ownership or collection identity.

```text
Human or service
      ↓ authenticates
Shared platform account and identity boundary
      ├── AVSA membership link
      ├── role assignments
      ├── catalog entitlements
      └── organization relationships
             ↓ authorized APIs
       ┌─────┼──────────┐
       ↓     ↓          ↓
 Violetteer  Registry   Future Entries-style product
```

Products must not maintain unrelated copies of passwords, membership status, or global administrative flags. They reference the stable platform account ID and store only the product data they own.

## Terms

### Person

A real-world individual represented in AVSA data. A person may exist without a login—for example a historical hybridizer, deceased registrant, photographer, or applicant named in an archived document.

### Account

The actor that can sign in. It has a permanent opaque ID and lifecycle state. An account may be linked to one person, but `Person` and `Account` are not interchangeable.

### Authentication identity

The credential or external identity used to sign in, such as email/password, passkey, or an external identity provider. An account can have multiple authentication identities so changing an email or adding a sign-in method does not change ownership of collections or official actions.

### Product profile

User-controlled presentation within a product. A Violetteer grower profile contains display name, biography, avatar, and privacy choices. It is not the authoritative AVSA membership or registry person record.

### Membership link

A verified relationship between an account/person and the separate AVSA membership system. Store the external member identifier, verification source, relevant dates, and last verification result. Do not use an email match alone as permanent proof of membership.

### Role assignment

Authority to perform an action, scoped to a product, organization, or function. Examples include `registry_reviewer`, `registry_publisher`, `platform_support`, or a future club role. Roles do not imply paid catalog access.

### Entitlement

Permission to use paid or granted content for a period of time. Examples include catalog subscription, beta access, complimentary transition access, or a future organizational grant. Entitlements do not imply administrative authority.

### Organization relationship

A dated relationship between an account and an organization such as AVSA or a club. This supports future officer reassignment without shared accounts. It is not needed for the first collection release beyond possible AVSA membership linkage.

## Data ownership

### Shared identity and access boundary

Owns:

- Accounts and account lifecycle
- Authentication identities and sessions
- Account recovery and security events
- Links between accounts and person records
- AVSA membership verification snapshots
- Role assignments and their scopes
- Entitlement grants and expiration
- Organization relationships
- Service/client identities for non-human API consumers
- Security and access audit events

### Violetteer

Owns:

- Grower profile and privacy settings
- Collections, wishlists, NOIDs, notes, tags, locations, and personal photos
- Product preferences and onboarding state
- Collector-facing publication choices for community contributions

Every record uses the stable platform `account_id`; Violetteer does not own the login credential.

### Registry operations

Owns:

- Applications, protected applicant snapshots, evidence, reviews, decisions, and publication operations
- Registry-specific work assignment and workflow state

It uses shared account roles to decide who may act. Historical applicant and hybridizer people may exist without accounts. Official history should retain an actor reference or approved audit snapshot if the acting account is later disabled.

### Future Entries-style product

Owns club and show data. It may later use shared accounts, organization relationships, and scoped officer roles. This future need should not enlarge the first collection schema.

## Proposed core records

```text
Person
Account
AccountPersonLink
AuthenticationIdentity
Session
MembershipVerification
RoleAssignment
EntitlementGrant
Organization
OrganizationRelationship
ServiceClient
AccessAuditEvent
```

Product databases reference `Account.id` and, when needed, `Person.id` or `Organization.id` through supported identifiers. They do not join directly across production databases; services resolve relationships through supported APIs.

## Product access flow

1. A user signs in through the shared identity boundary.
2. The identity service establishes the account, session, and security context.
3. The product calls the platform API using that session.
4. The API evaluates relevant roles, entitlements, record state, and field classification.
5. The product receives only the data and actions allowed for that request.

First-party products receive no bypass around authorization. Browser code must not decide whether a user is paid or whether an official field may be edited.

## Smallest shippable product

The first collection release needs only:

- `Account`
- At least one `AuthenticationIdentity`
- Session/account recovery support
- `EntitlementGrant`
- Violetteer product profile
- Collection and wishlist records keyed by `account_id`
- A minimal role assignment for platform support, if administration is required

`Person`, membership verification, registry roles, and organization relationships can be introduced behind the same stable account ID as their workflows become buildable. The schema should reserve the conceptual separation without implementing every future table on day one.

## Privacy and lifecycle rules

- [ACC-010](requirements/access-and-entitlements.md#acc-010--verification-and-disposable-preview-sign-ups) covers verification retries and the narrow exception for disposable preview sign-ups.
- Login email is private account data and is not automatically a public profile field.
- Product display name is not proof of legal identity or AVSA membership.
- Disabling an account prevents sign-in without silently deleting official audit history.
- Personal collections require an export and deletion policy before public launch.
- Registry evidence and applicant contact details require more restrictive access than ordinary profile data.
- Support access and any impersonation-like capability must be explicit, time-limited where practical, and audited.
- Shared household, committee, or club credentials should not be used.

## Open decisions

- Which managed or self-operated authentication implementation the platform will use
- How an account is linked to an AVSA membership record when names or emails differ
- Whether one person may intentionally maintain multiple accounts and how they may be merged
- Minimum age and guardian policy, if minors may create accounts
- Account deletion, retention, and anonymization rules
- Exact registry and support roles and who may grant or revoke them
- Whether Violetteer and AVSA share branding and sign-in presentation
