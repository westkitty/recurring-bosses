import type { Build, Campaign, Champion, Intent, SaveData, V2, ViewState, World } from './types';
import { FixedClock } from './clock';
import { ABILITIES, BASELINES, STYLES, WEAPONS, abilityById, freshBuild, weaponById } from './data';
import { IDLE, aimAt, makeActor, makeWorld, stepWorld, summarizeCombat } from './combat';
import { GameView } from './view';
import { GameInput, DEFAULT_BINDINGS } from './input';
import { defaultPreferences, readPreferences, writePreferences, reduceMotion, keyLabel, type Preferences } from './preferences';
import { ReplayRecorder, sampleReplay, type ReplayClip } from './replay';
import { AudioEngine } from './audio';
import { openArmory } from './armory';
import { createCampaign, recordVictory, rewardOffers, takeReward, type Upgrade } from './campaign';
import { openSaveStore, type SaveStore } from './save';
import { encounterDetails, makeEncounterWorld, planExpedition } from './champions';
import { HALL_PAGE_SIZE, REALM_LAYOUT, makeRealm, nearestRealmInteraction, realmPage, stepRealm } from './realm';

const canvas = document.querySelector<HTMLCanvasElement>('#world')!;
canvas.tabIndex = 0;
const app = document.querySelector<HTMLElement>('#app')!;
app.innerHTML = `
  <section id="screen" class="screen"></section>
  <section id="hud" class="hud" hidden>
    <header class="hud-top"><button id="pause" class="icon-button" aria-label="Pause">Ⅱ</button><div><span class="eyebrow">THE CEREMONIAL TRIAL</span><p id="bout-label"></p></div><span id="lock-status" class="badge">TARGET LOCKED</span></header>
    <div class="enemy-status"><span id="enemy-name"></span><div class="meter enemy"><i id="enemy-hp"></i></div><span id="enemy-action"></span></div>
    <div id="combat-message" class="combat-message" aria-live="polite"></div>
    <footer class="hud-bottom"><div class="vitals"><p><span>VITALITY</span><strong id="hp-text"></strong></p><div class="meter"><i id="player-hp"></i></div><p><span>RESOLVE</span><strong id="stamina-text"></strong></p><div class="meter stamina"><i id="player-stamina"></i></div></div><div id="abilities" class="abilities"></div><div class="weapon-status"><small>Q · SWITCH WEAPON</small><strong id="weapon-name"></strong><span id="stance"></span></div></footer>
    <div class="control-strip">W A S D · MOVE <b>·</b> SPACE / CLICK · ATTACK <b>·</b> R · GUARD <b>·</b> SHIFT · EVADE <b>·</b> TAB · LOCK</div>
  </section>
  <section id="realm-hud" class="realm-hud" hidden>
    <header class="realm-top"><button id="realm-menu" class="secondary">THRESHOLD</button><div><p class="eyebrow" id="realm-zone">THE CEREMONIAL COURT</p><p id="realm-count"></p></div><button id="realm-records" class="secondary">RECORDS</button></header>
    <div id="hall-pages" class="hall-pages" hidden><button id="hall-prev" class="secondary" aria-label="Previous Hall gallery">←</button><span id="hall-page-label"></span><button id="hall-next" class="secondary" aria-label="Next Hall gallery">→</button></div>
    <div class="realm-prompt"><p id="realm-guidance"></p><button id="realm-interact" class="primary" hidden></button><small>W A S D · WALK &nbsp; MIDDLE DRAG / J L I K · LOOK &nbsp; E · INTERACT</small></div>
  </section>
  <div id="toast" class="toast" role="status"></div>`;
const screen = document.querySelector<HTMLElement>('#screen')!;
const hud = document.querySelector<HTMLElement>('#hud')!;
const ui = (id: string) => document.getElementById(id)!;
const escapeHTML = (s: string) => s.replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);
let build = freshBuild();
let state: 'title' | 'realm' | 'construction' | 'combat' | 'pause' | 'result' | 'reward' | 'saving' | 'replay' = 'title';
let menu = 'home';
let previewChampion: Champion | null = null;
let selectedOpponent = 'edge';
const opponent = () => BASELINES.find(b => b.id === selectedOpponent) || BASELINES[0];
let world = makeWorld('practice', build, opponent().build, opponent().name);
let preferences = defaultPreferences();
try { preferences = readPreferences(localStorage); } catch { /* Settings remain usable for this visit. */ }
let quality: 'low' | 'medium' | 'high' = preferences.quality;
const audio = new AudioEngine(), recorder = new ReplayRecorder();
let lastReplay: ReplayClip | null = null, replayWorld: World | null = null, replayTime = 0, replayPlaying = false, replaySpeed = 1, replayBytes = 0;
let replayReturn: (() => void) | null = null, settingsReturn: (() => void) | null = null, bindingCapture: string | null = null;
const systemMotion = matchMedia('(prefers-reduced-motion: reduce)');
const reduced = () => reduceMotion(preferences, systemMotion.matches);
const key = (action: string) => keyLabel(preferences.bindings[action]);
let lockOn = true, view: GameView, input: GameInput;
let storage: SaveStore | null = null;
let save: SaveData = { schemaVersion: 1, champions: [], activeCampaign: null, completedCampaignIds: [] };
let storageError = '', storageLoading = false, saveBusy = false, pendingCampaign: Campaign | null = null;
let campaign: Campaign | null = null;
let combatOpponentId = '';
let realmOrigin = false, hallPage = 0;
let realmPosition: V2 = { ...REALM_LAYOUT.spawn };
let exhibitionChampion: Champion | null = null;
let constructionChampion: Champion | null = null, constructionElapsed = 0, constructionRecall = false;
let pausedFrom: 'combat' | 'realm' = 'combat';
const clock = new FixedClock();
let previous = performance.now() / 1000, elapsed = 0, lastHUD = 0, resultHandled = false;
let pending: Intent = { ...IDLE };
let lastBattle: { campaignId: string | null; bout: number | null; opponentId: string; mode: World['mode']; summary: ReturnType<typeof summarizeCombat>; build: Build; enemyBuild: Build; events: World['events']; abilityEvents: World['events'] } | null = null;
let toastTimer: ReturnType<typeof setTimeout>;
const frameTimes: number[] = [], renderTimes: number[] = [];
function timingStats(samples: number[]) { const ordered = [...samples].sort((a,b) => a-b); return { samples: ordered.length, medianMs: ordered[Math.floor(ordered.length / 2)] ?? 0, p95Ms: ordered[Math.floor(ordered.length * .95)] ?? 0, maxMs: ordered.at(-1) ?? 0, intervalsOverOneSecond: ordered.filter(value => value >= 1000).length }; }

