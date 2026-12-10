# Realm and archive presentation — Phases 5–6

## Scene and physical layout

The realm is a separate architectural scene in [`src/view.ts`](../src/view.ts), built from the shared coordinate source in [`src/realm.ts`](../src/realm.ts). It has a continuous circular stone floor of radius 46. The central ceremonial arena retains its original radius of 14; entering the realm does not enlarge the combat arena or its architecture to match the walking boundary.

| Element | Shared position or dimensions |
| --- | --- |
| Player arrival | `(0, 24)` |
| Central arena | Center `(0, 0)`, radius 14 |
| Armory station | `(12, 16)` |
| Practice station | `(-12, 16)` |
| Expedition station | `(0, 20)` |
| Archive station | `(0, -10)` |
| Twelve podiums | Alternating `x = -9, +9` at `z = -14, -19, -24, -29, -34, -39` |
| Podium geometry | Radius 1.4, height 0.48, statue feet at 0.5 |
| Twelve side columns | `x = -16, +16` at the same six rows; collision radius 1.05 |

The visible podium bases and column bases use these shared positions and radii. Their collision remains owned by the pure realm/combat simulation. The renderer introduces no additional collision law. Station markers are deliberately luminous, non-solid signals rather than stone obstacles in the aisle.

The earlier circular colonnade and arena beacons are hidden in realm mode. This prevents the combat backdrop from becoming an uncoupled obstruction in the larger walkable space. The Hall's clear central aisle, paired podium rows, and real side-column positions form the physical route into the archive.

## Art direction

The architecture uses dark blue stone, pale structural capitals, warm bronze inlays, and cool cyan light. Large masses establish the space: the continuous foundation, tall paired columns, high transverse beams, suspended circular machinery, and the distant northern monument. Fine floor lines and generation plaques supply the smaller scale around the player and individual champions.

The central procession line continues across the arena into the Hall. Podium thresholds connect each pair of historical figures to that axis. Stations have distinct hovering symbols and readable floor names. Suspended rings rotate slowly above the archive, and station symbols float gently when reduced motion is disabled. The distant structures stand outside the walkable floor; architectural columns inside it come from the shared collider layout.

All geometry, textures, and labels are generated locally. There are no remote image requests, downloaded character assets, or additional rendering dependencies.

## Actual historical models

`setArchive(champions: readonly Champion[], page: number)` obtains the same `realmPage` placements used by the realm's interaction logic. It displays at most twelve records at once. The full saved archive remains independent of that display cap, and every page can reuse the same physical podiums.

Each displayed champion is assembled from its actual saved build through the existing modular `makeRig` and `makeWeapon` paths. The figure preserves:

- Its armor silhouette and associated cloak/helmet proportions.
- The actual active weapon, including the existing distinct weapon geometry.
- A separate display of the other saved weapon beside the figure.
- The selected ability-family emitters.
- Its validated dominant-style coloration.
- A generation plaque with its real generation, style, and weapon names.

Left-side statues face the central aisle with yaw `+π/2`; right-side statues use `−π/2`. Their feet rest at the shared podium height. These are presentation models, not additional simulation actors. Historical combat continues to construct an ordinary autonomous opponent through the existing encounter/exhibition paths.

## Batching and bounded resources

The renderer creates temporary exact modular rigs when a visible page changes, captures their mesh transforms, and batches those meshes by shared geometry and material properties. Original colors are preserved as instance colors. Material parameters such as metalness, roughness, opacity, and face orientation remain part of the batch key. This retains different equipment and armor while avoiding a separate draw for every body plate of every statue.

Static archive models do not cast individual shadow-map passes. They retain lighting and the physical podium surface beneath their feet. The live player and combat actors keep the renderer's existing quality-controlled shadow behavior.

Rebuilding depends on the visible page number and its ordered fingerprints. Repeated `setArchive` calls with unchanged visible content reuse the existing model batches and plaques. Changes to archive totals can update page metadata without rebuilding unchanged visible geometry.

