/**
 * Historical campaign acceptance. Run only after the runtime is frozen for this test.
 * All progression uses the actual UI and ordinary keyboard input. The controller
 * reads snapshots; it cannot alter actors, saves, timing, or combat outcomes.
 * CHAMPION_HISTORICAL_BUILD=defensive selects heavy/vigor/mend through the Armory.
 */
import { chromium } from 'playwright';
import { createServer } from 'vite';
import fs from 'node:fs/promises';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { abilityById, buildStyle, PRESETS } from '../src/data.ts';
import { makePolicy } from './conduit-policy.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const output = process.env.CHAMPION_EVIDENCE_DIR || path.join(root, 'test-results');
const sourcePath = path.join(root, 'docs/evidence/phase3-actual-save.json');
const evidencePath = path.join(root, 'docs/evidence/phase4-historical-browser.json');
const buildVariant = process.env.CHAMPION_HISTORICAL_BUILD || 'preset';
const port = Number(process.env.CHAMPION_HISTORICAL_PORT || 4194);
const runId = new Date().toISOString().replace(/[:.]/g, '-');
const hash = value => createHash('sha256').update(value).digest('hex');
const json = value => JSON.stringify(value);
const unique = values => [...new Set(values)];
const sample = (items, maximum = 8) => items.length <= maximum ? items : Array.from({ length: maximum }, (_, index) => items[Math.round(index * (items.length - 1) / (maximum - 1))]);
const evidence = {
  phase: 4, startedAt: new Date().toISOString(),
  evidenceLevel: 'Actual rendered Chromium gameplay through visible UI and ordinary keyboard input; read-only runtime snapshots.',
  protocol: 'Import the genuine Phase 3 champion, choose a distinct Conduit build in the Armory, win three baseline encounters and the historical champion, keep gear and take power/vitality/haste, then inspect, preview, export and reload both records.',
  buildVariant, noStateInjection: true, performanceClaim: false,
  checks: [], battles: [], screenshots: [], consoleErrors: [], failedRequests: [], passed: false,
};
const raw = { evidenceLevel: evidence.evidenceLevel, startedAt: evidence.startedAt, battles: [] };
let server, browser, context, page;
const held = new Set();
const snapshot = () => page.evaluate(() => window.__CHAMPION__.snapshot());
// Transfer only the data used by the keyboard policy and events newer than the
// last observed tick. The original snapshot stays untouched in the browser.
const combatSnapshot = since => page.evaluate(sinceTick => {
  const state = window.__CHAMPION__.snapshot();
  const world = state.world;
  return {
    state: state.state,
    campaign: state.campaign ? { id: state.campaign.id, bout: state.campaign.bout } : null,
    world: { time: world.time, tick: world.tick, mode: world.mode, result: world.result, actors: world.actors, projectiles: world.projectiles, events: world.events.filter(event => event.tick > sinceTick) },
    lastBattle: state.state === 'combat' ? null : state.lastBattle,
  };
}, since);
const check = (condition, label, details) => {
  evidence.checks.push({ label, passed: !!condition, ...(details === undefined ? {} : { details }) });
  if (!condition) throw new Error(label + ': ' + json(details));
  console.log('PASS ' + label);
};
async function keys(next) {
  const desired = new Set(next);
  for (const key of held) if (!desired.has(key)) { await page.keyboard.up(key); held.delete(key); }
  for (const key of desired) if (!held.has(key)) { await page.keyboard.down(key); held.add(key); }
}
async function ready() {
  await page.waitForFunction(() => {
    const state = window.__CHAMPION__?.snapshot();
    return state?.storageReady && !state.saveBusy;
  });
}
async function screenshot(name) {
  const filename = path.join(output, name);
  await page.screenshot({ path: filename });
  evidence.screenshots.push({ path: path.relative(root, filename), capture: 'Unmodified visible UI; no hidden elements or CSS injection.' });
}
function conduitConfiguration() {
  // The policy's patient timing follows the equipped weapon's reach. With the
  // scepter it holds range and attacks during safe openings, retaining resolve
  // for an interruptible Mend rather than chasing into melee while exhausted.
  return { mode: 'melee', range: 6, strafe: false, reserve: 45, spells: true };
}
function actionEvidence(events, actor, build) {
  const actorEvents = events.filter(event => event.actor === actor);
  const starts = actorEvents.filter(event => event.type === 'ability-start');
  const fired = actorEvents.filter(event => event.type === 'ability-fired');
  const attacks = actorEvents.filter(event => event.type === 'attack-start');
  const swaps = actorEvents.filter(event => event.type === 'swap');
  const damage = actorEvents.filter(event => ['hit', 'burn'].includes(event.type) && event.value > 0);
  const cooldownChecks = [];
  const previous = new Map();
  for (const event of starts) {
    if (!build.abilities.includes(event.action)) continue;
    const prior = previous.get(event.action);
    if (prior) {
      const required = abilityById(event.action).cooldown * (1 - build.upgrades.haste * .04) * (build.charm === 'focus' ? .9 : 1);
      const seconds = (event.tick - prior.tick) / 60;
      cooldownChecks.push({ ability: event.action, previousTick: prior.tick, tick: event.tick, seconds, required, passed: seconds + 1 / 60 >= required });
    }
    previous.set(event.action, event);
  }
  return {
    equippedWeapons: build.weapons, equippedAbilities: build.abilities,
    weaponActions: unique(attacks.map(event => event.action)),
    firedAbilities: unique(fired.map(event => event.action)),
    abilityStarts: unique(starts.map(event => event.action)),
    allWeaponActionsEquipped: attacks.every(event => build.weapons.includes(event.action)),
    allAbilityActionsEquipped: [...starts, ...fired].every(event => build.abilities.includes(event.action)),
    repeatedAbilityCooldownChecks: cooldownChecks,
    counts: { events: actorEvents.length, attackStarts: attacks.length, abilityStarts: starts.length, abilitiesFired: fired.length, swaps: swaps.length, damageEvents: damage.length },
    samples: { attackStarts: sample(attacks), abilityStarts: sample(starts), abilitiesFired: sample(fired), swaps: sample(swaps), damageEvents: sample(damage) },
    sampling: 'Evenly spaced samples, maximum eight per event category. Full observed event stream is preserved in the raw test-results artifact.',
  };
}
async function playBout(bout, oldChampion) {
  await page.waitForFunction(() => window.__CHAMPION__.snapshot().state === 'combat');
  const start = await snapshot();
  const player = start.world.actors[0], enemy = start.world.actors[1];
  const expected = start.campaign.encounters[bout];
  const configuration = conduitConfiguration();
  const decide = makePolicy(configuration);
  const events = new Map();
  const observations = [], decisions = [];
  const collect = entries => { for (const event of entries || []) events.set(json(event), event); };
  const observed = { playerMinimumStamina: player.stamina, enemyMinimumStamina: enemy.stamina };
  let lastDecisionTick = -100, lastEventTick = -1, nextObservation = 0, nextLog = 0;
  const deadline = Date.now() + 300000;
  const rawBattle = { bout, encounter: expected, campaignId: start.campaign.id, configuration, start: { simulationSeconds: start.world.time, playerId: player.id, enemyId: enemy.id, playerBuild: player.build, enemyBuild: enemy.build, playerMaxHP: player.maxHp, enemyMaxHP: enemy.maxHp }, observations, decisions, events: [] };
  raw.battles.push(rawBattle);
  if (expected.kind === 'champion') {
    check(expected.id === oldChampion.id, 'Historical encounter refers to the actual imported champion');
    check(json(enemy.build) === json(oldChampion.build), 'Historical enemy starts with the exact saved champion build', { saved: oldChampion.build, actual: enemy.build, simulationSeconds: start.world.time });
  }
  let finalBattle;
  while (Date.now() < deadline) {
    const state = await combatSnapshot(lastEventTick);
    if (state.world.mode === 'campaign' && state.campaign?.id === start.campaign.id && state.campaign.bout === bout) {
      collect(state.world.events);
      lastEventTick = state.world.tick;
      const [p, e] = state.world.actors;
      observed.playerMinimumStamina = Math.min(observed.playerMinimumStamina, p.stamina);
      observed.enemyMinimumStamina = Math.min(observed.enemyMinimumStamina, e.stamina);
      if (state.world.time >= nextObservation) {
        observations.push({ seconds: state.world.time, distance: Math.hypot(p.pos.x - e.pos.x, p.pos.z - e.pos.z), player: { hp: p.hp, stamina: p.stamina, state: p.state, weapon: p.build.weapons[p.build.activeWeapon] }, enemy: { hp: e.hp, stamina: e.stamina, state: e.state, weapon: e.build.weapons[e.build.activeWeapon], action: e.action?.id ?? null, cooldowns: e.cooldowns } });
        nextObservation = state.world.time + 1;
      }
    }
    if (state.lastBattle?.mode === 'campaign' && state.lastBattle.campaignId === start.campaign.id && state.lastBattle.bout === bout && state.state !== 'combat') {
      finalBattle = state.lastBattle;
      collect(finalBattle.events);
      collect(finalBattle.abilityEvents);
      await keys([]);
      break;
    }
    if (state.state === 'pause') { await page.locator('#resume').click(); continue; }
    if (state.state === 'combat') {
      if (state.world.tick - lastDecisionTick >= 8) {
        const decision = decide(state.world);
        await keys(decision.held);
        for (const key of decision.pulse) await page.keyboard.press(key);
        decisions.push({ tick: state.world.tick, seconds: state.world.time, held: decision.held, pulse: decision.pulse, why: decision.why });
        lastDecisionTick = state.world.tick;
      }
      if (state.world.time >= nextLog) {
        const [p, e] = state.world.actors;
        console.log(json({ bout: bout + 1, seconds: state.world.time, playerHP: p.hp, enemyHP: e.hp, opponent: expected.id }));
        nextLog += 5;
      }
    }
    await page.waitForTimeout(15);
  }
  rawBattle.events = [...events.values()].sort((a, b) => a.tick - b.tick);
  rawBattle.lastBattle = finalBattle;
  if (!finalBattle) throw new Error('Actual historical expedition encounter exceeded its wall-clock limit: ' + json((await snapshot()).summary));
  const entry = {
    bout, encounter: expected, campaignId: start.campaign.id,
    summary: finalBattle.summary, finalPlayerBuild: finalBattle.build,
    enemyBuildAtStart: enemy.build, enemyBuildAtFinish: finalBattle.enemyBuild ?? null,
    observedStartSimulationSeconds: start.world.time,
    startingMaximumHealth: { player: player.maxHp, enemy: enemy.maxHp },
    configuration, observedResourceBounds: observed,
    playerActions: actionEvidence(rawBattle.events, player.id, finalBattle.build),
    enemyActions: actionEvidence(rawBattle.events, enemy.id, enemy.build),
    observationCount: observations.length, observationSample: sample(observations),
  };
  evidence.battles.push(entry);
  check(finalBattle.summary.result === 'victory', 'Actual encounter won: ' + (bout + 1), finalBattle.summary);
  check(entry.playerActions.allWeaponActionsEquipped && entry.playerActions.allAbilityActionsEquipped, 'Player uses only equipped actions: ' + (bout + 1));
  check(entry.enemyActions.allWeaponActionsEquipped && entry.enemyActions.allAbilityActionsEquipped, 'Opponent uses only equipped actions: ' + (bout + 1));
  check(entry.enemyActions.repeatedAbilityCooldownChecks.every(item => item.passed), 'Observed repeated enemy ability starts respect cooldowns: ' + (bout + 1), { repeatedStartsChecked: entry.enemyActions.repeatedAbilityCooldownChecks.length });
  check(observed.playerMinimumStamina >= 0 && observed.enemyMinimumStamina >= 0, 'Observed resolve remains nonnegative: ' + (bout + 1));
  if (expected.kind === 'champion') {
    const historicalActor = finalBattle.summary.actors.find(actor => actor.id === enemy.id);
    check(entry.enemyActions.counts.attackStarts > 0, 'Historical champion performs actual equipped weapon attacks', entry.enemyActions.weaponActions);
    check(entry.enemyActions.counts.abilitiesFired > 0, 'Historical champion fires actual equipped abilities', entry.enemyActions.firedAbilities);
    check(historicalActor?.metrics.damageDealt > 0, 'Historical champion deals actual damage', historicalActor?.metrics);
    check(historicalActor?.hp === 0, 'Historical champion is genuinely defeated', historicalActor);
  }
  return entry;
}

