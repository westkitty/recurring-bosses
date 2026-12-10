# Autonomous champions

Historical champions use their preserved equipment and upgrades through the same combat executor as the player. The policy produces `Intent` values: movement, guard, attack, dodge, a selected equipped ability, or a weapon swap. It does not write health, grant resources, bypass cooldowns, alter damage, or replay the inputs of the person who created the champion.

## Identity and saved history

The actor receives a mutable copy of the saved build. Its active weapon may change during a fight; the archived champion remains frozen. Armor, charm, both weapon IDs, ability slots, and earned upgrade values remain those in the saved snapshot. Generation and victory history confer no additional stats.

Phase 4 does not change the version-one catalog, inheritance analysis, save schema, or fingerprint algorithm. The actual Phase 3 champion remains `champion-v1-cb8dbd3cf6bd2aad`. Its longsword/chain-lash build, four abilities, balanced armor, Vigor charm, and one upgrade in each category are preserved exactly.

The live policy reads the current encounter. Its decisions do not require recorded input, a combat event log, or the champion's source-victory durations. The two optional contact fields belong to the transient actor AI, not the archived build or champion.

## Perception and commitment

An opponent makes its first decision after approximately 0.4 seconds and updates its intent every 0.27 seconds. Between decisions it retains that intent. The policy can react to a visible windup, but it does not inspect future input or receive an instantaneous extra decision after being attacked.

The executor accepts new actions in idle state, with the existing late-recovery dodge queue shared by both sides. Each action retains its normal cost, cooldown, windup, active interval, recovery, collision checks, and committed direction. Turning during recovery does not rotate a strike that has already been committed. A decision to swap also requires idle state.

## Equipment determines choices

Spacing and ability utility are derived from actual equipped definitions. Edge favors close pressure; Bulwark approaches more deliberately and favors guard; Distance keeps a longer firing distance; Conduit uses an intermediate ranged distance and its equipped control effects. These preferences do not add capabilities.

The policy considers only equipped ability slots. It checks their cooldown and asks for enough resolve to pay their cost plus an eight-point tactical reserve. Healing depends on missing vitality, defense on incoming pressure, temporary buffs on whether they are already active, and control effects on whether the target already has the relevant status. Offense retains line-of-sight checks in the shared executor. A selected ability can still miss, be interrupted, or become unsuitable before its committed release.

### Weapon changes

The existing reach swap remains: if the target is more than one unit beyond the active weapon's range and the alternate has over one additional unit of reach, the policy requests the alternate.

Inside 2.3 units it retains the existing ranged-to-melee and halberd-to-warhammer choices. It now also considers a compatible melee alternate that can reach the target, starts sooner, and has a complete action cycle at least 0.15 seconds shorter. This gives a historical longsword/chain-lash pair an actual close-range answer: chain beyond 3.75 units, longsword below 2.3. Between those thresholds it retains the selected weapon, avoiding repeated swaps at a single boundary. The Edge preset's longsword/twin-knives pair does not meet this faster-cycle condition, so its existing opening behavior is retained.

### Slipstep direction

Slipstep uses the requested movement direction at cast start when there is movement input; otherwise it uses current facing. This is one shared rule for player and opponent. The direction remains committed throughout the windup, and later movement input does not redirect the displacement.

A ranged opponent considers Slipstep for retreat when the target enters the smaller of 5.5 units or its preferred distance minus 0.8. When selected, it requests movement directly away from the opponent. This positioning utility may operate inside the ordinary policy preference of four units: Slipstep has no minimum legal cast distance. It still pays the original cost and cooldown, grants no invulnerability, and respects the existing stepped obstacle and arena collision. A wall can shorten the retreat. A melee user retains the ability's approach utility.

## Breaking a positioning stalemate

The AI records the sum of its actual damage dealt and taken. When that sum changes, the next normal decision resets its contact clock. Starting attacks, blocking without damage, healing, and simply passing time do not count as damage progress.

After eight seconds without damage contact, the policy makes a bounded positioning attempt: up to 1.25 seconds of movement emphasis in each four-second interval. It combines a lateral route with a restrained approach and reverses the lateral choice on the next attempt. Blocked line of sight reduces the forward component to favor movement around an obstruction. New attacks, casts, and swaps are withheld during the attempt; an already committed action still finishes normally. Existing defensive intents remain legal and use their usual costs.

Movement uses the same speed, normalization, obstacle separation, actor separation, and arena boundary as any ordinary input. There is no forced hit, teleport, damage pulse, automatic healing, resolve refill, escalating stat bonus, or timer-based victory. Damage contact ends the positioning emphasis on the next 0.27-second decision. This is a local escape attempt, not a complete pathfinding system or a guarantee that every arrangement will resolve.

## Verification and limits

`tests/historical-ai.test.ts` validates the actual Phase 3 save unchanged, live-build isolation, event-log independence, reaction delay, committed actions, close/reach swap hysteresis, shared Slipstep costs and collision, and bounded positioning progress without automatic damage or stat changes. These are deterministic CPU fixtures. Actual browser play, including defeating an archived champion during a later campaign, is a separate acceptance requirement.

The policy deliberately remains fallible. A player can bait a committed direction, move outside a narrow arc, use an obstacle, exhaust resolve, interrupt a long cast, or punish recovery. The same restrictions apply when the archived build belongs to a strong earlier player.
