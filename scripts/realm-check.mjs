/** Phase 5 browser acceptance. Run only after the runtime is frozen. */
import { chromium } from 'playwright';
import { createServer } from 'vite';
import fs from 'node:fs/promises';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { createRealmFixture } from './realm-fixture.mjs';
import { makePolicy } from './conduit-policy.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const output = process.env.CHAMPION_EVIDENCE_DIR || path.join(root, 'test-results');
const port = Number(process.env.CHAMPION_REALM_PORT || 4195);
const runId = new Date().toISOString().replace(/[:.]/g, '-');
const json = value => JSON.stringify(value);
const hash = text => createHash('sha256').update(text).digest('hex');
const evidence = {
  phase: 5, startedAt: new Date().toISOString(),
  evidenceLevel: 'Actual rendered Chromium interaction through visible UI, ordinary WASD/E and combat keys, with read-only snapshots. Two earned records and a separate clearly labeled fourteen-record presentation fixture use isolated browser contexts.',
  noStateInjection: true, performanceClaim: false,
  checks: [], screenshots: [], constructions: [], exhibitions: [], galleries: [], inspections: [], resources: [], consoleErrors: [], failedRequests: [], passed: false,
};
const raw = { startedAt: evidence.startedAt, evidenceLevel: evidence.evidenceLevel, navigation: [], combat: [] };
let server, browser, context, page, profileLabel;
const held = new Set();
const snapshot = () => page.evaluate(() => window.__CHAMPION__.snapshot());
const motionSnapshot = () => page.evaluate(() => {
  const s = window.__CHAMPION__.snapshot();
  return { state: s.state, menu: s.menu, world: { mode: s.world.mode, time: s.world.time, tick: s.world.tick, player: s.world.actors[0] }, realm: s.realm, construction: s.construction };
});
const combatSnapshot = () => page.evaluate(() => {
  const s = window.__CHAMPION__.snapshot(), w = s.world;
  return { state: s.state, world: { mode: w.mode, time: w.time, tick: w.tick, result: w.result, actors: w.actors, projectiles: w.projectiles }, lastBattle: s.state === 'result' ? s.lastBattle : null };
});
const check = (condition, label, details) => {
  evidence.checks.push({ label, passed: !!condition, ...(details === undefined ? {} : { details }) });
  if (!condition) throw new Error(label + ': ' + json(details));
  console.log('PASS ' + label);
};
async function keys(values) {
  const next = new Set(values);
  for (const key of held) if (!next.has(key)) { await page.keyboard.up(key); held.delete(key); }
  for (const key of next) if (!held.has(key)) { await page.keyboard.down(key); held.add(key); }
}
async function ready() {
  await page.waitForFunction(() => { const s = window.__CHAMPION__?.snapshot(); return s?.storageReady && !s.saveBusy; });
}
async function waitRealm() {
  await page.waitForFunction(() => { const s = window.__CHAMPION__.snapshot(); return s.state === 'realm' && s.world.mode === 'realm'; });
}
async function saveUnchanged(expected, label) {
  const actual = (await snapshot()).save;
  check(json(actual) === json(expected), label, { records: actual.champions.length, bytesSha256: hash(json(actual)), activeCampaign: actual.activeCampaign?.id ?? null });
}
async function capture(name) {
  const filename = path.join(output, name);
  await page.screenshot({ path: filename });
  const bytes = await fs.readFile(filename);
  evidence.screenshots.push({ profile: profileLabel, path: path.relative(root, filename), sha256: hash(bytes), bytes: bytes.length, capture: 'Actual visible UI; no CSS hiding, game-state injection, or rendered-image modification.' });
  console.log('CAPTURE ' + filename);
}
async function sceneStats(label) {
  await page.waitForTimeout(200);
  const value = await page.evaluate(() => ({ renderer: window.__CHAMPION__.stats(), archive: window.__CHAMPION__.archiveStats() }));
  const entry = { label, profile: profileLabel, ...value };
  evidence.resources.push(entry);
  return entry;
}
async function openProfile(label, filename) {
  await context?.close();
  held.clear();
  profileLabel = label;
  context = await browser.newContext({ viewport: { width: 1100, height: 700 }, deviceScaleFactor: 1, acceptDownloads: true, reducedMotion: 'no-preference' });
  page = await context.newPage();
  page.setDefaultTimeout(25000);
  page.on('pageerror', error => evidence.consoleErrors.push({ profile: label, message: String(error) }));
  page.on('console', message => { if (message.type() === 'error') evidence.consoleErrors.push({ profile: label, message: message.text() }); });
  page.on('requestfailed', request => evidence.failedRequests.push({ profile: label, url: request.url(), failure: request.failure()?.errorText }));
  await page.goto('http://127.0.0.1:' + port + '/', { waitUntil: 'networkidle' });
  await ready();
  check((await snapshot()).save.champions.length === 0, label + ': isolated browser context begins empty');
  await page.locator('#quality').selectOption('low');
  await page.locator('#lineage').click();
  await page.locator('#import-save').setInputFiles(filename);
  await page.waitForFunction(() => document.querySelector('#import-status')?.textContent?.includes('merged'));
  const expected = JSON.parse(await fs.readFile(filename, 'utf8'));
  await saveUnchanged(expected, label + ': visible file import preserves the complete profile');
  await page.locator('#archive-back').click();
  return expected;
}
async function configureConduit() {
  await page.locator('#armory').click();
  await page.locator('#preset-conduit').click();
  await page.locator('#ability-orbit').click();
  await page.locator('#ability-mend').click();
  await page.locator('#armor').selectOption('heavy');
  await page.locator('#charm').selectOption('vigor');
  await page.locator('#armory-apply').click();
  const build = (await snapshot()).build;
  check(json(build.weapons) === json(['scepter', 'chain-lash']) && json(build.abilities) === json(['bolt', 'nova', 'ember', 'mend']) && build.armor === 'heavy' && build.charm === 'vigor', 'Exhibition player is configured through the Armory', build);
}
async function walkTo(target, label) {
  await waitRealm();
  const deadline = Date.now() + 120000;
  let nextSample = 0;
  while (Date.now() < deadline) {
    const s = await motionSnapshot();
    if (s.state !== 'realm') throw new Error('Walking left the realm unexpectedly: ' + s.state);
    const pos = s.world.player.pos;
    const dx = target.x - pos.x, dz = target.z - pos.z;
    if (Math.hypot(dx, dz) <= .5) { await keys([]); return pos; }
    const intent = [];
    if (Math.abs(dx) > .3) intent.push(dx < 0 ? 'a' : 'd');
    if (Math.abs(dz) > .3) intent.push(dz < 0 ? 'w' : 's');
    await keys(intent);
    if (s.world.time >= nextSample) {
      raw.navigation.push({ profile: profileLabel, label, seconds: s.world.time, position: pos, held: intent, nearby: s.realm.nearby?.id ?? null });
      nextSample = s.world.time + .5;
    }
    await page.waitForTimeout(20);
  }
  await keys([]);
  throw new Error('Walking timed out: ' + label + ' target ' + json(target) + ' state ' + json(await motionSnapshot()));
}
async function walkToPedestal(id) {
  const before = await motionSnapshot();
  const placement = before.realm.gallery.find(item => item.id === id);
  if (!placement) throw new Error('Requested champion is not on the current physical page: ' + id);
  await walkTo({ x: 0, z: before.world.player.pos.z }, 'return to central aisle');
  await walkTo({ x: 0, z: placement.position.z }, 'walk along central aisle');
  await walkTo({ x: placement.position.x - Math.sign(placement.position.x) * 2.2, z: placement.position.z }, 'approach generation ' + placement.generation);
  const arrived = await motionSnapshot();
  check(arrived.realm.nearby?.id === id && arrived.realm.nearby.kind === 'champion', 'Physical proximity selects generation ' + placement.generation, { id, position: arrived.world.player.pos, nearby: arrived.realm.nearby });
  check(await page.locator('#realm-interact').isVisible(), 'Generation ' + placement.generation + ' exposes its visible interaction prompt');
  await page.keyboard.press('e');
  await page.locator('.inspection-data').waitFor({ state: 'visible' });
  const champion = (await snapshot()).save.champions.find(record => record.id === id);
  check((await page.locator('.inspection-data').innerText()).includes(champion.campaignId), 'E opens the correct generation ' + placement.generation + ' record');
  evidence.inspections.push({ profile: profileLabel, id, generation: champion.generation, provenance: champion.campaignId.startsWith('fixture-') ? 'synthetic fixture' : 'actual earned record', method: 'WASD proximity followed by ordinary E key', fingerprint: champion.fingerprint });
  return champion;
}
async function returnToPedestal() {
  await page.locator('#inspect-hall').click();
  await waitRealm();
}
async function recallConstruction(champion, expected) {
  await page.locator('#construction-recall').click();
  await page.waitForFunction(id => { const s = window.__CHAMPION__.snapshot(); return s.state === 'construction' && s.construction.id === id && s.construction.recall; }, champion.id);
  const initial = await snapshot();
  const subject = initial.world.actors.find(actor => actor.id === champion.id);
  check(subject && json(subject.build) === json(champion.build), 'Generation ' + champion.generation + ' construction uses its exact saved build');
  await page.waitForFunction(() => { const s = window.__CHAMPION__.snapshot(); return s.state === 'construction' && s.construction.elapsed >= 3.6; });
  await capture('phase5-actual-generation-' + champion.generation + '-construction-early.png');
  await page.waitForFunction(() => { const s = window.__CHAMPION__.snapshot(); return s.state === 'construction' && s.construction.elapsed >= 9.6; });
  await capture('phase5-actual-generation-' + champion.generation + '-construction-late.png');
  const shown = await snapshot();
  const presentation = await sceneStats('generation ' + champion.generation + ' construction');
  check(champion.build.abilities.includes(presentation.archive.demonstrationAbility), 'Generation ' + champion.generation + ' construction demonstrates an actually equipped ability', presentation.archive.demonstrationAbility);
  evidence.constructions.push({ championId: champion.id, generation: champion.generation, recall: shown.construction.recall, elapsed: shown.construction.elapsed, build: champion.build, fingerprint: champion.fingerprint, archivePresentation: presentation.archive, source: 'actual earned record' });
  await page.locator('#construction-skip').click();
  await page.locator('.inspection-data').waitFor({ state: 'visible' });
  check((await page.locator('.inspection-data').innerText()).includes(champion.campaignId), 'Skipping generation ' + champion.generation + ' recall returns to its inspection');
  await saveUnchanged(expected, 'Generation ' + champion.generation + ' construction and skip leave persistence unchanged');
}
async function playExhibition(expectedResult, active) {
  await page.waitForFunction(() => window.__CHAMPION__.snapshot().state === 'combat');
  const first = await snapshot();
  check(first.world.mode === 'exhibition', 'Encounter runs in exhibition mode');
  const decide = makePolicy({ mode: 'melee', range: 6, strafe: false, reserve: 45, spells: true });
  const trace = { activeController: active, expectedResult, startingEnemyBuild: first.world.actors[1].build, startingPlayerBuild: first.world.actors[0].build, decisions: [], summary: null };
  raw.combat.push(trace);
  let lastDecisionTick = -100, nextLog = 0;
  const deadline = Date.now() + 300000;
  while (Date.now() < deadline) {
    const s = await combatSnapshot();
    if (s.state === 'result' && s.world.mode === 'exhibition' && s.world.result !== 'running') {
      await keys([]);
      trace.summary = s.lastBattle.summary;
      evidence.exhibitions.push({ profile: profileLabel, expectedResult, activeController: active, opponentId: s.lastBattle.opponentId, summary: s.lastBattle.summary, build: s.lastBattle.build, enemyBuild: s.lastBattle.enemyBuild });
      check(s.world.result === expectedResult, 'Actual exhibition ends in expected ' + expectedResult, s.lastBattle.summary);
      return;
    }
    if (s.state === 'pause') { await page.locator('#resume').click(); continue; }
    if (active && s.state === 'combat' && s.world.tick - lastDecisionTick >= 8) {
      const decision = decide(s.world);
      await keys(decision.held);
      for (const key of decision.pulse) await page.keyboard.press(key);
      trace.decisions.push({ tick: s.world.tick, held: decision.held, pulse: decision.pulse, why: decision.why });
      lastDecisionTick = s.world.tick;
    }
    if (s.world.time >= nextLog) {
      console.log(json({ exhibition: active ? 'ordinary-key controller' : 'stationary defeat observation', seconds: s.world.time, playerHP: s.world.actors[0].hp, enemyHP: s.world.actors[1].hp }));
      nextLog += 10;
    }
    await page.waitForTimeout(15);
  }
  throw new Error('Exhibition exceeded its time limit: ' + json((await snapshot()).summary));
}
async function gallery(label, expectedCount) {
  const s = await motionSnapshot();
  const stats = await sceneStats(label);
  const archive = stats.archive;
  const labels = Array.isArray(archive.labels) ? archive.labels.length : Number(archive.labels);
  check(archive.visibleChampions === expectedCount && s.realm.gallery.length === expectedCount, label + ': expected physical champion count', archive);
  check(labels === expectedCount && archive.labelTextures === (expectedCount ? 1 : 0), label + ': every physical champion is labeled through one shared atlas', { labels, labelTextures: archive.labelTextures });
  check(json([...archive.visibleIds].sort()) === json(s.realm.gallery.map(item => item.id).sort()), label + ': rendered identities match the physical page');
  evidence.galleries.push({ label, page: s.realm.page, total: archive.total, pageCount: archive.pageCount, visibleChampions: archive.visibleChampions, ids: archive.visibleIds, labels, labelTextures: archive.labelTextures });
  return s.realm.gallery;
}
async function exportProfile(name, expected) {
  await page.locator('#realm-records').click();
  const promise = page.waitForEvent('download');
  await page.locator('#export-save').click();
  const download = await promise, filename = path.join(output, name);
  await download.saveAs(filename);
  const text = await fs.readFile(filename, 'utf8');
  check(json(JSON.parse(text)) === json(expected), profileLabel + ': UI export preserves the entire profile');
  return { path: path.relative(root, filename), sha256: hash(text) };
}

