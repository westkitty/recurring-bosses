# Evidence

Add a record when you verify a change. Capture the exact commit and target environment. Use **PASS**, **FAIL**, **BLOCKED**, or **NOT RUN**, and state the scope of each result.

| Field | What to record |
| --- | --- |
| Date | Calendar date and time zone |
| Change | Issue, pull request, commit or release, and the behavior verified |
| Environment | OS, runtime and browser versions, URL or fixture when relevant |
| Commands | Exact commands and the working directory, or reproducible UI steps |
| Result | Outcome and checks covered |
| Artifact | Actions run, deployment URL, log, screenshot, or other reviewable evidence |
| Known limitations | Checks outside the scope, unresolved failures, and dependencies |

## Initial template evidence

| Field | Initial record |
| --- | --- |
| Date | 2026-12-09 (America/Detroit) |
| Change | Static starter, GitHub workflows, tests, and project guides in the commit introducing this record |
| Environment | macOS 27.2.1, Python 3.13 and 3.15, Ruby/Psych 5.3.1, Node 26, Chrome 158, actionlint 1.7.11 |
| Commands | `python3 -m unittest discover -s tests -v`, `actionlint`, and `node --check app.js` from the repository root. Serve the four staged site files under a repository subpath, then load the page and use Tab and Space to reach and check a setup item. |
| Result | PASS locally. Eight tests passed with YAML parsing enabled. Both workflows passed actionlint. At 320 and 1440 pixels Chrome loaded the page and local assets, honored the motion preference, fit the viewport, and updated the checklist through keyboard input. |
| Artifact | Starter files and tests in this commit. GitHub stores the hosted workflow runs and Pages deployment history. |
| Known limitations | This local record covers a Chrome run with emulated viewport sizes. Capture hosted and project-board verification for each repository separately. |

A repository created from this template starts with its own unverified configuration. Record the first validation run, browser preview, and any live deployment for that repository using the fields above.

## 2026-12-09 — Phase 0

Original repository 23 files, each Git blob SHA verified; original signed commit reconstructed as `857788e2bce43b73095d6633a6e20af1f9d31935`. New isolated checkout has no unrelated modifications. Installed exact dependencies from npm. `npm run build` passed (foundation JS 531.58 kB / 131.68 kB gzip); fixed-clock test and legacy repository checks executed. Phase 0 is only a technical foundation, not a gameplay claim. Pages workflow now builds Vite output and retains the original default-branch deployment gate.

## Phase 1 browser evidence

See `docs/evidence/phase1-browser.json`: Chromium 158.0.8127.0, 800x500, low quality, actual DOM and keyboard input with read-only observation. Victory, idle defeat, pause/escape and restart passed without state mutation or time acceleration. Zero console errors. GPU stats are a software-rendered cloud sample; no physical-device claims. The aiming lab reports are CPU fixtures only.

Focused ranged readback: `docs/evidence/phase1-ranged-browser.json` records an actual keyboard-driven bow victory in 11.5 simulation seconds, player vitality111.2, 14attacks, 7 damaging arrows, no console errors. Tactical movement and committed projectiles were preserved.

## Phase 2 — content and independent opponents

TypeScript passed. Vitest: **57 tests passed in 3 files** (48 content/executor fixtures and 9 prior regressions). Production build passed: 668.06 kB uncompressed JavaScript, 175.49 kB gzip at this pre-final Phase 2 build. Repository Python checks: 7 passed, 1 explicitly skipped because the optional Ruby/Psych YAML parser is unavailable.

Four baseline opponents were observed through real browser UI/keyboard interaction, with read-only gameplay snapshots. Each ran at least twelve simulation seconds. Mean range after settling: Edge 2.74, Bulwark 4.50, Distance 8.10 and Conduit 11.50. Their observed action sets differed; all dealt damage autonomously. No browser errors or failed requests. See `docs/evidence/phase2-baselines-browser.json`. The condensed trace explicitly records sample indices and original counts. This observation does not claim four victories.

