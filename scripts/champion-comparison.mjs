/**
 * Bounded CPU comparison of the two genuine Phase 4 archive records.
 * Not browser gameplay or a new campaign completion. No saves or runtime modules
 * are modified; reference-player actions are ordinary held keys and pulses.
 * Run: node scripts/champion-comparison.mjs
 */
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { createServer } from 'vite';
import { makePolicy } from './play-policy.mjs';

const root=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'..');
const sourcePath=path.join(root,'docs/evidence/phase4-actual-save.json');
const outputPath=path.join(root,'docs/evidence/phase4-ai-comparison.json');
const hash=value=>createHash('sha256').update(value).digest('hex');
const round=value=>Number(value.toFixed(4));
const policyConfig={mode:'melee',range:2,strafe:false,rush:true,reserve:10};
const seeds=[172,173],limitSeconds=40,decisionEveryTicks=8;
const evidence={
  phase:4,
  evidenceLevel:'Deterministic CPU fixtures using the unchanged shared combat executor and ordinary reference-player key decisions. Not browser gameplay or campaign proof.',
  generatedAt:new Date().toISOString(),
  protocol:{
    source:'The exact two-record export produced by actual Phase 4 browser gameplay.',
    conditions:'Same fresh reference build, controller configuration, initial positions, arena, fixed step, decision cadence and seed for each champion. Every bout starts independently.',
    seeds,seedEffect:'The production encounter resolver chooses the same initial strafe direction for both opponents at each seed; no random stat or damage adjustment.',
    limitSeconds,stop:'Normal victory/defeat or the 40-second observation limit, whichever comes first.',
    decisionEveryTicks,stepSeconds:1/60,policy:'scripts/play-policy.mjs',policyConfig,
    exclusions:'No health/stamina refill, cooldown reset, position relocation, AI override, hidden upgrade, outcome injection, or input replay during a bout.',
  },
  checks:[],profiles:[],bouts:[],matchedWindows:[],passed:false,
};
function check(condition,label){evidence.checks.push({label,passed:Boolean(condition)});assert.ok(condition,label);}
const countBy=events=>Object.fromEntries([...new Set(events.map(event=>event.action??event.type))].sort().map(id=>[id,events.filter(event=>(event.action??event.type)===id).length]));
let loader;

