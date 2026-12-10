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

## Phase 2 remote gate verified

Checkpoint `3fdf4f495822c577485705a7ea784fcb04cbfa2b` matches local and remote tree `e65fc46e4756cc8343ea738927154a85a59a198d`. Validate game run 48466442804 succeeded; Pages run 48466442846 correctly skipped the development branch.

## Phase 3 — expedition and immutable inheritance

Added four-encounter campaigns, deterministic reward offers, optional acquired equipment, and one upgrade after each of the first three victories. New campaigns reset upgrades; the final budget is at most three shared-rule points. A completed world must be a genuine campaign victory before progression accepts it.

Champion snapshots preserve the actual final build, style influences, supported strengths/openings/combinations, four ordered battle records, generation, deterministic seed, parent identities and a versioned fingerprint. Nested data is frozen and independent of mutable actors. Every one of sixteen abilities retains its execution ID and explicit policy.

IndexedDB transactions serialize fresh reads and writes, resolve only on complete, and preserve old data on abort. Completion is unique by campaign ID. Exports/imports validate and merge history; conflicting records or active progress are rejected. Invalid existing data is reported, never silently reset. Persistence tests include quota/abort failure, concurrent completion, duplicate retries, invalid imports, and ten history records. Actual browser campaign verification is recorded separately.

Phase 3 actual-gameplay gate passed: one four-encounter campaign created generation 1 from its actual acquired chain-lash build, then restored it byte-for-byte after reload. Practice did not create another record. Save import, conflict/corruption handling and abandonment/restart paths are verified separately. The current build passes 131 automated tests plus 23 campaign and 36 save-flow browser checks. Historical-champion encounters remain Phase 4 work.

## Phase 3 remote gate verified