The first catalogue pass demonstrated actual hits for the first ten weapons, then failed the pike case using continuous forward/attack. A separate labeled CPU fixture reproduced legitimate committed-angle misses and verified ordinary spacing. No weapon buff was made to satisfy automation. Browser retest uses spacing and remains a separate evidence tier.

A short-viewport title footer obscured Choose Opponent at 800×540. The layout now places the footer after content. Scoped telegraph repairs align pike with its release lunge and tether with its committed forward cone. Touch controls receive equipped names and hide unavailable slots/interactions. Final browser retests and the phase checkpoint are appended after completion.

### Phase 2 catalogue and layout browser gates

The complete catalogue retest passed all 32 checks: twelve real weapon hits, sixteen emitted player ability executions, selectable four-opponent UI, and zero console errors. See `docs/evidence/phase2-catalogue-browser.json`. The pike landed with ordinary range-aware keyboard input; no simulation state was injected.

Eleven targeted browser layout/input checks passed, including normal Choose Opponent click at 800×540, keyboard focus restoration, and 360×780 touch emulation with exactly the two equipped named skills. Ordinary touch activation fired Slipstep. Unavailable Inspect and ability slots remained hidden/disabled. No errors or failed requests. See `docs/evidence/phase2-layout-browser.json`. This is emulation, not physical-device certification.

Actual opponent observation identified a melee AI deadband: the heavy opponent could stop outside its own weapon range. A focused repair caps melee approach thresholds at weapon reach. Edge and ranged trajectories remained unchanged in paired deterministic fixtures; fresh real-browser defender evidence follows.

### Phase 2 final regression gate

Final build/typecheck and **60 automated tests passed**. After the spacing repair, an actual browser Bulwark retest observed five halberd starts and five hits in 8.0167 simulation seconds, with 73.968 damage, no errors and no failed requests. See `phase2-bulwark-browser.json`.

The current complete opponent was defeated using ordinary keyboard input with recurve, ward, rush and nova: seven simulation seconds, 120 damage dealt and 86 vitality remaining. An idle fresh player then lost at 5.2 seconds; pause/resume and restart passed. Zero console errors. See `phase2-smoke-browser.json`. An earlier aggressively played melee attempt lost legitimately and remains recorded separately; no runtime difficulty reduction was made to manufacture a test win.

Final Phase 2 production bundle: 668.37 kB JavaScript / 175.58 kB gzip; CSS 13.16 kB / 3.91 kB gzip. These are file sizes, not device-performance measurements.

## Phase 3 — actual campaign and persistent inheritance

TypeScript, production build and **131 tests in six files passed**. This includes 46 inheritance tests, 19 IndexedDB tests and six progression-transition tests in addition to combat regressions. Test records are explicitly synthetic.

The actual input-driven Chromium expedition won all four encounters (15.4167, 21.2833, 26.3000 and 19.1000 simulation seconds). The player acquired chain lash into the second weapon slot after the first win, then earned one power, one vitality and one haste upgrade. The final longsword/chain-lash, balanced/Vigor, rush/mend/nova/ward configuration was copied exactly into generation 1. Its four source battle records and campaign identity match observed gameplay.

Champion: `champion-b11db68f-82f4-4b1a-85ec-cf67bd32e56e`; fingerprint `champion-v1-cb8dbd3cf6bd2aad`. Browser proof: `docs/evidence/phase3-campaign-browser.json`; exact exported profile: `docs/evidence/phase3-actual-save.json`. These records originated in actual browser fights and are not preloaded into the game.

The campaign browser passed 23 checks: genuine four-win completion, real equipment acquisition, exact inheritance, inspection/export, byte-identical restoration, idempotent duplicate import, corrupt-import rejection, a subsequent practice victory with no new champion, two reloads, no console errors and no failed assets.

Integration review found and corrected two boundary defects: Abandon rendered the next-run button before clearing its busy state; final completion first went through a setter that rejected an already-completed ID. The completed path now directly invokes the store's idempotent atomic completion API. A targeted actual browser test passed another 36 checks: active checkpoint restore/Continue, two complete abandon/start cycles, different new campaign IDs, immediately enabled start button, eight byte-identical historical preservation readbacks, final reload, no errors/assets missing. See `phase3-save-flow-browser.json`.