try{
  const sourceText=await fs.readFile(sourcePath,'utf8');
  evidence.source={path:path.relative(root,sourcePath),sha256:hash(sourceText)};
  evidence.sourceHashes=Object.fromEntries(await Promise.all(['src/combat.ts','src/data.ts','src/inheritance.ts','src/champions.ts','scripts/play-policy.mjs'].map(async file=>[file,hash(await fs.readFile(path.join(root,file),'utf8'))])));
  loader=await createServer({root,configFile:false,appType:'custom',logLevel:'error',server:{middlewareMode:true,hmr:false,watch:null}});
  const [combat,data,archive,encounters]=await Promise.all([
    loader.ssrLoadModule('/src/combat.ts'),loader.ssrLoadModule('/src/data.ts'),loader.ssrLoadModule('/src/save.ts'),loader.ssrLoadModule('/src/champions.ts'),
  ]);
  const save=archive.validateSave(JSON.parse(sourceText)),original=JSON.stringify(save);
  check(save.champions.length===2&&save.activeCampaign===null,'The exact two completed champions validate through the production save validator');
  const champions=[...save.champions].sort((a,b)=>a.generation-b.generation);
  check(champions[0].fingerprint==='champion-v1-cb8dbd3cf6bd2aad'&&champions[1].fingerprint==='champion-v1-778d0e21ff49c142','Both actual browser-exported champion fingerprints match the verified records');
  const referenceBuild=data.freshBuild();evidence.protocol.referenceBuild=referenceBuild;
  const framesByRun=new Map();

  for(const champion of champions){
    evidence.profiles.push({id:champion.id,generation:champion.generation,fingerprint:champion.fingerprint,style:champion.style,build:structuredClone(champion.build)});
  }
  for(const seed of seeds){
    for(const champion of champions){
      const w=encounters.makeEncounterWorld(referenceBuild,{kind:'champion',id:champion.id},save.champions,seed);
      const [player,enemy]=w.actors,initialBuild=JSON.stringify(enemy.build),sourceBuild=JSON.stringify(champion.build);
      check(initialBuild===sourceBuild,`Generation ${champion.generation}, seed ${seed}: exact saved equipment and upgrades enter the executor`);
      const equivalentPlayer=combat.makeActor('parity-reference','Stat parity reference','player',champion.build,{x:0,z:0});
      const stats={armor:enemy.build.armor,maximumHealth:enemy.maxHp,maximumResolve:enemy.maxStamina,maximumPoise:enemy.maxPoise};
      check(enemy.maxHp===equivalentPlayer.maxHp&&enemy.maxStamina===equivalentPlayer.maxStamina&&enemy.maxPoise===equivalentPlayer.maxPoise,`Generation ${champion.generation}, seed ${seed}: inherited stats equal a player with the same build`);
      const decide=makePolicy(policyConfig),events=[],frames=[];
      let decision={held:[],pulse:[]},keyDecisions=0;
      for(let tick=0;tick<limitSeconds*60&&w.result==='running';tick++){
        const isDecision=tick%decisionEveryTicks===0;
        if(isDecision){decision=decide(w);keyDecisions++;}
        let x=Number(decision.held.includes('d'))-Number(decision.held.includes('a'));
        let z=Number(decision.held.includes('s'))-Number(decision.held.includes('w'));
        const magnitude=Math.hypot(x,z);if(magnitude>1){x/=magnitude;z/=magnitude;}
        const yaw=Math.atan2(player.pos.x-enemy.pos.x,player.pos.z-enemy.pos.z),pulse=isDecision?decision.pulse:[],skill=pulse.find(key=>/^[1-4]$/.test(key));
        combat.stepWorld(w,{
          ...combat.IDLE,moveX:x*Math.cos(yaw)+z*Math.sin(yaw),moveZ:-x*Math.sin(yaw)+z*Math.cos(yaw),
          attack:decision.held.includes('Space'),block:decision.held.includes('r'),dodge:pulse.includes('Shift'),swap:pulse.includes('q'),
          skill:skill?Number(skill)-1:null,aim:combat.aimAt(player,enemy),
        });
        events.push(...w.events.filter(event=>event.tick===w.tick));
        frames.push({tick:w.tick,time:w.time,distance:combat.dist(player.pos,enemy.pos),playerHP:player.hp,enemyHP:enemy.hp,enemyMetrics:structuredClone(enemy.metrics)});
      }
      const enemyEvents=events.filter(event=>event.actor===enemy.id),starts=enemyEvents.filter(event=>event.type==='attack-start'),fired=enemyEvents.filter(event=>event.type==='ability-fired'),projectiles=enemyEvents.filter(event=>event.type==='projectile-fired');
      const swaps=enemyEvents.filter(event=>event.type==='swap');
      const entry={
        generation:champion.generation,championId:champion.id,fingerprint:champion.fingerprint,seed,style:enemy.ai.style,initialStats:stats,
        observedSeconds:round(w.time),outcome:w.result==='running'?'observation-limit':w.result,referencePlayerHP:round(player.hp),championHP:round(enemy.hp),
        meanRange:round(frames.reduce((sum,frame)=>sum+frame.distance,0)/frames.length),
        meanRangeAfterThreeSeconds:round(frames.filter(frame=>frame.time>=3).reduce((sum,frame)=>sum+frame.distance,0)/Math.max(1,frames.filter(frame=>frame.time>=3).length)),
        weaponStarts:countBy(starts),weaponSwaps:swaps.length,firedAbilities:countBy(fired),projectiles:countBy(projectiles),
        damageDealt:round(enemy.metrics.damageDealt),damageTaken:round(enemy.metrics.damageTaken),blocks:enemy.metrics.blocks,dodges:enemy.metrics.dodges,
        referencePlayerMetrics:structuredClone(player.metrics),championMetrics:structuredClone(enemy.metrics),keyDecisions,
        actionTimeline:enemyEvents.filter(event=>['attack-start','ability-fired','swap','dodge','defeat'].includes(event.type)).map(event=>({seconds:round(event.tick/60),type:event.type,...(event.action?{action:event.action}:{})})),
      };
      evidence.bouts.push(entry);framesByRun.set(`${seed}:${champion.generation}`,{frames,events,enemyId:enemy.id});
      check(starts.length>0&&fired.length>0&&enemy.metrics.damageDealt>0,`Generation ${champion.generation}, seed ${seed}: autonomous equipped attacks, abilities and damage are observed`);
      check(starts.every(event=>champion.build.weapons.includes(event.action))&&fired.every(event=>champion.build.abilities.includes(event.action)),`Generation ${champion.generation}, seed ${seed}: every observed action belongs to its saved build`);
      check(JSON.stringify(enemy.build.weapons)===JSON.stringify(champion.build.weapons)&&JSON.stringify(enemy.build.abilities)===JSON.stringify(champion.build.abilities)&&JSON.stringify(enemy.build.upgrades)===JSON.stringify(champion.build.upgrades)&&enemy.build.armor===champion.build.armor&&enemy.build.charm===champion.build.charm,`Generation ${champion.generation}, seed ${seed}: combat changes only the active weapon slot, not the inherited profile`);
    }
  }
  for(const seed of seeds){
    const runs=champions.map(champion=>framesByRun.get(`${seed}:${champion.generation}`)),commonTicks=Math.min(...runs.map(run=>run.frames.length));
    const comparison={seed,commonObservationSeconds:round(commonTicks/60),champions:runs.map((run,index)=>{
      const frames=run.frames.slice(0,commonTicks),last=frames.at(-1),events=run.events.filter(event=>event.actor===run.enemyId&&event.tick<=commonTicks);
      return{generation:champions[index].generation,style:champions[index].style,meanRange:round(frames.reduce((sum,frame)=>sum+frame.distance,0)/frames.length),weaponStarts:countBy(events.filter(event=>event.type==='attack-start')),weaponSwaps:events.filter(event=>event.type==='swap').length,firedAbilities:countBy(events.filter(event=>event.type==='ability-fired')),projectileCount:events.filter(event=>event.type==='projectile-fired').length,damageDealt:round(last.enemyMetrics.damageDealt),blocks:last.enemyMetrics.blocks,dodges:last.enemyMetrics.dodges};
    })};
    evidence.matchedWindows.push(comparison);
    check(comparison.champions[0].projectileCount===0&&comparison.champions[1].projectileCount>0,`Seed ${seed}: matched exposure shows melee pressure versus actual projectile execution`);
    check(JSON.stringify(comparison.champions[0].weaponStarts)!==JSON.stringify(comparison.champions[1].weaponStarts)&&JSON.stringify(comparison.champions[0].firedAbilities)!==JSON.stringify(comparison.champions[1].firedAbilities),`Seed ${seed}: actual weapon and ability choices distinguish the generated opponents`);
  }
  check(JSON.stringify(save)===original,'Both validated source profiles remain byte-for-byte unchanged in memory');
  check(hash(await fs.readFile(sourcePath,'utf8'))===evidence.source.sha256,'The actual exported source file remains byte-for-byte unchanged');
  check(JSON.stringify(archive.validateSave(save))===original,'Both profiles still pass production validation after all comparisons');
  evidence.passed=true;
}catch(error){evidence.failure=error instanceof Error?error.stack:String(error);process.exitCode=1;}
finally{
  await loader?.close();
  evidence.finishedAt=new Date().toISOString();
  await fs.writeFile(outputPath,JSON.stringify(evidence,null,2)+'\n');
  console.log(JSON.stringify({passed:evidence.passed,output:path.relative(root,outputPath),checks:evidence.checks.length,bouts:evidence.bouts.map(({actionTimeline,referencePlayerMetrics,championMetrics,...bout})=>bout),failure:evidence.failure},null,2));
}
