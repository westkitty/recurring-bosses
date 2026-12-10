/** Actual file:// acceptance: offline context, ordinary UI/keys, read-only observations. */
import { chromium } from 'playwright';
import fs from 'node:fs/promises';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { buildStandalone } from './export-standalone.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const option = name => {
  const index = process.argv.findIndex(argument => argument === name || argument.startsWith(name + '='));
  return index < 0 ? undefined : process.argv[index].includes('=') ? process.argv[index].slice(name.length + 1) : process.argv[index + 1];
};
const htmlPath = path.resolve(option('--file') || process.env.CHAMPION_STANDALONE_OUTPUT || path.join(root, 'dist-standalone/THE_CHAMPION_YOU_HAVE_TO_DEFEAT.html'));
const mode = option('--mode') || 'full';
if (!['full', 'smoke'].includes(mode)) throw new Error('Use --mode full or --mode smoke.');
const fileURL = pathToFileURL(htmlPath).href;
const sourcePath = path.join(root, 'docs/evidence/phase4-actual-save.json');
const output = process.env.CHAMPION_EVIDENCE_DIR || path.join(root, 'test-results');
const fullEvidencePath = path.join(root, 'docs/evidence/phase7-standalone-browser.json');
const evidencePath = mode === 'full' ? fullEvidencePath : path.join(root, 'docs/evidence/phase7-standalone-final-smoke.json');
const runId = new Date().toISOString().replace(/[:.]/g, '-');
const hash = value => createHash('sha256').update(value).digest('hex');
const json = JSON.stringify;
const evidence = {
  phase: 7, mode, startedAt: new Date().toISOString(), passed: false,
  evidenceLevel: 'Actual built standalone HTML opened with file:// in headless Chromium. Browser context is offline and every HTTP(S) request is additionally aborted. No development or HTTP server is used.',
  protocol: mode === 'full'
    ? 'Fresh empty profile; visible title; practice with normal movement and attack input followed by an actual autonomous defeat; replay controls; UI import of the two previously earned Phase 4 champions; exact inspection; actual exhibition; UI archive download; same-file reload and exact persistence readback.'
    : 'Bounded packaging-only verification: first require identical compiled JavaScript and CSS to the prior passing full offline run, then verify fresh file-origin startup, exact embedded licenses, earned-profile UI import, inspection, archive download, and same-file reload. No combat is performed in this bounded rerun.',
  campaignClaim: 'This run does not complete a campaign or earn a new champion. The two historical records are imported from the separately recorded actual Phase 4 gameplay evidence.',
  stateInjection: false,
  limitations: ['Headless Chromium with software SwiftShader is the tested environment. File-origin IndexedDB behavior may differ across browsers, profiles, and file locations. No physical-device performance claim is made.'],
  artifact: { path: htmlPath },
  importedProfile: { path: path.relative(root, sourcePath) },
  checks: [], screenshots: [], consoleErrors: [], failedRequests: [], externalRequests: [], unexpectedFileRequests: [], requests: [],
};
let browser, context, page;
const held = new Set();
const snapshot = () => page.evaluate(() => window.__CHAMPION__.snapshot());

function check(condition, label, details) {
  evidence.checks.push({ label, passed: Boolean(condition), ...(details === undefined ? {} : { details }) });
  if (!condition) throw new Error(label + ': ' + json(details));
  console.log('PASS ' + label);
}

async function keys(next) {
  const target = new Set(next);
  for (const key of held) if (!target.has(key)) { await page.keyboard.up(key); held.delete(key); }
  for (const key of target) if (!held.has(key)) { await page.keyboard.down(key); held.add(key); }
}