The direct completion API is separately tested under simultaneous connections and a repeated completion while a newer campaign is active. Request-success followed by transaction abort and quota-failure rollback both preserve prior data.

## Phase 4 — historical opposition

Production build/typecheck and **154 tests in eight files passed**. The historical selector uses exact validated records; the shared executor retains costs, reaction delay, collision and upgrade limits. New fixtures cover deterministic scheduling, untouched source records, fair high-generation stats, event-log independence, compatible weapon switching, directional Slipstep, and bounded movement attempts after a stalemate. The version-one inheritance outputs and original champion fingerprint are unchanged.

The first actual second-expedition attempt failed legitimately in its first encounter with the opponent at 5.04 vitality. Evidence is retained in `docs/evidence/phase4-historical-initial.json`. It requested no Mend input and exhausted healing resources. Replaying its recorded ordinary keys reproduced the defeat, every player metric and all fifteen action-start ticks. The acceptance controller was corrected to reserve healing resources and respond on an integer-tick cadence; no combat stat or outcome was changed for this failure.

Current Phase 4 production bundle: 712.53 kB JavaScript / 189.70 kB gzip, 16.27 kB CSS / 4.55 kB gzip. These are build sizes, not physical-device performance measurements. Actual second-campaign results are recorded separately before the remote gate is accepted.

The corrected actual browser expedition passed **57 checks** and won all four bouts in 16.5 / 19.7 / 16.9 / 13.8 simulation seconds. The final opponent was the genuine first champion with its exact saved build; it used owned weapons and abilities, obeyed observed cooldowns, dealt damage and was defeated. The new heavy Conduit build preserved scepter/chain lash, bolt/nova/ember/mend, Vigor, and one earned upgrade of each kind. Generation two records generation one as its parent. Exact evidence: `docs/evidence/phase4-historical-browser.json` and `docs/evidence/phase4-actual-save.json`.

Both actual model previews were opened through the UI and visually reviewed: full silhouettes remain visible above the captions, with different armor profiles, weapon geometry and style treatments. Both records and the entire save restored byte-for-byte after reload. No browser console errors or failed assets occurred. The browser controller sends ordinary keyboard input; it cannot set health, wins, champion records or simulation time.

A separate **CPU fixture**, `scripts/champion-comparison.mjs`, compared both exact actual records under two matched seeds and the same player controller. All 29 assertions passed. Generation one used chain/longsword, rush/nova/ward, 1–5 swaps and mean spacing 3.70–3.82 units, with no projectiles. Generation two used scepter/chain, bolt/ember, 0–1 swaps and mean spacing 6.17–7.08 units, emitting 20–24 projectiles. Their 150/165 vitality follows the ordinary balanced/heavy armor rule and shared upgrade budget; actor parity checks found no generation bonus. Both source profiles remained unchanged. See `docs/evidence/phase4-ai-comparison.json`; this supplements the actual browser campaign and is not another browser victory claim.

## Phase 5 — physical history and construction

The shared realm layout and input guard pass ten new fixtures; **164 tests in nine files** pass in total. Tests physically traverse the pure movement rules from spawn to all four stations and twelve podium approaches, exercise column obstruction and alternate routes, enforce the circular boundary, page fourteen immutable records, and reject realm combat/outcome effects.

The actual realm browser suite passed **111 checks**. In its earned-history context, ordinary WASD/E input reached both original monuments, opened their exact records, verified keyboard focus and realm pause/resume, recalled two distinct constructions, and skipped safely. An actual historical exhibition ended in defeat at 11.4 seconds; both restart routes preserved the selected opponent and exhibition mode; a later actual victory completed at 33.1 seconds. The complete two-record save stayed byte-identical through defeat, restart, victory, export and reload. Zero console errors or failed requests. See `docs/evidence/phase5-realm-browser.json`.

A separate context imported fourteen validated presentation records: the two exact earned champions plus twelve explicitly synthetic fixtures. It physically walked to and E-inspected all fourteen across twelve-plus-two gallery pages. The fixture is never preloaded into the product and does not prove twelve additional campaign wins. Provenance and hashes are in `docs/evidence/phase5-fixture-manifest.json`.

