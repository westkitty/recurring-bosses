/** Phase 6 Hall-camera acceptance through ordinary movement and camera keys. */
import { chromium } from 'playwright';
import { createServer } from 'vite';
import fs from 'node:fs/promises';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const port = Number(process.env.CHAMPION_CAMERA_PORT || 4211);
const output = process.env.CHAMPION_EVIDENCE_DIR || path.join(root, 'test-results');
const evidencePath = path.join(root, 'docs/evidence/phase6-camera-browser.json');
const hash = value => createHash('sha256').update(value).digest('hex');
const evidence = {
  phase: 6, startedAt: new Date().toISOString(), passed: false,
  evidenceLevel: 'Actual rendered Chromium; visible UI, ordinary WASD and J/L keys, read-only snapshots and camera diagnostics.',
  noStateInjection: true, physicalHardwareClaim: false, performanceClaim: false,
  viewport: { width: 1280, height: 800 }, checks: [], navigation: [], cameraSamples: [], screenshots: [], consoleErrors: [], failedRequests: [],
};
let server, browser, context, page;
const held = new Set();
const check = (condition, label, details) => {
  evidence.checks.push({ label, passed: !!condition, ...(details === undefined ? {} : { details }) });
  if (!condition) throw new Error(label + ': ' + JSON.stringify(details));
  console.log('PASS ' + label);
};
const snapshot = () => page.evaluate(() => window.__CHAMPION__.snapshot());
const read = () => page.evaluate(() => {
  const state = window.__CHAMPION__.snapshot();
  return { state: state.state, worldMode: state.world.mode, worldTime: state.world.time,
    position: state.world.actors[0].pos, camera: window.__CHAMPION__.stats().camera };
});
async function keys(values) {
  const next = new Set(values);
  for (const key of held) if (!next.has(key)) { await page.keyboard.up(key); held.delete(key); }
  for (const key of next) if (!held.has(key)) { await page.keyboard.down(key); held.add(key); }
}
async function capture(name) {
  const filename = path.join(output, name);
  await page.screenshot({ path: filename });
  const bytes = await fs.readFile(filename);
  evidence.screenshots.push({ path: path.relative(root, filename), sha256: hash(bytes), bytes: bytes.length,
    capture: 'Actual canvas and visible interface; no CSS hiding or image modification.' });
}
async function walkTo(target, label) {
  const deadline = Date.now() + 90000;
  while (Date.now() < deadline) {
    const current = await read();
    if (current.state !== 'realm' || current.worldMode !== 'realm') throw new Error('Walking left the realm: ' + JSON.stringify(current));
    const dx = target.x - current.position.x, dz = target.z - current.position.z;
    if (Math.hypot(dx, dz) <= .28) {
      await keys([]); evidence.navigation.push({ label, target, actual: current.position, worldTime: current.worldTime }); return current;
    }
    const intent = [];
    if (Math.abs(dx) > .15) intent.push(dx < 0 ? 'a' : 'd');
    if (Math.abs(dz) > .15) intent.push(dz < 0 ? 'w' : 's');
    await keys(intent); await page.waitForTimeout(35);
  }
  await keys([]); throw new Error('Ordinary walking timed out: ' + label + ' ' + JSON.stringify(await read()));
}
function segmentClearances(camera, columns, extension = null) {
  const from = { x: camera.targetX, y: camera.targetY, z: camera.targetZ };
  const direction = { x: camera.x - from.x, y: camera.y - from.y, z: camera.z - from.z };
  const length = Math.hypot(direction.x, direction.y, direction.z);
  const scale = extension === null ? 1 : extension / Math.max(length, .0001);
  const dx = direction.x * scale, dy = direction.y * scale, dz = direction.z * scale;
  const horizontal = dx * dx + dz * dz;
  return columns.map(column => {
    const t = Math.min(1, Math.max(0, ((column.position.x - from.x) * dx + (column.position.z - from.z) * dz) / Math.max(horizontal, .0001)));
    const y = from.y + dy * t;
    const distance = Math.hypot(from.x + dx * t - column.position.x, from.z + dz * t - column.position.z);
    return { id: column.id, radius: column.radius, distance, clearance: distance - column.radius, y, withinHeight: y >= 0 && y <= 18.35 };
  }).sort((a, b) => a.clearance - b.clearance);
}
const cameraLength = camera => Math.hypot(camera.x - camera.targetX, camera.y - camera.targetY, camera.z - camera.targetZ);

