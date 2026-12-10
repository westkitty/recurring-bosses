# Save format and transaction contract

The game stores one versioned profile in IndexedDB. The database name is `champion-lineage-v1`, database version is `1`, object store is `profile`, and the single profile key is `main`.

## Schema 1

```ts
type SaveData = {
  schemaVersion: 1;
  champions: Champion[];
  activeCampaign: Campaign | null;
  completedCampaignIds: string[];
};
```

`validateSave` rejects missing or unknown root fields and unsupported schema versions. It delegates build, campaign, and immutable champion validation to their shared authoritative validators. It does not silently migrate, repair, reset, or erase an incompatible profile.

A profile supports up to **1,000 historical champions**. Champion IDs, campaign IDs, and generation numbers must each be unique. Generation gaps are valid. Completion markers must contain exactly the champion campaign IDs, without duplicates. A direct parent must exist in the profile and have a lower generation; the direct parent set must match the historical opponents in the champion's recorded victories. Active campaign references must also resolve, and an already completed campaign cannot remain active.

## Public API

| Operation | Behavior |
| --- | --- |
| `openSaveStore()` | Opens or creates the database and returns a `SaveStore`. Storage failures are explicit errors. |
| `read()` | Reads and validates the current profile in a readonly transaction. An absent profile produces an empty schema-1 value without writing. |
| `setCampaign(campaign)` | Saves validated active progress while preserving every historical champion. A different active campaign must first be explicitly abandoned. |
| `setCampaign(null)` | Explicitly abandons active progress; historical champions and completion markers remain intact. The UI owns the user's abandonment decision. |
| `completeCampaign(campaign)` | Atomically creates one immutable champion and its completion marker, then clears the matching active campaign. Returns `{save, champion, created}`. |
| `exportJSON()` | Returns the entire validated profile as JSON. |
| `importJSON(text)` | Validates and merges records with current storage. It does not replace existing history or silently clear active progress. |
| `close()` | Closes this connection. Later operations reject until a new store is opened. |

Reads return detached values. Champion records are deep-frozen by the inheritance validator. Live combat actors must use separate mutable build copies.

## Completion and recovery

Completion requires a valid campaign with status `complete`, four completed bouts and four ordered, zero-based victory records. The campaign ID must match the currently active campaign unless that campaign already has a champion. Campaign identity, seed, start time, encounter schedule, and existing victory prefix cannot be changed by an update. Stale progress cannot overwrite later victories or turn a claimed reward back into an unclaimed reward.

The completion operation rereads the current profile inside a **readwrite transaction**. It allocates `max(existing generations) + 1`, constructs the champion from the actual completed build and recorded historical encounters, then writes the complete replacement profile as one IndexedDB record. The champion's deterministic ID is `champion-${campaign.id}` and its recorded creation timestamp comes from `campaign.startedAt` through the inheritance engine.

The promise resolves only on **transaction completion**, never merely when a `put` request reports success. Validation exceptions, quota failures and transaction aborts reject with explicit errors. An aborted transaction leaves the previous profile intact, including its active campaign, champions and markers.

Concurrent completion calls, including separate database connections, serialize on the same object store. The second transaction sees the first transaction's champion and returns it with `created: false`. Repeated completion returns the original immutable snapshot and does not clear a newer active campaign. There is no separate marker write that could succeed without its champion, or champion write that could succeed without its marker.

The store requires an active campaign and structurally valid completed records. It is a local game persistence boundary, not an anti-cheat server. The gameplay controller owns legitimate victory production; validation fixtures do not establish that a human or browser actually won those encounters.

## Import rules

Imports are limited to **5 MiB of UTF-8 JSON text**. Invalid JSON, unsupported schemas, invalid equipment, corrupt fingerprints, inconsistent markers and invalid references are rejected before a valid merged profile is written.

Records with new IDs are added. An existing champion ID is accepted only if the complete validated snapshot and fingerprint agree. A different snapshot with the same ID is rejected; it is never overwritten or renamed. Distinct IDs with a colliding generation are also rejected because automatic renumbering would alter immutable history. The merged history is ordered by generation.

Imported parents and active-campaign references may resolve against champions already stored locally. Reference validation therefore occurs against the complete merged profile. A missing reference after the merge is an error.

An imported active campaign is adopted only when there is no existing active campaign, or when the existing campaign has exactly the same ID and complete snapshot. A null imported active campaign leaves existing progress intact. Imports cannot replace a different active campaign, silently prefer one of two different checkpoints of the same campaign, or complete a current campaign by deleting its active record. Reimporting an identical export is idempotent.

## Storage boundaries and errors

IndexedDB belongs to the browser profile and origin. Local development, a published GitHub Pages origin, another device, and a different browser do not automatically share saves. Export/import provides deliberate transfer. Browser storage deletion or private-session expiry can remove local data; the game must not claim a successful save after a rejected storage operation.

The current schema has no migration from unknown versions. A corrupt existing record remains stored and produces a visible error path instead of being replaced by an empty profile. A version change closes the old connection so a later supported migration can proceed. Blocked database opening, unavailable IndexedDB, write failures, and closed connections all produce explicit errors for the UI to display.

## Verification

`tests/save.test.ts` uses `fake-indexeddb/auto` and explicitly labeled CPU fixtures. It verifies atomic completion, duplicate and concurrent completion, abort after request success, simulated quota failure, preservation of current progress, conflict rejection, bad references, strict schema checks, ten historical records, close/reopen restoration, and idempotent export/import.

Run:

```sh
npm test -- tests/save.test.ts
npm run typecheck
```

These tests supplement actual browser campaign, refresh, save and import checks. They do not replace genuine gameplay evidence or target-browser IndexedDB verification.

## Completed checkpoint consistency

A completed active campaign must contain the same ordered weapons and abilities as its fourth recorded victory. Validation rejects disagreement before any imported data is written. This check applies only to completed runs; normal between-bout equipment rewards remain valid. Champion schema version and fingerprints are unchanged.