function compactEvidence(full, fullRecord) {
  const compact = structuredClone(full);
  compact.fullEvidence = fullRecord;
  compact.traceTruncation = 'All battle summaries, builds, metrics, champion snapshots and check outcomes are exact. Check details, individual cooldown intervals and most observation/event samples are retained in the full evidence file; the raw trace retains all observed events and key decisions.';
  compact.checks = compact.checks.map(({ label, passed }) => ({ label, passed }));
  for (const battle of compact.battles) {
    battle.observationSample = sample(battle.observationSample, 2);
    const finish = battle.enemyBuildAtFinish;
    if (finish) {
      battle.enemyBuildAtFinish = {
        activeWeapon: finish.activeWeapon,
        equipmentMatchesStart: json({ ...finish, activeWeapon: 0 }) === json({ ...battle.enemyBuildAtStart, activeWeapon: 0 }),
      };
    }
    for (const field of ['playerActions', 'enemyActions']) {
      const actions = battle[field];
      const grouped = new Map();
      for (const interval of actions.repeatedAbilityCooldownChecks) {
        const entry = grouped.get(interval.ability) || { ability: interval.ability, checkedIntervals: 0, requiredSeconds: interval.required, minimumObservedSeconds: Infinity, maximumObservedSeconds: 0, allPassed: true };
        entry.checkedIntervals++;
        entry.minimumObservedSeconds = Math.min(entry.minimumObservedSeconds, interval.seconds);
        entry.maximumObservedSeconds = Math.max(entry.maximumObservedSeconds, interval.seconds);
        entry.allPassed &&= interval.passed;
        grouped.set(interval.ability, entry);
      }
      actions.repeatedAbilityCooldownSummary = [...grouped.values()];
      delete actions.repeatedAbilityCooldownChecks;
      if (battle.encounter.kind === 'champion' && field === 'enemyActions') {
        actions.samples = Object.fromEntries(Object.entries(actions.samples).map(([category, entries]) => [category, sample(entries, 2)]));
      } else delete actions.samples;
      actions.sampling = 'Counts and action IDs are exact. Only the historical enemy retains first/last category samples here; full evidence contains the complete original samples and individual cooldown checks.';
    }
  }
  return compact;
}

