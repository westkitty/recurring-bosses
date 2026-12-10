/** Actual browser expedition acceptance. All progression uses visible UI and ordinary keys. */
import { chromium } from 'playwright';
import { createServer } from 'vite';
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { makePolicy } from './play-policy.mjs';
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const output = process.env.CHAMPION_EVIDENCE_DIR || path.join(root, 'test-results');
const evidence = { phase: 3, startedAt: new Date().toISOString(), evidenceLevel: 'actual Chromium gameplay via DOM clicks and ordinary keyboard inputs; read-only snapshots', checks: [], battles: [], consoleErrors: [], failedRequests: [] };
let browser, server, page, context;
const held = new Set();
const snapshot = () => page.evaluate(() => window.__CHAMPION__.snapshot());
const wait = ms => page.waitForTimeout(ms);
const check = (condition, label, details) => { if (!condition) throw new Error(label + ': ' + JSON.stringify(details)); evidence.checks.push({ label, passed: true, details }); console.log('PASS ' + label); };
async function keys(next) { const desired = new Set(next); for (const key of held) if (!desired.has(key)) { await page.keyboard.up(key); held.delete(key); } for (const key of desired) if (!held.has(key)) { await page.keyboard.down(key); held.add(key); } }
async function playBout(expectedBout, expectedMode = 'campaign') {
  const decide = makePolicy({ mode: 'melee', range: 2, strafe: false, rush: true, reserve: 10 });
  let lastDecision = -100, nextLog = 0; const deadline = Date.now() + 240000;
  while (Date.now() < deadline) {
    const s = await snapshot();
    if (s.lastBattle && s.lastBattle.mode === expectedMode && (expectedMode !== 'campaign' || s.lastBattle.bout === expectedBout) && s.state !== 'combat') { await keys([]); return s.lastBattle; }
    if (s.state === 'pause') { await page.locator('#resume').click(); continue; }
    if (s.state === 'combat') {
      if (s.world.time - lastDecision >= .12) {
        const decision = decide(s.world); await keys(decision.held); for (const key of decision.pulse) await page.keyboard.press(key); lastDecision = s.world.time;
      }
      if (s.world.time >= nextLog) { const [p, e] = s.world.actors; console.log(JSON.stringify({ bout: expectedBout, seconds: s.world.time, player: p.hp, enemy: e.hp, opponent: e.label })); nextLog += 5; }
    }
    await wait(45);
  }
  throw new Error('Actual battle exceeded time limit: ' + JSON.stringify((await snapshot()).summary));
}
async function home() {
  await keys([]); if (await page.locator('#archive-back').isVisible()) await page.locator('#archive-back').click();
  else if (await page.locator('#inspect-back').isVisible()) { await page.locator('#inspect-back').click(); await page.locator('#archive-back').click(); }
  else if (await page.locator('#leave').isVisible()) await page.locator('#leave').click();
  await page.locator('#expedition').waitFor({ state: 'visible' });
}
try {
  await fs.mkdir(output, { recursive: true });
  let launch = { headless: true };
  if (process.env.CHAMPION_TEST_CHROMIUM_MODULE) { const c = (await import(process.env.CHAMPION_TEST_CHROMIUM_MODULE)).default; launch = { ...launch, executablePath: await c.executablePath(), args: [...c.args, '--enable-unsafe-swiftshader'] }; }
  else if (process.env.CHROMIUM_EXECUTABLE_PATH) launch = { ...launch, executablePath: process.env.CHROMIUM_EXECUTABLE_PATH, args: ['--no-sandbox', '--enable-unsafe-swiftshader'] };
  server = await createServer({ root, server: { host: '127.0.0.1', port: 4173 } }); await server.listen();
  browser = await chromium.launch(launch); context = await browser.newContext({ viewport: { width: 960, height: 600 }, deviceScaleFactor: 1, acceptDownloads: true }); page = await context.newPage();
  page.on('pageerror', error => evidence.consoleErrors.push(String(error))); page.on('console', message => { if (message.type() === 'error') evidence.consoleErrors.push(message.text()); }); page.on('requestfailed', request => evidence.failedRequests.push({ url: request.url(), failure: request.failure()?.errorText }));
  await page.goto('http://127.0.0.1:4173/', { waitUntil: 'networkidle' }); await page.waitForFunction(() => window.__CHAMPION__?.snapshot().storageReady);
  await page.locator('#quality').selectOption('low'); const before = await snapshot(); check(before.save.champions.length === 0 && !before.save.activeCampaign, 'Clean browser begins without fabricated champions');
  evidence.startingBuild = before.build; await page.locator('#expedition').click(); await page.waitForFunction(() => window.__CHAMPION__.snapshot().state === 'combat');
  evidence.campaignId = (await snapshot()).campaign.id;
  for (let bout = 0; bout < 4; bout++) {
    const battle = await playBout(bout); evidence.battles.push(battle); check(battle.summary.result === 'victory', 'Actual expedition encounter won: ' + (bout + 1), battle.summary);
    if (bout < 3) {
      await page.locator('#reward-next').waitFor({ state: 'visible', timeout: 15000 });
      const checkpoint = await snapshot(); check(checkpoint.save.activeCampaign.bout === bout + 1 && checkpoint.save.activeCampaign.status === 'reward', 'Between-encounter checkpoint saved: ' + (bout + 1));
      if (bout === 0) {
        await page.locator('[data-reward="0"]').click(); await page.locator('#reward-slot').selectOption('1');
        evidence.acquiredItem = await page.locator('[data-reward="0"] strong').textContent();
      }
      await page.locator('#reward-upgrade').selectOption(['power', 'vitality', 'haste'][bout]);
      await page.locator('#reward-next').click(); await page.waitForFunction(() => window.__CHAMPION__.snapshot().state === 'combat');
      if (bout === 0) check((await snapshot()).campaign.build.weapons[1] !== before.build.weapons[1], 'Offered weapon acquired into the actual campaign build');
    }
  }
  await page.locator('#inspect-new').waitFor({ state: 'visible', timeout: 15000 });
  const completion = await snapshot(); const champion = completion.save.champions[0]; evidence.champion = champion;
  check(completion.save.champions.length === 1 && completion.save.activeCampaign === null, 'One champion and no active campaign after committed completion');
  check(JSON.stringify(champion.build) === JSON.stringify(evidence.battles[3].build), 'Champion inherits the exact final gameplay build', { winningBuild: evidence.battles[3].build, fingerprint: champion.fingerprint });
  check(champion.sourceVictories.length === 4 && champion.campaignId === evidence.campaignId, 'All four genuine encounter records preserved');
  await page.screenshot({ path: path.join(output, 'phase3-completion.png') });
  await page.locator('#inspect-new').click(); check(await page.locator('.inspection-data').isVisible(), 'Saved champion can be inspected');
  await page.screenshot({ path: path.join(output, 'phase3-inspection.png') }); await page.locator('#inspect-back').click();
  const downloadPromise = page.waitForEvent('download'); await page.locator('#export-save').click(); const download = await downloadPromise; await download.saveAs(path.join(output, 'phase3-actual-save.json'));
  const exportedText = await fs.readFile(path.join(output, 'phase3-actual-save.json'), 'utf8'); const exported = JSON.parse(exportedText); check(exported.champions.length === 1 && !exported.activeCampaign, 'Archive exported through the interface');
  await page.reload({ waitUntil: 'networkidle' }); await page.waitForFunction(() => window.__CHAMPION__?.snapshot().storageReady); await page.locator('#quality').selectOption('low');
  const restored = await snapshot(); check(JSON.stringify(restored.save.champions[0]) === JSON.stringify(champion), 'Champion survives browser reload byte-for-byte');
  await page.locator('#lineage').click(); check(await page.locator('[data-champion]').count() === 1, 'Restored champion remains available through the interface');
  await page.locator('#import-save').setInputFiles({ name: 'duplicate-export.json', mimeType: 'application/json', buffer: Buffer.from(exportedText) }); await page.waitForFunction(() => document.querySelector('#import-status')?.textContent?.includes('merged'));
  check((await snapshot()).save.champions.length === 1, 'Repeated valid import does not duplicate champion');
  const corrupt = structuredClone(exported); corrupt.champions[0].build.weapons[0] = 'not-a-weapon';
  await page.locator('#import-save').setInputFiles({ name: 'corrupt-export.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(corrupt)) }); await page.waitForFunction(() => document.querySelector('#import-status')?.textContent?.includes('known weapon'));
  check(JSON.stringify((await snapshot()).save.champions) === JSON.stringify(exported.champions), 'Invalid import rejected without changing existing history');
  await home(); await page.locator('#begin').click(); const practice = await playBout(null, 'practice'); check(practice.summary.result === 'victory', 'Practice can still be won after restoring history', practice.summary);
  check((await snapshot()).save.champions.length === 1 && !(await snapshot()).save.activeCampaign, 'Practice victory creates no champion or campaign');
  await page.reload({ waitUntil: 'networkidle' }); await page.waitForFunction(() => window.__CHAMPION__?.snapshot().storageReady); check((await snapshot()).save.champions.length === 1, 'Second reload preserves exactly one champion');
  evidence.browser = await browser.version(); evidence.stats = await page.evaluate(() => window.__CHAMPION__.stats()); check(evidence.consoleErrors.length === 0, 'No browser console errors', evidence.consoleErrors); check(evidence.failedRequests.length === 0, 'No failed asset requests', evidence.failedRequests); evidence.passed = true;
} catch (error) { evidence.passed = false; evidence.failure = String(error); console.error(error); process.exitCode = 1; try { await page?.screenshot({ path: path.join(output, 'phase3-failure.png') }); const s = await snapshot(); evidence.failureState = { state: s.state, save: s.save, lastBattle: s.lastBattle }; } catch {} }
finally { evidence.finishedAt = new Date().toISOString(); await fs.writeFile(path.join(output, 'phase3-campaign-browser.json'), JSON.stringify(evidence, null, 2)); console.log(JSON.stringify({ passed: evidence.passed, failure: evidence.failure, checks: evidence.checks.length, battles: evidence.battles.length, champion: evidence.champion?.id })); await browser?.close(); await server?.close(); }
