# Combat content and autonomous execution

Phase 2 source catalogue, inspected on 2026-12-09 (America/New_York).

The authority for these values is [`src/data.ts`](../src/data.ts), with execution in [`src/combat.ts`](../src/combat.ts) and state contracts in [`src/types.ts`](../src/types.ts). This document records what the source implements. Browser gameplay, balance, performance, and campaign-inheritance validation are recorded separately in the project evidence; their success is not implied here.

## Build composition

A build contains two weapon IDs, one active weapon slot, four selected ability IDs, one armor choice, one charm, and power/vitality/haste upgrade values. The style presets are starting configurations, not restrictions: the content architecture allows weapons, abilities, armor, and charms to be combined across the four styles.

`buildStyle()` counts two influence points for each equipped weapon, one for each selected ability, and two additional Bulwark points for heavy armor. The highest-scoring family determines the current autonomous style; ties follow the source's Edge, Bulwark, Distance, Conduit ordering. This classification changes tactical preferences, not the legal actions in the build.

## Twelve weapons

Damage is the base value before armor, guarding, charms, upgrades, status effects, or the explicitly listed weapon-specific modifiers. Time values are seconds. Reach is measured in arena units; melee contact tests add a 0.45-unit target tolerance and an angular tolerance of 0.15 radians to either edge. Projectile lifetimes derive from the declared reach and speed.

| ID / weapon | Family | Damage / resolve cost | Windup / active / recovery | Reach | Mechanically distinct execution |
| --- | --- | --- | --- | --- | --- |
| `longsword` — Longsword | Edge | 22 / 15 | 0.23 / 0.16 / 0.30 | 2.75 | Three-cut sequence. The third cut reaches 0.35 units farther and deals 25% more damage, retaining the same angular arc. A gap of at least 1.5 seconds between attack starts resets the sequence. |
| `recurve` — Recurve bow | Distance | 19 / 14 | 0.36 / 0.08 / 0.40 | 18 | One precise arrow at 23 units/second. Ranged attack movement retains 80% of normal speed, supporting repositioning during the committed shot. |
| `rapier` — Rapier | Edge | 17 / 12 | 0.18 / 0.09 / 0.23 | 3.10 | Narrow 0.42-radian thrust with short commitment. Damage is multiplied by 1.55 when the target is in recovery at the moment of contact. |
| `greatblade` — Greatblade | Edge | 34 / 27 | 0.58 / 0.22 / 0.62 | 3.40 | Broad 3.4-radian cleave can contact every eligible opponent in the arc once. Long windup and recovery accompany its higher damage and stagger. |
| `twin-knives` — Twin knives | Edge | 11 per cut / 17 | 0.16 / 0.26 / 0.32 | 2.00 | The active interval is divided into two separate hit phases. Each opponent can be contacted once in each phase; either cut may independently miss or be evaded. |
| `warhammer` — Warhammer | Bulwark | 30 / 25 | 0.63 / 0.13 / 0.62 | 2.75 | An 85-poise-damage strike. The guard's resolve drain is doubled specifically for this weapon. The slow attack exposes a substantial counter window. |
| `halberd` — Halberd | Bulwark | 24 / 20 | 0.40 / 0.15 / 0.40 | 4.10 | Spacing modifies damage: ×1.25 at distances of at least 2.6; ×0.55 below 1.8; ordinary damage between those thresholds. |
| `repeater` — Repeater | Distance | 8 per round / 23 | 0.24 / 0.30 / 0.50 | 15 | Three projectiles release 0.12 seconds apart, at 27 units/second, along a slightly spread committed aim. Interruption cancels rounds that have not yet released. |
| `chakram` — Chakram | Distance | 14 per contact / 20 | 0.28 / 0.08 / 0.55 | 10 outward | A ring flies outward at 17 units/second, then steers toward its owner's current position. Its per-target contact record resets at the turn, allowing one contact on each leg. It has a finite return lifetime and can be stopped by obstacles. |
| `scepter` — Conduit scepter | Conduit | 28 / 25 | 0.48 / 0.08 / 0.55 | 13 | A larger, slower orb moves at 12 units/second and can contact up to three opponents. Its radius is 0.30 instead of the standard projectile radius of 0.17. |
| `pike` — Pike | Bulwark | 25 / 21 | 0.42 / 0.15 / 0.52 | 3.35 after lunge | A narrow 0.5-radian thrust first advances the attacker by up to 0.8 units in four collision-constrained substeps. Contact is evaluated from the resulting position. |
| `chain-lash` — Chain lash | Conduit | 19 / 18 | 0.32 / 0.15 / 0.43 | 4.80 | A long sweep pulls connected targets up to 0.8 units toward the attacker. Pull distance is capped so it does not deliberately move the target inside the 1.1-unit actor separation, and normal movement collision remains active. |