async function ready() {
  await page.waitForFunction(() => window.__CHAMPION__?.snapshot(), undefined, { timeout: 45000 });
  await page.waitForFunction(() => window.__CHAMPION__.snapshot().storageReady || document.querySelector('.status-alert'), undefined, { timeout: 45000 });
  const state = await snapshot();
  if (!state.storageReady) {
    evidence.storage = { available: false, visibleError: await page.locator('.status-alert').innerText().catch(() => 'Storage did not open.'), protocol: 'file:' };
    check(false, 'IndexedDB opens for this actual file origin', evidence.storage);
  }
  await page.waitForFunction(() => !window.__CHAMPION__.snapshot().saveBusy);
}

async function screenshot(name) {
  const file = path.join(output, `${name}-${runId}.png`);
  await page.screenshot({ path: file });
  const bytes = await fs.readFile(file);
  evidence.screenshots.push({ path: path.relative(root, file), bytes: bytes.length, sha256: hash(bytes), capture: 'Unmodified visible browser viewport.' });
}

async function advance(seconds) {
  const start = (await snapshot()).world.time;
  await page.waitForFunction(target => {
    const state = window.__CHAMPION__.snapshot();
    return state.state === 'result' || state.world.time >= target;
  }, start + seconds, { timeout: 180000, polling: 100 });
}

async function waitForResult(label) {
  const started = Date.now();
  let logged = 0;
  while (Date.now() - started < 300000) {
    const state = await page.evaluate(() => {
      const s = window.__CHAMPION__.snapshot();
      return { state: s.state, time: s.world.time, result: s.world.result, playerHP: s.world.actors[0].hp, enemyHP: s.world.actors[1].hp };
    });
    if (state.state === 'result') return snapshot();
    if (state.state === 'pause') throw new Error(label + ' unexpectedly paused.');
    if (Date.now() - logged > 15000) { console.log(json({ checkpoint: label, ...state })); logged = Date.now(); }
    await page.waitForTimeout(300);
  }
  throw new Error(label + ' did not finish within five wall-clock minutes.');
}

function combatRecord(state) {
  return {
    mode: state.world.mode, result: state.world.result, time: state.world.time, summary: state.summary,
    build: state.lastBattle?.build, enemyBuild: state.lastBattle?.enemyBuild,
    abilitiesFired: [...new Set((state.lastBattle?.abilityEvents || []).map(event => event.actor + ':' + event.action))],
    eventSample: (state.lastBattle?.events || []).filter(event => ['attack-start', 'hit', 'defeat'].includes(event.type)).slice(-10),
  };
}

async function unchanged(expected, label) {
  const current = (await snapshot()).save;
  check(json(current) === json(expected), label, { champions: current.champions.length, activeCampaign: current.activeCampaign, sha256: hash(json(current)) });
}

async function inspect(champion, label) {
  await page.locator(`[data-champion="${champion.id}"]`).click();
  const state = await snapshot();
  const text = await page.locator('.inspection-data').innerText();
  check(state.menu === 'inspect' && text.includes(champion.campaignId) && text.includes(champion.fingerprint), label + ': source campaign and fingerprint are visible');
  check(json(state.world.actors[1].build) === json(champion.build), label + ': rendered opponent uses the exact saved build');
}