Checkpoint `542fa1dbfcd83b16283222658d80db917b5d27a2` matches the verified staged tree `4f3660d38f16e4820bcba1ae743d0b54f81e7876`. Validate game run [48468171988](https://github.com/westkitty/recurring-bosses/actions/runs/48468171988) succeeded. Pages run 48468171978 correctly skipped the development branch.

## Phase 4 — the first victory becomes opposition

Historical selection resolves exact validated builds and feeds them to the ordinary shared executor. One archived champion replaces the fourth baseline; with multiple generations, an older champion also appears. No generation-based stats, replayed input or unowned actions are introduced. Compatible melee switching, directional Slipstep and a bounded movement attempt after a stalemate make the policy useful across inherited combinations. Inheritance schema and fingerprints remain unchanged.

A second actual browser expedition used scepter/chain lash, heavy armor, Vigor, and bolt/nova/ember/mend. All four encounters were won: 16.5, 19.7, 16.9 and 13.8 simulation seconds. The fourth opponent was the actual first champion, which attacked, fired its inherited abilities, dealt damage, and reached zero vitality. Completion created generation two, `champion-ebbe6898-81e6-4b7c-bd02-b73009975585`, fingerprint `champion-v1-778d0e21ff49c142`, with generation one as its historical parent.

Fifty-seven actual browser checks passed, including exact final-build inheritance, byte-identical old-record preservation, two usable full-model previews, export, reload, zero console errors and zero failed assets. Both actual snapshots are retained in `docs/evidence/phase4-actual-save.json`; no example champions are preloaded into the product. Inspection confirms distinct balanced Edge and heavy Conduit silhouettes, weapons and emitters. The initial controller defeat is retained separately and was corrected without changing game difficulty.

## Phase 4 remote gate verified

Checkpoint `cae49cf6be4df7980b9d78f0589ad30aba7e76e4` matches the exact staged/remote tree `c09af45fd0a6e3f5e3a4e044420f446ea6d2f7d4`; the branch readback and local reconstructed commit agree. Matched AI fixtures using both real records passed 29 assertions and showed different spacing, weapon switching, projectile use and combat results with shared-rule stats. The working tree was clean before Phase 5 began.

GitHub Validate game [48470445089](https://github.com/westkitty/recurring-bosses/actions/runs/48470445089) succeeded. Pages run 48470444939 correctly skipped the development branch.

## Phase 5 — a place for the consequences

The realm now has a continuous circular floor, walkable court, armory/practice/expedition stations, twelve physical Hall plinths, side colonnades, suspended machinery and a northern monument. A single shared layout governs visuals, collisions and proximity interactions. Archived models are made from the actual modular builds, including secondary weapons, and batched with their original colors. One label atlas serves a gallery; additional galleries preserve access to all older records.

Completion saves first, then stages the exact champion's assembly at its assigned plinth. Armor sections, inherited weapons, emitters and equipped-ability demonstrations appear in sequence. Recall and Skip are presentation-only; cached poses restore before reuse. Exhibitions use the exact archived adversary under an explicitly non-progressing world mode, including both restart routes.

The actual Hall suite passed 111 checks, including physical interaction, distinct construction recalls, exhibition defeat/restart/victory and unchanged history. A separate fresh four-win campaign passed 37 checks through new construction, Skip, the real new monument and reload. Fourteen-record rendering/paging uses an explicitly labeled fixture context. Warm repeated gallery/exhibition transitions held 86 geometries / 7 textures / 23 programs; the twelve-model Hall used 137 calls and 68,187 triangles in software Chromium. Menu boundary repairs and readable lineage navigation receive their own focused final check.

Final focused UI acceptance passed 44 checks: actual source-bout history, readable parent navigation, physical parent monument, narrow layout, exact unclaimed-reward return position and explicit unavailable-storage controls. The two menu defects are repaired. Final production build/typecheck and all 164 automated fixtures pass; Phase 5 is ready for its remote checkpoint.

## Phase 6 — presentation integration

Verified incoming Phase 5 checkpoint: `f897d4754e1698b7b6e930ccfcf852f50d48a8f0`; its GitHub validation succeeded. Replay is presentation-only, bounded to45 seconds/676 frames, and stores no AI intentions or queued commands. One completed clip plus the current bounded recording remain transient. Sampling cannot execute combat. The cinematic viewer provides pause, seek, speed, restart and return.

Original Web Audio synthesis supplies five musical scene treatments and combat feedback with a shared sixteen-voice maximum and explicit lifecycle cleanup. Validated local device settings cover graphics, camera sensitivity, motion, volume/mute and every keyboard action, separate from champion persistence. Pause/settings/resume restores both the correct input HUD and audio context. The Hall camera now shortens before tall columns; low podiums do not obstruct it.

Phase 6 acceptance:195 automated tests; 50 separate CPU camera checks; 35 integrated browser checks over 170.025 seconds; 13 actual camera checks. Warm transitions retained96 geometries / 7 textures / 16 programs; native audio peaked at 6 voices. Replay preserved authoritative combat and saves byte-for-byte. See `docs/PRESENTATION.md` and the detailed evidence ledger. Hardware performance remains unverified; software rendering was slow and is not presented as a 60 FPS result.

## Phase 7 — release qualification

Verified incoming Phase 6 checkpoint: `0cb96a2b56d445a49aac60aff381c21d0328d1f6`; GitHub Validate run 48475046754 succeeded. All mandatory game systems now have source and scoped execution evidence. The final regression suite contains 204tests. A fresh campaign against the production bundle under the actual repository subpath won four encounters and passed 49checks, including actual champion construction, physical history, replay isolation and reload. A separate standalone file passed 39 offline checks including real combat, saved historical AI, export and restoration.

Final boundary repairs tighten complete-checkpoint equipment validation and reserve Tab for lock/navigation. Neither changes champion schemas/fingerprints nor grants combat advantages. Existing earned records remain compatible. Bundled licenses and a self-contained export are included. See the final audit and evidence ledger for the exact runtime hashes, clearly marked interrupted run, separate packaging validation and current publication state.

## Phase 7 remote gate and release boundary

Verified source release `df31e6f25b90285be5c1a156e5414dab7370c316`, tree `be70a90173bbcf56cf6b69f5c9dcceb43ae4b94d`, was published to the development branch, read back, validated by GitHub, and safely fast-forwarded to unchanged `main`. Main validation run 48476876371 passed 204 game tests, the production build and eight Python checks. The final standalone package passed 25 bounded offline checks while retaining the compiled JavaScript/CSS from the full 49/39 production/offline runs.

Pages run 48476876276 uploaded the validated artifact, then failed because `configure-pages@v5` could not find an enabled repository Pages site. Deploy was skipped. No live URL, hosted campaign or hosted persistence is claimed. An authenticated repository administrator must enable the GitHub Actions publishing source, rerun deployment and verify the actual live game. The source implementation is complete; publication remains explicitly blocked. Exact operational evidence is in `docs/evidence/phase7-publication.json`.