Every melee weapon uses committed attack direction, line-of-sight checks, per-target hit deduplication, resolve cost, and recovery. The distinguishing rules above are executor branches, not solely different labels or damage numbers.

Projectiles retain their originating `actionId`. Weapon projectile contacts look up that weapon's declared stagger and knockback: recurve **15 / 0.15**, repeater **9 / 0.08**, chakram **14 / 0.12**, and scepter **24 / 0.30**. Ability projectile contacts use the shared fallback of **18 stagger / 0.18 push**. Changing the equipped weapon after release does not replace the stored projectile's originating action identity.

## Sixteen abilities and inheritance treatment

All sixteen selectable abilities have explicit `policy` metadata and direct autonomous execution through the same `startAction()` and `executeAbility()` functions as player input. None is excluded, replaced by a cosmetic action, or granted to an opponent that lacks its ID. The mapping below describes the current executable policy; persisted historical champion construction is a later phase gate.

All abilities have a 0.05-second execution interval after windup. Their listed cooldown starts when the cast begins, and interruption does not refund the committed resolve or cooldown.

| ID / ability | Family | Resolve / base cooldown | Windup / recovery | Effect | Autonomous treatment |
| --- | --- | --- | --- | --- | --- |
| `rush` — Driving rush | Edge | 24 / 6 | 0.20 / 0.35 | Twelve forward movement substeps of 0.32 units, followed by 27 base radial damage at the destination. The destination strike uses radius 1.8 plus the radial contact tolerance. | Direct inheritance. The policy considers it at target distances 3–6; normal movement-role scoring favors use beyond 3.5. It uses the same committed direction, collision, damage, cost, and recovery. |
| `mend` — Second breath | Bulwark | 32 / 15 | 0.70 / 0.30 | Restore up to 32 vitality, capped by maximum vitality. The long windup can be interrupted. | Direct inheritance. High desirability when vitality is below 60%; no instant heal or reduced cast time. |
| `nova` — Ring of force | Conduit | 29 / 9 | 0.55 / 0.40 | 28 base damage in radius 4, with 65 stagger and a two-unit push. Requires line of sight. | Direct inheritance. Close-range attack policy at distances 0–3.7, with the same visible commitment and dodge opportunity. |
| `ward` — Iron ward | Bulwark | 22 / 12 | 0.28 / 0.20 | Six seconds of ×0.62 incoming damage. This is mitigation; hits, status application, and guard costs still operate. | Direct inheritance. Considered under an incoming threat while ward is absent; no invulnerability or hidden extension. |
| `bolt` — Piercing bolt | Conduit | 20 / 5 | 0.30 / 0.30 | A 26-damage orb at 17 units/second, declared reach 13, capable of contacting two opponents. | Direct inheritance. Attack policy at distances 2–13 with the same projectile, penetration, reach, cost, and cooldown. |
| `riposte` — Measured counter | Bulwark | 17 / 7 | 0.12 / 0.18 | Recover up to 10 resolve and open a 1.1-second counter window. The next eligible front hit deals ×0.15 damage, consumes the counter, and staggers its attacker for 0.85 seconds. Rear hits bypass it. | Direct inheritance. Chosen against a perceived windup within five units; the normal decision interval and cast still apply. |
| `blink` — Slipstep | Distance | 24 / 6 | 0.16 / 0.20 | Sixteen forward substeps of 0.30 units: up to 4.8 units of movement. It grants no invulnerability and cannot bypass movement collision. | Direct inheritance. Considered at distances 4–14, using the committed aim and ordinary recovery. The current policy uses it to close distance; ordinary steering supplies ranged retreat. |
| `tether` — Binding filament | Distance | 20 / 8 | 0.42 / 0.30 | Select the nearest living opponent inside eight units and a committed forward half-angle of 0.7 radians, with line of sight. A successful 13-damage hit applies four seconds of slow. | Direct inheritance. Control policy at distances 2–8; prefers a target not already slowed. Sidestepping the cone, dodging the hit, or breaking line of sight prevents application. |
| `rupture` — Fault strike | Bulwark | 31 / 10 | 0.65 / 0.45 | A radius-2.5 disk centered three units forward deals 30 damage and 90 stagger, with a 1.3-unit push. The executor also checks line of sight from the caster. | Direct inheritance. Attack policy at distances 1.5–5 with identical offset, windup, damage, and recovery. |
| `volley` — Fan of arrows | Distance | 29 / 8 | 0.40 / 0.40 | Five 10-damage arrows at angular offsets −0.32, −0.16, 0, +0.16, +0.32 radians. Speed 21; declared reach 13. | Direct inheritance. Attack policy at distances 2–12 with the same fan and projectile collision. |
| `siphon` — Siphon pulse | Conduit | 27 / 10 | 0.50 / 0.30 | Deal 20 damage to eligible opponents inside 3.8 units with line of sight. Restore up to 20 vitality only if at least one hit connects. | Direct inheritance. Favored below 80% vitality when the target is in range and visible. An evaded or obstructed pulse cannot produce healing. |
| `frost` — Winter ring | Conduit | 25 / 9 | 0.45 / 0.35 | A radius-3.6 burst deals 12 damage; successful contacts apply 3.5 seconds of slow. | Direct inheritance. Close control policy; avoids redundant slow while respecting the same line of sight and dodge checks. |
| `focus` — Battle focus | Edge | 18 / 14 | 0.30 / 0.20 | Seven seconds of ×1.20 outgoing damage. Cast commitment and resolve cost remain active. | Direct inheritance. Considered while the status is absent; it never supplies an unrecorded permanent damage increase. |
| `haste` — Quickening | Distance | 16 / 13 | 0.18 / 0.20 | Six seconds of ×1.28 movement speed and up to 30 resolve restored after execution. | Direct inheritance. Considered while absent and resolve is below 55 or target distance exceeds five. Movement collision, cost, and cooldown are unchanged. |
| `ember` — Ember fan | Conduit | 25 / 9 | 0.38 / 0.35 | Three 9-damage projectiles at offsets −0.15, 0, +0.15 radians, speed 13 and reach 10. Connected hits apply four seconds of attributed burn. Burn has a base rate of three damage/second before source power and defensive multipliers, and can cause defeat. | Direct inheritance. Control policy at distances 2–10, preferring a target not already burning. Dodging prevents initial application; dodging later does not extinguish an existing burn. |
| `orbit` — Orbiting blades | Edge | 30 / 13 | 0.45 / 0.35 | Five seconds of radius-2.8 pulses at 0.6-second intervals. Each pulse deals eight base damage, eight stagger, and a 0.1-unit push, subject to line of sight and evasion. | Direct inheritance. Chosen while absent and the opponent is within 3.5 units. The first pulse is delayed by 0.6 seconds; it is not an immediate unavoidable contact hit. |

