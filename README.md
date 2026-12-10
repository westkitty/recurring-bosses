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

Playable expeditions with twelve weapons, sixteen abilities, four baseline opponents, equipment acquisition, three-point build development, immutable champion snapshots and transactional local saves. Saved champions now fight independently in subsequent campaigns. Two actual campaigns have created meaningfully different generations, including defeat of the first historical champion. The physical Hall, construction, replay and final release remain later gates. See [project state](PROJECT_STATE.md), [architecture](docs/ARCHITECTURE.md), [project bible](THE_CHAMPION_YOU_HAVE_TO_DEFEAT_BIBLE.md), and [evidence](EVIDENCE.md).

The original Project-Template MIT license is preserved. Original procedural game assets are created in this repository.

## Expedition and saves

Choose a mixed loadout in the Armory, then Begin Expedition. Win four encounters; after the first three, choose an upgrade and optionally an offered item. The final victorious build becomes a saved champion. Practice does not create champions. Checkpoints are saved between encounters; refreshing restarts an unfinished encounter.

Lineage Records provides inspection, JSON export and validated merge import. Keep exports when changing browsers or clearing site data. Save failures are visible and offer retry/recovery export. See [combat catalogue](docs/COMBAT_CONTENT.md), [inheritance](docs/INHERITANCE.md), and [save format](docs/SAVE_FORMAT.md).

Later expeditions always end with the latest champion. With multiple records, one older champion also appears; every historical record remains eligible. Generation grants no stat bonus. Full-model inspection includes orbit controls and equipment-derived armor, weapons and ability emitters. See [historical selection](docs/HISTORICAL_CHAMPIONS.md) and [autonomous policy](docs/AI_POLICY.md).