After both pages were warmed, three gallery/exhibition-return cycles held **86 geometries, 7 textures and 23 programs** exactly constant. The twelve-model Hall measured **137 draw calls and 68,187 triangles**; the two-model page measured **115 calls and 32,597 triangles**. One shared generation-label atlas serves each nonempty page. These are Chromium/SwiftShader software-renderer allocation and draw observations, not physical-device FPS certification.

A separate fresh browser profile completed another genuine four-bout campaign using the default mixed build and three normal upgrade choices. Actual victories took 9.4 / 21.5 / 35.6 / 11.0 simulation seconds. **37 checks passed**: completion committed the exact winner before a new, non-recall construction; the rendered subject matched that build; a middle-assembly screenshot was reviewed; Skip reached completion; Enter Hall placed the player before the new monument; ordinary E opened it; export and reload retained one record without duplication or automatic ceremony. The genuine profile is `docs/evidence/phase5-construction-actual-save.json`; evidence is `phase5-construction-campaign.json`. This is a fresh-profile campaign, not generation three of the earlier lineage.

Source review found two menu boundaries needing repair: resuming an unclaimed reward from a realm station retained the realm HUD and stale return position; opening Records during unavailable storage exposed inactive save buttons. Reward entry now remembers the player and clears realm presentation. Archive save controls now disable with a visible error/retry; storage opening is serialized and refreshes whichever relevant menu is active. Inspection also gains readable historical-parent navigation and the actual four-bout record table. Focused browser readback is recorded before accepting the remote gate.

The focused final UI check passed **44 checks**. It compared every displayed history row with the two real saved profiles, followed the readable parent link, returned to that parent's physical podium, inspected with E, and verified 360×780 layout without horizontal body overflow. A separately labeled synthetic unclaimed-reward checkpoint verified HUD/class cleanup and return to the exact walked realm position. An explicit IndexedDB-open failure fixture verified disabled export/import, visible error and Retry Storage through Realm → Records. The initial harness incorrectly attempted the intentionally disabled home Lineage button; that navigation failure is retained separately. No runtime changes were needed for the harness correction. See `docs/evidence/phase5-lineage-ui.json`.

Final Phase 5 build/typecheck and all **164 tests** pass. Production assets: **744.10 kB JavaScript / 198.99 kB gzip**, **20.22 kB CSS / 5.38 kB gzip**. Phase 5 has 192 passed browser checks across three distinct scoped suites; they are not a single uninterrupted session or physical-device benchmark.

## Phase 6 — replay, audio, accessible settings and resource stability

TypeScript, production build and **195 tests in twelve files passed**. Eleven replay tests include 12,000 captures at a steady 676-frame maximum, metadata/weapon changes, bounded collections, source immutability, lifecycle interpolation and 1,000 seeks with combat/AI execution prohibited. Ten audio tests cover denied/retried gestures, one context, event-ring processing, the shared sixteen-voice cap, mute/pause/visibility cleanup and disposal. Ten preference tests cover corrupt/incompatible values, unavailable storage and duplicate-equivalent keys.

The integrated browser suite passed **35 checks over 170.025 wall seconds**. It imported the two genuine earned champions through the UI, changed real renderer presets, rebound attack to Z, rejected a duplicate key, persisted settings through reload, unlocked a native running AudioContext, and resumed the realm after paused settings. The rebound key executed an actual attack; an autonomous opponent then won a real practice encounter. That 5.1667-second encounter produced 79 replay frames / 162,194 serialized bytes. Playback, pause, end seeking, half speed, restart and Escape return passed. The original world and complete save stayed byte-identical throughout replay.