Slow multiplies movement speed by 0.55. Quickening multiplies it by 1.28; if both are active, both factors apply. Recasting a timed status resets its remaining duration through the same executor rather than silently stacking permanent strength.

## Four foundational styles and baseline opponents

The baselines use the same build data offered by the presets. An autonomous actor is not given a separate unlisted weapon or ability set.

| Style / baseline | Weapons | Abilities | Armor / charm | Tactical differences in the current policy |
| --- | --- | --- | --- | --- |
| Edge — The First Measure | Longsword; twin knives | Driving rush; measured counter; quickening; second breath | Light / Edge | Prefers melee distance approximately weapon reach minus 0.8, stronger forward approach, and moderate strafing. Uses fast attack chains and available mobility/counter/heal actions. |
| Bulwark — The Guarded Measure | Warhammer; halberd | Iron ward; measured counter; fault strike; second breath | Heavy / Vigor | Slower forward approach factor of 0.78, low strafing, and explicit guard selection when a threat is perceived and resolve permits. Can switch from halberd to hammer when crowded. |
| Distance — The Distant Measure | Recurve bow; chakram | Slipstep; binding filament; fan of arrows; quickening | Light / Flow | Ranged spacing target is the smaller of 70% of weapon reach and 9.5 units. Strong strafing and retreat steering preserve distance; perceived threats favor dodging. |
| Conduit — The Fourth Measure | Conduit scepter; chain lash | Piercing bolt; ring of force; ember fan; orbiting blades | Balanced / Focus | Ranged spacing is capped at 6.5 units, with moderate strafing and threat-driven dodging. Can select close control, timed pulses, or ranged pressure from the equipped kit. |

All styles retreat when resolve falls below 22, approach while line of sight is obstructed, and switch to an available longer-reaching weapon when the current weapon cannot reach. Ranged builds with a melee alternative can switch when an opponent closes within 2.3 units.

## Armor, charms, and upgrades

| Armor | Base movement speed | Maximum poise | Passive reduction | Additional vitality |
| --- | --- | --- | --- | --- |
| Light | 6.2 units/second | 42 | None | None |
| Balanced | 5.6 units/second | 60 | 8% | None |
| Heavy | 4.9 units/second | 80 | 18% | 15 |

