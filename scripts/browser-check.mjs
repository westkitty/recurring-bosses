/** Input-driven browser verification. Observation is read-only; no health/win/save injection. */
import { chromium } from 'playwright';
import { createServer } from 'vite';
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'..');
const mode=process.argv.find(a=>a.startsWith('--mode='))?.slice(7)||'smoke';
const results={mode,startedAt:new Date().toISOString(),evidenceLevel:'actual browser DOM/keyboard interactions; read-only observation',checks:[],errors:[]};
let server,browser,page;
const held=new Set();
const sleep=ms=>page.waitForTimeout(ms);
const snapshot=()=>page.evaluate(()=>window.__CHAMPION__.snapshot());
const check=(condition,label,details)=>{if(!condition)throw new Error(label+': '+JSON.stringify(details));results.checks.push({label,passed:true,details});console.log('PASS '+label);};
async function keys(next){const target=new Set(next);for(const k of held)if(!target.has(k)){await page.keyboard.up(k);held.delete(k);}for(const k of target)if(!held.has(k)){await page.keyboard.down(k);held.add(k);}}
async function tap(key){await page.keyboard.press(key);}
async function title(){await keys([]);let s=await snapshot();if(s.state==='combat'){await tap('Escape');await page.waitForFunction(()=>window.__CHAMPION__.snapshot().state==='pause');}if(await page.locator('#leave').isVisible())await page.locator('#leave').click();else if(await page.locator('#practice-back').isVisible())await page.locator('#practice-back').click();await page.locator('#armory').waitFor({state:'visible'});}
async function armory(preset){await title();await page.locator('#armory').click();if(preset)await page.locator('#preset-'+preset).click();}
async function apply(){await page.locator('#armory-apply').click();}
async function begin(){await page.locator('#begin').click();await page.waitForFunction(()=>window.__CHAMPION__.snapshot().state==='combat');}
async function fight({timeout=120000,ranged=false}={}){
 const start=Date.now();let iterations=0;
 while(Date.now()-start<timeout){const s=await snapshot();if(s.state==='result'){await keys([]);return s;}
  if(s.state==='pause'){await tap('Escape');await sleep(100);continue;}
  const [p,e]=s.world.actors;const distance=Math.hypot(p.pos.x-e.pos.x,p.pos.z-e.pos.z);
  let next=distance<3.3||ranged?['Space']:[];if(ranged){next.push('s');if(distance<5||Math.hypot(p.pos.x,p.pos.z)>11)next.push('a');}else {if(distance>2)next.push('w');if(e.state==='windup'&&distance<4&&p.stamina>30)next.push('a');}
  await keys(next);
  const use=id=>{const index=p.build.abilities.indexOf(id);return index>=0&&!(p.cooldowns[id]>0)&&p.stamina>36?String(index+1):null;};
  if(!p.statuses.ward&&use('ward'))await tap(use('ward'));
  else if(p.hp<p.maxHp*.6&&use('mend'))await tap(use('mend'));
  else if(distance<3&&use('nova'))await tap(use('nova'));
  else if(distance<3&&use('rupture'))await tap(use('rupture'));
  else if(distance>3&&distance<6&&use('rush'))await tap(use('rush'));
  if(iterations++%50===0)console.log(JSON.stringify({mode,combatSeconds:s.world.time,player:p.hp,enemy:e.hp}));
  await sleep(120);
 }
 throw new Error('Combat timed out: '+JSON.stringify((await snapshot()).summary));
}
async function smoke(){
 await page.screenshot({path:path.join(root,'test-results/title.png')});
 await armory();await page.locator('#opening').selectOption('1');await apply();await begin();
 await keys(['w']);await sleep(600);await keys([]);const moved=await snapshot();check(moved.world.actors[0].pos.z<5.5,'Movement changes authoritative position');
 const win=await fight({ranged:true});check(win.world.result==='victory','Normal input defeats autonomous opponent',win.summary);
 await page.screenshot({path:path.join(root,'test-results/victory.png')});
 await page.locator('#again').click();await page.locator('#pause').click();await tap('Escape');await page.waitForFunction(()=>window.__CHAMPION__.snapshot().state==='combat');check(true,'Pause button and Escape resume');
 const start=Date.now();while((await snapshot()).state!=='result'&&Date.now()-start<90000)await sleep(180);
 const loss=await snapshot();check(loss.world.result==='defeat','Idle player is defeated',loss.summary);
 await page.locator('#again').click();const restarted=await snapshot();check(restarted.world.result==='running'&&restarted.world.actors[0].hp>0,'Restart restores playable state');
}
async function catalogue(){
 await armory();const weaponIds=await page.locator('[data-equip]').evaluateAll(es=>es.map(e=>e.dataset.equip));const abilityIds=await page.locator('[data-ability]').evaluateAll(es=>es.map(e=>e.dataset.ability));check(weaponIds.length===12,'Twelve weapon choices are available');check(abilityIds.length===16,'Sixteen ability choices are available');await apply();
 for(const id of weaponIds){
  await armory('edge');await page.locator('#slot-0').click();await page.locator('#equip-'+id).click();await page.locator('#opening').selectOption('0');await apply();await begin();
  const start=Date.now();let s;
  do{s=await snapshot();if(s.world.actors[0].metrics.damageDealt>0||s.state==='result')break;const [p,e]=s.world.actors;const d=Math.hypot(p.pos.x-e.pos.x,p.pos.z-e.pos.z);if(id==='pike'){const next=[];if(d>3.5)next.push('w');else if(d<2)next.push('s');if(d<4.2&&d>2)next.push('Space');await keys(next);}else await keys(['w','Space']);await sleep(130);}while(Date.now()-start<25000);
  await keys([]);check(s.world.actors[0].metrics.damageDealt>0,'Weapon deals damage through UI: '+id,{damage:s.world.actors[0].metrics.damageDealt,attacks:s.world.actors[0].metrics.attacks});
  await title();
 }
 for(const id of abilityIds){
  await armory('edge');for(const selected of await page.locator('[data-ability][aria-pressed="true"]').evaluateAll(es=>es.map(e=>e.dataset.ability)))await page.locator('#ability-'+selected).click();await page.locator('#ability-'+id).click();await apply();await begin();
  const near=['nova','siphon','frost','orbit','rupture','riposte'];if(near.includes(id)){await keys(['w']);const until=Date.now()+10000;while(Date.now()<until){const s=await snapshot();const [p,e]=s.world.actors;if(Math.hypot(p.pos.x-e.pos.x,p.pos.z-e.pos.z)<3)break;await sleep(100);}await keys([]);}
  await tap('1');const until=Date.now()+15000;let fired=false,last;
  while(Date.now()<until){last=await snapshot();fired=last.world.events.some(e=>e.type==='ability-fired'&&e.actor==='player'&&e.action===id);if(fired||last.state==='result')break;await sleep(120);}
  check(fired,'Ability executes through UI: '+id,{uses:last.world.actors[0].metrics.abilities[id]||0});await title();
 }
 await page.locator('#opponents').click();check(await page.locator('[data-opponent]').count()===4,'Four autonomous opponents selectable');await page.locator('#practice-back').click();
}
try{
 await fs.mkdir(path.join(root,'test-results'),{recursive:true});
 let launch={headless:true};
 if(process.env.CHAMPION_TEST_CHROMIUM_MODULE){const c=(await import(process.env.CHAMPION_TEST_CHROMIUM_MODULE)).default;launch={...launch,executablePath:await c.executablePath(),args:[...c.args,'--enable-unsafe-swiftshader']};}
 else if(process.env.CHROMIUM_EXECUTABLE_PATH)launch={...launch,executablePath:process.env.CHROMIUM_EXECUTABLE_PATH,args:['--no-sandbox','--enable-unsafe-swiftshader']};
 if(!process.env.CHAMPION_BASE_URL){server=await createServer({root,server:{host:'127.0.0.1',port:4173}});await server.listen();}
 browser=await chromium.launch(launch);page=await browser.newPage({viewport:{width:960,height:600},deviceScaleFactor:1});
 page.on('pageerror',e=>results.errors.push(String(e)));page.on('console',m=>{if(m.type()==='error')results.errors.push(m.text());});
 await page.goto(process.env.CHAMPION_BASE_URL||'http://127.0.0.1:4173/',{waitUntil:'networkidle'});await page.waitForFunction(()=>window.__CHAMPION__);
 if(await page.locator('#quality').isVisible())await page.locator('#quality').selectOption('low');
 if(mode==='catalogue')await catalogue();else await smoke();
 results.browser=await browser.version();results.stats=await page.evaluate(()=>window.__CHAMPION__.stats());check(results.errors.length===0,'No browser console errors',results.errors);results.passed=true;
}catch(e){results.passed=false;results.failure=String(e);console.error(e);process.exitCode=1;}
finally{results.finishedAt=new Date().toISOString();await fs.writeFile(path.join(root,'test-results/browser-'+mode+'.json'),JSON.stringify(results,null,2));console.log(JSON.stringify(results));await browser?.close();await server?.close();}