Six repeated cycles traversed Hall, inspection, construction, exhibition, replay and low/high/medium quality changes. All retained **96 geometries, 7 textures and 16 programs** after warm-up. Five samples showed the actual Hall; one sampled the previous rendered title counters before the next frame, so it is not used for Hall draw statistics. The final three confirmed Hall samples were **172 draw calls / 50,690 triangles** at medium, 1280×800, DPR1, with two actual archived models. The archive had one label atlas and one page build. Native audio peaked at six active voices under its sixteen-voice ceiling; eighteen actual combat cues were processed and played, with no audio errors. The remaining checks passed reduced-motion three-second construction, 360px settings layout, keyboard reset, exact save restoration and transient replay disposal on reload. Zero console errors, failed requests or HTTP failures. See `docs/evidence/phase6-polish-browser.json`.

Timing is explicitly software-renderer evidence: Chromium 158/SwiftShader, with another scoped browser running during part of the session. The late window had about 283 ms median sampled frame intervals and 1.9 ms median JavaScript render-call time. The Phase 6 interval collector excluded intervals of one second or longer; these are diagnostic samples, not a hardware FPS benchmark or a 60 FPS claim. Memory/resource plateaus, not high frame rate, are established here.

A separate actual-browser camera test passed **13 checks**. Ordinary WASD/J/L reached a real column and orbited into its direction; the camera shortened from 9.161 to 2.264 units, its final segment cleared the physical column by 0.351 units, and reverse orbit released it. Both earned records remained unchanged. The companion `scripts/camera-math-check.mjs` passed **50 synthetic CPU geometry checks**, explicitly distinct from browser gameplay. See `phase6-camera-browser.json` and `phase6-camera-geometry.json`.

Read-only integration review found and repaired a settings-return issue before acceptance: the stale settings menu kept audio paused after Resume. Pause/Resume now restore the menu context, HUD and realm styling. The initial polish harness used an insufficient fixed 200 ms audio-readiness delay; its retained trace is `phase6-polish-initial.json`. Waiting for the actual resumed state passed with unchanged runtime. The initial camera harness stopped at the expanded safety boundary before a physical-column intersection; its retained trace is `phase6-camera-initial.json`. Only the ordinary-key test stopping condition changed.

Production assets: **777.52 kB JavaScript / 209.66 kB gzip**, **22.68 kB CSS / 5.83 kB gzip**. All assets and audio are original procedural/bundled content. Physical-device FPS, physical gamepad/touch hardware and speaker listening remain unverified. The browser and servers closed after both successful runs.

## Phase 7 — production acceptance and release candidate

A clean `npm ci`, TypeScript check and production build passed. The final unit suite is **204 tests in twelve files**. Python repository checks passed seven with one optional Ruby/Psych parser skip; all five workflow/issue YAML files separately parsed with PyYAML. The Pages default-branch gate and permissions remain intact. Uploading the validated artifact now precedes Pages configuration, preserving the build if site configuration is unavailable.

The final source audit corrected two functional boundary defects: completed imported campaigns now reject weapons/abilities inconsistent with their fourth victory before any IndexedDB write; Tab is reserved for lock/navigation in both interactive rebinding and restored preferences. Regression cases cover invalid and valid complete imports, untouched prior exports and ordinary equipment rewards. The audit also corrected obsolete deployment instructions, added exact bundled license notices, and made frame diagnostics retain long intervals instead of omitting them. See `docs/RELEASE_AUDIT.md`.

The production browser served **only built `dist` files beneath `/recurring-bosses/`**. A fresh profile, with no imported progress or state injection, completed all four encounters through ordinary keyboard/UI input: **5.9 / 25.0 / 26.3 / 11.0 simulation seconds**, retaining equipment and earning one Power, Vitality and Haste upgrade. **49 checks passed**. Champion `champion-363bb0de-cbd2-4920-babb-382d409bbdc4`, fingerprint `champion-v1-62ed5803a3b51dce`, was committed before its actual-build construction. Safe Skip, physical monument/E inspection, export, reload and duplicate prevention passed. The final replay had 167 frames / 11.033 seconds / 414,079 serialized bytes and did not alter the encounter, result or save. Every served response matched the frozen build, every request stayed within the repository subpath, and runtime/controller/script/build hashes stayed unchanged during the run. Zero console errors, failed requests or HTTP failures. See `phase7-production-browser.json` and `phase7-production-actual-save.json`.