try {
  await fs.mkdir(output, { recursive: true });
  const bytes = await fs.readFile(htmlPath);
  const first = await buildStandalone(), second = await buildStandalone();
  evidence.artifact = { path: htmlPath, bytes: bytes.length, sha256: hash(bytes), sourceInputs: first.inputs };
  check(bytes.equals(Buffer.from(first.html)), 'The file is exactly the current production build with its scripts and CSS inlined', evidence.artifact);
  check(first.sha256 === second.sha256 && first.html === second.html, 'Two independent exports from the same build are byte-identical', { sha256: first.sha256 });
  if (mode === 'smoke') {
    const prior = JSON.parse(await fs.readFile(fullEvidencePath, 'utf8'));
    const runtime = inputs => inputs.filter(input => /\.(?:js|css)$/.test(input.path));
    evidence.fullCombatValidation = { path: path.relative(root, fullEvidencePath), artifactSHA256: prior.artifact.sha256, passed: prior.passed, runtimeInputs: runtime(first.inputs) };
    check(prior.passed && json(runtime(first.inputs)) === json(runtime(prior.artifact.sourceInputs)), 'Compiled gameplay JavaScript and CSS are byte-identical to the passing full offline combat run', evidence.fullCombatValidation);
  }
  const sourceBytes = await fs.readFile(sourcePath), source = JSON.parse(sourceBytes);
  evidence.importedProfile = { path: path.relative(root, sourcePath), bytes: sourceBytes.length, sha256: hash(sourceBytes), champions: source.champions.map(champion => ({ id: champion.id, generation: champion.generation, fingerprint: champion.fingerprint })) };
  check(source.champions.length === 2 && source.activeCampaign === null, 'The import source is the two-record previously earned profile');

  let launch = { headless: true };
  if (process.env.CHAMPION_TEST_CHROMIUM_MODULE) {
    const custom = (await import(process.env.CHAMPION_TEST_CHROMIUM_MODULE)).default;
    launch = { ...launch, executablePath: await custom.executablePath(), args: [...custom.args, '--enable-unsafe-swiftshader'] };
  } else if (process.env.CHROMIUM_EXECUTABLE_PATH) {
    launch = { ...launch, executablePath: process.env.CHROMIUM_EXECUTABLE_PATH, args: ['--no-sandbox', '--enable-unsafe-swiftshader'] };
  }
  browser = await chromium.launch(launch);
  context = await browser.newContext({ viewport: { width: 1100, height: 700 }, deviceScaleFactor: 1, acceptDownloads: true, offline: true, serviceWorkers: 'block' });
  await context.route('**/*', async route => {
    const url = route.request().url();
    if (/^https?:/i.test(url)) { evidence.externalRequests.push(url); await route.abort('internetdisconnected'); }
    else if (url.startsWith('file:') && url !== fileURL) { evidence.unexpectedFileRequests.push(url); await route.abort('blockedbyclient'); }
    else await route.continue();
  });
  page = await context.newPage();
  page.setDefaultTimeout(45000);
  page.on('pageerror', error => evidence.consoleErrors.push(String(error)));
  page.on('console', message => { if (message.type() === 'error') evidence.consoleErrors.push(message.text()); });
  page.on('request', request => evidence.requests.push({ url: request.url(), type: request.resourceType() }));
  page.on('requestfailed', request => evidence.failedRequests.push({ url: request.url(), error: request.failure()?.errorText }));
  page.on('websocket', socket => evidence.externalRequests.push(socket.url()));
  await page.goto(fileURL, { waitUntil: 'load' });
  await ready();
  const initial = await snapshot();
  const expectedLicenses = await fs.readFile(path.join(root, 'dist/LICENSES.txt'), 'utf8');
  const actualLicenses = await page.locator('#bundled-licenses').evaluate(template => template.content.textContent);
  check(actualLicenses === expectedLicenses, 'The inert embedded license notice preserves the exact app, Three.js and Vite license text', { bytes: Buffer.byteLength(expectedLicenses), sha256: hash(expectedLicenses) });
  evidence.storage = { available: true, protocol: new URL(page.url()).protocol, scope: 'Same file path and same Chromium browser context across reloads.' };
  evidence.environment = { browserVersion: browser.version(), userAgent: await page.evaluate(() => navigator.userAgent), offlineContext: true, httpRequestsAborted: true, viewport: page.viewportSize(), renderer: await page.evaluate(() => window.__CHAMPION__.stats()) };
  check(page.url() === fileURL && initial.state === 'title' && initial.menu === 'home', 'Opening the local HTML displays the normal fresh title');
  check(initial.save.champions.length === 0 && initial.save.activeCampaign === null, 'The fresh file-origin profile starts empty');
  check(await page.locator('#begin').isEnabled() && await page.locator('#expedition').isEnabled(), 'Practice and expedition controls are enabled after file-origin storage opens');
  await screenshot('phase7-standalone-title');
  if (mode === 'full') {
    await page.locator('#settings').click();
    await page.locator('[data-binding="lock"]').click();
    await page.keyboard.press('KeyY');
    check((await snapshot()).preferences.bindings.lock === 'KeyY', 'The settings UI can rebind target lock to an unused key');
    await page.locator('[data-binding="forward"]').click();
    await page.keyboard.press('Tab');
    const rejectedBinding = await snapshot(), bindingStatus = await page.locator('#settings-status').innerText();
    check(rejectedBinding.preferences.bindings.forward === 'KeyW' && /reserved/i.test(bindingStatus), 'Tab remains reserved for navigation after lock is rebound; forward stays W', { forward: rejectedBinding.preferences.bindings.forward, lock: rejectedBinding.preferences.bindings.lock, status: bindingStatus });
    await page.keyboard.press('Escape');
    await page.locator('#reset-controls').click();
    const defaults = (await snapshot()).preferences.bindings;
    check(defaults.lock === 'Tab' && defaults.forward === 'KeyW' && defaults.attack === 'Space', 'Escape cancels capture and Reset Keyboard restores the default bindings');
    await page.locator('#settings-back').click();
  }
  await page.locator('#quality').selectOption('low');
  check((await snapshot()).preferences.quality === 'low', 'The visible quality selector switches to low detail');

  if (mode === 'full') {
    await page.locator('#opponents').click();
    await page.locator('[data-opponent="edge"]').click();
    await page.locator('#practice-start').click();
    const before = await snapshot();
    await keys(['w', 'Space']);
    await advance(4);
    await keys([]);
    const moved = await snapshot();
    check(moved.world.mode === 'practice' && moved.world.actors[0].metrics.attacks > 0, 'Ordinary keyboard input starts actual practice weapon attacks');
    check(Math.hypot(moved.world.actors[0].pos.x - before.world.actors[0].pos.x, moved.world.actors[0].pos.z - before.world.actors[0].pos.z) > 1, 'Ordinary movement changes the actual player position');
    const practice = await waitForResult('offline-practice');
    evidence.practice = combatRecord(practice);
    check(practice.world.result === 'defeat' && practice.world.actors[0].hp === 0, 'The autonomous opponent actually defeats the practice player', evidence.practice.summary);
    await unchanged(initial.save, 'Practice does not create or alter champion records');
    await page.locator('#watch-replay').click();
    await page.locator('#replay-toggle').click();
    await page.locator('#replay-scrub').focus();
    await page.keyboard.press('Home');
    let replay = await snapshot();
    check(replay.state === 'replay' && replay.replay.position === 0 && !replay.replay.playing, 'Replay can pause and seek to its beginning through the visible controls');
    const liveTime = replay.world.time;
    await page.locator('#replay-speed').selectOption('0.5');
    await page.locator('#replay-toggle').click();
    await page.waitForFunction(() => window.__CHAMPION__.snapshot().replay.position > .2);
    replay = await snapshot();
    check(replay.replay.speed === .5 && replay.world.time === liveTime, 'Offline replay advances independently of authoritative combat');
    await screenshot('phase7-standalone-replay');
    await page.locator('#replay-exit').click();
    await page.locator('#leave').click();
  }

  await page.locator('#lineage').click();
  await page.locator('#import-save').setInputFiles(sourcePath);
  await page.waitForFunction(() => document.querySelector('#import-status')?.textContent?.includes('Validated archive merged'));
  await ready();
  const imported = (await snapshot()).save;
  check(json(imported) === json(source), 'Visible archive import preserves the exact two earned records and completion markers');
  check(await page.locator('[data-champion]').count() === source.champions.length, 'Both imported records appear as selectable archive cards');
  for (const champion of source.champions) {
    await inspect(champion, 'Generation ' + champion.generation);
    await page.locator('#source-history summary').click();
    check(await page.locator('#source-bout-table tbody tr').count() === 4, 'Generation ' + champion.generation + ': all four source victories remain inspectable');
    await page.locator('#inspect-back').click();
  }
  if (mode === 'full') {
    const champion = source.champions[0];
    await inspect(champion, 'Exhibition subject');
    await page.locator('#preview-champion').click();
    await screenshot('phase7-standalone-champion');
    await page.locator('#preview-back').click();
    await page.locator('#exhibition').click();
    const exhibitionStart = await snapshot();
    check(exhibitionStart.world.mode === 'exhibition' && json(exhibitionStart.world.actors[1].build) === json(champion.build), 'The offline exhibition loads the exact imported champion build');
    await keys(['r']); await advance(1); await keys([]);
    const exhibition = await waitForResult('offline-exhibition');
    evidence.exhibition = { championId: champion.id, ...combatRecord(exhibition) };
    check(exhibition.world.result === 'defeat', 'The saved champion autonomously finishes the offline exhibition', evidence.exhibition.summary);
    await unchanged(imported, 'Exhibition defeat preserves the complete imported archive byte for byte');
    await page.locator('#leave').click();
    const hall = await snapshot();
    check(hall.state === 'realm' && hall.realm.gallery.length === 2, 'Leaving the exhibition returns to the realm containing both saved monuments');
    await page.locator('#realm-records').click();
  }
  const downloadEvent = page.waitForEvent('download');
  await page.locator('#export-save').click();
  const download = await downloadEvent, archivePath = path.join(output, `phase7-standalone-export-${runId}.json`);
  await download.saveAs(archivePath);
  const archiveBytes = await fs.readFile(archivePath), exported = JSON.parse(archiveBytes);
  evidence.exportedProfile = { path: path.relative(root, archivePath), bytes: archiveBytes.length, sha256: hash(archiveBytes), suggestedFilename: download.suggestedFilename() };
  check(json(exported) === json(imported), 'Visible archive export downloads the exact saved profile while offline', evidence.exportedProfile);
  await page.reload({ waitUntil: 'load' });
  await ready();
  await unchanged(imported, 'Reloading the same file restores both exact champions from IndexedDB');
  check((await snapshot()).preferences.quality === 'low', 'File-origin localStorage also restores the selected quality');
  await page.locator('#lineage').click();
  await inspect(source.champions[1], 'Reloaded generation 2');
  await screenshot('phase7-standalone-reloaded-inspection');
  check(evidence.externalRequests.length === 0 && evidence.unexpectedFileRequests.length === 0, 'The complete run attempted no HTTP, WebSocket, or additional file dependency', { external: evidence.externalRequests, additionalFiles: evidence.unexpectedFileRequests });
  check(evidence.failedRequests.length === 0, 'No resource request failed', evidence.failedRequests);
  check(evidence.consoleErrors.length === 0, 'No browser console or page errors occurred', evidence.consoleErrors);
  evidence.passed = true;
} catch (error) {
  evidence.error = String(error); console.error(error);
  try { const state = await snapshot(); evidence.failureState = { state: state.state, menu: state.menu, summary: state.summary, storageReady: state.storageReady, saveBusy: state.saveBusy }; await screenshot('phase7-standalone-failure'); } catch { /* Preserve the original failure if startup itself failed. */ }
} finally {
  try { if (page && !page.isClosed()) await keys([]); } catch { /* Browser may already be gone. */ }
  await context?.close(); await browser?.close();
  evidence.browserClosed = true;
  evidence.finishedAt = new Date().toISOString();
  evidence.wallSeconds = (new Date(evidence.finishedAt) - new Date(evidence.startedAt)) / 1000;
  await fs.mkdir(path.dirname(evidencePath), { recursive: true });
  await fs.writeFile(evidencePath, json(evidence, null, 2));
  await fs.writeFile(path.join(output, `phase7-standalone-${mode}-${runId}.json`), json(evidence, null, 2));
  console.log(json({ passed: evidence.passed, checks: evidence.checks.length, sha256: evidence.artifact.sha256, browserClosed: true, evidencePath, error: evidence.error }));
  if (!evidence.passed) process.exitCode = 1;
}
