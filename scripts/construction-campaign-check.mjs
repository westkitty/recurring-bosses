/**
 * Phase 5 new-completion ceremony acceptance, in a fresh browser profile.
 * All four wins, rewards, inspection and export use visible UI and ordinary keys.
 * Snapshot evaluation is read-only. No imported or synthesized campaign progress.
 * Launch only after the runtime owner declares the Phase 5 freeze.
 */
import { chromium } from 'playwright';
import { createServer } from 'vite';
import fs from 'node:fs/promises';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { BASELINES, freshBuild } from '../src/data.ts';
import { makePolicy } from './play-policy.mjs';

const root=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'..');
const output=process.env.CHAMPION_EVIDENCE_DIR||path.join(root,'test-results');
const port=Number(process.env.CHAMPION_CONSTRUCTION_PORT||4202);
const runId=new Date().toISOString().replace(/[:.]/g,'-');
const evidencePath=path.join(root,'docs/evidence/phase5-construction-campaign.json');
const exportPath=path.join(root,'docs/evidence/phase5-construction-actual-save.json');
const json=JSON.stringify;
const hash=value=>createHash('sha256').update(value).digest('hex');
const config={mode:'melee',range:2,strafe:false,rush:true,reserve:10};
const evidence={
  phase:5,startedAt:new Date().toISOString(),
  evidenceLevel:'Actual rendered Chromium gameplay through visible UI and ordinary keyboard input. Runtime snapshots are read-only.',
  protocol:'Fresh profile; default mixed build; all four baseline wins; keep equipment and select power/vitality/haste; observe newly committed champion construction, skip to completion, enter its physical Hall pedestal, inspect with E, export, reload and re-enter the Hall.',
  importedProgress:false,stateInjection:false,performanceClaim:false,
  controller:{path:'scripts/play-policy.mjs',configuration:config,decisionEveryTicks:8,pollMilliseconds:15},
  checks:[],battles:[],screenshots:[],consoleErrors:[],failedRequests:[],failedHTTP:[],passed:false,
};
const raw={evidenceLevel:evidence.evidenceLevel,startedAt:evidence.startedAt,battles:[]};
let browser,context,page,server;
const held=new Set();
const snapshot=()=>page.evaluate(()=>window.__CHAMPION__.snapshot());
const combatSnapshot=since=>page.evaluate(sinceTick=>{
  const state=window.__CHAMPION__.snapshot(),world=state.world;
  return{state:state.state,campaign:state.campaign?{id:state.campaign.id,bout:state.campaign.bout}:null,
    world:{time:world.time,tick:world.tick,mode:world.mode,result:world.result,actors:world.actors,projectiles:world.projectiles,events:world.events.filter(event=>event.tick>sinceTick)},
    lastBattle:state.state!=='combat'?state.lastBattle:null};
},since);
function check(condition,label,details){
  evidence.checks.push({label,passed:Boolean(condition),...(details===undefined?{}:{details})});
  if(!condition)throw new Error(label+': '+json(details));
  console.log('PASS '+label);
}
async function keys(next){
  const desired=new Set(next);
  for(const key of held)if(!desired.has(key)){await page.keyboard.up(key);held.delete(key);}
  for(const key of desired)if(!held.has(key)){await page.keyboard.down(key);held.add(key);}
}
async function ready(){await page.waitForFunction(()=>{const state=window.__CHAMPION__?.snapshot();return state?.storageReady&&!state.saveBusy;});}
async function screenshot(name){
  const file=path.join(output,`${name}-${runId}.png`);await page.screenshot({path:file});
  evidence.screenshots.push({path:path.relative(root,file),capture:'Unmodified visible browser viewport; no hidden UI, canvas replacement or CSS injection.'});
  return file;
}
async function playBout(bout,campaignId){
  const decide=makePolicy(config),events=[],decisions=[],observations=[];
  const deadline=Date.now()+180000;let lastDecisionTick=-100,lastEventTick=-1,nextObservation=0,nextLog=0,finalBattle;
  const record={bout,campaignId,decisions,observations,events};raw.battles.push(record);
  while(Date.now()<deadline){
    const state=await combatSnapshot(lastEventTick);
    if(state.world.mode==='campaign'&&state.campaign?.id===campaignId&&state.campaign.bout===bout){
      events.push(...state.world.events);lastEventTick=state.world.tick;
      if(state.world.time>=nextObservation){
        const [player,enemy]=state.world.actors;
        observations.push({tick:state.world.tick,seconds:state.world.time,distance:Math.hypot(player.pos.x-enemy.pos.x,player.pos.z-enemy.pos.z),player:{hp:player.hp,stamina:player.stamina,state:player.state},enemy:{hp:enemy.hp,stamina:enemy.stamina,state:enemy.state}});
        nextObservation=state.world.time+1;
      }
    }
    if(state.lastBattle?.mode==='campaign'&&state.lastBattle.campaignId===campaignId&&state.lastBattle.bout===bout&&state.state!=='combat'){
      finalBattle=state.lastBattle;await keys([]);break;
    }
    if(state.state==='pause'){await page.locator('#resume').click();continue;}
    if(state.state==='combat'&&state.world.tick-lastDecisionTick>=8){
      const decision=decide(state.world);await keys(decision.held);
      for(const key of decision.pulse)await page.keyboard.press(key);
      decisions.push({tick:state.world.tick,seconds:state.world.time,held:decision.held,pulse:decision.pulse,why:decision.why});
      lastDecisionTick=state.world.tick;
    }
    if(state.state==='combat'&&state.world.time>=nextLog){
      console.log(json({phase:5,bout:bout+1,seconds:state.world.time,playerHP:state.world.actors[0].hp,enemyHP:state.world.actors[1].hp}));nextLog+=5;
    }
    await page.waitForTimeout(15);
  }
  if(!finalBattle)throw new Error('Construction campaign bout exceeded its bounded wall-clock limit: '+json((await snapshot()).summary));
  record.lastBattle=finalBattle;
  const entry={bout,campaignId,opponentId:finalBattle.opponentId,summary:finalBattle.summary,build:finalBattle.build,enemyBuild:finalBattle.enemyBuild,
    decisions:decisions.length,observations:observations.length,playerAbilitiesFired:[...new Set([...events,...(finalBattle.abilityEvents||[])].filter(event=>event.type==='ability-fired'&&event.actor==='player').map(event=>event.action))]};
  evidence.battles.push(entry);
  check(finalBattle.summary.result==='victory','Actual baseline encounter won: '+(bout+1),finalBattle.summary);
  check(finalBattle.opponentId===BASELINES[bout].id,'Actual encounter uses the scheduled baseline: '+(bout+1),finalBattle.opponentId);
  return finalBattle;
}

