# Champion inheritance — schema 1

## What is inherited

`src/inheritance.ts` turns a completed campaign into a validated, immutable champion configuration. It preserves the final two weapon slots, active weapon, one to four selected abilities, armor, charm, and earned upgrade allocation. It also preserves all four battle records, campaign identity, generation, direct parent identifiers, deterministic seed, and mechanical build analysis. It does not read a replay, copy player inputs, assign an unsupported ability, or add a champion-only stat multiplier.

The relevant sources are:

- [`src/inheritance.ts`](../src/inheritance.ts): schema validation, analysis, direct ability mapping, snapshot construction, hashing, and deep freezing.
- [`src/types.ts`](../src/types.ts): `Build`, `BattleRecord`, `Campaign`, and `Champion` contracts.
- [`src/data.ts`](../src/data.ts): the authoritative twelve weapons, sixteen abilities, equipment definitions, style weights, and ability policy metadata.
- [`src/combat.ts`](../src/combat.ts): `makeActor`, `evaluateAI`, `startAction`, `executeAbility`, and the shared hit/resource/collision executor.
- [`src/campaign.ts`](../src/campaign.ts): campaign transitions and the three reward opportunities.
- [`tests/inheritance.test.ts`](../tests/inheritance.test.ts): deterministic schema and execution fixtures. These fixtures are not evidence of a player completing a campaign through browser input.

## Public interface

| Export | Result and responsibility |
| --- | --- |
| `validateBuild(value: unknown): Build` | Rejects malformed or unsupported content and returns a clean, independent, mutable build. Live actors may change the active weapon slot. |
| `analyzeBuild(build: Build): BuildAnalysis` | Computes the dominant style, raw style influence scores, mechanical strengths, vulnerabilities, and supported conditional combinations. It has no combat side effects. |
| `createChampion(campaign, generation, parentIds = []): Champion` | Requires a completed four-bout campaign, validates its recorded victories, and returns a deep-frozen snapshot. Synchronous; does not write storage. |
| `validateChampion(value: unknown): Champion` | Reconstructs a snapshot from trusted definitions, verifies all derived metadata and the fingerprint, and returns an independent deep-frozen copy. |
| `ABILITY_INHERITANCE` | Deep-frozen mapping from every selectable ability ID to the same execution ID and its autonomous policy metadata. All sixteen treatments are direct. |
| `hash(text): number` | Deterministic unsigned 32-bit hash. |
| `buildFingerprint(build): string` | Order-independent with respect to object fields because the build is validated and reconstructed into canonical field order first. Weapon and ability slot order remains meaningful. |

Every validator throws an explanatory error on invalid input. It does not silently substitute defaults, discard unsupported abilities, clamp excessive upgrades, or accept an unknown schema version.

## Build and metadata validation

A valid build has exactly two known weapon IDs, an active slot of `0` or `1`, and one to four unique known ability IDs. Duplicate weapon slots are supported; duplicate ability slots are rejected. Armor and charm must name current catalogue entries. Each of `power`, `vitality`, and `haste` is an integer from zero through three, and their sum cannot exceed three. Objects with missing or additional schema fields, nonfinite numbers, sparse content arrays, and unsupported IDs are rejected.

Creation requires `schemaVersion: 1`, `status: "complete"`, `bout: 4`, four scheduled encounters, and four source victories with contiguous indices `0..3`. Each victory must match the opponent scheduled at that index. The final snapshot weapons and abilities must match the fourth recorded victory; earlier records retain the equipment used at those earlier encounters. Recorded duration is finite and bounded to `0..86400` seconds; each recorded damage metric is finite and bounded to `0..10,000,000`, matching the campaign checkpoint validator.

Campaign identifiers contain ASCII letters, numbers, underscores, or hyphens and have a maximum length of 128. Champion identifiers use the `champion-` prefix and the exact campaign identifier. Generation is a positive safe integer. Parent identifiers are unique, cannot reference the new champion itself, and are limited to four direct parents. The inheritance module checks their structure; the save boundary must check that referenced historical champions exist and have an older generation. This function does not load unrelated saves to resolve references.

## Identity, time, and idempotency

The snapshot ID is **`champion-${campaign.id}`**. The campaign ID is preserved verbatim, avoiding a hash collision as the basis of champion identity. Retrying completion for the same campaign therefore produces the same champion identity.

