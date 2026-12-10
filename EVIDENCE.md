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