Generation plaques use one 2048 × 1024 texture atlas for a nonempty page, with up to twelve small meshes reading different atlas cells. On a page rebuild:

1. Previous instance objects dispose their instance buffers.
2. Page-specific plaque geometries are disposed.
3. The plaque material and texture are disposed, and the texture is removed from the renderer's ownership set.
4. The old page group and cached model bounds are cleared.

Shared rig geometry and compatible materials remain in bounded caches for reuse. The cache keys describe supported geometry/material combinations and fixed display slots, rather than arbitrary champion IDs. Temporary rig-specific flash/telegraph materials are removed after baking.

Final `dispose()` removes the resize listener, releases the current archive page, disposes remaining instanced objects, and releases owned geometry, materials, textures, environment target, and renderer resources. There is no extra canvas or animation loop.

## Construction from a committed snapshot

The controller supplies a realm world containing the new champion at its actual podium. The rendering inputs are:

- `ViewState.mode = 'construction'`.
- `constructionChampionId`, matching the actual enemy actor ID and historical record.
- `constructionProgress` from zero to one.
- The existing measured `inspectionBottom` clearance for the construction caption.

The renderer hides that champion's static instance entries while the animated figure occupies the same podium. Other historical figures remain present. It hides the player and combat effects for the ceremony, without changing actor health, positions, statuses, cooldowns, resources, or the saved champion.

The assembly sequence activates the surrounding machinery, forms the legs, brings in the torso and arms, lowers the helmet, and manifests both inherited weapons. Ability-family emitters become visible as the figure completes. Its final phase selects only IDs from the actual equipped ability list and demonstrates their visual form: a protective shell or counter, a focus crown, movement trace, close ring, forward filament, offset ground strike, projectile fan, or three orbiting blades as appropriate.

These demonstrations are explicitly presentation effects. They do not invoke damage, heal the actor, or change the authoritative world. They are not a replay of previous player inputs and are not evidence of autonomous combat execution; the historical combat system supplies that independently.

The ceremony camera uses the cached bounds of the actual final model, including its secondary weapon, and orbits the podium. It renders above the measured bottom caption, using the remaining viewport's aspect ratio. This keeps the figure separate from the text area instead of covering its feet with a caption.

Every attachment's original position, rotation, scale, and visibility are captured when the rig is made. Those poses are restored before each presentation pass. Leaving or skipping at any assembly phase therefore cannot leave a cached arm, leg, helmet, or weapon displaced or scaled down in later inspection or combat.

Champion creation and saving are controller/storage responsibilities and occur before presentation. Skipping or recalling the ceremony does not create, modify, or save a champion through `GameView`.

## Reduced motion

With reduced motion enabled, the complete figure is presented without flying assembly parts. The camera uses a fixed angle; suspended machinery and station symbols remain still; assembly shards are hidden. The capability demonstration uses a static visual state for an actually equipped ability. The controller owns the shorter ceremony duration. The renderer does not change campaign timing or combat rules.

## Read-only inspection data

`archiveStats()` returns a fresh diagnostic object containing:

| Field | Meaning |
| --- | --- |
| `page`, `pageCount`, `total`, `capacity` | Current paging metadata; capacity is twelve. |
| `visibleChampions`, `visibleIds` | Mounted page records excluding the static figure currently replaced by construction. The archive scene itself is rendered only in realm/construction contexts. |
| `batches` | Number of model instance batches on the mounted page. |
| `labels`, `labelTextures` | Mounted generation plaque count and atlas count; a nonempty page uses one atlas. |
| `rebuilds` | Number of actual visible-page rebuilds. |
| `constructionChampionId`, `constructionProgress` | Current visual construction target and progress. |
| `demonstrationAbility` | The currently demonstrated equipped ability ID, or `null`. |

