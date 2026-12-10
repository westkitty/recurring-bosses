import type { Build, Intent, ViewState, World } from './types';
import { FixedClock } from './clock';
import { ABILITIES, BASELINES, WEAPONS, abilityById, freshBuild, weaponById } from './data';
import { IDLE, aimAt, makeWorld, stepWorld, summarizeCombat } from './combat';
import { GameView } from './view';
import { GameInput } from './input';
import { openArmory } from './armory';

const canvas=document.querySelector<HTMLCanvasElement>('#world')!;
canvas.tabIndex=0;
const app=document.querySelector<HTMLElement>('#app')!;
app.innerHTML=`
  <section id="screen" class="screen"></section>
  <section id="hud" class="hud" hidden>
    <header class="hud-top"><button id="pause" class="icon-button" aria-label="Pause">Ⅱ</button><div><span class="eyebrow">THE CEREMONIAL TRIAL</span><p id="bout-label">Practice • No lineage changes</p></div><span id="lock-status" class="badge">TARGET LOCKED</span></header>
    <div class="enemy-status"><span id="enemy-name"></span><div class="meter enemy"><i id="enemy-hp"></i></div><span id="enemy-action"></span></div>
    <div id="combat-message" class="combat-message" aria-live="polite"></div>
    <footer class="hud-bottom"><div class="vitals"><p><span>VITALITY</span><strong id="hp-text"></strong></p><div class="meter"><i id="player-hp"></i></div><p><span>RESOLVE</span><strong id="stamina-text"></strong></p><div class="meter stamina"><i id="player-stamina"></i></div></div><div id="abilities" class="abilities"></div><div class="weapon-status"><small>Q · SWITCH WEAPON</small><strong id="weapon-name"></strong><span id="stance"></span></div></footer>
    <div class="control-strip">W A S D · MOVE <b>·</b> SPACE / CLICK · ATTACK <b>·</b> R · GUARD <b>·</b> SHIFT · EVADE <b>·</b> TAB · LOCK</div>
  </section>
  <div id="toast" class="toast" role="status"></div>`;
