/**
 * Phase 5 lineage inspection acceptance for two actual earned champions.
 * Uses the visible archive import, inspection controls, Hall link and normal E.
 * Evaluation only reads state or DOM. No campaign gameplay or direct save mutation.
 * Launch only after the runtime owner signals that the UI patch is frozen.
 */
import { chromium } from 'playwright';
import { createServer } from 'vite';
import fs from 'node:fs/promises';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { BASELINES, STYLES, freshBuild } from '../src/data.ts';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const output = process.env.CHAMPION_EVIDENCE_DIR || path.join(root, 'test-results');
const sourcePath = path.join(root, 'docs/evidence/phase4-actual-save.json');
const evidencePath = path.join(root, 'docs/evidence/phase5-lineage-ui.json');
const port = Number(process.env.CHAMPION_LINEAGE_PORT || 4203);
const runId = new Date().toISOString().replace(/[:.]/g, '-');
const json = JSON.stringify;
const hash = value => createHash('sha256').update(value).digest('hex');
const normalized = value => value.replace(/\s+/g, ' ').trim().toLowerCase();
const evidence = {
  phase: 5,
  startedAt: new Date().toISOString(),
  evidenceLevel: 'Actual rendered Chromium inspection UI using the two previously earned Phase 4 records, imported through the visible archive control. This run makes no new gameplay or campaign-completion claim.',
  protocol: 'Import the exact earned profile; inspect generation 2; expand source history; compare four rows to the saved victories; follow the readable generation 1 parent link; enter its physical Hall podium and inspect with E; repeat inspection at 360 by 780; verify profile immutability. Separately test an explicitly synthetic unclaimed-reward checkpoint and an isolated IndexedDB-open failure fixture.',
  stateInjection: false,
  importedProfile: path.relative(root, sourcePath),
  checks: [],
  screenshots: [],
  consoleErrors: [],
  failedRequests: [],
  failedHTTP: [],
  passed: false,
};
let browser, context, page, server, contextLabel;
const snapshot = () => page.evaluate(() => window.__CHAMPION__.snapshot());

function check(condition, label, details) {
  evidence.checks.push({ label, passed: Boolean(condition), ...(details === undefined ? {} : { details }) });
  if (!condition) throw new Error(label + ': ' + json(details));
  console.log('PASS ' + label);
}

async function ready() {
  await page.waitForFunction(() => {
    const state = window.__CHAMPION__?.snapshot();
    return state?.storageReady && !state.saveBusy;
  });
}

async function capture(name) {
  const filename = path.join(output, `${name}-${runId}.png`);
  await page.screenshot({ path: filename });
  const bytes = await fs.readFile(filename);
  evidence.screenshots.push({
    context: contextLabel, path: path.relative(root, filename), sha256: hash(bytes), bytes: bytes.length,
    capture: 'Unmodified visible browser viewport; no hidden UI, CSS injection or rendered-image modification.',
  });
}

async function openContext(label, injectStorageFailure = false) {
  await context?.close();
  contextLabel = label;
  context = await browser.newContext({ viewport: { width: 1100, height: 700 }, deviceScaleFactor: 1 });
  if (injectStorageFailure) {
    await context.addInitScript(() => {
      Object.defineProperty(indexedDB, 'open', {
        configurable: true,
        value() { throw new DOMException('Phase 5 explicit storage failure fixture', 'SecurityError'); },
      });
    });
  }
  page = await context.newPage();
  page.setDefaultTimeout(20000);
  page.on('pageerror', error => evidence.consoleErrors.push({ context: label, message: String(error) }));
  page.on('console', message => { if (message.type() === 'error') evidence.consoleErrors.push({ context: label, message: message.text() }); });
  page.on('requestfailed', request => evidence.failedRequests.push({ context: label, url: request.url(), failure: request.failure()?.errorText }));
  page.on('response', response => { if (response.status() >= 400) evidence.failedHTTP.push({ context: label, url: response.url(), status: response.status() }); });
  await page.goto(`http://127.0.0.1:${port}/`, { waitUntil: 'networkidle' });
}

