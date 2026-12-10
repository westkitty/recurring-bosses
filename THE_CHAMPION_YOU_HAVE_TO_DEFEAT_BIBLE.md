# The Champion You Have to Defeat — project bible

## 2026-12-09 — Phase 0 foundation

The original repository was the Project-Template static website; no game code existed. Exact original commit and tree were reconstructed through GitHub API reads, all 23 blobs SHA-verified. No prior user changes existed in this new isolated workspace. Added pinned Three.js/TypeScript/Vite foundation and a fixed-step clock. Existing MIT license and repository governance files are retained. Architecture and authority are recorded in docs/ARCHITECTURE.md.

The supplied complete development contract is the acceptance authority. Each phase must pass its own gate and be published to the development branch before dependent implementation. Gameplay evidence must use real browser inputs; fixtures never prove genuine campaign wins.

## Phase 0 remote gate verified

Checkpoint `f799ec1facb3eaab357c21f9c5636eaa6ef0f33f` read back from the exact development branch and reconstructed locally with the identical SHA/tree. GitHub validation run 48462706129 passed. Pages skipped correctly on the development branch.

## Phase 1 — playable combat slice

Added separate pure combat state, content definitions, input adapter, Three.js view, and DOM presentation. Two weapons, four abilities, autonomous melee opponent, collision, directional guard, stamina, dodge windows, stagger, weapon recovery, title/help, defeat/victory, restart and pause are usable. Added keyboard, pointer, touch and standard gamepad adapters; physical gamepad/touch hardware remains untested.

Actual Chromium browser keyboard play won in 6.6 simulation seconds; idle lost in 7.0 seconds; pause via DOM and Escape resume and restart passed. No console errors. Low tier at 800x500: 110 draw calls, 17,404 triangles; software renderer results do not establish mobile performance.

Repairs discovered during validation: camera-relative movement under lock; retained short input pulses; Escape with a focused pause button; non-AI actors no longer mirror player input; corrected radial obstacle ejection; buffered tactical actions during recovery; allowed recovery turning while preserving committed attack direction; accounted for shooter displacement in projectile lead. Aim experiments are recorded separately as CPU fixtures.

Pages preflight: original main workflow 48461075239 failed because configure-pages could not find the Pages site. Logged-out browser cannot inspect private repository settings. This is a configuration/access blocker, not proven subscription ineligibility. No settings or visibility were changed.

## Phase 1 remote gate verified

Checkpoint `17d59277c7a20eecbeeeb2439271fe75e8f2e4ed` read back from the exact development branch, reconstructed locally with identical SHA and tree. GitHub Validate game run 48464421946 succeeded; Pages run 48464421955 correctly skipped this development branch. Ranged browser victory also passed: 11.5 simulation seconds, 14 attacks, 122.36 damage and no console errors.

## Phase 2 — complete combat catalogue

Expanded to twelve mechanically distinct weapons, sixteen functional abilities, four combinable combat styles and four selectable baseline opponents. The armory edits a draft, previews modular equipment, and applies or cancels without silently changing the active build. Every ability declares its exact inherited autonomous treatment. Armor and talismans have visible numerical tradeoffs.

Mechanical corrections include time-separated interruptible repeater rounds, finite projectile reach, attributed lethal burning, damage-gated statuses, halberd spacing rewards, warhammer guard pressure, true chain pull, and projectile action identity retained after a weapon switch. Presentation includes twelve silhouettes, two independently held knives, a linked chain, ability-family emitters, status visuals and collision-aware movement telegraphs.

Keyboard focus returns after armory/opponent menu changes; touch controls expose only equipped, named abilities and valid interactions. Phase-specific evidence and remote checkpoint are recorded at gate completion.

Phase 2 acceptance passed: 60 fixtures, production build, all 28 catalogue items through browser UI, four distinct opponents, focused melee-approach regression, responsive layout/touch controls, current-opponent victory/defeat/pause/restart. Browser evidence remains distinct from CPU fixtures. The pike required normal spacing, not a weapon buff; the defender required a real approach-threshold correction.
