# Presentation, replay and device preferences

## Authority

`combat.ts` owns combat outcomes. `replay.ts` records presentation snapshots at fixed simulation ticks; it never imports the executor or tactical policies. `main.ts` retains the authoritative encounter while the viewer renders a separately reconstructed world. Scrubbing, restarting, changing playback speed and exiting cannot alter the original encounter or archive. Replays are transient and never become champion intelligence or save records.

## Replay bounds

The recorder keeps at most 676 frames and the latest 45 simulation seconds at 15 samples/second, plus a terminal sample when needed. Per-frame caps are eight actors, 96 projectiles, 96 effects and 64 obstacles. Strings, status/cooldown maps, abilities and hit lists are bounded. Current actor metadata is reused until equipment changes. Dropped ring slots and inactive metadata references are released.

A completed clip is deeply frozen and independent of subsequent captures. One completed clip and one current recording may coexist; starting another encounter resets the current ring. Sampling interpolates matching positions and angles while action phases, health, equipment and entity lifecycle stay attached to recorded frames. No queued command, AI intent or growing combat event log is retained. The read-only diagnostics report recording bounds and the actual completed clip's serialized byte count; serialized bytes are not a JavaScript heap measurement.

The viewer provides play/pause, timeline seeking, restart, quarter/half/normal/double speed and return. Its camera frames the recorded fighters. Reduced motion removes the automatic orbit. The title exposes the most recent completed clip, and practice/exhibition/defeat results provide direct replay access. A replay is discarded on browser reload.

## Sound

`audio.ts` synthesizes original musical notes and combat feedback through Web Audio. No external recording, network audio service or paid backend is used. A user gesture unlocks the context. Realm, combat, construction, menu and replay have distinct scene treatment. Combat cues read actual event records and never write them. Replay uses ambience without replaying historical damage cues on seek.

Music and effects share a sixteen-voice maximum. Temporary nodes disconnect after ending; pause, mute and disposal clear scheduled activity. There is one reusable noise buffer and a bounded cue-throttle map. World replacement, event-log trimming and clock resets are handled explicitly. `audio.stats()` exposes actual context/voice/cursor state for browser verification. Context-running evidence does not certify physical speaker quality.

## Device preferences

`champion-preferences-v1` is separate from the version-one champion database and does not affect champion fingerprints. It stores only rendering quality, sensitivity, reduced-motion choice, audio volume/mute and the complete keyboard map. Unknown schemas, invalid JSON, nonfinite values, unsupported keys and duplicate bindings fall back safely. Missing or blocked local storage leaves settings usable for the current visit and reports the persistence limitation.

Settings is available at the threshold and from the pause menu. Returning from settings restores pause; Resume returns to the same authoritative encounter/realm state and restores its HUD. Keyboard capture rejects duplicates, reserves Tab for lock/navigation, supports Escape cancellation and offers Reset Keyboard. Dynamic HUD, realm interaction and help labels follow the actual bindings. Mouse, touch and standard gamepad adapters remain available.

Reduced motion can follow the device, be enabled or be disabled. It removes cinematic camera orbits, suppresses ambient animation, disables CSS transitions and shortens construction to three simulation seconds. Action telegraphs and recovery information remain visible. Essential combat status also appears as text rather than depending only on color.

## Rendering and lifecycle

Low disables shadows and stars; medium/high use distinct effect budgets and shadow-map resolutions, with pixel-ratio caps. Old shadow maps are disposed on preset changes. A single renderer and animation loop serve realm, combat, construction, inspection and replay. Hall models are instanced in bounded twelve-record pages; one label atlas serves a page. Tall Hall columns shorten the final smoothed camera segment, while low podiums do not obstruct it.

The main loop samples at most 300 positive finite frame intervals, including intervals longer than one second, and 300 render-call CPU timings. These observations identify the current environment and are not claims of hardware FPS. Browser acceptance checks resource plateaus after warm-up across realm, exhibition, construction, replay and quality changes. Hidden tabs pause active play, stop audio and freeze cinematic progression. Page disposal closes the save store, input listeners, audio context and renderer.

## Validation commands

- `npm run typecheck`
- `npm test`
- `npm run build`
- `npm run test:polish`
- `npm run test:camera`

Browser scripts launch their own Vite server in the same process and close both server and Chromium on success or failure. Playwright Chromium must be installed; the optional `CHAMPION_TEST_CHROMIUM_MODULE` environment variable points to an installed compatible Chromium provider. Actual run results and scoped limitations belong in `EVIDENCE.md` and `docs/evidence/phase6-*.json`.