`createdAt` is deliberately **the campaign's `startedAt` timestamp**. It is the expedition date associated with snapshot identity, not a second wall-clock measurement at the instant the final enemy dies. User interfaces should label it accordingly. The timestamp must be a canonical ISO string, such as `2026-12-09T18:30:00.000Z`.

The seed is a deterministic unsigned 32-bit hash of a version tag, campaign ID, and validated build fingerprint. It can be reconstructed from the champion alone; it does not depend on the current clock, mutable runtime state, or a recording. A different generation number does not change the build or grant additional power.

The full fingerprint covers the canonical snapshot payload: version, identity, campaign ID, generation, seed, date, full build, derived analysis, parent IDs, victory count, and all source victory records. It uses two differently seeded 32-bit hash results as a compact corruption/consistency tag. **It is not a cryptographic signature, proof of a legitimate win, or protection against someone deliberately rewriting a local save and recomputing its metadata.**

Repeated calls with the same campaign, generation, and ordered parent list produce equal snapshots. The creation function is pure and has no storage side effect. Preventing duplicate writes and atomically recording completed campaign identity remains the persistence transaction's responsibility. If the same campaign ID is presented with a different valid build, its identity remains the same while the fingerprint changes; persistence must reject that conflict rather than create a second champion.

## Immutability and combat ownership

Creation and validation allocate independent copies of all equipment arrays, upgrade records, analysis arrays, parent arrays, and victory records. Every nested object and array in the resulting champion is frozen. Mutating the originating campaign, a JSON import object, or another champion cannot alter the snapshot.

`makeActor` clones the supplied build for the live actor. Weapon swapping and combat state changes therefore occur on the live actor's copy. Health, resolve, poise, cooldowns, statuses, and input state are not saved inside the historical build. The snapshot remains unchanged after an exhibition or later campaign encounter.

## Style and mechanical analysis

Style influence uses exactly the weights in `buildStyle`:

| Contribution | Score |
| --- | --- |
| Each weapon slot | `+2` to that weapon's style |
| Each equipped ability | `+1` to that ability's style |
| Heavy armor | `+2` Bulwark |

The values in `styleInfluences` are raw integer scores, not percentages. Ties follow the existing stable order: Edge, Bulwark, Distance, Conduit. Armor and abilities can therefore change a hybrid build's dominant tactical style without replacing either weapon.

`analyzeBuild` reports actual mechanical capabilities rather than inventing a personality or a performance prediction. Examples include the Rapier's recovery bonus, the Longsword's third-cut bonus, Halberd spacing penalties, weapon windup/recovery windows, lack of healing, interruptible Second breath, and Slipstep's lack of invulnerability. Maximum vitality is calculated from the actual armor, charm, and upgrades.

Conditional combinations are included only when their required equipment is present. For example:

- A melee/ranged pair supports the policy's existing reach and close-range weapon swaps.
- Halberd and Warhammer support a close-range swap out of the Halberd's weak spacing.
- A connected slow reduces movement to 55%, helping projectiles cross the gap without guaranteeing contact.
- Chain lash can pull a target toward a selected close-area ability; range, obstruction, and dodge checks still govern that ability.
- Armor mitigation and Iron ward multiply together. Heavy armor plus Ward gives a nominal incoming multiplier of `0.82 × 0.62` before guard, counter, and the minimum-hit floor.
- Power upgrades, the Edge charm, and timed Battle focus multiply rather than adding unexplained champion bonuses.
- The Focus charm and haste upgrades multiply their cooldown reductions.

The imported analysis must match a fresh calculation exactly. Unsupported strengths, missing vulnerabilities, changed scores, or invented synergies are rejected even when the surrounding build is valid.

## Explicit ability inheritance mapping

Every ability keeps its ID, cost, cooldown, windup, recovery, collision rules, damage, and status behavior. There are no substitutions or exclusions. The table records the selection policy; legality and actual effect still belong to the shared executor.

