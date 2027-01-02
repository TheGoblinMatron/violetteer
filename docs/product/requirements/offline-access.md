# Offline collector access

## OFF-001 — Opt in on this device

**Decided.** Any account can enable offline access in a browser. Installing the web app is optional. Let collectors change the same device settings from the header cloud panel and the Settings page without leaving their current view. Offer Data only, plus Data and listing photos when permitted. Show the selected mode immediately and apply only the final choice after a brief pause. Applying Data only removes saved thumbnails immediately. Turning offline access off removes all offline downloads. Neither action changes server records.

## OFF-002 — Browse the last complete copy

**Decided.** Keep online browsing available during setup. Download the catalog, personal records, lists and wishlist first. After that, allow startup, search, filters and detail views without a network response. Refresh in the background on open, reconnect or Sync now. An interrupted refresh preserves the previous usable records. Editing requires a connection. Queuing changes for later replay belongs to future work.

Sync existing personal records, private notes and retained history. Keep NOIDs private and out of catalog search. Exclude personal photos. Fields for growing location and additional ownership history can join the versioned contract when available.

## OFF-003 — Show progress and recover

**Decided.** Keep a header status indicator with an expandable panel. Distinguish connectivity from readiness. Download primary listing thumbnails progressively, with placeholders until available. Never substitute full-size files for missing thumbnails in a download. Count only listings with a dedicated thumbnail URL toward readiness. Report listings without a thumbnail separately from failed downloads. Treat an HTTP 404 for a listing thumbnail as missing for that sync. It does not block readiness or prompt a retry. Request it again on the next sync even if the inventory is unchanged. Resume interrupted downloads on reconnection. If storage fills, preserve completed work, show the error and let the user retry.

## OFF-004 — Account access

**Decided.** Enforce [account permissions](access-and-entitlements.md) before downloading or showing data. Normalized aliases and translations may be downloaded for CAT-007 search. Free results display only official names and registration numbers. The last verified subscription end is the offline deadline. On expiry show the free view while preserving personal data. Verify changes when connected.

Explicit sign-out immediately removes personal data and local access, even offline. Keep reusable catalog records and images. Verify the next account online before use. Application checks protect the interface. The browser profile can inspect retained catalog files and search keys because there is no additional encryption.

## OFF-005 — App updates

**Decided.** Check for new releases in the background when opening the app, returning to it or reconnecting. Keep the last complete app available during updates and network failures. A release must pass integrity checks for all app files before activation. Preserve downloaded records and photos across releases.

Untouched tabs can load the completed update automatically. After interaction or during sign-in and recovery, offer a normal reload so the grower can save work first. Never force a reload over a draft.