try {
  check(['preset', 'defensive'].includes(buildVariant), 'Requested Conduit build variant is supported', buildVariant);
  await fs.mkdir(output, { recursive: true });
  const sourceText = await fs.readFile(sourcePath, 'utf8');
  const source = JSON.parse(sourceText);
  check(source.champions.length === 1 && source.activeCampaign === null && source.champions[0].sourceVictories.length === 4, 'Input is the genuine one-champion Phase 3 export');
  const oldChampion = source.champions[0], oldBytes = json(oldChampion);
  evidence.input = { path: path.relative(root, sourcePath), sha256: hash(sourceText), championId: oldChampion.id, championBytesSha256: hash(oldBytes) };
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
  context = await browser.newContext({ viewport: { width: 960, height: 600 }, deviceScaleFactor: 1, acceptDownloads: true });
  page = await context.newPage();
  page.setDefaultTimeout(20000);
  page.on('pageerror', error => evidence.consoleErrors.push(String(error)));
  page.on('console', message => { if (message.type() === 'error') evidence.consoleErrors.push(message.text()); });
  page.on('requestfailed', request => evidence.failedRequests.push({ url: request.url(), failure: request.failure()?.errorText }));
  await page.goto('http://127.0.0.1:' + port + '/', { waitUntil: 'networkidle' });
  await ready();
  check((await snapshot()).save.champions.length === 0, 'Test begins with a fresh browser profile');
  await page.locator('#quality').selectOption('low');
  await page.locator('#lineage').click();
  await page.locator('#import-save').setInputFiles(sourcePath);
  await page.waitForFunction(() => document.querySelector('#import-status')?.textContent?.includes('merged'));
  check(json((await snapshot()).save.champions[0]) === oldBytes, 'UI import preserves the original champion byte-for-byte');
  await page.locator('#archive-back').click();
  await page.locator('#armory').click();
  await page.locator('#preset-conduit').click();
  if (buildVariant === 'defensive') {
    await page.locator('#ability-orbit').click();
    await page.locator('#ability-mend').click();
    await page.locator('#armor').selectOption('heavy');
    await page.locator('#charm').selectOption('vigor');
  }
  await page.locator('#armory-apply').click();
  const configured = await snapshot();
  const expectedBuild = structuredClone(PRESETS.conduit);
  if (buildVariant === 'defensive') { expectedBuild.armor = 'heavy'; expectedBuild.charm = 'vigor'; expectedBuild.abilities = expectedBuild.abilities.filter(id => id !== 'orbit').concat('mend'); }
  evidence.startingBuild = configured.build;
  check(json(configured.build) === json(expectedBuild), 'Actual Armory build matches the selected Conduit variant', configured.build);
  check(buildStyle(configured.build) === 'conduit' && json(configured.build.weapons) !== json(oldChampion.build.weapons) && json(configured.build.abilities) !== json(oldChampion.build.abilities), 'New run uses a substantially different combat build');
  await page.locator('#expedition').click();
  await page.waitForFunction(() => window.__CHAMPION__.snapshot().state === 'combat');
  const begun = await snapshot();
  evidence.campaignId = begun.campaign.id;
  evidence.encounterPlan = begun.campaign.encounters;
  const plan = [{ kind: 'baseline', id: 'edge' }, { kind: 'baseline', id: 'bulwark' }, { kind: 'baseline', id: 'distance' }, { kind: 'champion', id: oldChampion.id }];
  check(json(evidence.encounterPlan) === json(plan), 'One historical record schedules three baselines then the actual champion', evidence.encounterPlan);
  for (let bout = 0; bout < 4; bout++) {
    await playBout(bout, oldChampion);
    if (bout < 3) {
      await page.locator('#reward-next').waitFor({ state: 'visible' });
      const checkpoint = await snapshot();
      check(checkpoint.save.activeCampaign?.bout === bout + 1 && checkpoint.save.activeCampaign.status === 'reward', 'Victory checkpoint is committed: ' + (bout + 1));
      check(json(checkpoint.save.champions.find(champion => champion.id === oldChampion.id)) === oldBytes, 'Historical champion remains unchanged after victory: ' + (bout + 1));
      await page.locator('[data-reward="-1"]').click();
      await page.locator('#reward-upgrade').selectOption(['power', 'vitality', 'haste'][bout]);
      await page.locator('#reward-next').click();
    }
  }
  await page.locator('#inspect-new').waitFor({ state: 'visible' });
  await ready();
  const complete = await snapshot();
  const old = complete.save.champions.find(champion => champion.id === oldChampion.id);
  const champion = complete.save.champions.find(record => record.campaignId === evidence.campaignId);
  evidence.oldChampion = old;
  evidence.newChampion = champion;
  check(complete.save.champions.length === 2 && complete.save.activeCampaign === null, 'Exactly two champions remain after committed historical campaign completion');
  check(json(old) === oldBytes, 'Completing the historical campaign leaves the first champion byte-identical');
  check(champion?.generation === 2 && json(champion.parentIds) === json([oldChampion.id]), 'Generation two records generation one as its historical parent');
  check(json(champion.build) === json(evidence.battles[3].finalPlayerBuild), 'New champion inherits the exact final actual gameplay build');
  check(champion.style === 'conduit' && champion.style !== oldChampion.style, 'The two champions preserve different dominant styles');
  check(json(champion.build.weapons) !== json(oldChampion.build.weapons) && json(champion.build.abilities) !== json(oldChampion.build.abilities), 'The two champions preserve different weapons and abilities');
  check(json(champion.strengths) !== json(oldChampion.strengths) && json(champion.weaknesses) !== json(oldChampion.weaknesses), 'The two builds produce different strengths and weaknesses');
  const metrics = record => record.sourceVictories.map(victory => ({ duration: victory.duration, damageDealt: victory.damageDealt, damageTaken: victory.damageTaken }));
  const damageMetrics = record => record.sourceVictories.map(victory => ({ damageDealt: victory.damageDealt, damageTaken: victory.damageTaken }));
  evidence.combatComparison = { first: metrics(oldChampion), second: metrics(champion) };
  check(json(damageMetrics(champion)) !== json(damageMetrics(oldChampion)), 'Distinct actual damage metrics are preserved for the two campaigns', evidence.combatComparison);
  check(champion.sourceVictories.length === 4 && champion.sourceVictories[3].opponentId === oldChampion.id, 'All four new victories include the historical opponent ID');
  await screenshot('phase4-completion.png');
  await page.locator('#inspect-new').click();
  await page.locator('#inspect-back').click();
  for (const record of [oldChampion, champion]) {
    await page.locator('[data-champion="' + record.id + '"]').click();
    check(await page.locator('.inspection-data').isVisible(), 'Generation ' + record.generation + ' inspection opens through its archive card');
    await screenshot('phase4-generation-' + record.generation + '-inspection.png');
    await page.locator('#preview-champion').click();
    await page.locator('#preview-back').waitFor({ state: 'visible' });
    await page.waitForTimeout(300);
    await screenshot('phase4-generation-' + record.generation + '-preview.png');
    await page.locator('#preview-back').click();
    await page.locator('#inspect-back').click();
  }
  check(await page.locator('[data-champion]').count() === 2, 'Both historical records remain selectable after previews');
  const downloadPromise = page.waitForEvent('download');
  await page.locator('#export-save').click();
  const download = await downloadPromise;
  const exportPath = path.join(output, 'phase4-actual-save.json');
  await download.saveAs(exportPath);
  const exportedText = await fs.readFile(exportPath, 'utf8');
  const exported = JSON.parse(exportedText);
  check(json(exported) === json(complete.save), 'UI export contains the exact two-record committed save');
  evidence.export = { path: path.relative(root, exportPath), sha256: hash(exportedText), championCount: exported.champions.length };
  await page.reload({ waitUntil: 'networkidle' });
  await ready();
  const restored = await snapshot();
  check(json(restored.save) === json(complete.save), 'Reload restores both champions and the complete lineage byte-for-byte');
  await page.locator('#lineage').click();
  check(await page.locator('[data-champion]').count() === 2, 'Both records remain available in the archive after reload');
  check(json(restored.save.champions.find(record => record.id === oldChampion.id)) === oldBytes, 'Final reload preserves the original champion byte-for-byte');
  evidence.browserVersion = await browser.version();
  evidence.stats = await page.evaluate(() => window.__CHAMPION__.stats());
  check(evidence.consoleErrors.length === 0, 'No browser console errors', evidence.consoleErrors);
  check(evidence.failedRequests.length === 0, 'No failed asset requests', evidence.failedRequests);
  evidence.passed = true;
} catch (error) {
  evidence.failure = String(error);
  process.exitCode = 1;
  console.error(error);
  try {
    await keys([]);
    if (page) {
      await screenshot('phase4-failure-' + runId + '.png');
      const state = await snapshot();
      raw.failureState = state;
      evidence.failureState = { state: state.state, menu: state.menu, campaign: state.save.activeCampaign, championCount: state.save.champions.length, lastBattle: state.lastBattle ? { campaignId: state.lastBattle.campaignId, bout: state.lastBattle.bout, opponentId: state.lastBattle.opponentId, summary: state.lastBattle.summary } : null };
    }
  } catch (captureError) { evidence.captureFailure = String(captureError); }
} finally {
  await browser?.close();
  await server?.close();
  evidence.finishedAt = new Date().toISOString();
  evidence.browserAndServerClosed = true;
  raw.finishedAt = evidence.finishedAt;
  raw.passed = evidence.passed;
  const rawPath = path.join(output, 'phase4-historical-full-' + runId + '.json');
  const rawText = JSON.stringify(raw, null, 2) + '\n';
  await fs.mkdir(output, { recursive: true });
  await fs.mkdir(path.dirname(evidencePath), { recursive: true });
  await fs.writeFile(rawPath, rawText);
  evidence.rawEvidence = { path: path.relative(root, rawPath), sha256: hash(rawText), bytes: Buffer.byteLength(rawText), committed: false };
  const fullPath = path.join(output, 'phase4-historical-' + runId + '.json');
  const fullText = JSON.stringify(evidence, null, 2) + '\n';
  await fs.writeFile(fullPath, fullText);
  const compact = compactEvidence(evidence, { path: path.relative(root, fullPath), sha256: hash(fullText), bytes: Buffer.byteLength(fullText), committed: false });
  // Compact encoding keeps the committed evidence small; readable full JSON and
  // the complete trace are retained under test-results with content hashes.
  const resultText = JSON.stringify(compact) + '\n';
  await fs.writeFile(evidencePath, resultText);
  console.log(json({ passed: evidence.passed, failure: evidence.failure, checks: evidence.checks.length, battles: evidence.battles.length, champion: evidence.newChampion?.id, evidence: evidencePath, bytes: Buffer.byteLength(resultText), browserAndServerClosed: true }));
}