| Charm | Executor effect |
| --- | --- |
| Vigor | +18 maximum vitality. |
| Focus | Ability cooldown ×0.90. This does not change the universal dodge cooldown. |
| Edge | Outgoing damage ×1.08. |
| Flow | Resolve recovery ×1.20. |

Maximum vitality is `120 + 12 × vitality upgrades + Vigor bonus + heavy-armor bonus`. Power upgrades multiply outgoing damage by `1 + 0.06 × power upgrades`. Haste upgrades multiply ability cooldown by `1 − 0.04 × haste upgrades`; Focus charm applies its additional ×0.90 factor. The Phase 2 presets start with zero upgrades. Validation and bounds for externally restored upgrade values belong to the persistence/inheritance gate, not to this catalogue.

## Shared executor and fairness constraints

Player input and `evaluateAI()` both produce an `Intent`. `startAction()` and `updateActor()` enforce the same action legality; `applyHit()` and `updateProjectiles()` apply the same contact and damage rules. The view reads these states and does not award damage, heal, reset cooldowns, or move authoritative actors.

- **Reaction and commitment:** autonomous actors evaluate their policy at 0.27-second intervals, starting after an initial 0.4-second delay. Once an attack/cast starts, its `action.facing` is committed. Actors can adjust facing in recovery but do not redirect an already released attack. Ranged leading is based on observed movement and capped prediction, not access to future inputs.
- **Resolve:** maximum 100. Recovery is 10/second during an action, 12/second while guarding, and 25/second otherwise, before the Flow multiplier. Ability decisions reserve eight resolve beyond the ability cost; the executor still checks the actual cost.
- **Movement during commitment:** ranged weapon actions retain 80% movement, melee weapon actions 42%, ability casts 30%, and guarding 48%. Speed modifiers apply through the shared movement function.
- **Dodge:** costs 22 resolve, has a one-second cooldown, moves at 12 units/second for 0.38 seconds, and grants 0.23 seconds of evasion. The same window rejects initial melee, projectile, and radial hits for either side. It does not remove an already applied burn.
- **Blocking:** only front attacks within a half-angle of 1.3 radians qualify. Resolve drain is `max(10, incoming attack damage × 0.8)`, doubled for warhammer. If resolve remains, damage is multiplied by 0.17 and stagger by 0.10. Exhausting resolve starts a 0.9-second guard break and does not provide that hit's ordinary block reduction. If the same hit also depletes poise, the later poise-break branch currently replaces that duration with 0.65 seconds.
- **Poise and interruption:** poise regenerates at nine/second. A depleted poise meter produces 0.65 seconds of stagger, cancels the active action, and resets poise to its maximum. Measured counter separately staggers its attacker for 0.85 seconds.
- **Input buffering:** skill, swap, and dodge intents are buffered for up to 0.85 seconds. A queued dodge may cancel after 55% of an attack's recovery has elapsed. These rules are shared with autonomous intents.
- **Collision:** actors are constrained inside `arenaRadius − 0.6`; obstacle clearance includes an actor radius of 0.55. Living actors are separated to 1.1 units. Projectiles test their traveled segment, reducing tunneling through targets or pillars. Movement skills use bounded substeps through ordinary collision.
- **Bounded work:** the combat executor caps active projectiles at 64, visual effects at 80, and trims its combat-event history. The fixed clock bounds catch-up work separately.
- **Outcome:** real damage depletes vitality. The world reports defeat when the player reaches zero and victory when all enemy actors reach zero. This path contains no automatic victory grant or health multiplier attached solely to the enemy side.

## Current limits and interpretation

The combat collision model is planar and analytic; the game renders it in third person. It is not a rigid-body, skeletal-hitbox, or elevation-combat simulation. Melee/radial contact tolerances and projectile radii are deliberate approximations.

The four autonomous styles share one understandable scorer with style-dependent movement, defense, and equipment preferences. They are not four independently trained models. They never use recorded player input as a controller, and their selectable actions are limited to the current build.

The policy can reason about the target's position while an obstacle blocks line of sight; line of sight gates relevant attacks and directs approach. It is not a full stealth/perception system or a navmesh path planner. Obstacle avoidance, stalemate handling, balance, and user experience require their own runtime evidence.

The twelve weapon definitions and sixteen ability treatments are present in source. This document does not establish that every item has been selected and used through the browser interface, that a genuine campaign has completed, or that an inherited champion has persisted. Those are separate acceptance gates and must remain explicitly evidenced.