An earlier production attempt was deliberately stopped before any win when the audit identified the two boundary repairs. `phase7-production-interrupted.json` records zero completed bouts and no acceptance claim.

The first standalone HTML export passed **39 offline file-origin checks**: fresh startup and IndexedDB, actual attack/movement/practice defeat, replay isolation, the Tab reservation fix, UI import/inspection of the two previously earned records, an actual historical exhibition defeat, exact export and reload. No HTTP, WebSocket or additional file dependency was requested; only the HTML open/reload occurred. Its recorded hash is `0dd6789de53604856a98f55d834d8142c751e3743d6a6e4de236a849eefd1cb0`. See `phase7-standalone-browser.json`.

Final packaging replaced the obsolete Phase 0 pre-JavaScript fallback with a release loading message and a no-JavaScript explanation, declared the exporter's exact parser dependency, and added reproducible export/test commands. After another clean install/build, the **JavaScript and CSS were asserted byte-identical** to both full browser runs: JS `d97b2afa02c38e3eeefc7e75396e5ddd653d302f1f3ed58413d64e4a0cb4113f`; CSS `85e5b2d920b9f6c770fc7b4a2853b7491725451feb519b9b288394f9c6243868`. Only the HTML shell and development packaging metadata changed. The final standalone file is 804,960 bytes / SHA-256 `8b86ed41066f5e49a4f06c327f7eda4c947f693876baea0247441026b1393e2d`; its bounded final smoke is recorded separately without overwriting the full combat run.

The final packaged file passed **25 bounded offline smoke checks**, including identical compiled JavaScript/CSS, deterministic export, fresh file-origin startup, exact embedded licenses, earned-profile import/inspection, export and same-file reload. The browser made zero HTTP/WebSocket/additional-file requests and reported zero failed requests or console errors. See `phase7-standalone-final-smoke.json`. This packaging check preserves the separate 39-check full offline combat trace.

Final production assets: 778.07 kB JavaScript / 209.86 kB gzip; 22.68 kB CSS / 5.83 kB gzip. Native GPU/mobile/gamepad hardware and speaker listening remain unverified. All measured browser runs used Chromium 158/SwiftShader; resource stability is established, not hardware 60 FPS.

### Phase 7 remote release and publication outcome

Release checkpoint `df31e6f25b90285be5c1a156e5414dab7370c316` has exact staged/remote tree `be70a90173bbcf56cf6b69f5c9dcceb43ae4b94d` and verified Phase 6 parent. The development branch was advanced without force and independently read back. [Development CI 48476796520](https://github.com/westkitty/recurring-bosses/actions/runs/48476796520) succeeded before unchanged original main was safely fast-forwarded. Main's remote readback matched that release exactly. [Main CI 48476876371](https://github.com/westkitty/recurring-bosses/actions/runs/48476876371) passed 204 game tests, TypeScript/Vite build and all eight Python checks; the CI runner has the optional YAML parser absent locally.

[Pages run 48476876276](https://github.com/westkitty/recurring-bosses/actions/runs/48476876276) also passed tests/build and uploaded the complete `dist` artifact before configuration. Artifact `16369111249` is 958,300 bytes with ZIP digest `sha256:6a2e34060de6b35beed6d59ab09ee594d3715dee35956c6f51660eb5529d4093`. The following `actions/configure-pages@v5` step failed with **Get Pages site failed / Not Found**. Deployment was skipped. This reproduces the original repository configuration blocker; it is not a game build failure or a successful publication.

The conventional URL `https://westkitty.github.io/recurring-bosses/` was attempted and was not accessible through the public retrieval tool. That tool result does not establish a specific HTTP status. No configured live URL, hosted gameplay or hosted persistence is verified. The connected tools expose no supported Pages-site configuration mutation, and the available browser settings session was unauthenticated. No permission, visibility or secret changes were made. The remaining action is authenticated repository Pages enablement with GitHub Actions as source, followed by a default-branch workflow rerun and actual live validation. Full structured release evidence is `docs/evidence/phase7-publication.json`. A documentation-only follow-up records this observed outcome without changing the tested runtime.