function toast(text: string) {
  clearTimeout(toastTimer); ui('toast').textContent = text; ui('toast').classList.add('show');
  toastTimer = setTimeout(() => ui('toast').classList.remove('show'), 2400);
}
function rememberRealm() { if (state === 'realm') realmPosition = { ...world.actors[0].pos }; }
function clearPresentation() {
  document.body.classList.remove('inspection-view', 'realm-view', 'construction-view', 'replay-view');
  screen.classList.remove('preview-screen', 'construction-screen', 'replay-screen'); ui('realm-hud').hidden = true;
}
function prepareMenu(name: string) {
  rememberRealm(); clearPresentation(); state = 'title'; menu = name;
  hud.hidden = true; screen.hidden = false; input.setEnabled(false);
}
function returnToHub() { if (realmOrigin) enterRealm(); else title(); }
function enterRealm(position?: V2) {
  rememberRealm(); clearPresentation(); if (position) realmPosition = { ...position };
  realmOrigin = true; state = 'realm'; menu = 'realm'; campaign = null;
  hallPage = realmPage(save.champions, hallPage).page; view.setArchive(save.champions, hallPage);
  world = makeRealm(build, realmPosition); hud.hidden = true; screen.replaceChildren(); screen.hidden = true; ui('realm-hud').hidden = false;
  document.body.classList.add('realm-view'); input.reset(); pending = { ...IDLE }; input.yaw = 0; input.pitch = .26;
  input.setTouchContext([], false); input.setEnabled(true); lockOn = false; clock.reset(); canvas.focus({ preventScroll: true }); updateRealmHUD();
}
function changeHallPage(delta: number) {
  const next = realmPage(save.champions, hallPage + delta); hallPage = next.page;
  view.setArchive(save.champions, hallPage); updateRealmHUD(); canvas.focus({ preventScroll: true });
}
function enterChampionHall(c: Champion) {
  const ordered = [...save.champions].sort((a, b) => a.generation - b.generation), index = Math.max(0, ordered.findIndex(item => item.id === c.id));
  hallPage = Math.floor(index / HALL_PAGE_SIZE); const pos = REALM_LAYOUT.pedestals[index % HALL_PAGE_SIZE].position;
  enterRealm({ x: pos.x - Math.sign(pos.x) * 2.7, z: pos.z + 1 });
}
function interactRealm() {
  if (state !== 'realm') return;
  const nearby = nearestRealmInteraction(world, save.champions, hallPage); if (!nearby) return;
  rememberRealm();
  if (nearby.kind === 'armory') showArmory();
  else if (nearby.kind === 'practice') showOpponents();
  else if (nearby.kind === 'expedition') void beginExpedition();
  else if (nearby.kind === 'archive') showArchive();
  else { const c = save.champions.find(c => c.id === nearby.id); if (c) inspectChampion(c); }
}
function updateRealmHUD() {
  if (state !== 'realm') return;
  const nearby = nearestRealmInteraction(world, save.champions, hallPage), gallery = realmPage(save.champions, hallPage);
  const inHall = world.actors[0].pos.z < -7;
  ui('realm-zone').textContent = inHall ? 'THE HALL OF CHAMPIONS' : 'THE CEREMONIAL COURT';
  ui('realm-count').textContent = save.champions.length + (save.champions.length === 1 ? ' VICTORY PRESERVED' : ' VICTORIES PRESERVED');
  ui('hall-pages').hidden = !inHall || gallery.pageCount < 2;
  (ui('hall-prev') as HTMLButtonElement).disabled = gallery.page === 0;
  (ui('hall-next') as HTMLButtonElement).disabled = gallery.page >= gallery.pageCount - 1;
  ui('hall-page-label').textContent = `GALLERY ${gallery.page + 1} / ${gallery.pageCount}`;
  ui('realm-guidance').textContent = nearby ? nearby.label : inHall ? (save.champions.length ? 'Approach a monument. Every preserved victory can fight again.' : 'The empty plinths await your first completed expedition.') : 'The Hall lies beyond the northern court. Armory east. Practice west.';
  ui('realm-interact').hidden = !nearby; ui('realm-interact').textContent = nearby ? key('interact') + ' · ' + nearby.label : '';
  input.setTouchContext([], !!nearby);
}
function startExhibition(c: Champion) {
  rememberRealm(); exhibitionChampion = c; campaign = null;
  const next = makeEncounterWorld({ ...structuredClone(build), upgrades: { power: 0, vitality: 0, haste: 0 } }, { kind: 'champion', id: c.id }, save.champions, c.seed);
  next.mode = 'exhibition'; startCombat(next, c.id); toast('Exhibition · the archive remains unchanged.');
}
function restartCurrentTrial() {
  if (world.mode === 'campaign') startCampaignBout();
  else if (world.mode === 'exhibition' && exhibitionChampion) startExhibition(exhibitionChampion);
  else startPractice();
}
function startConstruction(c: Champion, recall = false) {
  rememberRealm(); clearPresentation(); constructionChampion = c; constructionElapsed = 0; constructionRecall = recall;
  const ordered = [...save.champions].sort((a, b) => a.generation - b.generation);
  hallPage = Math.max(0, Math.floor(ordered.findIndex(item => item.id === c.id) / HALL_PAGE_SIZE));
  const gallery = realmPage(save.champions, hallPage), placement = gallery.placements.find(item => item.champion.id === c.id);
  const position = placement?.position ?? REALM_LAYOUT.pedestals[0].position;
  view.setArchive(save.champions, hallPage); world = makeRealm(build, { x: 0, z: position.z + 3 });
  const subject = makeActor(c.id, `Generation ${c.generation}`, 'enemy', c.build, position); subject.ai = null; subject.facing = position.x < 0 ? Math.PI / 2 : -Math.PI / 2;
  world.actors.push(subject); state = 'construction'; menu = 'construction'; hud.hidden = true; screen.hidden = false;
  input.reset(); input.setEnabled(false); document.body.classList.add('construction-view'); screen.classList.add('construction-screen');
  screen.innerHTML = `<div class="construction-caption"><p class="eyebrow">${recall ? 'THE HALL RECALLS' : 'THE ARCHIVE IS SAFE · THE HALL AWAKENS'}</p><h2>Generation ${String(c.generation).padStart(2, '0')}</h2><p id="construction-stage">The architecture answers.</p><div class="construction-meter"><i id="construction-progress"></i></div><p class="construction-loadout">${c.build.weapons.map(id => weaponById(id).name).join(' + ')}<br>${c.build.abilities.map(id => abilityById(id).name).join(' / ')}</p><button id="construction-skip" class="secondary">${recall ? 'RETURN TO INSPECTION' : 'SKIP CEREMONY'}</button></div>`;
  ui('construction-skip').onclick = finishConstruction; ui('construction-skip').focus();
}
function finishConstruction() {
  const c = constructionChampion; if (!c) return;
  clearPresentation();
  if (constructionRecall) inspectChampion(c); else showCompletion(c, true);
}
function title() {
  rememberRealm(); clearPresentation(); realmOrigin = false;
  document.body.classList.remove('inspection-view'); screen.classList.remove('preview-screen'); previewChampion = null;
  state = 'title'; menu = 'home'; hud.hidden = true; screen.hidden = false; input?.setEnabled(false);
  world = makeWorld('practice', build, opponent().build, opponent().name);
  screen.innerHTML = `
    <div class="title-copy"><p class="eyebrow"><span class="tiny-diamond">◆</span> A HISTORY WRITTEN IN COMBAT</p><h1>THE CHAMPION<br><em>YOU HAVE TO</em><br>DEFEAT</h1><p class="intro">Every victory leaves something behind.<br>Eventually, it learns to fight back.</p><div class="title-rule"></div><p class="micro-heading">${WEAPONS.length} WEAPONS · ${ABILITIES.length} ABILITIES · FOUR COMBAT STYLES</p>
    <div class="current-loadout"><strong>${weaponById(build.weapons[build.activeWeapon]).name}</strong><span>${build.armor} armor · ${build.abilities.map(id => abilityById(id).name).join(' / ')}</span></div>
    ${storageError ? `<p class="status-alert" role="alert">${escapeHTML(storageError)}</p><button id="retry-storage" class="text-button">RETRY STORAGE</button>` : ''}
    <button id="enter-realm" class="primary">ENTER THE REALM <span>↗</span></button>
    <button id="expedition" class="secondary expedition-entry" ${!storage || saveBusy ? 'disabled' : ''}>${!storage ? 'OPENING THE ARCHIVE…' : save.activeCampaign ? 'CONTINUE EXPEDITION' : 'BEGIN EXPEDITION'} <span>↗</span></button>
    <div class="title-actions"><button id="begin" class="secondary">PRACTICE</button><button id="armory" class="secondary">THE ARMORY</button><button id="opponents" class="secondary">OPPONENTS</button></div>
    <div class="title-actions archive-actions"><button id="realm-hall" class="text-button">ENTER THE HALL</button><button id="lineage" class="text-button" ${!storage ? 'disabled' : ''}>LINEAGE RECORDS · ${save.champions.length}</button>${save.activeCampaign ? '<button id="abandon" class="text-button">ABANDON EXPEDITION</button>' : ''}</div>
    <p class="entry-note">Four encounters. Three choices. One future adversary.<br>Practice never changes the lineage. Expedition upgrades reset on a new run.</p></div>
    <div class="title-side"><span>VICTORY HAS CONSEQUENCES</span><i></i><p>Learning to survive<br>is only the beginning.</p></div>
    <div class="title-bottom"><span>STINKY WEASEL PRODUCTIONS</span><button id="how" class="text-button">HOW TO FIGHT &nbsp; +</button><button id="settings" class="text-button">SETTINGS</button>${lastReplay ? '<button id="last-replay" class="text-button">LAST COMBAT REPLAY</button>' : ''}<label>DETAIL <select id="quality" aria-label="Graphics quality"><option value="low">Low</option><option value="medium">Medium</option><option value="high">High</option></select></label></div>`;
  ui('begin').onclick = startPractice; ui('expedition').onclick = () => void beginExpedition();
  ui('enter-realm').onclick = () => enterRealm(); ui('realm-hall').onclick = () => enterRealm({ x: 0, z: -10 });
  ui('how').onclick = showHelp; ui('armory').onclick = showArmory; ui('opponents').onclick = showOpponents; ui('lineage').onclick = showArchive;
  if (save.activeCampaign) ui('abandon').onclick = confirmAbandon;
  if (storageError) ui('retry-storage').onclick = () => void loadStorage();
  ui('settings').onclick = showSettings; if (lastReplay) ui('last-replay').onclick = () => showReplay(title);
  const q = ui('quality') as HTMLSelectElement; q.value = quality; q.onchange = () => { preferences.quality = q.value as typeof quality; applyPreferences(true); };
}
function showArmory() {
  prepareMenu('armory'); const close = () => { returnToHub(); document.getElementById('armory')?.focus(); };
  openArmory(screen, build, b => { build = b; close(); }, close, b => { world = makeWorld('practice', b, opponent().build, opponent().name); });
}
function showOpponents() {
  prepareMenu('opponents');
  screen.innerHTML = `<div class="panel practice-panel"><p class="eyebrow">UNRESTRICTED PRACTICE</p><h2>Four ways<br>to be defeated.</h2><p>Choose a sparring partner. They obey the same costs, cooldowns and recovery rules that you do.</p><div class="opponent-grid">${BASELINES.map(b => `<button data-opponent="${b.id}" class="gear-card ${selectedOpponent === b.id ? 'selected' : ''}"><strong>${b.name}</strong><span>${b.description}</span><small>${b.build.weapons.map(id => weaponById(id).name).join(' / ')}</small></button>`).join('')}</div><button id="practice-start" class="primary">ENTER PRACTICE <span>↗</span></button><button id="practice-back" class="text-button">RETURN</button></div>`;
  screen.querySelectorAll<HTMLButtonElement>('[data-opponent]').forEach(b => b.onclick = () => { selectedOpponent = b.dataset.opponent!; showOpponents(); });
  ui('practice-start').onclick = startPractice; ui('practice-back').onclick = () => { returnToHub(); document.getElementById('opponents')?.focus(); };
  screen.querySelector<HTMLButtonElement>(`[data-opponent="${selectedOpponent}"]`)?.focus();
}
function showHelp() {
  prepareMenu('help');
  screen.innerHTML = `<div class="panel help"><p class="eyebrow">THE FIRST LESSON</p><h2>Read the opening.</h2><p>An opponent's gold sector is a committed attack. Step outside it, guard from the front, or evade through the strike. Attack while they recover.</p><dl class="controls"><dt>W A S D</dt><dd>Move relative to the camera</dd><dt>Space / left click</dt><dd>Attack with the equipped weapon</dd><dt>R / right click</dt><dd>Hold guard. Front attacks consume resolve.</dd><dt>Shift</dt><dd>Evade in your movement direction</dd><dt>1 · 2 · 3 · 4</dt><dd>Your equipped abilities</dd><dt>Q / Tab</dt><dd>Switch weapon / toggle target lock</dd><dt>Middle drag / J L I K</dt><dd>Orbit the camera</dd><dt>Escape</dt><dd>Pause</dd></dl><p>Touch controls appear on touch devices. Standard gamepads use left stick to move, right stick to look, RT to attack, LT to guard and A to evade.</p><p>Expeditions save between encounters. Reloading restarts an unfinished encounter. Claim one upgrade after each of the first three victories, and optionally acquire one offered item. The fourth victory preserves your final build as a champion.</p><button id="back" class="primary">RETURN <span>↗</span></button></div>`;
  ui('back').onclick = () => { title(); ui('how').focus(); }; ui('back').focus();
  const helpKeys = [['forward','backward','left','right'],['attack'],['block'],['dodge'],['skill1','skill2','skill3','skill4'],['swap','lock'],['lookLeft','lookRight','lookUp','lookDown'],['pause']];
  screen.querySelectorAll('dt').forEach((element, i) => { element.textContent = helpKeys[i].map(key).join(' / ') + (i === 1 ? ' / left click' : i === 2 ? ' / right click' : i === 6 ? ' / middle drag' : ''); });
  ui('back').insertAdjacentHTML('beforebegin', `<p>In the realm, walk to the armory, practice court, expedition gate or a champion monument and press ${key('interact')}. Tab moves from the realm canvas into its navigation. Settings adjusts keys, camera sensitivity, graphics, audio and motion. Combat telegraphs also name the action and recovery window in text.</p>`);
}
function startCombat(next: World, opponentId: string) {
  rememberRealm(); clearPresentation(); menu = 'combat';
  world = next; combatOpponentId = opponentId; state = 'combat'; resultHandled = false;
  recorder.reset(); recorder.capture(world);
  screen.replaceChildren(); screen.hidden = true; hud.hidden = false; input.reset(); pending = { ...IDLE }; input.setEnabled(true);
  canvas.focus({ preventScroll: true }); clock.reset(); lockOn = true; renderAbilities();
}
function startPractice() {
  campaign = null; startCombat(makeWorld('practice', build, opponent().build, opponent().name), opponent().id);
  toast('Read the telegraph. Strike in the recovery.');
}
function startCampaignBout() {
  campaign = save.activeCampaign;
  if (!campaign || campaign.status !== 'ready') return;
  const encounter = campaign.encounters[campaign.bout];
  try {
    const details = encounterDetails(encounter, save.champions);
    const next = makeEncounterWorld(campaign.build, encounter, save.champions, (campaign.seed ^ campaign.bout) >>> 0);
    startCombat(next, encounter.id); toast(`Encounter ${campaign.bout + 1} of 4 · ${details.label}`);
  } catch (error) { storageError = String(error); title(); }
}
async function loadStorage() {
  if (storageLoading) return;
  storageLoading = true; storage?.close(); storage = null; let opening: SaveStore | null = null;
  try { opening = await openSaveStore(); const restored = await opening.read(); storage = opening; save = restored; storageError = ''; }
  catch (error) { opening?.close(); storageError = 'The archive could not be opened: ' + String(error); }
  finally { storageLoading = false; }
  if (state === 'title' && menu === 'home') title();
  else if (state === 'title' && menu === 'archive') showArchive();
  else if (state === 'realm') { view.setArchive(save.champions, hallPage); updateRealmHUD(); }
}
async function beginExpedition() {
  if (!storage) { toast(storageError || 'The archive is still opening. Practice is available.'); return; }
  if (saveBusy) return;
  if (save.activeCampaign?.status === 'reward') { showReward(); return; }
  if (save.activeCampaign?.status === 'ready') { startCampaignBout(); return; }
  if (save.activeCampaign?.status === 'complete') { await persistAndAdvance(save.activeCampaign); return; }
  const seed = crypto.getRandomValues(new Uint32Array(1))[0];
  await persistAndAdvance(createCampaign(build, { seed, encounters: planExpedition(save.champions, seed) }));
}
function savingScreen() {
  rememberRealm(); clearPresentation();
  state = 'saving'; input.setEnabled(false); hud.hidden = true; screen.hidden = false;
  screen.innerHTML = '<div class="panel compact" role="status"><p class="eyebrow">PRESERVING THE RECORD</p><h2>History takes<br>a moment.</h2><p>Waiting for the complete archive transaction.</p></div>';
}
function saveFailure(error: unknown, retry: () => void) {
  state = 'saving'; screen.hidden = false; input.setEnabled(false);
  screen.innerHTML = `<div class="panel"><p class="eyebrow">THE RECORD IS NOT YET SAFE</p><h2>Keep this<br>threshold open.</h2><p role="alert">${escapeHTML(String(error))}</p><p>The game has not claimed that this operation was saved. Retry, or export a recovery file before closing the tab.</p><button id="retry-save" class="primary">RETRY SAVE</button><button id="recovery-export" class="secondary">EXPORT RECOVERY</button></div>`;
  ui('retry-save').onclick = retry;
  ui('recovery-export').onclick = () => downloadJSON(JSON.stringify({ ...save, activeCampaign: pendingCampaign ?? save.activeCampaign }, null, 2), 'champion-recovery.json');
  ui('retry-save').focus();
}
async function persistAndAdvance(next: Campaign) {
  if (!storage || saveBusy) return; saveBusy = true; pendingCampaign = next; savingScreen();
  try {
    if (next.status === 'complete') {
      const completion = await storage.completeCampaign(next); save = completion.save; pendingCampaign = null; campaign = null;
      build = { ...structuredClone(completion.champion.build), upgrades: { power: 0, vitality: 0, haste: 0 } };
      if (completion.created) startConstruction(completion.champion); else showCompletion(completion.champion, false);
    } else { save = await storage.setCampaign(next); campaign = save.activeCampaign; pendingCampaign = null; if (next.status === 'reward') showReward(); else startCampaignBout(); }
  } catch (error) { saveFailure(error, () => void persistAndAdvance(next)); }
  finally { saveBusy = false; }
}
function confirmAbandon() {
  menu = 'abandon'; screen.innerHTML = '<div class="panel compact"><p class="eyebrow">LEAVE THIS ATTEMPT</p><h2>Close the<br>expedition?</h2><p>This abandons the current four-encounter run. Existing champions remain in the archive.</p><button id="abandon-confirm" class="primary">ABANDON THIS RUN</button><button id="abandon-cancel" class="secondary">KEEP THE EXPEDITION</button></div>';
  ui('abandon-cancel').onclick = title; ui('abandon-confirm').onclick = () => void clearCampaign(); ui('abandon-cancel').focus();
}
async function clearCampaign(after: () => void = title) {
  if (!storage || saveBusy) return; saveBusy = true; savingScreen();
  try { save = await storage.setCampaign(null); campaign = null; pendingCampaign = null; saveBusy = false; after(); }
  catch (error) { saveFailure(error, () => void clearCampaign(after)); }
  finally { saveBusy = false; }
}
function showReward() {
  campaign = save.activeCampaign; if (!campaign || campaign.status !== 'reward') return;
  rememberRealm(); clearPresentation();
  state = 'reward'; input.setEnabled(false); hud.hidden = true; screen.hidden = false;
  const offers = rewardOffers(campaign); let chosen = -1;
  screen.innerHTML = `<div class="panel reward-panel"><p class="eyebrow">ENCOUNTER ${campaign.bout} COMPLETE · CHECKPOINT SAVED</p><h2>Change what<br>comes after you.</h2><p>Choose an upgrade. Take one offered item, or keep your equipment. Your final configuration will be inherited.</p><label class="field-label">EXPEDITION UPGRADE<select id="reward-upgrade"><option value="power">Power · +6% damage</option><option value="vitality">Vitality · +12 maximum health</option><option value="haste">Haste · ability cooldowns 4% shorter</option></select></label><div class="reward-grid"><button data-reward="-1" class="gear-card selected" aria-pressed="true"><strong>Keep the familiar</strong><span>Retain your current weapons, abilities and equipment.</span></button>${offers.map((o, i) => `<button data-reward="${i}" class="gear-card" aria-pressed="false"><span class="card-family">${o.kind}</span><strong>${o.name}</strong><span>${o.description}</span></button>`).join('')}</div><label id="reward-slot-label" class="field-label" hidden>REPLACE SLOT<select id="reward-slot"></select></label><p class="entry-note">Vitality and resolve recover before the next encounter. Three total upgrade points per expedition; champions inherit the same budget.</p><button id="reward-next" class="primary">SAVE CHOICE & ENTER ENCOUNTER ${campaign.bout + 1} <span>↗</span></button><button id="reward-leave" class="text-button">RETURN · CHOICE REMAINS UNCLAIMED</button></div>`;
  screen.querySelectorAll<HTMLButtonElement>('[data-reward]').forEach(button => button.onclick = () => {
    chosen = Number(button.dataset.reward); screen.querySelectorAll<HTMLButtonElement>('[data-reward]').forEach(b => { const selected = Number(b.dataset.reward) === chosen; b.classList.toggle('selected', selected); b.setAttribute('aria-pressed', String(selected)); });
    const offer = offers[chosen], select = ui('reward-slot') as HTMLSelectElement;
    ui('reward-slot-label').hidden = !offer || (offer.kind !== 'weapon' && offer.kind !== 'ability');
    if (offer?.kind === 'weapon') select.innerHTML = campaign!.build.weapons.map((id, i) => `<option value="${i}">${i + 1} · ${weaponById(id).name}</option>`).join('');
    if (offer?.kind === 'ability') select.innerHTML = Array.from({ length: Math.min(4, campaign!.build.abilities.length + 1) }, (_, i) => `<option value="${i}">${i + 1} · ${campaign!.build.abilities[i] ? abilityById(campaign!.build.abilities[i]).name : 'Empty slot'}</option>`).join('');
  });
  ui('reward-next').onclick = () => { if (!campaign || saveBusy) return; try { void persistAndAdvance(takeReward(campaign, (ui('reward-upgrade') as HTMLSelectElement).value as Upgrade, offers[chosen] ?? null, Number((ui('reward-slot') as HTMLSelectElement).value || 0))); } catch (error) { toast(String(error)); } };
  ui('reward-leave').onclick = returnToHub; ui('reward-upgrade').focus();
}
function showCompletion(champion: Champion, created: boolean) {
  clearPresentation(); menu = 'completion';
  state = 'result'; resultHandled = true; hud.hidden = true; screen.hidden = false; input.setEnabled(false);
  world = makeWorld('practice', build, champion.build, `Generation ${champion.generation}`);
  screen.innerHTML = `<div class="panel completion-panel"><p class="eyebrow">${created ? 'A VICTORY HAS BECOME HISTORY' : 'THE EXISTING RECORD IS RESTORED'}</p><h2>You made<br>an adversary.</h2><p>Generation ${champion.generation} preserves the build that completed this expedition. Its equipment, abilities and upgrade budget are committed to the archive.</p><div class="result-stats"><div><strong>${String(champion.generation).padStart(2, '0')}</strong><small>GENERATION</small></div><div><strong>${STYLES[champion.style].name}</strong><small>DOMINANT STYLE</small></div><div><strong>${champion.victories}</strong><small>ENCOUNTERS WON</small></div></div><p>${champion.build.weapons.map(id => weaponById(id).name).join(' + ')}<br>${champion.build.abilities.map(id => abilityById(id).name).join(' / ')}</p><button id="inspect-new" class="primary">INSPECT THE INHERITANCE <span>↗</span></button><button id="leave" class="text-button">RETURN TO THE THRESHOLD</button></div>`;
  ui('inspect-new').onclick = () => inspectChampion(champion); ui('leave').textContent = 'ENTER THE HALL'; ui('leave').onclick = () => enterChampionHall(champion); ui('inspect-new').focus();
}
function showArchive() {
  prepareMenu('archive');
  document.body.classList.remove('inspection-view'); screen.classList.remove('preview-screen');
  state = 'title'; menu = 'archive'; input.setEnabled(false); hud.hidden = true; screen.hidden = false;
  screen.innerHTML = `<div class="panel archive-panel"><p class="eyebrow">THE LINEAGE · ${save.champions.length} PRESERVED</p><h2>Victory has<br>a memory.</h2><p>${save.champions.length ? 'Every record is an immutable snapshot of a completed expedition.' : 'No champions yet. Complete all four encounters to create the first.'}</p><div class="archive-grid">${[...save.champions].reverse().map(c => `<button class="gear-card" data-champion="${c.id}"><span class="card-family">GENERATION ${String(c.generation).padStart(2, '0')} · ${STYLES[c.style].name}</span><strong>${c.build.weapons.map(id => weaponById(id).name).join(' + ')}</strong><span>${c.build.armor} armor · ${c.build.abilities.map(id => abilityById(id).name).join(' / ')}</span><small>${escapeHTML(c.fingerprint)}</small></button>`).join('')}</div><div class="save-actions"><button id="export-save" class="secondary">EXPORT ARCHIVE</button><label class="secondary import-label">IMPORT & MERGE<input id="import-save" type="file" accept="application/json,.json"></label></div><p class="entry-note">Imports merge valid history. Conflicting records or different active expeditions are rejected. Export a backup before changing browsers.</p><p id="import-status" role="status"></p><button id="archive-back" class="text-button">RETURN</button></div>`;
  screen.querySelectorAll<HTMLButtonElement>('[data-champion]').forEach(b => b.onclick = () => { const c = save.champions.find(c => c.id === b.dataset.champion); if (c) inspectChampion(c); });
  if (!storage) {
    (ui('export-save') as HTMLButtonElement).disabled = true; (ui('import-save') as HTMLInputElement).disabled = true;
    ui('import-status').setAttribute('role', 'alert'); ui('import-status').textContent = storageError || 'The archive is still opening.';
    ui('import-status').insertAdjacentHTML('afterend', '<button id="archive-retry" class="secondary">RETRY STORAGE</button>');
    (ui('archive-retry') as HTMLButtonElement).disabled = storageLoading;
    ui('archive-retry').onclick = () => { void loadStorage().then(showArchive); };
  }
  ui('archive-back').onclick = () => { returnToHub(); document.getElementById('lineage')?.focus(); };
  ui('export-save').onclick = async () => { try { if (storage) downloadJSON(await storage.exportJSON(), 'champion-lineage.json'); } catch (error) { ui('import-status').textContent = String(error); } };
  (ui('import-save') as HTMLInputElement).onchange = async event => {
    const file = (event.target as HTMLInputElement).files?.[0]; if (!file || !storage || saveBusy) return;
    saveBusy = true; screen.querySelectorAll<HTMLButtonElement | HTMLInputElement>('button,input').forEach(el => el.disabled = true); try { if (file.size > 5 * 1024 * 1024) throw new Error('Archive exceeds the 5 MiB import limit.'); save = await storage.importJSON(await file.text()); showArchive(); ui('import-status').textContent = 'Validated archive merged. Existing records preserved.'; }
    catch (error) { const status = document.getElementById('import-status'); if (status) status.textContent = String(error); } finally { saveBusy = false; screen.querySelectorAll<HTMLButtonElement | HTMLInputElement>('button,input').forEach(el => el.disabled = false); }
  };
  ui('archive-back').focus();
}
function historyOpponentLabel(id: string): string {
  const prior = save.champions.find(c => c.id === id);
  return prior ? `Generation ${String(prior.generation).padStart(2, '0')} · ${STYLES[prior.style].name}` : BASELINES.find(b => b.id === id)?.name ?? 'Archived opponent';
}
function inspectChampion(c: Champion) {
  prepareMenu('inspect');
  document.body.classList.remove('inspection-view'); screen.classList.remove('preview-screen'); previewChampion = c;
  state = 'title'; menu = 'inspect'; input.setEnabled(false); hud.hidden = true; screen.hidden = false;
  world = makeWorld('practice', build, c.build, `Generation ${c.generation}`);
  screen.innerHTML = `<div class="panel inspection-panel"><p class="eyebrow">GENERATION ${String(c.generation).padStart(2, '0')} · ${STYLES[c.style].name}</p><h2>A strategy,<br>preserved.</h2><dl class="inspection-data"><dt>Weapons</dt><dd>${c.build.weapons.map(id => weaponById(id).name).join(' / ')}</dd><dt>Armor / talisman</dt><dd>${c.build.armor} / ${c.build.charm}</dd><dt>Upgrades</dt><dd>Power ${c.build.upgrades.power} · Vitality ${c.build.upgrades.vitality} · Haste ${c.build.upgrades.haste}</dd><dt>Abilities</dt><dd>${c.build.abilities.map(id => abilityById(id).name).join(' / ')}</dd><dt>Expedition began</dt><dd>${new Date(c.createdAt).toLocaleString()}</dd><dt>Campaign</dt><dd>${escapeHTML(c.campaignId)}</dd><dt>Build fingerprint</dt><dd>${escapeHTML(c.fingerprint)}</dd></dl><div class="inspection-columns"><section><h3>Strengths</h3><ul>${c.strengths.map(s => `<li>${escapeHTML(s)}</li>`).join('')}</ul></section><section><h3>Openings</h3><ul>${c.weaknesses.map(s => `<li>${escapeHTML(s)}</li>`).join('')}</ul></section></div><h3>Supported combinations</h3><ul>${c.synergies.map(s => `<li>${escapeHTML(s)}</li>`).join('')}</ul><p class="entry-note">${c.parentIds.length ? 'Historical opposition: ' + c.parentIds.map(escapeHTML).join(', ') : 'Foundational expedition · no historical parent.'}</p><button id="preview-champion" class="primary">VIEW THE CHAMPION MODEL</button><button id="inspect-back" class="secondary">BACK TO THE RECORDS</button></div>`;
  ui('inspect-back').insertAdjacentHTML('beforebegin', '<div class="inspection-actions"><button id="exhibition" class="secondary">FIGHT AN EXHIBITION</button><button id="construction-recall" class="secondary">RECALL THE CONSTRUCTION</button><button id="inspect-hall" class="secondary">STAND BEFORE THE MONUMENT</button></div>');
  screen.querySelector<HTMLElement>('.inspection-panel > .entry-note')!.textContent = c.parentIds.length ? 'Historical opposition · the earlier victories this build overcame.' : 'Foundational expedition · four baseline opponents, no historical parent.';
  const totals = c.sourceVictories.reduce((sum, v) => ({ duration: sum.duration + v.duration, dealt: sum.dealt + v.damageDealt, taken: sum.taken + v.damageTaken }), { duration: 0, dealt: 0, taken: 0 });
  ui('preview-champion').insertAdjacentHTML('beforebegin', `${c.parentIds.length ? `<div class="lineage-links">${c.parentIds.map(id => `<button class="secondary" data-parent="${escapeHTML(id)}">${escapeHTML(historyOpponentLabel(id))}</button>`).join('')}</div>` : ''}<details id="source-history" class="source-history"><summary>THE FOUR ENCOUNTERS</summary><div class="history-table-wrap"><table id="source-bout-table"><thead><tr><th>Opponent</th><th>Duration</th><th>Damage dealt</th><th>Damage taken</th></tr></thead><tbody>${c.sourceVictories.map(v => `<tr><td>${escapeHTML(historyOpponentLabel(v.opponentId))}</td><td>${v.duration.toFixed(1)} s</td><td>${v.damageDealt.toFixed(1)}</td><td>${v.damageTaken.toFixed(1)}</td></tr>`).join('')}</tbody><tfoot><tr><th>Expedition total</th><td>${totals.duration.toFixed(1)} s</td><td>${totals.dealt.toFixed(1)}</td><td>${totals.taken.toFixed(1)}</td></tr></tfoot></table></div></details>`);
  screen.querySelectorAll<HTMLButtonElement>('[data-parent]').forEach(button => button.onclick = () => { const parent = save.champions.find(record => record.id === button.dataset.parent); if (parent) inspectChampion(parent); });
  ui('exhibition').onclick = () => startExhibition(c); ui('construction-recall').onclick = () => startConstruction(c, true); ui('inspect-hall').onclick = () => enterChampionHall(c);
  ui('inspect-back').onclick = showArchive; ui('preview-champion').onclick = () => showChampionModel(c); ui('preview-champion').focus();
}
function showChampionModel(c: Champion) {
  prepareMenu('preview');
  previewChampion = c; state = 'title'; menu = 'preview'; hud.hidden = true; screen.hidden = false;
  world = makeWorld('practice', build, c.build, `Generation ${c.generation}`);
  screen.classList.add('preview-screen'); document.body.classList.add('inspection-view');
  input.reset(); input.setTouchContext([], false); input.setEnabled(true); input.yaw = .45; input.pitch = .32;
  screen.innerHTML = `<div class="preview-caption"><p class="eyebrow">GENERATION ${String(c.generation).padStart(2, '0')} · ${STYLES[c.style].name}</p><h2>${c.build.weapons.map(id => weaponById(id).name).join(' + ')}</h2><p>${c.build.armor} armor · ${c.build.abilities.map(id => abilityById(id).name).join(' / ')}</p><div class="preview-buttons"><button id="preview-left" class="secondary" aria-label="Rotate champion view left">ROTATE LEFT</button><button id="preview-right" class="secondary" aria-label="Rotate champion view right">ROTATE RIGHT</button><button id="preview-back" class="secondary">BACK TO INSPECTION</button></div><p class="entry-note">Middle drag or ${['lookLeft','lookRight','lookUp','lookDown'].map(key).join(' ')} to orbit · Drag on the right with touch · ${key('pause')} to return</p></div>`;
  ui('preview-left').onclick = () => { input.yaw -= .5; }; ui('preview-right').onclick = () => { input.yaw += .5; }; ui('preview-back').onclick = () => inspectChampion(c);
  canvas.focus({ preventScroll: true });
}
function downloadJSON(text: string, name: string) {
  const url = URL.createObjectURL(new Blob([text], { type: 'application/json' })); const anchor = document.createElement('a'); anchor.href = url; anchor.download = name; anchor.click(); setTimeout(() => URL.revokeObjectURL(url), 1000);
}
function applyPreferences(persist = false) {
  if (quality !== preferences.quality) { quality = preferences.quality; view.setQuality(quality); }
  input.sensitivity = preferences.sensitivity; input.bindings = { ...preferences.bindings }; input.reset();
  audio.setPreferences(preferences); document.body.classList.toggle('reduced-motion', reduced());
  const strip = document.querySelector<HTMLElement>('.control-strip');
  if (strip) strip.textContent = `${['forward','left','backward','right'].map(key).join(' ')} · MOVE   ${key('attack')} / CLICK · ATTACK   ${key('block')} · GUARD   ${key('dodge')} · EVADE   ${key('lock')} · LOCK`;
  document.querySelector<HTMLElement>('.weapon-status small')!.textContent = key('swap') + ' · SWITCH WEAPON';
  document.querySelectorAll<HTMLElement>('.skill .key').forEach((element, i) => { element.textContent = key('skill' + (i + 1)); });
  document.querySelector<HTMLElement>('.realm-prompt small')!.textContent = `${['forward','left','backward','right'].map(key).join(' ')} · WALK   MIDDLE DRAG / ${['lookLeft','lookRight','lookUp','lookDown'].map(key).join(' ')} · LOOK   ${key('interact')} · INTERACT`;
  if (persist) { let saved = false; try { saved = writePreferences(localStorage, preferences); } catch { /* Session preferences still apply. */ }
    const status = document.getElementById('settings-status'); if (status) status.textContent = saved ? 'Settings saved on this browser.' : 'Settings applied for this visit. Browser storage is unavailable.';
  }
}
const actionNames: Record<string, string> = { forward:'Move forward', backward:'Move backward', left:'Move left', right:'Move right', attack:'Attack', block:'Guard', dodge:'Evade', skill1:'Ability 1', skill2:'Ability 2', skill3:'Ability 3', skill4:'Ability 4', swap:'Switch weapon', lock:'Target lock', pause:'Pause', interact:'Interact', lookLeft:'Look left', lookRight:'Look right', lookUp:'Look up', lookDown:'Look down' };
function showSettings() {
  const fromPause = state === 'pause';
  settingsReturn = fromPause ? () => { state = pausedFrom; pause(); } : () => { title(); ui('settings').focus(); };
  prepareMenu('settings'); bindingCapture = null;
  screen.innerHTML = `<div class="panel settings-panel"><p class="eyebrow">MAKE THE REALM YOURS</p><h2>Settings</h2><div class="settings-grid"><label class="field-label">GRAPHICS<select id="settings-quality"><option value="low">Low · lighter shadows and effects</option><option value="medium">Medium · balanced detail</option><option value="high">High · richer shadows and effects</option></select></label><label class="field-label">CINEMATIC MOTION<select id="settings-motion"><option value="system">Follow device preference</option><option value="on">Reduced motion</option><option value="off">Full motion</option></select></label><label class="field-label">CAMERA SENSITIVITY <output id="sensitivity-value"></output><input id="settings-sensitivity" type="range" min="0.2" max="3" step="0.1"></label><label class="field-label">SOUND VOLUME <output id="volume-value"></output><input id="settings-volume" type="range" min="0" max="1" step="0.05"></label></div><label class="mute-label"><input id="settings-muted" type="checkbox"> Mute all sound</label><p>Reduced motion removes cinematic camera orbits and ambient movement, and shortens champion construction. Combat windups remain visible.</p><h3>Keyboard controls</h3><p>Choose an action, then press a key. Escape cancels capture. Each key has one action. Tab is reserved for target lock and menu navigation. Mouse, touch and standard gamepad controls remain available.</p><div class="bindings-grid">${Object.keys(DEFAULT_BINDINGS).map(action => `<button type="button" class="binding-button" data-binding="${action}"><span>${actionNames[action]}</span><kbd>${key(action)}</kbd></button>`).join('')}</div><p id="settings-status" role="status">Changes apply immediately and stay on this browser.</p><div class="settings-actions"><button id="reset-controls" class="secondary">RESET KEYBOARD</button><button id="settings-back" class="primary">RETURN</button></div></div>`;
  const qualitySelect = ui('settings-quality') as HTMLSelectElement, motionSelect = ui('settings-motion') as HTMLSelectElement;
  const sensitivity = ui('settings-sensitivity') as HTMLInputElement, volume = ui('settings-volume') as HTMLInputElement, mute = ui('settings-muted') as HTMLInputElement;
  qualitySelect.value = preferences.quality; motionSelect.value = preferences.reducedMotion; sensitivity.value = String(preferences.sensitivity); volume.value = String(preferences.volume); mute.checked = preferences.muted;
  const labels = () => { ui('sensitivity-value').textContent = preferences.sensitivity.toFixed(1) + '×'; ui('volume-value').textContent = Math.round(preferences.volume * 100) + '%'; }; labels();
  qualitySelect.onchange = () => { preferences.quality = qualitySelect.value as Preferences['quality']; applyPreferences(true); };
  motionSelect.onchange = () => { preferences.reducedMotion = motionSelect.value as Preferences['reducedMotion']; applyPreferences(true); };
  sensitivity.oninput = () => { preferences.sensitivity = Number(sensitivity.value); applyPreferences(true); labels(); };
  volume.oninput = () => { preferences.volume = Number(volume.value); applyPreferences(true); labels(); };
  mute.onchange = () => { preferences.muted = mute.checked; applyPreferences(true); };
  screen.querySelectorAll<HTMLButtonElement>('[data-binding]').forEach(button => button.onclick = () => { bindingCapture = button.dataset.binding!; ui('settings-status').textContent = `Press a key for ${actionNames[bindingCapture]}. Escape cancels.`; });
  ui('reset-controls').onclick = () => { bindingCapture = null; preferences.bindings = { ...DEFAULT_BINDINGS }; applyPreferences(true); refreshBindingLabels(); };
  ui('settings-back').onclick = closeSettings; ui('settings-back').focus();
}
function refreshBindingLabels() { screen.querySelectorAll<HTMLButtonElement>('[data-binding]').forEach(button => { button.querySelector('kbd')!.textContent = key(button.dataset.binding!); }); }
function closeSettings() { bindingCapture = null; input.reset(); const back = settingsReturn; settingsReturn = null; back?.(); }
function showReplay(back: () => void) {
  if (!lastReplay) return;
  clearPresentation(); replayReturn = back; replayTime = 0; replaySpeed = 1; replayPlaying = true;
  replayWorld = sampleReplay(lastReplay, 0); state = 'replay'; menu = 'replay'; hud.hidden = true; input.reset(); input.setEnabled(false);
  screen.hidden = false; screen.classList.add('replay-screen'); document.body.classList.add('replay-view');
  screen.innerHTML = `<div class="replay-caption"><p class="eyebrow">COMBAT REPLAY · LAST ${lastReplay.duration.toFixed(1)} SECONDS</p><h2>${escapeHTML(lastBattle?.mode === 'exhibition' ? 'A history challenged.' : 'The moment, revisited.')}</h2><label class="replay-timeline">REPLAY POSITION <output id="replay-clock"></output><input id="replay-scrub" type="range" min="0" max="${lastReplay.duration}" step="0.01" value="0"></label><div class="replay-controls"><button id="replay-toggle" class="secondary">PAUSE</button><button id="replay-restart" class="secondary">RESTART</button><label>SPEED <select id="replay-speed" aria-label="Replay speed"><option value="0.25">¼×</option><option value="0.5">½×</option><option value="1" selected>1×</option><option value="2">2×</option></select></label><button id="replay-exit" class="secondary">RETURN</button></div><p class="entry-note">${key('pause')} to return · Replay leaves the encounter and archive unchanged.</p></div>`;
  ui('replay-toggle').onclick = () => { replayPlaying = !replayPlaying; if (replayTime >= lastReplay!.duration) replayTime = 0; updateReplayUI(); };
  ui('replay-restart').onclick = () => { replayTime = 0; replayPlaying = true; updateReplayUI(); };
  (ui('replay-scrub') as HTMLInputElement).oninput = event => { replayTime = Number((event.target as HTMLInputElement).value); replayPlaying = false; updateReplayUI(); };
  (ui('replay-speed') as HTMLSelectElement).onchange = event => { replaySpeed = Number((event.target as HTMLSelectElement).value); };
  ui('replay-exit').onclick = exitReplay; updateReplayUI(); ui('replay-toggle').focus();
}
function updateReplayUI() {
  if (state !== 'replay' || !lastReplay) return;
  ui('replay-toggle').textContent = replayPlaying ? 'PAUSE' : 'PLAY';
  (ui('replay-scrub') as HTMLInputElement).value = String(replayTime);
  ui('replay-clock').textContent = replayTime.toFixed(1) + ' / ' + lastReplay.duration.toFixed(1) + ' s';
}
function exitReplay() { replayPlaying = false; replayWorld = null; clearPresentation(); input.reset(); const back = replayReturn; replayReturn = null; back?.(); }
function renderAbilities() {
  input.setTouchContext(world.actors[0].build.abilities.map(id => abilityById(id).name), false);
  ui('abilities').innerHTML = world.actors[0].build.abilities.map((id, i) => { const a = abilityById(id); return `<div class="skill" title="${a.description}"><span class="key">${key('skill' + (i + 1))}</span><span class="skill-icon">${a.icon}</span><strong>${a.name}</strong><span id="cd-${i}" class="cooldown"></span></div>`; }).join('');
}
function pause() {
  if (state === 'combat' || state === 'realm') {
    pausedFrom = state; rememberRealm();
    if (pausedFrom === 'realm') ui('realm-hud').hidden = true;
    state = 'pause'; menu = 'pause'; input.setEnabled(false); screen.hidden = false;
    screen.innerHTML = `<div class="panel compact"><p class="eyebrow">TIME HELD STILL</p><h2>Take a breath.</h2><button id="resume" class="primary">RESUME <span>↗</span></button><button id="restart" class="secondary">RESTART CURRENT TRIAL</button><button id="leave" class="text-button">RETURN TO THE THRESHOLD</button>${world.mode === 'campaign' ? '<p class="entry-note">Your between-encounter checkpoint is already saved.</p>' : ''}</div>`;
    ui('leave').insertAdjacentHTML('beforebegin', '<button id="pause-settings" class="secondary">SETTINGS</button>'); ui('pause-settings').onclick = showSettings;
    ui('resume').onclick = resume; ui('restart').onclick = restartCurrentTrial; ui('restart').hidden = pausedFrom === 'realm'; ui('leave').onclick = title; ui('resume').focus();
  } else if (state === 'pause') resume();
}
function resume() { clearPresentation(); state = pausedFrom; menu = state; screen.hidden = true; hud.hidden = state !== 'combat'; if (state === 'realm') { ui('realm-hud').hidden = false; document.body.classList.add('realm-view'); } input.reset(); pending = { ...IDLE }; input.setEnabled(true); canvas.focus({ preventScroll: true }); clock.reset(); }
function result() {
  resultHandled = true; input.setEnabled(false); const won = world.result === 'victory';
  recorder.capture(world); lastReplay = recorder.finish(); replayBytes = lastReplay ? new TextEncoder().encode(JSON.stringify(lastReplay)).byteLength : 0; recorder.reset();
  lastBattle = { campaignId: campaign?.id ?? null, bout: campaign?.bout ?? null, opponentId: combatOpponentId, mode: world.mode, summary: summarizeCombat(world), build: structuredClone(world.actors[0].build), enemyBuild: structuredClone(world.actors[1].build), events: world.events.slice(-240), abilityEvents: world.events.filter(e => e.type === 'ability-fired').slice(-64) };
  if (world.mode === 'campaign' && campaign) {
    if (won) { try { void persistAndAdvance(recordVictory(campaign, world, combatOpponentId)); } catch (error) { saveFailure(error, title); } }
    else void clearCampaign(() => showBattleResult(false, true));
  } else showBattleResult(won, false);
}
function showBattleResult(won: boolean, expedition: boolean) {
  state = 'result'; resultHandled = true; input.setEnabled(false); screen.hidden = false; const p = world.actors[0];
  screen.innerHTML = `<div class="panel result"><p class="eyebrow">${won ? 'TRIAL COMPLETE' : expedition ? 'THE EXPEDITION HAS ENDED' : 'THE REALM REMEMBERS THE ATTEMPT'}</p><h2>${won ? 'An opening.<br>A victory.' : 'Fall. Learn.<br>Return.'}</h2><p>${won ? 'Experiment with another weapon and make the next victory your own.' : 'Watch the windup, preserve resolve, and punish the recovery. Every attack has an answer.'}</p><div class="result-stats"><div><strong>${Math.round(world.time)}s</strong><small>ENCOUNTER</small></div><div><strong>${Math.round(p.metrics.damageDealt)}</strong><small>DAMAGE DEALT</small></div><div><strong>${p.metrics.blocks}</strong><small>GUARDED</small></div></div><button id="again" class="primary">${expedition ? 'NEW EXPEDITION' : 'FIGHT AGAIN'} <span>↗</span></button><button id="leave" class="text-button">CHANGE YOUR APPROACH</button></div>`;
  ui('again').onclick = expedition ? () => void beginExpedition() : restartCurrentTrial;
  ui('leave').onclick = world.mode === 'exhibition' ? () => enterRealm() : returnToHub;
  if (world.mode === 'exhibition') { screen.querySelector<HTMLElement>('.eyebrow')!.textContent = 'EXHIBITION · THE ARCHIVE IS UNCHANGED'; ui('leave').textContent = 'RETURN TO THE HALL'; }
  if (lastReplay) { ui('leave').insertAdjacentHTML('beforebegin', '<button id="watch-replay" class="secondary">WATCH COMBAT REPLAY</button>'); ui('watch-replay').onclick = () => showReplay(() => showBattleResult(won, expedition)); }
  ui('again').focus();
}
function updateHUD() {
  const p = world.actors[0], e = world.actors[1]; if (!p || !e) return;
  ui('hp-text').textContent = Math.ceil(p.hp) + ' / ' + p.maxHp; ui('stamina-text').textContent = String(Math.floor(p.stamina));
  ui('player-hp').style.width = p.hp / p.maxHp * 100 + '%'; ui('player-stamina').style.width = p.stamina + '%'; ui('enemy-hp').style.width = e.hp / e.maxHp * 100 + '%'; ui('enemy-name').textContent = e.label;
  ui('enemy-action').textContent = e.state === 'windup' ? 'PREPARING · ' + (e.action?.kind === 'weapon' ? weaponById(e.action.id).name : e.action ? abilityById(e.action.id).name : 'STRIKE') : e.state === 'recover' ? 'RECOVERING · AN OPENING' : e.guarding ? 'GUARD RAISED' : e.state === 'stagger' ? 'STAGGERED' : ' ';
  ui('bout-label').textContent = world.mode === 'campaign' && campaign ? `Expedition · encounter ${campaign.bout + 1} / 4` : (world.mode === 'exhibition' ? 'Exhibition · ' : 'Practice · ') + e.label;
  ui('weapon-name').textContent = weaponById(p.build.weapons[p.build.activeWeapon]).name;
  ui('stance').textContent = p.state === 'stagger' ? 'STAGGERED' : p.guarding ? 'GUARD RAISED' : p.stamina < 15 ? 'LOW RESOLVE' : 'READY'; ui('lock-status').textContent = lockOn ? 'TARGET LOCKED' : 'FREE AIM';
  p.build.abilities.forEach((id, i) => { const cd = ui('cd-' + i); if (cd) cd.textContent = p.cooldowns[id] > 0 ? Math.ceil(p.cooldowns[id]) + 's' : ''; });
}
try {
  view = new GameView(canvas); input = new GameInput(canvas); input.createTouchControls(document.body); ui('pause').onclick = pause;
  view.setQuality(quality); applyPreferences();
  ui('realm-menu').onclick = title; ui('realm-records').onclick = showArchive; ui('realm-interact').onclick = interactRealm;
  ui('hall-prev').onclick = () => changeHallPage(-1); ui('hall-next').onclick = () => changeHallPage(1); title(); void loadStorage();
  const debug = Object.freeze({ snapshot: () => ({ state, menu, world: structuredClone(world), summary: summarizeCombat(world), build: structuredClone(build), campaign: structuredClone(campaign), save: structuredClone(save), lastBattle: structuredClone(lastBattle), storageReady: !!storage, saveBusy, lockOn,
    realm: { page: hallPage, nearby: state === 'realm' ? nearestRealmInteraction(world, save.champions, hallPage) : null, gallery: realmPage(save.champions, hallPage).placements.map(p => ({ slot: p.slot, position: p.position, id: p.champion.id, generation: p.champion.generation })) },
    construction: { id: constructionChampion?.id ?? null, elapsed: constructionElapsed, recall: constructionRecall }, preferences: structuredClone(preferences),
    replay: { available: !!lastReplay, duration: lastReplay?.duration ?? 0, frameCount: lastReplay?.frameCount ?? 0, serializedBytes: replayBytes, position: replayTime, playing: replayPlaying, speed: replaySpeed, recorder: recorder.diagnostics(), sampledTime: replayWorld?.time ?? null }, audio: audio.stats() }),
    stats: () => view.stats(), archiveStats: () => view.archiveStats(), performance: () => ({ frame: timingStats(frameTimes), renderCPU: timingStats(renderTimes), environment: navigator.userAgent }) });
  Object.defineProperty(window, '__CHAMPION__', { value: debug, writable: false });
  view.renderer.setAnimationLoop(ms => {
    const now = ms / 1000, rawDelta = Math.max(0, now - previous), dt = Math.min(.1, rawDelta); previous = now;
    if (document.hidden) { audio.setPaused(true); return; }
    elapsed += dt; let alpha = 1;
    if (rawDelta > 0 && Number.isFinite(rawDelta)) { frameTimes.push(rawDelta * 1000); if (frameTimes.length > 300) frameTimes.shift(); }
    if (state === 'realm') {
      const peek = input.read();
      if (peek.pause) pause(); else if (peek.interact) interactRealm();
      if (state === 'realm') {
        let first = true;
        alpha = clock.advance(dt, step => {
          const sampled = first ? peek : input.read(); first = false;
          const cy = Math.cos(input.yaw), sy = Math.sin(input.yaw);
          stepRealm(world, { ...sampled, moveX: sampled.moveX * cy + sampled.moveZ * sy, moveZ: -sampled.moveX * sy + sampled.moveZ * cy }, step);
        });
      }
    } else if (state === 'construction') {
      const peek = input.read(); constructionElapsed += dt;
      const duration = reduced() ? 3 : 12, progress = Math.min(1, constructionElapsed / duration);
      ui('construction-progress').style.width = progress * 100 + '%';
      ui('construction-stage').textContent = progress < .2 ? 'The architecture answers.' : progress < .55 ? `${constructionChampion?.build.armor ?? ''} armor takes its place.` : progress < .75 ? 'The inherited weapons manifest.' : progress < .94 ? 'Your capabilities acquire a new owner.' : 'History has a new opponent.';
      if (peek.pause || progress >= 1) finishConstruction();
    } else if (state === 'combat' || state === 'pause') {
      const peek = input.read(); pending = { ...peek, attack: pending.attack || peek.attack, dodge: pending.dodge || peek.dodge, swap: pending.swap || peek.swap, skill: peek.skill ?? pending.skill };
      if (peek.pause) pause();
      if (peek.lock) { if (lockOn) input.yaw = Math.atan2(world.actors[0].pos.x - world.actors[1].pos.x, world.actors[0].pos.z - world.actors[1].pos.z); lockOn = !lockOn; toast(lockOn ? 'Target lock engaged' : 'Free aim'); }
      if (state === 'combat') {
        let first = true;
        alpha = clock.advance(dt, step => {
          const sampled = first ? pending : input.read(); first = false; pending = { ...IDLE };
          const cameraYaw = lockOn ? Math.atan2(world.actors[0].pos.x - world.actors[1].pos.x, world.actors[0].pos.z - world.actors[1].pos.z) : input.yaw;
          const cy = Math.cos(cameraYaw), sy = Math.sin(cameraYaw);
          const intent: Intent = { ...sampled, moveX: sampled.moveX * cy + sampled.moveZ * sy, moveZ: -sampled.moveX * sy + sampled.moveZ * cy };
          const p = world.actors[0], e = world.actors[1]; if (lockOn) intent.aim = aimAt(p, e); else if (intent.attack || intent.skill !== null) intent.aim = input.yaw + Math.PI;
          stepWorld(world, intent, step);
          recorder.capture(world);
        });
        audio.update(world);
        if (world.result !== 'running' && !resultHandled) result();
      }
    } else if (state === 'replay' && lastReplay) {
      if (replayPlaying) { replayTime = Math.min(lastReplay.duration, replayTime + dt * replaySpeed); if (replayTime >= lastReplay.duration) replayPlaying = false; }
      replayWorld = sampleReplay(lastReplay, replayTime); updateReplayUI();
    }
    if (menu === 'preview' && state === 'title') { const peek = input.read(); if (peek.pause && previewChampion) inspectChampion(previewChampion); }
    const reducedMotion = reduced();
    const vs: ViewState = { mode: state === 'replay' ? 'replay' : state === 'construction' ? 'construction' : state === 'realm' || (state === 'pause' && pausedFrom === 'realm') ? 'realm' : menu === 'preview' && state === 'title' ? 'inspect' : state === 'title' ? 'title' : 'combat', lockOn, reducedMotion, cameraYaw: state === 'replay' ? 0 : input.yaw, cameraPitch: input.pitch,
      constructionChampionId: state === 'construction' ? constructionChampion?.id : undefined, constructionProgress: state === 'construction' ? Math.min(1, constructionElapsed / (reducedMotion ? 3 : 12)) : undefined,
      inspectionBottom: state === 'replay' ? (screen.querySelector<HTMLElement>('.replay-caption')?.offsetHeight ?? 190) + 12 : state === 'construction' ? (screen.querySelector<HTMLElement>('.construction-caption')?.offsetHeight ?? 260) + 35 : menu === 'preview' ? (screen.querySelector<HTMLElement>('.preview-caption')?.offsetHeight ?? 180) + 12 : 0 };
    audio.setScene(state === 'combat' ? 'combat' : state === 'realm' ? 'realm' : state === 'construction' ? 'construction' : state === 'replay' ? 'replay' : 'menu');
    audio.setPaused(state === 'pause' || menu === 'settings');
    const renderStart = performance.now(); view.render(state === 'replay' && replayWorld ? replayWorld : world, alpha, state === 'replay' && replayWorld ? replayWorld.time : elapsed, vs, dt);
    renderTimes.push(performance.now() - renderStart); if (renderTimes.length > 300) renderTimes.shift();
    if (now - lastHUD > .1) { lastHUD = now; if (state === 'realm') updateRealmHUD(); else if (state !== 'replay') updateHUD(); }
  });
  window.addEventListener('keydown', event => {
    if (state === 'title' && menu === 'settings') {
      if (bindingCapture) {
        event.preventDefault(); event.stopImmediatePropagation();
        if (event.code === 'Escape') { bindingCapture = null; ui('settings-status').textContent = 'Key capture cancelled.'; return; }
        if (event.ctrlKey || event.metaKey || event.altKey || event.repeat) return;
        try { input.rebind(bindingCapture, event.code); preferences.bindings = { ...input.bindings }; bindingCapture = null; applyPreferences(true); refreshBindingLabels(); }
        catch (error) { ui('settings-status').textContent = String(error); }
        return;
      }
      if (event.code === preferences.bindings.pause || event.code === 'Escape') { event.preventDefault(); event.stopImmediatePropagation(); closeSettings(); return; }
    }
    if (state === 'replay' && (event.code === preferences.bindings.pause || event.code === 'Escape')) { event.preventDefault(); event.stopImmediatePropagation(); exitReplay(); return; }
    if (event.code !== 'Tab' || event.target !== canvas) return;
    if (menu === 'preview') { event.preventDefault(); event.stopImmediatePropagation(); ui(event.shiftKey ? 'preview-back' : 'preview-left').focus(); }
    else if (state === 'realm') { event.preventDefault(); event.stopImmediatePropagation(); ui(event.shiftKey ? 'realm-records' : 'realm-menu').focus(); }
  }, true);
  const unlockAudio = () => { void audio.unlock(); };
  document.addEventListener('pointerdown', unlockAudio, { passive: true }); document.addEventListener('keydown', unlockAudio, { passive: true });
  systemMotion.addEventListener('change', () => applyPreferences());
  document.addEventListener('visibilitychange', () => { if (document.hidden && (state === 'combat' || state === 'realm')) pause(); if (document.hidden && state === 'replay') replayPlaying = false; audio.setPaused(document.hidden || state === 'pause' || menu === 'settings'); clock.reset(); previous = performance.now() / 1000; });
  window.addEventListener('resize', () => view.resize()); window.addEventListener('blur', () => { if (state === 'combat' || state === 'realm') pause(); if (state === 'replay') replayPlaying = false; });
  window.addEventListener('pagehide', event => { if (!event.persisted) { storage?.close(); view.renderer.setAnimationLoop(null); input.dispose(); audio.dispose(); view.dispose(); document.removeEventListener('pointerdown', unlockAudio); document.removeEventListener('keydown', unlockAudio); } });
} catch (error) {
  console.error(error); screen.innerHTML = '<div class="panel"><h2>The realm could not open.</h2><p>WebGL2 and hardware acceleration are required. Reload in a current browser with graphics acceleration enabled.</p><button onclick="location.reload()" class="primary">RETRY</button></div>';
}
