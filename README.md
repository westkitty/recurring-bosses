# The Champion You Have to Defeat

A third-person action roguelite: the combat build that wins a campaign becomes an autonomous champion in the next one.

## Development

- Install: `npm ci`
- Play locally: `npm run dev`
- Check: `npm run typecheck && npm test && npm run build`
- Browser checks: `npm run test:browser` and `npm run test:browser -- --mode=catalogue` (requires a Playwright Chromium installation)
- Repository checks: `python3 -m unittest discover -s tests -v`

The project bundles pinned Three.js with TypeScript and Vite. GitHub Pages assets use relative URLs. No paid or remote AI service is needed.

## Current state

Playable expeditions with twelve weapons, sixteen abilities, four baseline opponents, equipment acquisition, three-point build development, immutable champion snapshots and transactional local saves. Saved champions fight independently in subsequent campaigns. The physical realm, paged Hall, actual-build construction and historical exhibitions are implemented and browser-tested. Cinematic replay, original procedural audio, persistent configurable controls/graphics/motion, and bounded resource lifecycles are implemented and browser-tested. The production bundle and a self-contained offline HTML edition pass actual browser acceptance. Publication status is tracked in the project state. See [project state](PROJECT_STATE.md), [architecture](docs/ARCHITECTURE.md), [project bible](THE_CHAMPION_YOU_HAVE_TO_DEFEAT_BIBLE.md), and [evidence](EVIDENCE.md).

Settings is available at the threshold and in the pause menu. The latest completed encounter can be replayed without changing its result or champion history. See [presentation, controls and audio](docs/PRESENTATION.md).

**Release status:** source `df31e6f25b90285be5c1a156e5414dab7370c316` is verified on `main` and passes GitHub CI. Pages publication is blocked because the repository's Pages site cannot be found by `configure-pages`; the build artifact is retained. No live URL is verified. See [deployment instructions and observed outcome](docs/DEPLOYMENT.md).

The original Project-Template MIT license is preserved. Original procedural game assets are created in this repository.

## Expedition and saves

Choose a mixed loadout in the Armory, then Begin Expedition. Win four encounters; after the first three, choose an upgrade and optionally an offered item. The final victorious build becomes a saved champion. Practice does not create champions. Checkpoints are saved between encounters; refreshing restarts an unfinished encounter.

Lineage Records provides inspection, JSON export and validated merge import. Keep exports when changing browsers or clearing site data. Save failures are visible and offer retry/recovery export. See [combat catalogue](docs/COMBAT_CONTENT.md), [inheritance](docs/INHERITANCE.md), and [save format](docs/SAVE_FORMAT.md).

Later expeditions always end with the latest champion. With multiple records, one older champion also appears; every historical record remains eligible. Generation grants no stat bonus. Full-model inspection includes orbit controls and equipment-derived armor, weapons and ability emitters. See [historical selection](docs/HISTORICAL_CHAMPIONS.md) and [autonomous policy](docs/AI_POLICY.md).

## Standalone game

Run `npm run build` then `npm run export:standalone`. Open `dist-standalone/THE_CHAMPION_YOU_HAVE_TO_DEFEAT.html` in a WebGL2-capable browser. The file contains its JavaScript, styles, procedural assets, audio and license notices; no server or network service is required. Save availability depends on the browser allowing local-file storage. The tested Chromium file-origin run supports it. Use archive export/import to transfer history between origins or browsers.

Production acceptance: `npm run test:release`. Offline acceptance after export: `npm run test:standalone`.

## The realm

Enter the Realm to walk the court and Hall. WASD moves relative to the camera; middle drag or J/L/I/K looks around; E opens the nearest station or monument. The armory lies east, practice west, and the Hall north. The archive console opens all records; gallery controls display older or newer groups without deleting history. A keyboard or touch shortcut can also enter the physical Hall directly.

Each record offers a full model view, its actual four-encounter history, links to historical opposition, construction recall and an exhibition battle. Exhibitions and practice never create champions. The champion is committed before its construction begins, so Skip is safe. The Hall displays at most twelve models at once while retaining every saved record. See [realm visuals and lifecycle](docs/REALM_VISUALS.md).