async function unchanged(expected, label) {
  const actual = (await snapshot()).save;
  check(json(actual) === json(expected), label, {
    championCount: actual.champions.length,
    activeCampaign: actual.activeCampaign,
    sha256: hash(json(actual)),
  });
}

async function inspectRecord(champion, label) {
  await page.locator('.inspection-data').waitFor({ state: 'visible' });
  const text = await page.locator('.inspection-data').innerText();
  const eyebrow = await page.locator('.inspection-panel .eyebrow').innerText();
  const snapshotState = await snapshot();
  check(snapshotState.menu === 'inspect' && text.includes(champion.campaignId) && text.includes(champion.fingerprint), label + ': exact source campaign and fingerprint remain readable');
  check(normalized(eyebrow).includes(normalized(`Generation ${String(champion.generation).padStart(2, '0')} · ${STYLES[champion.style].name}`)), label + ': generation and style identify the selected record', eyebrow);
}

function opponentLabel(victory, source) {
  const champion = source.champions.find(record => record.id === victory.opponentId);
  return champion
    ? `Generation ${String(champion.generation).padStart(2, '0')} · ${STYLES[champion.style].name}`
    : BASELINES.find(baseline => baseline.id === victory.opponentId)?.name;
}

async function historyRows(champion, source, label) {
  const history = page.locator('details#source-history');
  await history.waitFor({ state: 'visible' });
  if (!(await history.evaluate(element => element.open))) await history.locator('summary').click();
  check(await history.evaluate(element => element.open), label + ': native source-history details expands through its summary');
  const table = history.locator('#source-bout-table');
  const headers = (await table.locator('thead th').allTextContents()).map(normalized);
  const rows = await table.locator('tbody tr').evaluateAll(elements => elements.map(row => Array.from(row.querySelectorAll('td'), cell => cell.textContent?.trim() || '')));
  check(rows.length === champion.sourceVictories.length && rows.length === 4, label + ': source history contains all four actual victories', { headers, rows });
  const columns = {
    opponent: headers.findIndex(text => /opponent/.test(text)),
    duration: headers.findIndex(text => /duration|time/.test(text)),
    dealt: headers.findIndex(text => /dealt/.test(text) || text === 'damage'),
    taken: headers.findIndex(text => /taken/.test(text)),
  };
  check(Object.values(columns).every(index => index >= 0), label + ': table exposes opponent, duration, damage dealt and damage taken headings', { headers, columns });
  for (const [index, victory] of champion.sourceVictories.entries()) {
    const row = rows[index], expectedLabel = opponentLabel(victory, source);
    const numbers = {
      duration: Number.parseFloat(row[columns.duration]),
      dealt: Number.parseFloat(row[columns.dealt]),
      taken: Number.parseFloat(row[columns.taken]),
    };
    const expected = { duration: victory.duration, dealt: victory.damageDealt, taken: victory.damageTaken };
    check(Boolean(expectedLabel) && normalized(row[columns.opponent]).includes(normalized(expectedLabel)) && Object.keys(expected).every(key => Number.isFinite(numbers[key]) && Math.abs(numbers[key] - expected[key]) <= .11), label + ': row ' + (index + 1) + ' displays its actual opponent and recorded combat totals', { row, expectedLabel, expected });
  }
  await table.scrollIntoViewIfNeeded();
  return { headers, rows };
}

async function noHorizontalOverflow(label) {
  const geometry = await page.evaluate(() => ({
    viewportWidth: innerWidth,
    bodyWidth: document.body.scrollWidth,
    documentWidth: document.documentElement.scrollWidth,
    screenWidth: document.querySelector('#screen')?.scrollWidth ?? null,
    panelWidth: document.querySelector('.inspection-panel')?.getBoundingClientRect().width ?? null,
  }));
  check(Math.max(geometry.bodyWidth, geometry.documentWidth) <= geometry.viewportWidth + 1, label + ': no horizontal body overflow', geometry);
  return geometry;
}