The existing `stats()` continues to report renderer calls, triangles, geometries, textures, and program count. These observations allow page-cycle and cleanup checks. They do not establish a physical-device frame-rate claim.

## Camera, replay, and graphics controls — Phase 6

The Hall camera now shortens its final smoothed line of sight before a tall column. The intersection uses only `REALM_LAYOUT.columns`, with the column radius plus 0.28 units of camera clearance and a small gap before the intersection. It tests the column's vertical extent as well as its circular footprint. Low podiums do not trigger this camera correction. The pure `hallCameraFraction` helper returns the unobstructed fraction of the requested camera segment; it does not change movement, collision, or world state. `stats().camera` exposes the actual camera position, look target, view mode, and `obstructionLimited` flag for read-only acceptance checks.

Replay is a presentation of the recorded world supplied by the controller. Its camera centers between the two combatants and fits their separation plus weapon clearance to the available viewport. The recorded world clock drives a gentle viewing orbit and cosmetic animation; pausing that clock also freezes those visuals. Reduced motion removes the orbit. The existing `cameraYaw` input supplies an optional viewing offset. The camera reserves the controller's measured `inspectionBottom` caption clearance and computes its fit using the remaining viewport's aspect ratio. Replay rendering never changes the recorded world or starts a second simulation or render loop.

The stone and lighting palette is now darker blue-black, with bronze edges, warm directional highlights, and cool rim light. Combat style colors and telegraph colors retain their existing meanings.

Graphics settings change actual rendering work:

| Preset | Pixel-ratio cap | Shadow map | Visible effect cap | Stars |
| --- | --- | --- | --- | --- |
| Low | 1 | Disabled | 20 | Hidden |
| Medium | 1.5 | 1024 × 1024 | 32 | Visible |
| High | 2 | 2048 × 2048 | 48 | Visible |

The actual pixel ratio is also limited by the device's pixel ratio. Switching shadow quality disposes the previous shadow target before allocating another. `getQuality()` returns the current preset; `graphicsSettings()` and `stats().graphics` expose the active pixel ratio, shadow enablement and size, effect cap, star visibility, and actual context antialiasing. The context's antialiasing choice remains fixed for its lifetime.

## Evidence limits

The implementation shares layout coordinates with physical walking, uses real saved builds, bounds archive display, and restores cached poses by construction. Visual composition, walking/interaction reachability, paging, construction recall/skip behavior, and stable warmed resource counts require separate actual-browser checks. Synthetic archives used to test history scale must be labeled as fixtures; displaying their models does not establish that those campaigns were won through ordinary input.

Phase 6 camera acceptance is recorded in [`evidence/phase6-camera-browser.json`](evidence/phase6-camera-browser.json). Thirteen checks passed in rendered Chromium using visible file import, Hall navigation, WASD walking, and J/L orbit controls. The test observed a shortened camera ray with 0.351 units of clearance from the nearest physical column, while extending the same direction would intersect that column. Orbiting back released the correction. The two-record profile remained byte-for-byte equal, with no console errors or failed requests. This establishes the tested emulated browser behavior; it is not a hardware performance measurement.

The initial browser stopping-condition failure is preserved in [`evidence/phase6-camera-initial.json`](evidence/phase6-camera-initial.json): the camera correctly reacted at its expanded safety boundary before the test direction crossed the physical column. Only the harness's ordinary-key stopping condition changed before the passing rerun.

[`scripts/camera-math-check.mjs`](../scripts/camera-math-check.mjs) separately exercises the actual camera calculation on the CPU. Its fifty synthetic checks cover all twelve columns, clear paths above their tops, exclusion of low podiums, clearance after camera damping, portrait/landscape replay bounds, paused-clock stability, and unchanged source worlds. Results are in [`evidence/phase6-camera-geometry.json`](evidence/phase6-camera-geometry.json). These checks construct camera fixtures without a WebGL renderer and remain separate from browser evidence.