| Ability ID | Autonomous selection policy | Inherited execution |
| --- | --- | --- |
| `rush` | Move role, policy range `3..6`; selected beyond 3.5 units. | Same collision-limited directional charge and close strike. |
| `mend` | Heal role, range `0..30`; selected below 60% vitality. | Same interruptible 0.7-second cast and heal of up to 32. |
| `nova` | Attack role, range `0..3.7`; visible target and available resources. | Same radial force strike, stagger, and push. |
| `ward` | Defend role, range `0..8`; incoming windup and no active Ward. | Same six-second 38% damage reduction, never invulnerability. |
| `bolt` | Attack role, range `2..13`; visible target. | Same bounded penetrating projectile. |
| `riposte` | Defend role, range `0..5`; incoming windup and no active counter. | Same one-hit front counter window, 85% mitigation, attacker stagger, and ten-resolve restoration. Rear hits bypass it. |
| `blink` | Move role, range `4..14`. | Same collision-limited 4.8-unit directional movement; no invulnerability. |
| `tether` | Control role, range `2..8`; visible target without an existing slow. | Same committed forward cone, nearest eligible target, hit-gated damage and four-second slow. |
| `rupture` | Attack role, range `1.5..5`; visible target. | Same ground strike centered three units ahead with a 2.5-unit radius. |
| `volley` | Attack role, range `2..12`; visible target. | Same five-projectile spread and shared cast cost. |
| `siphon` | Heal role, range `0..3.8`; below 80% vitality and line of sight. | Same close damage and heal of up to 20 only after a legal hit. |
| `frost` | Control role, range `0..3.6`; visible target without an existing slow. | Same radial damage and hit-gated 3.5-second slow. |
| `focus` | Attack role, range `0..20`; selected while Focus is inactive. | Same seven-second 20% outgoing damage modifier. |
| `haste` | Move role, range `0..20`; inactive and either resolve below 55 or distance above five. | Same six-second 28% movement increase and restoration of up to 30 resolve after the paid cast. |
| `ember` | Control role, range `2..10`; visible target not already burning. | Same three avoidable projectiles and attributed four-second burn. |
| `orbit` | Attack role, policy range `0..3.5`; inactive and distance strictly below 3.5. | Same five-second status with close pulses every 0.6 seconds. |

All ability candidates require their cooldown to be ready and enough resolve for the cost **plus the policy's eight-resolve reserve**. Selection occurs at the actor's ordinary 0.27-second decision interval. The policy also evaluates spacing, line of sight, threats, recovery, and available weapon swaps. A request can still fail legally when conditions change before execution. The policy never reads a stored input recording.

## Balancing budget and shared rules

There are three reward opportunities in a four-bout campaign, and at most three upgrade points total. A later campaign starts a new budget; archive generation does not stack every historical build's upgrades onto the new champion.

| Upgrade or equipment | Actual shared effect |
| --- | --- |
| Vitality point | `+12` maximum vitality per point |
| Power point | Outgoing damage multiplier `1 + 0.06 × points` |
| Haste point | Ability cooldown multiplier `1 − 0.04 × points` |
| Heavy armor | `+15` maximum vitality, 80 poise, 18% incoming reduction, movement 4.9 |
| Balanced armor | 60 poise, 8% incoming reduction, movement 5.6 |
| Light armor | 42 poise, no passive reduction, movement 6.2 |
| Vigor charm | `+18` maximum vitality |
| Edge charm | Damage multiplier `1.08` |
| Focus charm | Ability cooldown multiplier `0.9` |
| Flow charm | Resolve regeneration multiplier `1.2` |

The shared maximum-vitality formula is `120 + 12 × vitalityPoints + heavyArmorBonus + vigorCharmBonus`. Resolve remains 100. The same windups, committed directions, attack recovery, front guard checks, bounded dodge window, poise, obstacles, arena bounds, projectile lifetime, and ability cooldowns apply to both sides. Seed and generation do not enter those stat formulas.

## Verification and limits

The inheritance test suite checks independent copies and nested freezing; repeatable identity/seed/fingerprint; valid duplicate weapon slots; rejection of malformed, unknown, unsupported-version, nonfinite, sparse, mismatched, and over-budget data; final-victory consistency; distinct analyses across the four styles; and unchanged shared actor stats across generations. It also constructs each of the sixteen single-ability inherited builds, arranges a documented synthetic tactical situation, and verifies that autonomous policy starts and fires the inherited ID through `stepWorld`.

These are source-level deterministic fixtures. Actual campaign completion, reload persistence, historical encounters, browser input, visuals, and deployed behavior require separate evidence. Validation cannot prove the provenance of a user-edited local save. Version 1 accepts only the current catalogue and exact current analysis; future schema or semantic catalogue changes require a deliberate version/migration decision rather than silently rewriting old champions.