try {
  await fs.mkdir(output, { recursive: true });
  const sourceText = await fs.readFile(sourcePath, 'utf8'), source = JSON.parse(sourceText);
  const parent = source.champions.find(champion => champion.generation === 1);
  const child = source.champions.find(champion => champion.generation === 2);
  check(source.champions.length === 2 && parent && child && child.parentIds.includes(parent.id), 'The source contains the two actual earned generations and their existing parent relationship');
  evidence.source = { sha256: hash(sourceText), parent: { id: parent.id, fingerprint: parent.fingerprint }, child: { id: child.id, fingerprint: child.fingerprint } };

  let launch = { headless: true };
  if (process.env.CHAMPION_TEST_CHROMIUM_MODULE) {
    const binary = (await import(process.env.CHAMPION_TEST_CHROMIUM_MODULE)).default;
    launch = { ...launch, executablePath: await binary.executablePath(), args: [...binary.args, '--enable-unsafe-swiftshader'] };
  } else if (process.env.CHROMIUM_EXECUTABLE_PATH) {
    launch = { ...launch, executablePath: process.env.CHROMIUM_EXECUTABLE_PATH, args: ['--no-sandbox', '--enable-unsafe-swiftshader'] };
  }
  server = await createServer({ root, server: { host: '127.0.0.1', port, strictPort: true } });
  await server.listen();
  browser = await chromium.launch(launch);
  await openContext('actual-earned-lineage');
  await ready();
  check((await snapshot()).save.champions.length === 0, 'Isolated browser context starts without inherited progress');
  await page.locator('#quality').selectOption('low');
  await page.locator('#lineage').click();
  await page.locator('#import-save').setInputFiles(sourcePath);
  await page.waitForFunction(() => document.querySelector('#import-status')?.textContent?.includes('merged'));
  await ready();
  await unchanged(source, 'Visible archive import preserves the exact earned profile');
  await page.locator(`[data-champion="${child.id}"]`).click();
  await inspectRecord(child, 'Generation 2 inspection');
  const parentButton = page.locator(`button[data-parent="${parent.id}"]`);
  check(await parentButton.count() === 1 && normalized(await parentButton.innerText()) === normalized('Generation 01 · Edge'), 'Historical opposition has one readable Generation 01 · Edge parent button');
  evidence.desktopHistory = await historyRows(child, source, 'Desktop generation 2');
  await capture('phase5-lineage-history-desktop');
  await parentButton.click();
  await inspectRecord(parent, 'Parent-link navigation');
  await unchanged(source, 'Parent navigation leaves both champion records and all source history unchanged');
  await page.locator('#inspect-hall').click();
  await page.waitForFunction(() => window.__CHAMPION__.snapshot().state === 'realm');
  const hall = await snapshot();
  check(hall.world.mode === 'realm' && hall.world.actors.length === 1 && hall.realm.nearby?.kind === 'champion' && hall.realm.nearby.id === parent.id && hall.realm.gallery.some(placement => placement.id === parent.id), 'Parent inspection returns to the correct physical generation 1 monument', { player: hall.world.actors[0].pos, nearby: hall.realm.nearby, gallery: hall.realm.gallery });
  await capture('phase5-lineage-parent-monument');
  await page.keyboard.press('e');
  await inspectRecord(parent, 'Physical E inspection');
  await page.locator('#inspect-back').click();

  await page.setViewportSize({ width: 360, height: 780 });
  await page.locator(`[data-champion="${child.id}"]`).click();
  await inspectRecord(child, 'Narrow generation 2 inspection');
  evidence.narrowHistory = await historyRows(child, source, 'Narrow generation 2');
  evidence.narrowGeometry = await noHorizontalOverflow('360 by 780 expanded history');
  await capture('phase5-lineage-history-narrow');
  await page.locator(`button[data-parent="${parent.id}"]`).click();
  await inspectRecord(parent, 'Narrow parent-link navigation');
  await noHorizontalOverflow('360 by 780 parent inspection');
  await unchanged(source, 'Desktop and narrow inspection preserve the exact complete source profile');
  check(hash(await fs.readFile(sourcePath, 'utf8')) === evidence.source.sha256, 'Original earned source file remains byte-for-byte unchanged');

  // This synthetic save exists only to expose an already-unclaimed reward UI.
  // It is not a record of an earned victory or a generated champion.
  const { createCampaign, validateCampaign } = await server.ssrLoadModule('/src/campaign.ts');
  const { validateSave } = await server.ssrLoadModule('/src/save.ts');
  const pending = createCampaign(freshBuild(), { id: 'phase5-unclaimed-reward-fixture', seed: 505, startedAt: '2026-12-09T00:00:00.000Z' });
  const checkpoint = validateCampaign({ ...pending, bout: 1, status: 'reward', victories: [{ index: 0, opponentId: 'edge', duration: 12, damageDealt: 120, damageTaken: 20, weapons: [...pending.build.weapons], abilities: [...pending.build.abilities] }] });
  const rewardFixture = validateSave({ schemaVersion: 1, champions: [], activeCampaign: checkpoint, completedCampaignIds: [] });
  const fixturePath = path.join(output, `phase5-synthetic-unclaimed-reward-${runId}.json`);
  await fs.writeFile(fixturePath, json(rewardFixture, null, 2) + '\n');
  evidence.rewardFixture = {
    evidenceLevel: 'Synthetic checkpoint fixture for menu-state regression only. It proves no campaign win or champion creation.',
    validation: ['production validateCampaign', 'production validateSave'],
    path: path.relative(root, fixturePath),
    sha256: hash(json(rewardFixture)),
  };
  await openContext('synthetic-unclaimed-reward');
  await ready();
  await page.locator('#quality').selectOption('low');
  await page.locator('#lineage').click();
  await page.locator('#import-save').setInputFiles(fixturePath);
  await page.waitForFunction(() => document.querySelector('#import-status')?.textContent?.includes('merged'));
  await ready();
  await unchanged(rewardFixture, 'Synthetic reward fixture enters only through validated visible archive import');
  await page.locator('#archive-back').click();
  await page.locator('#enter-realm').click();
  await page.waitForFunction(() => window.__CHAMPION__.snapshot().state === 'realm');
  const startPosition = (await snapshot()).world.actors[0].pos;
  await page.keyboard.down('w');
  try {
    await page.waitForFunction(() => window.__CHAMPION__.snapshot().world.actors[0].pos.z <= 21.8, null, { timeout: 20000 });
  } finally { await page.keyboard.up('w'); }
  const stoppedTick = (await snapshot()).world.tick;
  await page.waitForFunction(tick => window.__CHAMPION__.snapshot().world.tick >= tick + 2, stoppedTick);
  const beforeReward = await snapshot();
  check(beforeReward.realm.nearby?.kind === 'expedition' && Math.hypot(beforeReward.world.actors[0].pos.x - startPosition.x, beforeReward.world.actors[0].pos.z - startPosition.z) > 1, 'Synthetic reward context walks normally from spawn into the expedition interaction zone', { start: startPosition, arrival: beforeReward.world.actors[0].pos, nearby: beforeReward.realm.nearby });
  await page.keyboard.press('e');
  await page.waitForFunction(() => window.__CHAMPION__.snapshot().state === 'reward');
  const rewardPresentation = await page.evaluate(() => ({ state: window.__CHAMPION__.snapshot().state, realmHudHidden: document.getElementById('realm-hud').hidden, realmBodyClass: document.body.classList.contains('realm-view') }));
  check(rewardPresentation.state === 'reward' && rewardPresentation.realmHudHidden && !rewardPresentation.realmBodyClass && await page.locator('#reward-leave').isVisible(), 'Resuming an unclaimed reward clears realm HUD and presentation class', rewardPresentation);
  await capture('phase5-unclaimed-reward-presentation');
  await page.locator('#reward-leave').click();
  await page.waitForFunction(() => window.__CHAMPION__.snapshot().state === 'realm');
  const afterReward = await snapshot(), originalPosition = beforeReward.world.actors[0].pos, returnedPosition = afterReward.world.actors[0].pos;
  check(afterReward.world.mode === 'realm' && Math.hypot(returnedPosition.x - originalPosition.x, returnedPosition.z - originalPosition.z) < 1e-6, 'Leaving the unclaimed reward returns to the exact remembered realm position', { originalPosition, returnedPosition });
  await unchanged(rewardFixture, 'The synthetic unclaimed reward remains unclaimed and creates no champion');

  // Explicit platform fault injection is restricted to this fresh browser context.
  // No game API, save payload, health, progress or combat result is modified.
  evidence.storageFaultFixture = { evidenceLevel: 'Explicit isolated platform-failure injection for archive UI only; no gameplay claim.', injection: 'indexedDB.open throws SecurityError before application initialization' };
  await openContext('explicit-storage-failure', true);
  await page.locator('[role="alert"]').filter({ hasText: 'Phase 5 explicit storage failure fixture' }).waitFor({ state: 'visible' });
  await page.locator('#quality').selectOption('low');
  await page.locator('#enter-realm').click();
  await page.waitForFunction(() => window.__CHAMPION__.snapshot().state === 'realm');
  await page.locator('#realm-records').click();
  const storageAlert = page.locator('.archive-panel [role="alert"]');
  const retryStorage = page.locator('.archive-panel').getByRole('button', { name: /retry.*storage/i });
  check(await page.locator('#export-save').isDisabled() && await page.locator('#import-save').isDisabled(), 'Archive import and export are visibly disabled when storage cannot open');
  check(await storageAlert.isVisible() && (await storageAlert.innerText()).includes('Phase 5 explicit storage failure fixture') && await retryStorage.isVisible() && await retryStorage.isEnabled(), 'Archive preserves the concrete storage error and offers visible retry', { alert: await storageAlert.innerText(), retry: await retryStorage.innerText() });
  const failedStorage = await snapshot();
  check(failedStorage.storageReady === false && failedStorage.save.champions.length === 0 && failedStorage.save.activeCampaign === null, 'Explicit storage failure creates no campaign or champion');
  await capture('phase5-archive-storage-failure');

  evidence.browserVersion = await browser.version();
  check(evidence.consoleErrors.length === 0, 'No browser console errors', evidence.consoleErrors);
  check(evidence.failedRequests.length === 0 && evidence.failedHTTP.length === 0, 'No failed requests or missing assets', { requests: evidence.failedRequests, http: evidence.failedHTTP });
  evidence.passed = true;
} catch (error) {
  evidence.failure = String(error);
  process.exitCode = 1;
  console.error(error);
  try { if (page) { evidence.failureState = await snapshot(); await capture('phase5-lineage-failure'); } } catch {}
} finally {
  let browserClosed = false, serverClosed = false;
  try { await browser?.close(); browserClosed = !browser || !browser.isConnected(); } catch (error) { evidence.consoleErrors.push('Browser cleanup: ' + String(error)); }
  try { await server?.close(); serverClosed = !server?.httpServer?.listening; } catch (error) { evidence.consoleErrors.push('Server cleanup: ' + String(error)); }
  evidence.cleanup = { browserClosed, serverClosed };
  if (!browserClosed || !serverClosed) { evidence.passed = false; process.exitCode = 1; }
  evidence.finishedAt = new Date().toISOString();
  await fs.mkdir(output, { recursive: true });
  await fs.writeFile(path.join(output, `phase5-lineage-ui-${runId}.json`), json(evidence, null, 2) + '\n');
  await fs.writeFile(evidencePath, json(evidence, null, 2) + '\n');
  console.log(json({ passed: evidence.passed, checks: evidence.checks.length, cleanup: evidence.cleanup, failure: evidence.failure, evidence: path.relative(root, evidencePath) }));
}