try{
  await fs.mkdir(output,{recursive:true});
  let launch={headless:true};
  if(process.env.CHAMPION_TEST_CHROMIUM_MODULE){const binary=(await import(process.env.CHAMPION_TEST_CHROMIUM_MODULE)).default;launch={...launch,executablePath:await binary.executablePath(),args:[...binary.args,'--enable-unsafe-swiftshader']};}
  else if(process.env.CHROMIUM_EXECUTABLE_PATH)launch={...launch,executablePath:process.env.CHROMIUM_EXECUTABLE_PATH,args:['--no-sandbox','--enable-unsafe-swiftshader']};
  server=await createServer({root,server:{host:'127.0.0.1',port,strictPort:true}});await server.listen();
  browser=await chromium.launch(launch);
  context=await browser.newContext({viewport:{width:960,height:600},deviceScaleFactor:1,acceptDownloads:true,reducedMotion:'no-preference'});
  page=await context.newPage();page.setDefaultTimeout(20000);
  page.on('pageerror',error=>evidence.consoleErrors.push(String(error)));
  page.on('console',message=>{if(message.type()==='error')evidence.consoleErrors.push(message.text());});
  page.on('requestfailed',request=>evidence.failedRequests.push({url:request.url(),failure:request.failure()?.errorText}));
  page.on('response',response=>{if(response.status()>=400)evidence.failedHTTP.push({url:response.url(),status:response.status()});});
  await page.goto(`http://127.0.0.1:${port}/`,{waitUntil:'networkidle'});await ready();
  await page.locator('#quality').selectOption('low');
  const initial=await snapshot();
  check(initial.save.champions.length===0&&initial.save.activeCampaign===null,'Fresh browser profile has no champion or campaign progress');
  check(json(initial.build)===json(freshBuild()),'Actual starting equipment is the known default mixed build',initial.build);
  evidence.startingBuild=initial.build;
  await page.locator('#expedition').click();await page.waitForFunction(()=>window.__CHAMPION__.snapshot().state==='combat');
  const begun=await snapshot();evidence.campaignId=begun.campaign.id;evidence.encounters=begun.campaign.encounters;
  check(json(begun.campaign.encounters)===json(BASELINES.map(item=>({kind:'baseline',id:item.id}))),'Fresh expedition schedules all four baseline opponents');
  for(let bout=0;bout<4;bout++){
    await playBout(bout,evidence.campaignId);
    if(bout<3){
      await page.locator('#reward-next').waitFor({state:'visible'});await ready();
      const checkpoint=await snapshot();
      check(checkpoint.save.activeCampaign?.bout===bout+1&&checkpoint.save.activeCampaign.status==='reward','Actual victory checkpoint is committed: '+(bout+1));
      await page.locator('[data-reward="-1"]').click();await page.locator('#reward-upgrade').selectOption(['power','vitality','haste'][bout]);
      await page.locator('#reward-next').click();await page.waitForFunction(()=>window.__CHAMPION__.snapshot().state==='combat');
      const next=await snapshot();
      check(json(next.campaign.build.weapons)===json(initial.build.weapons)&&json(next.campaign.build.abilities)===json(initial.build.abilities),'Keep-equipment choice avoids any loot dependence: '+(bout+1));
    }
  }

  await page.waitForFunction(()=>{const state=window.__CHAMPION__.snapshot();return state.state==='construction'&&!state.saveBusy;},{},{timeout:30000});
  const construction=await snapshot(),champion=construction.save.champions[0],subject=construction.world.actors.find(actor=>actor.id===champion?.id);
  evidence.champion=champion;
  check(construction.save.champions.length===1&&construction.save.activeCampaign===null,'The new champion is committed before its construction ceremony');
  check(construction.construction.id===champion.id&&construction.construction.recall===false,'Automatic construction belongs to the actual new completion, not a recall',construction.construction);
  check(subject?.side==='enemy'&&subject.ai===null&&json(subject.build)===json(champion.build),'Construction subject uses the exact saved champion build',subject?{id:subject.id,build:subject.build}:null);
  check(champion.campaignId===evidence.campaignId&&champion.sourceVictories.length===4,'The constructed champion preserves this actual four-win campaign');
  check(json(champion.build)===json(evidence.battles[3].build),'Construction profile equals the final actual winning build');
  check(json(champion.build.upgrades)===json({power:1,vitality:1,haste:1}),'Only the three selected ordinary upgrades are inherited');
  const committedBytes=json(construction.save);
  evidence.constructionStart={state:construction.state,construction:construction.construction,subjectId:subject.id,subjectBuild:subject.build,championCount:construction.save.champions.length};

  await page.waitForFunction(()=>{const state=window.__CHAMPION__.snapshot();return state.state==='construction'&&state.construction.elapsed>=5;},{},{timeout:45000});
  const middle=await snapshot();
  check(middle.state==='construction'&&middle.construction.elapsed<10,'A middle assembly stage is observed before ceremony completion',middle.construction);
  evidence.constructionMiddle={construction:middle.construction,stage:await page.locator('#construction-stage').textContent(),progressStyle:await page.locator('#construction-progress').getAttribute('style')};
  await screenshot('phase5-construction-middle');
  await page.locator('#construction-skip').click();
  await page.locator('#inspect-new').waitFor({state:'visible'});
  check(await page.locator('#leave').isVisible(),'Skipping the ceremony reaches both completion actions');
  const completion=await snapshot();
  check(completion.menu==='completion'&&json(completion.save)===committedBytes,'Skip changes presentation without creating or rewriting a champion');
  await screenshot('phase5-construction-completion');
  await page.locator('#leave').click();await page.waitForFunction(()=>window.__CHAMPION__.snapshot().state==='realm');
  const hall=await snapshot();
  check(hall.world.mode==='realm'&&hall.world.actors.length===1&&hall.world.result==='running','Completion enters the walkable physical Hall');
  check(hall.realm.gallery.some(item=>item.id===champion.id)&&hall.realm.nearby?.kind==='champion'&&hall.realm.nearby.id===champion.id,'The newly constructed champion occupies its approachable physical pedestal',{gallery:hall.realm.gallery,nearby:hall.realm.nearby,player:hall.world.actors[0].pos});
  evidence.archiveStats=await page.evaluate(()=>window.__CHAMPION__.archiveStats());
  await screenshot('phase5-new-champion-monument');
  await page.keyboard.press('e');await page.locator('.inspection-data').waitFor({state:'visible'});
  const inspected=await snapshot(),inspectionText=await page.locator('.inspection-data').textContent();
  check(inspected.menu==='inspect'&&inspectionText.includes(champion.fingerprint)&&inspectionText.includes(champion.campaignId),'Ordinary E interaction opens the exact new historical record');
  check(json(inspected.save)===committedBytes,'Physical inspection preserves the single committed profile unchanged');
  await page.locator('#inspect-back').click();
  const downloadPromise=page.waitForEvent('download');await page.locator('#export-save').click();const download=await downloadPromise;await download.saveAs(exportPath);
  const exportedText=await fs.readFile(exportPath,'utf8'),exported=JSON.parse(exportedText);
  check(json(exported)===committedBytes,'Visible archive export contains exactly the actual committed profile');
  evidence.export={path:path.relative(root,exportPath),sha256:hash(exportedText),championCount:exported.champions.length};

  await page.reload({waitUntil:'networkidle'});await ready();
  const restored=await snapshot();
  check(restored.save.champions.length===1&&restored.save.activeCampaign===null&&json(restored.save)===committedBytes,'Reload restores one identical champion and no active expedition');
  check(restored.state!=='construction'&&restored.construction.id===null,'Reload does not automatically replay a new construction ceremony');
  await page.locator('#realm-hall').click();await page.waitForFunction(()=>window.__CHAMPION__.snapshot().state==='realm');
  await page.waitForFunction(()=>{const state=window.__CHAMPION__.snapshot();return state.state==='realm'&&state.world.time>=.75;});
  const returned=await snapshot();
  check(returned.state==='realm'&&returned.construction.id===null&&returned.realm.gallery.filter(item=>item.id===champion.id).length===1,'Re-entering the Hall shows one existing monument without a new ceremony');
  check(json(returned.save)===committedBytes,'Hall re-entry creates no duplicate champion or campaign');
  evidence.browserVersion=await browser.version();evidence.renderStats=await page.evaluate(()=>window.__CHAMPION__.stats());
  check(evidence.consoleErrors.length===0,'No browser console errors',evidence.consoleErrors);
  check(evidence.failedRequests.length===0&&evidence.failedHTTP.length===0,'No failed requests or missing assets',{requests:evidence.failedRequests,http:evidence.failedHTTP});
  evidence.passed=true;
}catch(error){
  evidence.failure=String(error);process.exitCode=1;console.error(error);
  try{if(page){await keys([]);raw.failureState=await snapshot();await screenshot('phase5-construction-failure');}}catch{}
}finally{
  let browserClosed=false,serverClosed=false;
  try{await browser?.close();browserClosed=!browser||!browser.isConnected();}catch(error){evidence.consoleErrors.push('Browser cleanup: '+String(error));}
  try{await server?.close();serverClosed=!server?.httpServer?.listening;}catch(error){evidence.consoleErrors.push('Server cleanup: '+String(error));}
  evidence.cleanup={browserClosed,serverClosed};
  if(!browserClosed||!serverClosed){evidence.passed=false;process.exitCode=1;}
  evidence.finishedAt=new Date().toISOString();raw.finishedAt=evidence.finishedAt;raw.passed=evidence.passed;
  await fs.mkdir(output,{recursive:true});await fs.writeFile(path.join(output,`phase5-construction-full-${runId}.json`),JSON.stringify(raw,null,2)+'\n');
  await fs.writeFile(path.join(output,`phase5-construction-campaign-${runId}.json`),JSON.stringify(evidence,null,2)+'\n');
  await fs.writeFile(evidencePath,JSON.stringify(evidence,null,2)+'\n');
  console.log(json({passed:evidence.passed,checks:evidence.checks.length,battles:evidence.battles.length,champion:evidence.champion?.id,fingerprint:evidence.champion?.fingerprint,cleanup:evidence.cleanup,failure:evidence.failure,evidence:path.relative(root,evidencePath)}));
}
