# Historical champion encounters — Phase 4

## Purpose and boundaries

[`src/champions.ts`](../src/champions.ts) selects archived champions for later expeditions, resolves their exact saved builds, and constructs ordinary campaign combat worlds. It is a pure module: it performs no IndexedDB operations, does not read replay inputs, and does not alter historical records. It uses the existing validators in [`src/inheritance.ts`](../src/inheritance.ts) and the shared executor in [`src/combat.ts`](../src/combat.ts).

This phase adds an inspection camera to the existing renderer. It does not add Hall platforms, a construction cinematic, or new archive geometry.

## Public API

| Function | Result |
| --- | --- |
| `planExpedition(champions, seed): Encounter[]` | A fresh four-encounter schedule containing at most two historical champions. |
| `encounterDetails(encounter, champions): EncounterDetails` | Validated kind and ID, readable label, a mutable cloned build, and the validated frozen champion snapshot for historical encounters. |
| `makeEncounterWorld(playerBuild, encounter, champions, seed): World` | An ordinary `campaign` world with exact equipment, ordinary combat stats, and a seed-controlled strafe direction. |

Seeds must be unsigned 32-bit integers. Archive input is validated, limited to the existing 1,000-record save boundary, and rejected if it contains duplicate identities or generations. The module reconstructs independent snapshots before sorting them; it never sorts or mutates the caller's array. A malformed record or missing selected champion raises an error. There is no silent substitution with a baseline opponent.

## Deterministic encounter selection

Archive age is determined by **generation**, not array position or the expedition timestamp. Records are sorted by ascending generation. The latest generation is always the final encounter once any history exists.

| Valid historical records | Expedition schedule |
| --- | --- |
| None | All four baselines in their established order: Edge, Bulwark, Distance, Conduit. |
| One | The first three baselines, followed by the historical champion. |
| Two or more | Two distinct rotated baselines, one older historical champion, and the latest champion. |

For two or more records, the first baseline index is `seed % 4`; the second is the next baseline, wrapping at the end of the catalogue. The older champion index is `seed % (history.length - 1)` in generation-sorted order. The newest record is excluded from this older pool, so the two historical encounters cannot refer to the same champion.

This rule gives every older record a selectable seed. Cycling a seed through `0..history.length-2` reaches the complete older pool. It does not delete older records, limit selection to a recent subset, or increase expedition length as the archive grows. The schedule depends on the validated history and expedition seed; rearranging the same archive array cannot change it. Once saved in an active campaign, the schedule remains part of that campaign's existing immutable progression identity.

For example, with generations 2, 3, 7, and 11 and seed 29, the schedule is:

1. Bulwark baseline.
2. Distance baseline.
3. Generation 7.
4. Generation 11.

The historical encounter's ID is the original champion ID. The later campaign's battle record therefore names the actual archived opponent, allowing completion persistence to preserve that opponent as a direct historical parent.

## Resolution and combat fairness

Baseline encounters resolve only known entries in `BASELINES`. Historical encounters resolve only a validated champion with the requested ID. A historical label has the form `Generation 01 · Edge`; the style name comes from the snapshot's validated build analysis.

`encounterDetails` returns a separate mutable build so callers can construct a preview or combat actor without changing the archived snapshot. Its optional `champion` field is an independently validated, deep-frozen snapshot. The source archive, catalogue baseline, and returned live build share no mutable equipment arrays or upgrade object.

`makeEncounterWorld` calls `makeWorld('campaign', ...)`. It passes the saved build through unchanged: weapon order, active slot, abilities, armor, charm, and upgrade allocation are preserved. It neither rerolls the loadout nor adds health, damage, resolve, poise, reaction-speed, immunity, or cooldown bonuses. Generation and archive size do not enter the shared stat formulas.

The world seed changes only the initial autonomous strafe sign in this module: an even seed selects `-1`, an odd seed selects `+1`. The ordinary decision interval, utility policy, legal action executor, resource costs, collision, dodge windows, windups, recovery, and statuses remain shared. Combat events continue to use the runtime actor identity supplied by `makeWorld`; the encounter and campaign record carry the persistent archive identity.

Every selected ability still maps to its existing execution ID through `ABILITY_INHERITANCE`. All sixteen direct mappings remain unchanged. Autonomous decisions come from the live opponent's distance, line of sight, resources, cooldowns, available actions, and tactical state. Historical combat construction does not contain any replay input stream. The existing policy may switch between the saved weapon slots; it cannot acquire an unequipped weapon or ability through this module.

## Model inspection camera

[`src/view.ts`](../src/view.ts) supports `ViewState.mode === 'inspect'`. The existing procedural enemy rig remains the source of the displayed armor, active weapon, cloak, and selected ability-family emitters. The renderer reads the supplied world; inspection does not change the champion, actor build, or simulation position.

Inspection shows the first enemy rig and hides unrelated combatants, combat effects, telegraph overlays, foreground architectural columns, and collision obstacles. The existing arena floor remains. Cosmetic time is fixed, orientation is applied immediately, and the camera does not orbit automatically. This also avoids an incidental animation requirement when reduced motion is enabled.

`cameraYaw` and `cameraPitch` control the view. Yaw zero views an ordinary forward-facing enemy from the front. Pitch is bounded to `-0.12..0.8` radians. The camera calculates the visible rig's bounds, including its actual weapon, and fits those bounds with horizontal and vertical margins. This allows portrait layouts and long weapon silhouettes to influence camera distance rather than cropping the feet or weapon tip to a fixed distance.

The optional `inspectionBottom` value reserves the measured bottom caption height in CSS pixels. The renderer uses a viewport above that region and updates the camera aspect to the remaining area before fitting the model. Returning to another mode restores the full-canvas viewport and aspect. There is still one renderer and one render loop; this feature creates no additional canvas, GPU asset set, or Hall scene.

## Verification and evidence limits

[`tests/champions.test.ts`](../tests/champions.test.ts) uses explicitly synthetic archive fixtures. It verifies:

- The zero-history and one-history schedules.
- Stable selection when archive array order changes.
- Latest-generation placement and access to every older record across seeds.
- A maximum of two distinct historical opponents in each four-encounter schedule.
- Rejection of malformed history, invalid seeds, missing IDs, and unsupported encounter kinds.
- Independent cloned builds and unchanged frozen snapshots.
- Exact inherited equipment and shared actor stats, including a high-generation opponent.
- Seed variation confined to the intended strafe sign during world construction.
- Preservation of all sixteen direct ability mappings.
- A historical opponent initiating attacks and dealing damage while the player supplies idle input, without a recorded input stream.

The inheritance tests also remain applicable to this construction path. Pure fixtures establish deterministic selection and shared runtime behavior. They do not establish that an actual user completed a later expedition, that a historical opponent was defeated through ordinary browser input, that the model was visually inspected, or that deployment persistence works. Those outcomes require separate browser and deployed evidence.

The planner validates record content but does not independently resolve the complete parent graph. Parent existence, older-generation constraints, completion markers, and saved active-campaign references remain the save boundary's responsibility. Phase 3 schema-1 inheritance output and fingerprints are unchanged by this phase.