try {
  await fs.mkdir(output, { recursive: true });
  const fixture = await createRealmFixture({ output });
  evidence.fixture = fixture.manifest;
  let launch = { headless: true };
  if (process.env.CHAMPION_TEST_CHROMIUM_MODULE) {
    const binary = (await import(process.env.CHAMPION_TEST_CHROMIUM_MODULE)).default;
    launch = { ...launch, executablePath: await binary.executablePath(), args: [...binary.args, '--enable-unsafe-swiftshader'] };
  } else if (process.env.CHROMIUM_EXECUTABLE_PATH) launch = { ...launch, executablePath: process.env.CHROMIUM_EXECUTABLE_PATH, args: ['--no-sandbox', '--enable-unsafe-swiftshader'] };
  server = await createServer({ root, server: { host: '127.0.0.1', port, strictPort: true } });
  await server.listen();
  browser = await chromium.launch(launch);

  const actual = await openProfile('actual earned records', path.join(root, 'docs/evidence/phase4-actual-save.json'));
  await configureConduit();
  await page.locator('#enter-realm').click();
  await waitRealm();
  const spawned = await motionSnapshot();
  check(spawned.world.player.pos.z > 15, 'Enter Realm begins in the ceremonial court');
  await page.keyboard.press('Tab');
  check(await page.evaluate(() => document.activeElement?.id === 'realm-menu'), 'Tab from the realm canvas reaches the visible realm menu');
  await page.keyboard.press('Escape');
  await page.waitForFunction(() => window.__CHAMPION__.snapshot().state === 'pause');
  const paused = await motionSnapshot();
  await page.waitForTimeout(250);
  const stillPaused = await motionSnapshot();
  check(paused.world.mode === 'realm' && stillPaused.world.time === paused.world.time, 'Realm pause freezes realm simulation without changing its mode');
  await page.locator('#resume').click();
  await waitRealm();
  await page.waitForFunction(time => window.__CHAMPION__.snapshot().world.time > time, paused.world.time);
  check((await motionSnapshot()).world.mode === 'realm', 'Resume returns to realm movement rather than combat');
  await capture('phase5-actual-realm-entry.png');
  for (const champion of actual.champions) {
    await walkToPedestal(champion.id);
    await recallConstruction(champion, actual);
    await returnToPedestal();
  }
  check(json(evidence.constructions[0].build) !== json(evidence.constructions[1].build), 'The two recalled constructions use different earned equipment and capabilities');
  await walkToPedestal(actual.champions[0].id);
  await page.locator('#exhibition').click();
  await playExhibition('defeat', false);
  await saveUnchanged(actual, 'Actual exhibition defeat creates no champion and changes no history');
  await page.locator('#again').click();
  await page.waitForFunction(() => window.__CHAMPION__.snapshot().state === 'combat');
  await page.locator('#pause').click();
  await page.locator('#restart').click();
  await page.waitForFunction(() => window.__CHAMPION__.snapshot().state === 'combat');
  const restarted = await snapshot();
  check(restarted.world.mode === 'exhibition' && restarted.world.time < 1 && json(restarted.world.actors[1].build) === json(actual.champions[0].build), 'Pause restart resets the same historical exhibition');
  await saveUnchanged(actual, 'Exhibition restart leaves history unchanged');
  await playExhibition('victory', true);
  await saveUnchanged(actual, 'Actual exhibition victory creates no champion and changes no history');
  await page.locator('#leave').click();
  await waitRealm();
  evidence.actualRoundtrip = await exportProfile('phase5-actual-roundtrip.json', actual);
  await page.reload({ waitUntil: 'networkidle' });
  await ready();
  await saveUnchanged(actual, 'Reload preserves the two actual earned records after realm and exhibition use');

  const populated = await openProfile('fourteen-record presentation fixture', fixture.fixturePath);
  check(populated.champions.length === 14, 'Separate fixture context contains two actual plus twelve synthetic records');
  await page.locator('#realm-hall').click();
  await waitRealm();
  let placements = await gallery('first physical gallery', 12);
  await capture('phase5-fixture-hall-page-1.png');
  for (const placement of placements) { await walkToPedestal(placement.id); await returnToPedestal(); }
  await saveUnchanged(populated, 'Walking and inspecting all first-page monuments preserves every fixture record');
  await page.locator('#hall-next').click();
  await page.waitForFunction(() => window.__CHAMPION__.snapshot().realm.page === 1);
  await walkTo({ x: 0, z: -10 }, 'second gallery entrance');
  placements = await gallery('second physical gallery', 2);
  await capture('phase5-fixture-hall-page-2.png');
  for (const placement of placements) { await walkToPedestal(placement.id); await returnToPedestal(); }
  const inspectedFixtureIds = new Set(evidence.inspections.filter(item => item.profile === profileLabel).map(item => item.id));
  check(populated.champions.every(champion => inspectedFixtureIds.has(champion.id)), 'Every one of fourteen records is physically inspectable across pages');
  await page.locator('#hall-prev').click();
  await page.waitForFunction(() => window.__CHAMPION__.snapshot().realm.page === 0);
  await walkTo({ x: 0, z: -10 }, 'resource comparison entrance');
  const warmed = await sceneStats('warm twelve-model gallery before repeated cycles');
  for (let cycle = 0; cycle < 3; cycle++) {
    await page.locator('#hall-next').click();
    await page.waitForFunction(() => window.__CHAMPION__.snapshot().realm.page === 1);
    await page.locator('#hall-prev').click();
    await page.waitForFunction(() => window.__CHAMPION__.snapshot().realm.page === 0);
    await walkToPedestal(actual.champions[0].id);
    await page.locator('#exhibition').click();
    await page.waitForFunction(() => window.__CHAMPION__.snapshot().state === 'combat');
    check((await snapshot()).world.mode === 'exhibition', 'Repeated exhibition entry ' + (cycle + 1) + ' keeps the non-progressing mode');
    await page.locator('#pause').click();
    await page.locator('#leave').click();
    await page.locator('#realm-hall').click();
    await waitRealm();
    await saveUnchanged(populated, 'Gallery and exhibition return cycle ' + (cycle + 1) + ' preserves all fourteen records');
    await sceneStats('gallery after repeated cycle ' + (cycle + 1));
  }
  const finalResources = evidence.resources[evidence.resources.length - 1];
  evidence.resourceComparison = { before: warmed.renderer, after: finalResources.renderer, cycles: 3, scope: 'Same twelve-model page after all fourteen fixture builds have been displayed; this is a bounded allocation check, not an FPS benchmark.' };
  check(finalResources.archive.visibleChampions === warmed.archive.visibleChampions && finalResources.archive.labelTextures === warmed.archive.labelTextures, 'Repeated cycles return to the same bounded model and label count');
  for (const field of ['geometries', 'textures', 'programs']) {
    if (typeof warmed.renderer[field] === 'number' && typeof finalResources.renderer[field] === 'number') check(finalResources.renderer[field] <= warmed.renderer[field] + 2, 'Repeated cycles do not grow renderer ' + field + ' beyond the warm allowance', { before: warmed.renderer[field], after: finalResources.renderer[field], allowedIncrease: 2 });
  }
  evidence.fixtureRoundtrip = await exportProfile('phase5-fixture-roundtrip.json', populated);
  await page.reload({ waitUntil: 'networkidle' });
  await ready();
  await saveUnchanged(populated, 'Reload preserves all fourteen fixture records and their original fingerprints');
  check(evidence.consoleErrors.length === 0, 'No browser console errors', evidence.consoleErrors);
  check(evidence.failedRequests.length === 0, 'No failed asset requests', evidence.failedRequests);
  evidence.browserVersion = await browser.version();
  evidence.passed = true;
} catch (error) {
  evidence.failure = String(error);
  process.exitCode = 1;
  console.error(error);
  try {
    await keys([]);
    if (page) { await capture('phase5-realm-failure-' + runId + '.png'); raw.failureState = await snapshot(); evidence.failureState = { profile: profileLabel, state: raw.failureState.state, menu: raw.failureState.menu, realm: raw.failureState.realm, construction: raw.failureState.construction, summary: raw.failureState.summary, championCount: raw.failureState.save.champions.length }; }
  } catch (captureError) { evidence.captureFailure = String(captureError); }
} finally {
  await browser?.close();
  await server?.close();
  evidence.browserAndServerClosed = true;
  evidence.finishedAt = new Date().toISOString();
  raw.finishedAt = evidence.finishedAt;
  raw.passed = evidence.passed;
  await fs.mkdir(output, { recursive: true });
  const rawPath = path.join(output, 'phase5-realm-full-' + runId + '.json'), rawText = JSON.stringify(raw, null, 2) + '\n';
  await fs.writeFile(rawPath, rawText);
  evidence.rawEvidence = { path: path.relative(root, rawPath), sha256: hash(rawText), bytes: Buffer.byteLength(rawText), committed: false };
  const fullPath = path.join(output, 'phase5-realm-' + runId + '.json'), fullText = JSON.stringify(evidence, null, 2) + '\n';
  await fs.writeFile(fullPath, fullText);
  const compact = structuredClone(evidence);
  compact.fullEvidence = { path: path.relative(root, fullPath), sha256: hash(fullText), bytes: Buffer.byteLength(fullText), committed: false };
  compact.checks = compact.checks.map(({ label, passed }) => ({ label, passed }));
  compact.traceTruncation = 'Check details, keyboard decisions and movement observations are retained in the referenced full artifacts. Exact exhibit summaries, save hashes, construction source builds, inspections and resource counts remain here.';
  const evidencePath = path.join(root, 'docs/evidence/phase5-realm-browser.json');
  await fs.mkdir(path.dirname(evidencePath), { recursive: true });
  const text = JSON.stringify(compact) + '\n';
  await fs.writeFile(evidencePath, text);
  console.log(json({ passed: evidence.passed, failure: evidence.failure, checks: evidence.checks.length, physicalInspections: evidence.inspections.length, exhibitions: evidence.exhibitions.length, evidence: evidencePath, bytes: Buffer.byteLength(text), browserAndServerClosed: true }));
}
