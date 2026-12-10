# Feature verification

| Capability | Current evidence |
|---|---|
| Three.js build and relative asset paths | Local build and GitHub Phase 0 CI passed |
| Third-person movement, combat, opponent autonomy | Actual browser observed |
| Victory, defeat, pause/resume and restart | Actual input-driven browser test passed |
| Twelve weapons / sixteen abilities | Shared execution; 60 combat/content fixtures; all 28 items exercised through actual browser UI |
| Keyboard and mouse | Browser exercised |
| Touch/gamepad adapters | Source + isolated adapter tests; hardware unverified |
| Four baseline opponents | Twelve simulation seconds each in real Chromium; distinct ranges and action sets |
| Campaign/inheritance/persistence | Actual four-bout browser completion; exact final build; saved champion restored; valid/corrupt import and practice isolation verified |
| Historical champion AI | Actual generation-one adversary fought and defeated in a later browser campaign; exact inherited actions, costs and record preservation verified |
| Champion differentiation | Actual second campaign created heavy Conduit generation two; distinct weapons, abilities, armor, model, strengths and weaknesses; full-model UI previews inspected |
| Physical realm and Hall | Actual WASD/E navigation and fourteen-record twelve-plus-two gallery inspection; shared collision layout and bounded model batching |
| Construction | Actual new campaign winner assembled from its committed build; both earlier champions recalled; Skip/reload preserve exact records |
| Historical exhibitions | Actual defeat/restart/victory and repeated returns preserve the entire archive |
| Replay | Actual encounter capture, playback, pause, seek, speed and return; authoritative world/save unchanged; bounded 45-second recorder |
| Audio and settings | Native running AudioContext, bounded voices, actual graphics presets, persistent rebindings/sensitivity/motion/mute;195 automated tests and48 scoped browser checks |
| Long-session resource stability | Six transition cycles/170-second acceptance; warmed96 geometries / 7 textures / 16 programs; hardware FPS unverified |
| Production release | Fresh four-bout campaign against built repository-subpath assets: 49 checks passed, exact successor/construction/replay/export/reload |
| Standalone file | 39 full offline file-origin checks plus 25 final packaging checks; combat/historical exhibition and save restoration; no network dependencies |
| Public Pages deployment | Source release verified on main; CI and artifact upload pass. Pages configuration fails with site Not Found in run 48476876276; deployment skipped, no live URL verified |
