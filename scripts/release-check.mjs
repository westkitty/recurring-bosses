/**
 * Phase 7 production release journey, in a fresh browser profile.
 * All four wins, rewards, inspection and export use visible UI and ordinary keys.
 * Snapshot evaluation is read-only. No imported or synthesized campaign progress.
 * Serve only frozen dist files under /recurring-bosses/. Never start a source/dev server.
 */
import { chromium } from 'playwright';
import { createServer as createHTTPServer } from 'node:http';
import fs from 'node:fs/promises';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { BASELINES, freshBuild } from '../src/data.ts';
import { makePolicy } from './play-policy.mjs';

const root=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'..');
const output=process.env.CHAMPION_EVIDENCE_DIR||path.join(root,'test-results');
const port=Number(process.env.CHAMPION_RELEASE_PORT||4212);
const prefix='/recurring-bosses/';
const dist=path.join(root,'dist');
const scriptPath=fileURLToPath(import.meta.url);
const runId=new Date().toISOString().replace(/[:.]/g,'-');
const evidencePath=path.join(root,'docs/evidence/phase7-production-browser.json');
const exportPath=path.join(root,'docs/evidence/phase7-production-actual-save.json');
const json=JSON.stringify;
const hash=value=>createHash('sha256').update(value).digest('hex');
const config={mode:'melee',range:2,strafe:false,rush:true,reserve:10};
const evidence={
  phase:7,startedAt:new Date().toISOString(),
  evidenceLevel:'Actual rendered Chromium production-build gameplay under /recurring-bosses/ through visible UI and ordinary keyboard input. Runtime snapshots are read-only. No development server or source assets are served.',
  protocol:'Fresh profile; default mixed build; all four baseline wins; keep equipment and select power/vitality/haste; observe newly committed champion construction, skip to completion, enter its physical Hall pedestal, inspect with E, export, inspect the final combat replay, reload and re-enter the Hall. Built asset and runtime hashes are checked before and after.',
  importedProgress:false,stateInjection:false,performanceClaim:false,
  controller:{path:'scripts/play-policy.mjs',configuration:config,decisionEveryTicks:8,pollMilliseconds:15},
  checks:[],battles:[],screenshots:[],consoleErrors:[],failedRequests:[],failedHTTP:[],network:[],served:[],passed:false,
};
const raw={evidenceLevel:evidence.evidenceLevel,startedAt:evidence.startedAt,battles:[]};
let browser,context,page,server;
let interruption=null;
const stopForSignal=signal=>{interruption='Release journey interrupted by '+signal;void page?.close().catch(()=>{});};
const onInterrupt=()=>stopForSignal('SIGINT'),onTerminate=()=>stopForSignal('SIGTERM');
process.once('SIGINT',onInterrupt);process.once('SIGTERM',onTerminate);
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
async function fileManifest(directory){
  const result=[];
  async function visit(relative=''){
    const entries=await fs.readdir(path.join(directory,relative),{withFileTypes:true});
    for(const entry of entries.sort((a,b)=>a.name.localeCompare(b.name))){
      const name=path.join(relative,entry.name);
      if(entry.isDirectory())await visit(name);
      else if(entry.isFile()){
        const bytes=await fs.readFile(path.join(directory,name));
        result.push({path:name.split(path.sep).join('/'),bytes:bytes.length,sha256:hash(bytes)});
      }
    }
  }
  await visit();return result;
}
async function freezeManifest(){
  const runtime=await fileManifest(path.join(root,'src'));
  for(const name of ['index.html','styles.css','vite.config.ts','package-lock.json']){
    const bytes=await fs.readFile(path.join(root,name));runtime.push({path:name,bytes:bytes.length,sha256:hash(bytes)});
  }
  return{scriptSha256:hash(await fs.readFile(scriptPath)),controllerSha256:hash(await fs.readFile(path.join(root,'scripts/play-policy.mjs'))),runtime,dist:await fileManifest(dist)};
}
async function startStaticServer(){
  const types={'.html':'text/html; charset=utf-8','.js':'text/javascript; charset=utf-8','.css':'text/css; charset=utf-8','.json':'application/json','.map':'application/json','.svg':'image/svg+xml','.png':'image/png','.webp':'image/webp','.ico':'image/x-icon','.woff2':'font/woff2'};
  server=createHTTPServer(async(request,response)=>{
    try{
      const pathname=decodeURIComponent(new URL(request.url||'/',`http://127.0.0.1:${port}`).pathname);
      const relative=pathname.startsWith(prefix)?pathname.slice(prefix.length)||'index.html':null;
      const known=relative&&evidence.freezeBefore.dist.find(file=>file.path===relative);
      if(!known||!['GET','HEAD'].includes(request.method||'')){
        evidence.served.push({url:request.url,status:404,localFile:null});response.writeHead(404,{'Content-Type':'text/plain'});response.end('Not found');return;
      }
      const bytes=await fs.readFile(path.join(dist,relative));
      evidence.served.push({url:request.url,status:200,localFile:'dist/'+relative,bytes:bytes.length,sha256:hash(bytes)});
      response.writeHead(200,{'Content-Type':types[path.extname(relative)]||'application/octet-stream','Content-Length':bytes.length,'Cache-Control':'no-store','X-Content-Type-Options':'nosniff'});
      response.end(request.method==='HEAD'?undefined:bytes);
    }catch(error){
      evidence.served.push({url:request.url,status:500,error:String(error)});response.writeHead(500,{'Content-Type':'text/plain'});response.end('Static asset error');
    }
  });
  await new Promise((resolve,reject)=>{server.once('error',reject);server.listen(port,'127.0.0.1',resolve);});
  evidence.server={kind:'Node static HTTP server',root:'dist',prefix,origin:`http://127.0.0.1:${port}`,sourceServer:false};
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
  const deadline=Date.now()+240000;let lastDecisionTick=-100,lastEventTick=-1,nextObservation=0,nextLog=0,finalBattle;
  const record={bout,campaignId,decisions,observations,events};raw.battles.push(record);
  while(Date.now()<deadline){
    if(interruption)throw new Error(interruption);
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
      console.log(json({phase:7,bout:bout+1,seconds:state.world.time,playerHP:state.world.actors[0].hp,enemyHP:state.world.actors[1].hp}));nextLog+=5;
    }
    await page.waitForTimeout(15);
  }
  if(!finalBattle)throw new Error('Production campaign bout exceeded its bounded wall-clock limit: '+json((await snapshot()).summary));
  record.lastBattle=finalBattle;
  const entry={bout,campaignId,opponentId:finalBattle.opponentId,summary:finalBattle.summary,build:finalBattle.build,enemyBuild:finalBattle.enemyBuild,
    decisions:decisions.length,observations:observations.length,playerAbilitiesFired:[...new Set([...events,...(finalBattle.abilityEvents||[])].filter(event=>event.type==='ability-fired'&&event.actor==='player').map(event=>event.action))]};
  entry.instrumentedTiming=await page.evaluate(()=>window.__CHAMPION__.performance());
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
  evidence.freezeBefore=await freezeManifest();
  check(evidence.freezeBefore.dist.some(file=>file.path.endsWith('.js'))&&evidence.freezeBefore.dist.some(file=>file.path.endsWith('.css')),'Built production JS and CSS exist before launch');
  for(const [extension,expected] of [['.js',process.env.CHAMPION_EXPECTED_JS_SHA256],['.css',process.env.CHAMPION_EXPECTED_CSS_SHA256]])if(expected){
    check(evidence.freezeBefore.dist.some(file=>file.path.endsWith(extension)&&file.sha256===expected),'Built '+extension+' matches the independently supplied frozen release hash',{expected,files:evidence.freezeBefore.dist.filter(file=>file.path.endsWith(extension))});
  }
  await startStaticServer();
  if(interruption)throw new Error(interruption);
  browser=await chromium.launch(launch);
  context=await browser.newContext({viewport:{width:960,height:600},deviceScaleFactor:1,acceptDownloads:true,reducedMotion:'no-preference'});
  page=await context.newPage();page.setDefaultTimeout(30000);
  page.on('request',request=>{if(/^https?:/.test(request.url()))evidence.network.push({url:request.url(),resourceType:request.resourceType()});});
  page.on('pageerror',error=>evidence.consoleErrors.push(String(error)));
  page.on('console',message=>{if(message.type()==='error')evidence.consoleErrors.push(message.text());});
  page.on('requestfailed',request=>evidence.failedRequests.push({url:request.url(),failure:request.failure()?.errorText}));
  page.on('response',response=>{if(response.status()>=400)evidence.failedHTTP.push({url:response.url(),status:response.status()});});
  await page.goto(`http://127.0.0.1:${port}${prefix}`,{waitUntil:'networkidle'});await ready();
  evidence.loadedAssets=await page.evaluate(()=>({url:location.href,scripts:[...document.scripts].filter(script=>script.src).map(script=>script.src),styles:[...document.querySelectorAll('link[rel="stylesheet"]')].map(link=>link.href),stylesheets:[...document.styleSheets].filter(sheet=>sheet.href).map(sheet=>({href:sheet.href,rules:sheet.cssRules.length}))}));
  const runtimeAssets=[...evidence.loadedAssets.scripts,...evidence.loadedAssets.styles];
  check(evidence.loadedAssets.url.endsWith(prefix)&&runtimeAssets.length>=2&&runtimeAssets.every(url=>new URL(url).pathname.startsWith(prefix+'assets/')),'Production document resolves its runtime assets beneath the repository URL prefix',evidence.loadedAssets);
  check(evidence.loadedAssets.stylesheets.every(sheet=>sheet.rules>0),'Built production stylesheets are loaded and readable');
  await page.locator('#quality').selectOption('low');
  await screenshot('phase7-production-title');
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
  await screenshot('phase7-production-construction-middle');
  await page.locator('#construction-skip').click();
  await page.locator('#inspect-new').waitFor({state:'visible'});
  check(await page.locator('#leave').isVisible(),'Skipping the ceremony reaches both completion actions');
  const completion=await snapshot();
  check(completion.menu==='completion'&&json(completion.save)===committedBytes,'Skip changes presentation without creating or rewriting a champion');
  await screenshot('phase7-production-construction-completion');
  await page.locator('#leave').click();await page.waitForFunction(()=>window.__CHAMPION__.snapshot().state==='realm');
  const hall=await snapshot();
  check(hall.world.mode==='realm'&&hall.world.actors.length===1&&hall.world.result==='running','Completion enters the walkable physical Hall');
  check(hall.realm.gallery.some(item=>item.id===champion.id)&&hall.realm.nearby?.kind==='champion'&&hall.realm.nearby.id===champion.id,'The newly constructed champion occupies its approachable physical pedestal',{gallery:hall.realm.gallery,nearby:hall.realm.nearby,player:hall.world.actors[0].pos});
  evidence.archiveStats=await page.evaluate(()=>window.__CHAMPION__.archiveStats());
  await screenshot('phase7-production-new-champion-monument');
  await page.keyboard.press('e');await page.locator('.inspection-data').waitFor({state:'visible'});
  const inspected=await snapshot(),inspectionText=await page.locator('.inspection-data').textContent();
  check(inspected.menu==='inspect'&&inspectionText.includes(champion.fingerprint)&&inspectionText.includes(champion.campaignId),'Ordinary E interaction opens the exact new historical record');
  check(json(inspected.save)===committedBytes,'Physical inspection preserves the single committed profile unchanged');
  await page.locator('#inspect-back').click();
  const downloadPromise=page.waitForEvent('download');await page.locator('#export-save').click();const download=await downloadPromise;await download.saveAs(exportPath);
  const exportedText=await fs.readFile(exportPath,'utf8'),exported=JSON.parse(exportedText);
  check(json(exported)===committedBytes,'Visible archive export contains exactly the actual committed profile');
  evidence.export={path:path.relative(root,exportPath),sha256:hash(exportedText),championCount:exported.champions.length};

  await page.locator('#archive-back').click();await page.waitForFunction(()=>window.__CHAMPION__.snapshot().state==='realm');
  await page.locator('#realm-menu').click();
  const beforeReplay=await snapshot();
  check(beforeReplay.replay.available&&beforeReplay.replay.frameCount>=2&&beforeReplay.replay.frameCount<=676&&beforeReplay.replay.duration>0&&beforeReplay.replay.duration<=45.000001,'Actual final encounter has a bounded presentation replay',beforeReplay.replay);
  const authoritativeWorld=json(beforeReplay.world),actualBattle=json(beforeReplay.lastBattle);
  await page.locator('#last-replay').click();await page.waitForFunction(()=>window.__CHAMPION__.snapshot().state==='replay'&&window.__CHAMPION__.snapshot().replay.position>=.3);
  await page.locator('#replay-toggle').click();
  const scrub=page.locator('#replay-scrub'),bounds=await scrub.boundingBox();
  if(!bounds)throw new Error('Replay timeline has no visible bounds');
  await scrub.click({position:{x:bounds.width*.5,y:bounds.height*.5}});
  const replay=await snapshot();
  check(!replay.replay.playing&&replay.replay.position>replay.replay.duration*.2&&replay.replay.position<replay.replay.duration*.8,'Replay plays and can be scrubbed through its visible timeline',replay.replay);
  check(json(replay.world)===authoritativeWorld&&json(replay.save)===committedBytes&&json(replay.lastBattle)===actualBattle,'Presentation replay leaves the authoritative world, actual result and committed profile unchanged');
  evidence.replay={...replay.replay,actualBout:evidence.battles[3].summary};
  await screenshot('phase7-production-final-combat-replay');
  await page.locator('#replay-exit').click();
  const afterReplay=await snapshot();
  check(afterReplay.state==='title'&&afterReplay.menu==='home'&&json(afterReplay.save)===committedBytes,'Replay returns to the threshold with the actual champion unchanged');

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
  evidence.environment=await page.evaluate(()=>({userAgent:navigator.userAgent,viewport:{width:innerWidth,height:innerHeight},quality:window.__CHAMPION__.snapshot().preferences.quality}));
  check(evidence.network.every(request=>{const url=new URL(request.url);return url.origin===`http://127.0.0.1:${port}`&&url.pathname.startsWith(prefix)&&!url.pathname.includes('/src/')&&!url.pathname.includes('/@vite/');}),'Every browser HTTP request stays within the production prefix; no source or Vite development assets are requested',evidence.network);
  check(evidence.served.filter(request=>request.status===200).every(request=>{const item=evidence.freezeBefore.dist.find(file=>'dist/'+file.path===request.localFile);return item?.sha256===request.sha256&&item.bytes===request.bytes;}),'Every served response matches the frozen dist file bytes');
  evidence.freezeAfter=await freezeManifest();
  check(json(evidence.freezeAfter)===json(evidence.freezeBefore),'Runtime sources, controller, release script and built assets remain byte-for-byte frozen throughout the actual journey');
  check(evidence.consoleErrors.length===0,'No browser console errors',evidence.consoleErrors);
  check(evidence.failedRequests.length===0&&evidence.failedHTTP.length===0,'No failed requests or missing assets',{requests:evidence.failedRequests,http:evidence.failedHTTP});
  evidence.passed=true;
}catch(error){
  evidence.aborted=Boolean(interruption);evidence.failure=interruption||String(error);process.exitCode=1;console.error(error);
  try{if(page){await keys([]);raw.failureState=await snapshot();await screenshot('phase7-production-construction-failure');}}catch{}
}finally{
  let browserClosed=false,serverClosed=false;
  try{await browser?.close();browserClosed=!browser||!browser.isConnected();}catch(error){evidence.consoleErrors.push('Browser cleanup: '+String(error));}
  try{if(server?.listening){server.closeAllConnections();await new Promise((resolve,reject)=>server.close(error=>error?reject(error):resolve()));}serverClosed=!server?.listening;}catch(error){evidence.consoleErrors.push('Server cleanup: '+String(error));}
  evidence.cleanup={browserClosed,serverClosed};
  if(!browserClosed||!serverClosed){evidence.passed=false;process.exitCode=1;}
  if(evidence.freezeBefore&&!evidence.freezeAfter){try{evidence.freezeAfter=await freezeManifest();}catch(error){evidence.freezeReadbackError=String(error);}}
  evidence.runtimeFrozen=Boolean(evidence.freezeBefore&&evidence.freezeAfter&&json(evidence.freezeBefore)===json(evidence.freezeAfter));
  if(!evidence.runtimeFrozen){evidence.passed=false;process.exitCode=1;}
  evidence.finishedAt=new Date().toISOString();raw.finishedAt=evidence.finishedAt;raw.passed=evidence.passed;
  await fs.mkdir(output,{recursive:true});await fs.writeFile(path.join(output,`phase7-production-full-${runId}.json`),JSON.stringify(raw,null,2)+'\n');
  await fs.writeFile(path.join(output,`phase7-production-browser-${runId}.json`),JSON.stringify(evidence,null,2)+'\n');
  await fs.writeFile(evidencePath,JSON.stringify(evidence,null,2)+'\n');
  process.removeListener('SIGINT',onInterrupt);process.removeListener('SIGTERM',onTerminate);
  console.log(json({passed:evidence.passed,checks:evidence.checks.length,battles:evidence.battles.length,champion:evidence.champion?.id,fingerprint:evidence.champion?.fingerprint,cleanup:evidence.cleanup,failure:evidence.failure,evidence:path.relative(root,evidencePath)}));
}
