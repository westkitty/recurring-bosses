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
