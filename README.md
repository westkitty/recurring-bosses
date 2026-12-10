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

Complete combat catalogue: twelve weapons, sixteen abilities, four autonomous opponents, mixed equipment selection, guard, evasion and shared resource rules. Campaign and historical champions are the next phases; full game completion is not claimed. See [project state](PROJECT_STATE.md), [architecture](docs/ARCHITECTURE.md), [project bible](THE_CHAMPION_YOU_HAVE_TO_DEFEAT_BIBLE.md), and [evidence](EVIDENCE.md).

The original Project-Template MIT license is preserved. Original procedural game assets are created in this repository.