try {
  await fs.mkdir(output, { recursive: true });
  server = await createServer({ root, server: { host: '127.0.0.1', port, strictPort: true } });
  await server.listen();
  const { REALM_LAYOUT } = await server.ssrLoadModule('/src/realm.ts');
  let launch = { headless: true };
  if (process.env.CHAMPION_TEST_CHROMIUM_MODULE) {
    const binary = (await import(process.env.CHAMPION_TEST_CHROMIUM_MODULE)).default;
    launch = { ...launch, executablePath: await binary.executablePath(), args: [...binary.args, '--enable-unsafe-swiftshader'] };
  } else if (process.env.CHROMIUM_EXECUTABLE_PATH) launch = { ...launch, executablePath: process.env.CHROMIUM_EXECUTABLE_PATH, args: ['--no-sandbox', '--enable-unsafe-swiftshader'] };
  browser = await chromium.launch(launch);
  context = await browser.newContext({ viewport: evidence.viewport, deviceScaleFactor: 1, reducedMotion: 'no-preference' });
  page = await context.newPage(); page.setDefaultTimeout(30000);
  page.on('pageerror', error => evidence.consoleErrors.push(String(error)));
  page.on('console', message => { if (message.type() === 'error') evidence.consoleErrors.push(message.text()); });
  page.on('requestfailed', request => evidence.failedRequests.push({ url: request.url(), failure: request.failure()?.errorText }));
  await page.goto('http://127.0.0.1:' + port + '/', { waitUntil: 'networkidle' });
  await page.waitForFunction(() => { const state = window.__CHAMPION__?.snapshot(); return state?.storageReady && !state.saveBusy; });
  await page.locator('#quality').selectOption('low');
  const importFile = process.env.CHAMPION_CAMERA_SAVE;
  if (importFile) {
    await page.locator('#lineage').click(); await page.locator('#import-save').setInputFiles(importFile);
    await page.waitForFunction(() => document.querySelector('#import-status')?.textContent?.includes('merged'));
    await page.locator('#archive-back').click();
    evidence.importedProfile = { source: path.relative(root, importFile), bytesSha256: hash(await fs.readFile(importFile)) };
  }
  const before = await snapshot(), originalSave = JSON.stringify(before.save);
  evidence.savedRecords = before.save.champions.length;
  await page.locator('#realm-hall').click();
  await page.waitForFunction(() => { const state = window.__CHAMPION__.snapshot(); return state.state === 'realm' && state.world.mode === 'realm'; });
  check((await read()).position.z === -10, 'Visible Hall button enters the physical Hall');
  await walkTo({ x: 12.5, z: -10 }, 'move along the open southern cross aisle');
  await walkTo({ x: 12.5, z: -14 }, 'approach the first eastern tall column from inside the Hall');
  await page.waitForTimeout(250);
  const clear = await read(); evidence.cameraSamples.push({ label: 'before orbit', ...clear, length: cameraLength(clear.camera) });
  check(!clear.camera.obstructionLimited, 'Initial camera line is clear beside the tall column', clear.camera);

  const orbitDeadline = Date.now() + 25000;
  await keys(['j']);
  let blocked;
  while (Date.now() < orbitDeadline) {
    const current = await read();
    const aimedThroughColumn = segmentClearances(current.camera, REALM_LAYOUT.columns, 9.2).some(column => column.withinHeight && column.clearance < -.25);
    if (current.camera.obstructionLimited && aimedThroughColumn) { blocked = current; break; }
    await page.waitForTimeout(25);
  }
  await keys([]);
  check(!!blocked, 'Ordinary J orbit activates the tall-column camera correction', blocked?.camera);
  await page.waitForTimeout(150); blocked = await read();
  const actual = segmentClearances(blocked.camera, REALM_LAYOUT.columns);
  const extended = segmentClearances(blocked.camera, REALM_LAYOUT.columns, 9.2);
  evidence.cameraSamples.push({ label: 'column-limited view', ...blocked, length: cameraLength(blocked.camera), actualClearances: actual.slice(0, 3), extendedClearances: extended.slice(0, 3) });
  check(blocked.camera.obstructionLimited, 'Correction remains active while the orbit key is released', blocked.camera);
  check(actual.every(column => !column.withinHeight || column.clearance > .2), 'Actual target-to-camera segment clears every tall column with positive margin', actual.slice(0, 3));
  check(extended.some(column => column.withinHeight && column.clearance < 0), 'The same viewing direction extended to follow distance would cross a physical column', extended.slice(0, 3));
  check(cameraLength(blocked.camera) < cameraLength(clear.camera) - 1, 'Camera visibly shortens before the obstruction', { clearDistance: cameraLength(clear.camera), limitedDistance: cameraLength(blocked.camera) });
  check(Math.hypot(blocked.position.x - clear.position.x, blocked.position.z - clear.position.z) < .05, 'Camera orbit does not move the player');
  await capture('phase6-camera-column.png');

  await keys(['l']);
  const releaseDeadline = Date.now() + 25000;
  let released;
  while (Date.now() < releaseDeadline) {
    const current = await read();
    if (!current.camera.obstructionLimited && cameraLength(current.camera) > cameraLength(blocked.camera) + 1) { released = current; break; }
    await page.waitForTimeout(25);
  }
  await keys([]);
  check(!!released, 'Ordinary L orbit clears the column and allows the camera to extend', released?.camera);
  evidence.cameraSamples.push({ label: 'released view', ...released, length: cameraLength(released.camera) });
  check(segmentClearances(released.camera, REALM_LAYOUT.columns).every(column => !column.withinHeight || column.clearance > 0), 'Released camera still has a clear target-to-camera segment');
  await capture('phase6-camera-released.png');
  check(JSON.stringify((await snapshot()).save) === originalSave, 'Walking and camera orbit preserve the exact saved profile');
  check(evidence.consoleErrors.length === 0, 'No browser console errors', evidence.consoleErrors);
  check(evidence.failedRequests.length === 0, 'No failed asset requests', evidence.failedRequests);
  evidence.browserVersion = await browser.version(); evidence.passed = true;
} catch (error) {
  evidence.failure = String(error); process.exitCode = 1;
  try { if (page) { await keys([]); evidence.failureState = await read(); await capture('phase6-camera-failure.png'); } } catch (captureError) { evidence.captureFailure = String(captureError); }
} finally {
  await context?.close(); await browser?.close(); await server?.close();
  evidence.browserAndServerClosed = true; evidence.finishedAt = new Date().toISOString();
  await fs.mkdir(path.dirname(evidencePath), { recursive: true });
  const text = JSON.stringify(evidence, null, 2) + '\n';
  await fs.writeFile(evidencePath, text);
  console.log(JSON.stringify({ passed: evidence.passed, failure: evidence.failure, checks: evidence.checks.length, bytes: Buffer.byteLength(text), evidencePath, browserAndServerClosed: true }));
}