const screen=document.querySelector<HTMLElement>('#screen')!,hud=document.querySelector<HTMLElement>('#hud')!;
let build=freshBuild();let state:'title'|'combat'|'pause'|'result'='title';
let selectedOpponent='edge';
const opponent=()=>BASELINES.find(b=>b.id===selectedOpponent)||BASELINES[0];
const enemyBuild=():Build=>structuredClone(opponent().build);
let world=makeWorld('practice',build,enemyBuild(),opponent().name);
let quality:'low'|'medium'|'high'='medium';
let lockOn=true,view:GameView,input:GameInput;
const clock=new FixedClock();let previous=performance.now()/1000,elapsed=0,lastHUD=0,resultHandled=false;
let pending: Intent = {...IDLE};
const ui=(id:string)=>document.getElementById(id)!;
function toast(text:string){ui('toast').textContent=text;ui('toast').classList.add('show');setTimeout(()=>ui('toast').classList.remove('show'),2200);}
function title(){state='title';hud.hidden=true;screen.hidden=false;input?.setEnabled(false);world=makeWorld('practice',build,enemyBuild(),opponent().name);screen.innerHTML=`
  <div class="title-copy"><p class="eyebrow"><span class="tiny-diamond">◆</span> A HISTORY WRITTEN IN COMBAT</p><h1>THE CHAMPION<br><em>YOU HAVE TO</em><br>DEFEAT</h1><p class="intro">Every victory leaves something behind.<br>Eventually, it learns to fight back.</p><div class="title-rule"></div><p class="micro-heading">${WEAPONS.length} WEAPONS · ${ABILITIES.length} ABILITIES · FOUR COMBAT STYLES</p><div class="current-loadout"><strong>${weaponById(build.weapons[build.activeWeapon]).name}</strong><span>${build.armor} armor · ${build.abilities.map(id=>abilityById(id).name).join(' / ')}</span></div><button id="begin" class="primary">ENTER PRACTICE <span>↗</span></button><div class="title-actions"><button id="armory" class="secondary">THE ARMORY</button><button id="opponents" class="secondary">CHOOSE OPPONENT</button></div><p class="entry-note">${opponent().name} · Free encounters. Practice never creates a champion.</p></div>
  <div class="title-side"><span>VICTORY HAS CONSEQUENCES</span><i></i><p>Learning to survive<br>is only the beginning.</p></div><div class="title-bottom"><span>STINKY WEASEL PRODUCTIONS</span><button id="how" class="text-button">HOW TO FIGHT &nbsp; +</button><label>DETAIL <select id="quality" aria-label="Graphics quality"><option value="low">Low</option><option value="medium">Medium</option><option value="high">High</option></select></label></div>`;
  ui('begin').onclick=start;ui('how').onclick=showHelp;ui('armory').onclick=showArmory;ui('opponents').onclick=showOpponents;
  const qualityInput=ui('quality') as HTMLSelectElement;qualityInput.value=quality;qualityInput.onchange=()=>{quality=qualityInput.value as typeof quality;view.setQuality(quality);};
}
function showArmory(){const close=()=>{title();ui('armory').focus();};openArmory(screen,build,b=>{build=b;close();},close,b=>{world=makeWorld('practice',b,enemyBuild(),opponent().name);});}
function showOpponents(){screen.innerHTML=`<div class="panel practice-panel"><p class="eyebrow">UNRESTRICTED PRACTICE</p><h2>Four ways<br>to be defeated.</h2><p>Choose a sparring partner. They obey the same costs, cooldowns and recovery rules that you do.</p><div class="opponent-grid">${BASELINES.map(b=>`<button data-opponent="${b.id}" class="gear-card ${selectedOpponent===b.id?'selected':''}"><strong>${b.name}</strong><span>${b.description}</span><small>${b.build.weapons.map(id=>weaponById(id).name).join(' / ')}</small></button>`).join('')}</div><button id="practice-start" class="primary">ENTER PRACTICE <span>↗</span></button><button id="practice-back" class="text-button">RETURN</button></div>`;screen.querySelectorAll<HTMLButtonElement>('[data-opponent]').forEach(b=>b.onclick=()=>{selectedOpponent=b.dataset.opponent!;showOpponents();screen.querySelector<HTMLButtonElement>('[data-opponent="'+selectedOpponent+'"]')?.focus();});ui('practice-start').onclick=start;ui('practice-back').onclick=()=>{title();ui('opponents').focus();};screen.querySelector<HTMLButtonElement>('[data-opponent="'+selectedOpponent+'"]')?.focus();}
function showHelp(){screen.innerHTML=`<div class="panel help"><p class="eyebrow">THE FIRST LESSON</p><h2>Read the opening.</h2><p>An opponent's gold sector is a committed attack. Step outside it, guard from the front, or evade through the strike. Attack while they recover.</p><dl class="controls"><dt>W A S D</dt><dd>Move relative to the camera</dd><dt>Space / left click</dt><dd>Attack with the equipped weapon</dd><dt>R / right click</dt><dd>Hold guard. Front attacks consume resolve.</dd><dt>Shift</dt><dd>Evade in your movement direction</dd><dt>1 · 2 · 3 · 4</dt><dd>Your four equipped abilities</dd><dt>Q / Tab</dt><dd>Switch weapon / toggle target lock</dd><dt>Middle drag / J L I K</dt><dd>Orbit the camera</dd><dt>Escape</dt><dd>Pause</dd></dl><p>Touch controls appear on touch devices. Standard gamepads use left stick to move, right stick to look, RT to attack, LT to guard and A to evade.</p><button id="back" class="primary">RETURN <span>↗</span></button></div>`;ui('back').onclick=title;}
function start(){world=makeWorld('practice',build,enemyBuild(),opponent().name);state='combat';resultHandled=false;screen.hidden=true;hud.hidden=false;input.reset();pending={...IDLE};input.setEnabled(true);canvas.focus({preventScroll:true});clock.reset();lockOn=true;renderAbilities();toast('Read the telegraph. Strike in the recovery.');}
function renderAbilities(){input.setTouchContext(world.actors[0].build.abilities.map(id=>abilityById(id).name),false);ui('abilities').innerHTML=world.actors[0].build.abilities.map((id,i)=>{const a=abilityById(id);return`<div class="skill" title="${a.description}"><span class="key">${i+1}</span><span class="skill-icon">${a.icon}</span><strong>${a.name}</strong><span id="cd-${i}" class="cooldown"></span></div>`;}).join('');}
function pause(){if(state==='combat'){state='pause';input.setEnabled(false);screen.hidden=false;screen.innerHTML=`<div class="panel compact"><p class="eyebrow">TIME HELD STILL</p><h2>Take a breath.</h2><button id="resume" class="primary">RESUME <span>↗</span></button><button id="restart" class="secondary">RESTART TRIAL</button><button id="leave" class="text-button">RETURN TO THE THRESHOLD</button></div>`;ui('resume').onclick=resume;ui('restart').onclick=start;ui('leave').onclick=title;}else if(state==='pause')resume();}
function resume(){state='combat';screen.hidden=true;input.reset();pending={...IDLE};input.setEnabled(true);canvas.focus({preventScroll:true});clock.reset();}
function result(){state='result';resultHandled=true;input.setEnabled(false);screen.hidden=false;const p=world.actors[0],won=world.result==='victory';screen.innerHTML=`<div class="panel result"><p class="eyebrow">${won?'TRIAL COMPLETE':'THE REALM REMEMBERS THE ATTEMPT'}</p><h2>${won?'An opening.<br>A victory.':'Fall. Learn.<br>Return.'}</h2><p>${won?'You survived the first measure. Experiment with another weapon and make the next victory your own.':'Watch the windup, preserve resolve, and punish the recovery. Every attack has an answer.'}</p><div class="result-stats"><div><strong>${Math.round(world.time)}s</strong><small>ENCOUNTER</small></div><div><strong>${Math.round(p.metrics.damageDealt)}</strong><small>DAMAGE DEALT</small></div><div><strong>${p.metrics.blocks}</strong><small>GUARDED</small></div></div><button id="again" class="primary">FIGHT AGAIN <span>↗</span></button><button id="leave" class="text-button">CHANGE YOUR APPROACH</button></div>`;ui('again').onclick=start;ui('leave').onclick=title;}
function updateHUD(){const p=world.actors[0],e=world.actors[1];ui('hp-text').textContent=Math.ceil(p.hp)+' / '+p.maxHp;ui('stamina-text').textContent=String(Math.floor(p.stamina));ui('player-hp').style.width=(p.hp/p.maxHp*100)+'%';ui('player-stamina').style.width=p.stamina+'%';ui('enemy-hp').style.width=e.hp/e.maxHp*100+'%';ui('enemy-name').textContent=e.label;ui('enemy-action').textContent=e.state==='windup'?'PREPARING · '+(e.action?.kind==='weapon'?weaponById(e.action.id).name:e.action?abilityById(e.action.id).name:'STRIKE'):e.state==='recover'?'RECOVERING · AN OPENING':e.guarding?'GUARD RAISED':e.state==='stagger'?'STAGGERED':' ';ui('bout-label').textContent='Practice · '+opponent().name;ui('weapon-name').textContent=weaponById(p.build.weapons[p.build.activeWeapon]).name;ui('stance').textContent=p.state==='stagger'?'STAGGERED':p.guarding?'GUARD RAISED':p.stamina<15?'LOW RESOLVE':'READY';ui('lock-status').textContent=lockOn?'TARGET LOCKED':'FREE AIM';p.build.abilities.forEach((id,i)=>{const cd=ui('cd-'+i);if(cd)cd.textContent=p.cooldowns[id]>0?Math.ceil(p.cooldowns[id])+'s':'';});}
try{
  view=new GameView(canvas);input=new GameInput(canvas);input.createTouchControls(document.body);ui('pause').onclick=pause;title();
  const debug=Object.freeze({snapshot:()=>({state,world:structuredClone(world),summary:summarizeCombat(world),build:structuredClone(build),lockOn}),stats:()=>view.stats()});Object.defineProperty(window,'__CHAMPION__',{value:debug,writable:false});
  view.renderer.setAnimationLoop(ms=>{const now=ms/1000,dt=Math.min(.1,Math.max(0,now-previous));previous=now;elapsed+=dt;
    let alpha=1;
    if(state==='combat'||state==='pause'){
      const peek=input.read();pending={...peek,attack:pending.attack||peek.attack,dodge:pending.dodge||peek.dodge,swap:pending.swap||peek.swap,skill:peek.skill??pending.skill};if(peek.pause)pause();if(peek.lock){if(lockOn)input.yaw=Math.atan2(world.actors[0].pos.x-world.actors[1].pos.x,world.actors[0].pos.z-world.actors[1].pos.z);lockOn=!lockOn;toast(lockOn?'Target lock engaged':'Free aim');}
      if(state==='combat'){
        let first=true;alpha=clock.advance(dt,step=>{const sampled=first?pending:input.read();first=false;pending={...IDLE};const cameraYaw=lockOn?Math.atan2(world.actors[0].pos.x-world.actors[1].pos.x,world.actors[0].pos.z-world.actors[1].pos.z):input.yaw;const cy=Math.cos(cameraYaw),sy=Math.sin(cameraYaw);const intent:Intent={...sampled,moveX:sampled.moveX*cy+sampled.moveZ*sy,moveZ:-sampled.moveX*sy+sampled.moveZ*cy};const p=world.actors[0],e=world.actors[1];if(lockOn)intent.aim=aimAt(p,e);else if(intent.attack||intent.skill!==null)intent.aim=input.yaw+Math.PI;stepWorld(world,intent,step);});
        if(world.result!=='running'&&!resultHandled)result();
      }
    }
    const vs:ViewState={mode:state==='title'?'title':'combat',lockOn,reducedMotion:matchMedia('(prefers-reduced-motion: reduce)').matches,cameraYaw:input.yaw,cameraPitch:input.pitch};view.render(world,alpha,elapsed,vs,dt);
    if(now-lastHUD>.07){lastHUD=now;updateHUD();}
  });
  document.addEventListener('visibilitychange',()=>{if(document.hidden&&state==='combat')pause();clock.reset();});
  window.addEventListener('resize',()=>view.resize());
  window.addEventListener('blur',()=>{if(state==='combat')pause();});
  window.addEventListener('pagehide',event=>{if(!event.persisted){view.renderer.setAnimationLoop(null);input.dispose();view.dispose();}});
}catch(error){console.error(error);screen.innerHTML=`<div class="panel"><h2>The realm could not open.</h2><p>WebGL2 and hardware acceleration are required. Reload in a current browser with graphics acceleration enabled.</p><button onclick="location.reload()" class="primary">RETRY</button></div>`;}
