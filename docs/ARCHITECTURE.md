# Architecture contract

## Authority and baseline

Authorized target: `westkitty/recurring-bosses`, repository ID 1490725716. Initial main commit `857788e2bce43b73095d6633a6e20af1f9d31935`; original tree `cdc7edf7b6795b3faea28ef4f8df86b5400ed415`. The attached development contract explicitly authorizes implementation, dependencies, procedural assets, tests, phase commits/pushes and GitHub Pages publication. Repository visibility remains private. Original source/license and useful repository conventions are preserved.

Development branch: `implementation/champion-20261209`. Each phase requires a verified remote checkpoint before its dependent phase. The GitHub connector transports exact staged trees, creates commits, and updates the branch without force. Remote commits are reconstructed and SHA-verified locally. Main is integrated only after release validation.

## Runtime ownership

- Vanilla TypeScript and pinned Three.js WebGLRenderer. Vite bundles every runtime dependency under relative asset paths. No CDN, AI service, runtime network, framework or physics dependency is required.
- One fixed 60 Hz gameplay clock, maximum five catch-up steps. Rendering interpolates authoritative poses; visibility loss pauses and resets debt.
- Pure combat state owns positions, hit rules, resources, cooldowns, windup and recovery. Render objects never determine combat legality.
- Player and utility-policy AI emit named intents to the same executor. AI decision intervals and committed attack directions prevent instantaneous tracking/counters.
- Analytic circle/segment collision and circular arena bounds suit the bounded arena; no rigid-body engine is justified.
- Procedural modular humanoids, shared geometry/material caches, instanced architecture. View owner disposes GPU resources once; bounded effect/replay pools.
- Semantic DOM owns menus, settings, HUD and keyboard focus. Named actions normalize keyboard, pointer, touch and gamepad. Camera has one owner, with explicit combat/realm/replay/construction modes.
- Versioned immutable champion snapshots reference only validated content IDs. Campaign completion and champion creation share one IndexedDB transaction, keyed by campaign identity. Invalid imports are rejected before any write.
- Replays contain bounded transforms/events and drive presentation only. Never feed recordings into champion intelligence.

## Realm and archive presentation

`realm.ts` owns the shared floor, pedestal, column and interaction coordinates. It creates one walking player and uses the same physical collision law as combat. Realm inputs exclude attacks and casts, and an empty enemy list cannot complete an encounter. Rendering consumes this layout rather than maintaining a separate collision map.

`main.ts` owns transitions between the threshold, physical realm, menus, combat, construction and inspection. Exhibition worlds explicitly use the non-progressing `exhibition` mode. Restart preserves that mode and the selected historical identity. The saved active expedition remains independent of practice and exhibitions.

The view displays at most twelve archived champions at once; pages cover the entire immutable history. `setArchive` updates only when the visible record fingerprints or page change. The controller never deletes old records to page the Hall. All generations remain inspectable and eligible for exhibitions and historical scheduling.

Completion commits the champion before the construction presentation starts. The ceremony reads the exact committed build; a recall uses the same presentation path. Neither skip nor recall calls the save completion API. The construction world is isolated presentation state, and cosmetic assembly never mutates saved champion data. Early skip must restore cached rig attachment transforms before later inspection or combat.

## Recon decisions

Adapt the goal-selection/execution seam demonstrated by [Yuka Think](https://mugen87.github.io/yuka/docs/Think.html), without taking a dependency. Score at bounded intervals, avoid highest-score switching each frame, and route every action through combat legality.

Adopt transactional completion and unique campaign IDs from [IndexedDB's documented transaction behavior](https://developer.mozilla.org/en-US/docs/Web/API/IndexedDB_API/Using_IndexedDB). Report storage failures and retain export; success of one request is insufficient to claim a transaction saved.

Share and explicitly dispose visual resources following [Three.js cleanup guidance](https://threejs.org/manual/en/cleanup.html). Instance architecture, not independently articulated champion rigs. Cap visible statues while retaining the entire history.

Use a bounded fixed-step loop as described in [Fix Your Timestep](https://gafferongames.com/post/fix_your_timestep/). Deterministic fixtures supplement, never replace, real browser gameplay validation.

## Evidence tiers

Report source, build, pure tests, browser rendering, actual input-driven gameplay, deployed gameplay and physical-device performance separately. Headless browser automation uses ordinary inputs without setting health, granting wins, or inserting campaign completions. Seeded fixtures are reserved for schema/corruption/history-scale tests and labeled as such.
