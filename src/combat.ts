import type { Actor, Build, CombatEvent, Effect, Intent, Projectile, V2, World } from './types';
import { WEAPONS, abilityById, buildStyle, copyBuild, weaponById } from './data';
export const IDLE: Intent = { moveX:0,moveZ:0,attack:false,block:false,dodge:false,skill:null,swap:false };
const TAU = Math.PI*2;
export const clamp=(n:number,a:number,b:number)=>Math.max(a,Math.min(b,n));
export const dist=(a:V2,b:V2)=>Math.hypot(a.x-b.x,a.z-b.z);
export const angleDelta=(a:number,b:number)=>((b-a+Math.PI)%TAU+TAU)%TAU-Math.PI;
const direction=(a:number):V2=>({x:Math.sin(a),z:Math.cos(a)});
const facingTo=(a:V2,b:V2)=>Math.atan2(b.x-a.x,b.z-a.z);
export function aimAt(actor:Actor,target:Actor):number {
  const weapon=weaponById(actor.build.weapons[actor.build.activeWeapon]);
  if(!weapon.shots)return facingTo(actor.pos,target.pos);
  const lead=Math.min(.9,weapon.windup+dist(actor.pos,target.pos)/weapon.projectileSpeed);
  const vx=clamp((target.pos.x-target.prev.x)*60,-6.2,6.2),vz=clamp((target.pos.z-target.prev.z)*60,-6.2,6.2);
  const sx=clamp((actor.pos.x-actor.prev.x)*60,-6.2,6.2),sz=clamp((actor.pos.z-actor.prev.z)*60,-6.2,6.2);
  return facingTo({x:actor.pos.x+sx*weapon.windup,z:actor.pos.z+sz*weapon.windup},{x:target.pos.x+vx*lead,z:target.pos.z+vz*lead});
}
const norm=(x:number,z:number):V2=>{const d=Math.hypot(x,z)||1;return{x:x/d,z:z/d};};
export function segmentDistance(a:V2,b:V2,p:V2):number {const dx=b.x-a.x,dz=b.z-a.z;const t=clamp(((p.x-a.x)*dx+(p.z-a.z)*dz)/(dx*dx+dz*dz||1),0,1);return Math.hypot(p.x-a.x-dx*t,p.z-a.z-dz*t);}
export function lineOfSight(w:World,a:V2,b:V2):boolean {return !w.obstacles.some(o=>segmentDistance(a,b,o)<o.r);}
export function makeActor(id:string,label:string,side:'player'|'enemy',build:Build,pos:V2):Actor {
  const maxHp=120+build.upgrades.vitality*12+(build.charm==='vigor'?18:0)+(build.armor==='heavy'?15:0);
  const style=buildStyle(build); const maxPoise=build.armor==='heavy'?80:build.armor==='light'?42:60;
  return {id,label,side,pos:{...pos},prev:{...pos},facing:side==='player'?Math.PI:0,hp:maxHp,maxHp,stamina:100,maxStamina:100,poise:maxPoise,maxPoise,build:copyBuild(build),state:'idle',queued:null,action:null,stateTime:0,invulnerable:0,flash:0,guarding:false,guardTime:0,combo:0,lastAttack:-10,dodgeDir:{x:0,z:0},cooldowns:{},statuses:{},ai:side==='enemy'?{nextDecision:.4,intent:{...IDLE},preferredRange:style==='distance'?9:2.5,style,reaction:.27,strafe:id.length%2?1:-1,lastContact:0,observedDamage:0}:null,metrics:{damageDealt:0,damageTaken:0,blocks:0,dodges:0,attacks:0,abilities:{}}};
}
export function makeWorld(mode:World['mode'],build:Build,enemyBuild:Build,label='The First Measure'):World {
  return {actors:[makeActor('player','You', 'player',build,{x:0,z:6}),makeActor('opponent',label,'enemy',enemyBuild,{x:0,z:-5})],projectiles:[],effects:[],events:[],time:0,tick:0,mode,result:'running',arenaRadius:14,obstacles:[],seed:173};
}
function emit(w:World,type:string,a:Actor,target?:Actor,value?:number,action?:string):void {w.events.push({tick:w.tick,type,actor:a.id,target:target?.id,value,action,x:a.pos.x,z:a.pos.z});if(w.events.length>1200)w.events.splice(0,120);}
export function effect(w:World,kind:string,a:V2,radius:number,color:number,ttl=.45,text?:string,angle?:number):void {if(w.effects.length>=80)w.effects.shift();w.effects.push({id:w.tick*100+w.effects.length,kind,x:a.x,z:a.z,radius,color,ttl,maxTtl:ttl,text,angle});}
const armorReduction=(a:Actor)=>a.build.armor==='heavy'?.18:a.build.armor==='balanced'?.08:0;
const power=(a:Actor)=>(1+a.build.upgrades.power*.06)*(a.build.charm==='edge'?1.08:1)*(a.statuses.focus>0?1.2:1);
const speed=(a:Actor)=>(a.build.armor==='light'?6.2:a.build.armor==='heavy'?4.9:5.6)*(a.statuses.slow>0?.55:1)*(a.statuses.haste>0?1.28:1);
function constrain(w:World,a:Actor):void {
  const radius=w.arenaRadius-.6,d=Math.hypot(a.pos.x,a.pos.z);if(d>radius){a.pos.x*=radius/d;a.pos.z*=radius/d;}
  for(const o of w.obstacles){const dx=a.pos.x-o.x,dz=a.pos.z-o.z,len=Math.hypot(dx,dz),min=o.r+.55;if(len<min){a.pos.x=o.x+(len>1e-6?dx/len:1)*min;a.pos.z=o.z+(len>1e-6?dz/len:0)*min;}}
}
function move(w:World,a:Actor,x:number,z:number):void {a.pos.x+=x;a.pos.z+=z;constrain(w,a);}
export function applyHit(w:World,source:Actor,target:Actor,damage:number,stagger:number,knockback:number,action:string,origin:V2=source.pos):boolean {
  if(target.hp<=0||target.invulnerable>0)return false;
  let amount=damage*power(source)*(1-armorReduction(target))*(target.statuses.ward>0?.62:1);
  const incoming=facingTo(target.pos,origin),front=Math.abs(angleDelta(target.facing,incoming))<1.3;
  if(target.guarding&&front&&target.stamina>0){
    const drain=Math.max(10,damage*.8)*(action==='warhammer'?2:1);target.stamina=Math.max(0,target.stamina-drain);target.metrics.blocks++;
    if(target.stamina>0){amount*=.17;stagger*=.1;effect(w,'guard',target.pos,1.1,0xa8dcf5,.3,'BLOCK');emit(w,'block',target,source,amount,action);}
    else {target.state='stagger';target.stateTime=.9;target.action=null;effect(w,'impact',target.pos,1.5,0xf4ba71,.55,'GUARD BREAK');}
  }
  if(target.statuses.riposte>0&&front){amount*=.15;source.state='stagger';source.stateTime=.85;source.action=null;target.statuses.riposte=0;emit(w,'parry',target,source,0,action);}
  amount=Math.min(target.hp,Math.max(1,amount)); target.hp=Math.max(0,target.hp-amount);target.poise-=stagger;target.flash=.14;
  source.metrics.damageDealt+=amount;target.metrics.damageTaken+=amount;
  if(knockback!==0){const push=norm(target.pos.x-origin.x,target.pos.z-origin.z),distance=dist(target.pos,origin);const displacement=knockback<0?-Math.min(-knockback,Math.max(0,distance-1.1)):knockback;move(w,target,push.x*displacement,push.z*displacement);}
  effect(w,'impact',target.pos,.7,source.side==='player'?0xeac788:0xf69c92,.35,String(Math.round(amount)));
  emit(w,'hit',source,target,amount,action);
  if(target.hp<=0){target.state='dead';target.action=null;target.guarding=false;emit(w,'defeat',source,target,0,action);}
  else if(target.poise<=0){target.state='stagger';target.stateTime=.65;target.action=null;target.poise=target.maxPoise;emit(w,'stagger',source,target,0,action);}
  return true;
}
function projectile(w:World,a:Actor,angle:number,damage:number,kind:string,speedValue=22,pierce=0,status?:string):void {
  if(w.projectiles.length>=64)return;
  const d=direction(angle),definition=a.action?.kind==='ability'?abilityById(a.action.id):weaponById(a.action?.id??a.build.weapons[a.build.activeWeapon]);
  const outward=Math.max(.01,definition.range-.65)/speedValue;
  const ttl=kind==='chakram'?outward*2+1.5:outward;
  w.projectiles.push({id:w.tick*100+w.projectiles.length,owner:a.id,x:a.pos.x+d.x*.65,z:a.pos.z+d.z*.65,px:a.pos.x,pz:a.pos.z,dx:d.x,dz:d.z,speed:speedValue,damage,radius:kind==='orb'?.3:.17,ttl,pierce,hitIds:[],kind,actionId:definition.id,color:definition.color,status,age:0});
  emit(w,'projectile-fired',a,undefined,damage,definition.id);
}
function radial(w:World,a:Actor,radius:number,damage:number,stagger=35,push=1.2,status?:string):void {
  for(const t of w.actors)if(t.side!==a.side&&dist(a.pos,t.pos)<=radius+.5&&lineOfSight(w,a.pos,t.pos)){
    if(applyHit(w,a,t,damage,stagger,push,a.action?.id||'radial')&&status)t.statuses[status]=3.5;
  }
}
function executeAbility(w:World,a:Actor,id:string):void {
  const ability=abilityById(id),aim=a.action?.facing??a.facing,dir=direction(aim);
  switch(id){
    case 'rush': {for(let i=0;i<12;i++)move(w,a,dir.x*.32,dir.z*.32);radial(w,a,1.8,ability.damage,40,.8);effect(w,'strike',a.pos,2,ability.color,.4,undefined,aim);break;}
    case 'mend': {const healed=Math.min(32,a.maxHp-a.hp);a.hp+=healed;effect(w,'heal',a.pos,1.7,ability.color,.8,'+'+Math.round(healed));emit(w,'heal',a,undefined,healed,id);break;}
    case 'nova': radial(w,a,ability.range,ability.damage,65,2);effect(w,'burst',a.pos,ability.range,ability.color,.7);break;
    case 'ward': a.statuses.ward=6;effect(w,'guard',a.pos,1.8,ability.color,.8,'WARD');break;
    case 'bolt': projectile(w,a,aim,ability.damage,'orb',17,1);break;
    case 'riposte': a.statuses.riposte=1.1;a.stamina=Math.min(a.maxStamina,a.stamina+10);effect(w,'guard',a.pos,1.3,ability.color,1.1,'COUNTER');break;
    case 'blink': {for(let i=0;i<16;i++)move(w,a,dir.x*.3,dir.z*.3);effect(w,'dodge',a.prev,1.5,ability.color,.5);break;}
    case 'tether': {const t=w.actors.filter(t=>t.side!==a.side&&t.hp>0&&dist(a.pos,t.pos)<ability.range&&Math.abs(angleDelta(aim,facingTo(a.pos,t.pos)))<.7&&lineOfSight(w,a.pos,t.pos)).sort((x,y)=>dist(a.pos,x.pos)-dist(a.pos,y.pos))[0];if(t&&applyHit(w,a,t,ability.damage,12,0,id)){t.statuses.slow=4;effect(w,'strike',t.pos,1,ability.color,1,'SNARED');}break;}
    case 'rupture': {const center={x:a.pos.x+dir.x*3,z:a.pos.z+dir.z*3};for(const t of w.actors)if(t.side!==a.side&&dist(center,t.pos)<2.5&&lineOfSight(w,a.pos,t.pos))applyHit(w,a,t,ability.damage,90,1.3,id);effect(w,'burst',center,2.5,ability.color,.7);break;}
    case 'volley': for(let i=-2;i<=2;i++)projectile(w,a,aim+i*.16,ability.damage,'arrow',21,0);break;
    case 'siphon': {let hit=false;for(const t of w.actors)if(t.side!==a.side&&dist(a.pos,t.pos)<ability.range&&lineOfSight(w,a.pos,t.pos))hit=applyHit(w,a,t,ability.damage,15,0,id)||hit;if(hit){const healed=Math.min(20,a.maxHp-a.hp);a.hp+=healed;emit(w,'heal',a,undefined,healed,id);}effect(w,'burst',a.pos,ability.range,ability.color,.6);break;}
    case 'frost': radial(w,a,ability.range,ability.damage,25,.2,'slow');effect(w,'burst',a.pos,ability.range,ability.color,.8);break;
    case 'focus': a.statuses.focus=7;effect(w,'ring',a.pos,1.4,ability.color,.7,'FOCUS');break;
    case 'haste': a.statuses.haste=6;a.stamina=Math.min(a.maxStamina,a.stamina+30);effect(w,'dodge',a.pos,1.6,ability.color,.6,'QUICKEN');break;
    case 'ember': for(let i=-1;i<=1;i++)projectile(w,a,aim+i*.15,ability.damage,'ember',13,0,'burn');break;
    case 'orbit': a.statuses.orbit=5;a.statuses.orbitPulse=.6;effect(w,'ring',a.pos,2.8,ability.color,.6);break;
  }
  emit(w,'ability-fired',a,undefined,undefined,id);
}
function startAction(w:World,a:Actor,intent:Intent):void {
  if(a.state!=='idle'||a.hp<=0)return;
  if(intent.swap){a.build.activeWeapon=a.build.activeWeapon===0?1:0;emit(w,'swap',a);}
  if(intent.dodge&&a.stamina>=22&&!(a.cooldowns.dodge>0)){
    a.stamina-=22;a.cooldowns.dodge=1;a.state='dodge';a.stateTime=.38;a.invulnerable=.23;
    a.dodgeDir=Math.hypot(intent.moveX,intent.moveZ)>.1?norm(intent.moveX,intent.moveZ):direction(a.facing);
    a.metrics.dodges++;a.guarding=false;emit(w,'dodge',a);effect(w,'dodge',a.pos,.9,0xc8e8f3,.3);return;
  }
  if(intent.skill!==null&&a.build.abilities[intent.skill]){
    const def=abilityById(a.build.abilities[intent.skill]);if((a.cooldowns[def.id]||0)>0||a.stamina<def.cost)return;
    a.stamina-=def.cost;a.cooldowns[def.id]=def.cooldown*(1-a.build.upgrades.haste*.04)*(a.build.charm==='focus'?.9:1);
    const committedFacing=def.id==='blink'&&Math.hypot(intent.moveX,intent.moveZ)>.1?Math.atan2(intent.moveX,intent.moveZ):a.facing;
    a.action={id:def.id,kind:'ability',elapsed:0,windup:def.windup,active:.05,recovery:def.recovery,facing:committedFacing,hitIds:[],fired:false,combo:0};
    a.state='windup';a.guarding=false;a.metrics.abilities[def.id]=(a.metrics.abilities[def.id]||0)+1;emit(w,'ability-start',a,undefined,undefined,def.id);return;
  }
  if(intent.attack&&!intent.block){const def=weaponById(a.build.weapons[a.build.activeWeapon]);if(a.stamina<def.cost)return;
    a.stamina-=def.cost;a.combo=w.time-a.lastAttack<1.5?(a.combo+1)%3:0;a.lastAttack=w.time;
    a.action={id:def.id,kind:'weapon',elapsed:0,windup:def.windup,active:def.active,recovery:def.recovery,facing:a.facing,hitIds:[],fired:false,combo:a.combo};a.state='windup';a.metrics.attacks++;emit(w,'attack-start',a,undefined,undefined,def.id);
  }
}
export function evaluateAI(w:World,a:Actor,target:Actor):Intent {
  const ai=a.ai!,d=dist(a.pos,target.pos),aim=aimAt(a,target),dir=norm(target.pos.x-a.pos.x,target.pos.z-a.pos.z);
  const damageContact=a.metrics.damageDealt+a.metrics.damageTaken;
  if(ai.lastContact===undefined||ai.observedDamage===undefined||damageContact!==ai.observedDamage){ai.lastContact=w.time;ai.observedDamage=damageContact;}
  const stalledFor=w.time-ai.lastContact;
  const active=weaponById(a.build.weapons[a.build.activeWeapon]),ranged=active.shots>0;
  const preferred=ranged?Math.min(active.range*.7,ai.style==='conduit'?6.5:9.5):Math.max(1.5,active.range-(ai.style==='edge'?.8:.3));
  ai.preferredRange=preferred;
  const approachLimit=ranged?preferred+.8:Math.min(preferred+.8,active.range);
  let approach=d>approachLimit?(ai.style==='bulwark'?.78:1):d<preferred-.8?-.75:0;
  if(a.stamina<22)approach=-.65;
  if(!lineOfSight(w,a.pos,target.pos))approach=.8;
  const strafe=ai.strafe*(d<12?(ai.style==='distance'?.58:ai.style==='bulwark'?.12:ai.style==='edge'?.22:.34):.12);
  const intent:Intent={...IDLE,aim,moveX:dir.x*approach-dir.z*strafe,moveZ:dir.z*approach+dir.x*strafe};
  const threat=target.action?(target.action.kind==='weapon'?weaponById(target.action.id).range:abilityById(target.action.id).range):0;
  const incoming=Boolean(target.action&&target.state==='windup'&&d<threat+1);
  if(incoming&&a.stamina>28){
    if(ai.style==='bulwark'||(w.tick+Math.floor(ai.nextDecision*17))%3===0)intent.block=true;
    else if(ai.style==='distance'||ai.style==='conduit')intent.dodge=true;
  }
  if(d<=active.range+.2&&!intent.block&&lineOfSight(w,a.pos,target.pos))intent.attack=true;
  let bestScore=0;
  for(let i=0;i<a.build.abilities.length;i++){
    const ab=abilityById(a.build.abilities[i]);
    const retreatBlink=ab.id==='blink'&&ranged&&d<Math.min(5.5,preferred-.8);
    if(a.cooldowns[ab.id]>0||a.stamina<ab.cost+8||(!retreatBlink&&d<ab.policy.minRange)||d>ab.policy.maxRange)continue;
    let score=0;
    if(ab.id==='mend')score=a.hp<a.maxHp*.6?90:0;
    else if(ab.id==='siphon')score=a.hp<a.maxHp*.8&&lineOfSight(w,a.pos,target.pos)?75:0;
    else if(ab.id==='ward')score=incoming&&!a.statuses.ward?65:0;
    else if(ab.id==='riposte')score=incoming&&!a.statuses.riposte?70:0;
    else if(ab.id==='focus')score=!a.statuses.focus?22:0;
    else if(ab.id==='haste')score=!a.statuses.haste&&(a.stamina<55||d>5)?25:0;
    else if(ab.id==='orbit')score=!a.statuses.orbit&&d<3.5?42:0;
    else if(ab.id==='blink')score=ranged?(retreatBlink?55:0):d>3.5?35:0;
    else if(ab.policy.role==='move')score=d>3.5?35:0;
    else if(lineOfSight(w,a.pos,target.pos)){
      const useful=ab.id==='frost'||ab.id==='tether'?!target.statuses.slow:ab.id==='ember'?!target.statuses.burn:true;
      score=useful?30+(target.state==='recover'?20:0):0;
    }
    if(score>bestScore){bestScore=score;intent.skill=i;}
  }
  if(intent.skill!==null){
    intent.attack=false;
    if(a.build.abilities[intent.skill]==='blink'&&ranged){intent.moveX=-dir.x;intent.moveZ=-dir.z;intent.dodge=false;intent.block=false;}
  }
  const alternate=weaponById(a.build.weapons[a.build.activeWeapon===0?1:0]);
  const swapForReach=d>active.range+1&&alternate.range>active.range+1;
  const fasterMelee=!ranged&&alternate.shots===0&&d<=alternate.range+.2&&alternate.windup<active.windup&&alternate.windup+alternate.active+alternate.recovery<=active.windup+active.active+active.recovery-.15;
  const swapForClose=d<2.3&&((ranged&&alternate.shots===0)||(active.kind==='halberd'&&alternate.kind==='hammer')||fasterMelee);
  if(a.state==='idle'&&(swapForReach||swapForClose)){intent.swap=true;intent.attack=false;intent.skill=null;}
  // A short movement-only attempt breaks circling or obstacle pinning, without an enrage bonus.
  if(stalledFor>=8&&(stalledFor-8)%4<1.25){
    const turn=ai.strafe*(Math.floor((stalledFor-8)/4)%2?-1:1),advance=lineOfSight(w,a.pos,target.pos)?(d>Math.min(active.range*.65,4)?.85:0):.35;
    intent.moveX=dir.x*advance-dir.z*turn;intent.moveZ=dir.z*advance+dir.x*turn;
    intent.attack=false;intent.skill=null;intent.swap=false;
  }
  return intent;
}

/** Ongoing burn is attributed, finite damage; evading prevents application, not an existing burn. */
function tickBurn(w:World,target:Actor,dt:number):void {
  const source=w.actors[Math.trunc(target.statuses.burnSource??-1)];
  const amount=Math.min(target.hp,3*dt*(source?power(source):1)*(1-armorReduction(target))*(target.statuses.ward>0?.62:1));
  if(amount<=0)return;
  target.hp=Math.max(0,target.hp-amount);target.metrics.damageTaken+=amount;
  if(source){source.metrics.damageDealt+=amount;emit(w,'burn',source,target,amount,'ember-burn');}
  if(target.hp<=0){target.state='dead';target.action=null;target.queued=null;target.guarding=false;if(source)emit(w,'defeat',source,target,0,'ember-burn');}
}
function updateActor(w:World,a:Actor,intent:Intent,dt:number):void {
  if(intent.skill!==null||intent.dodge||intent.swap)a.queued={skill:intent.skill,dodge:intent.dodge,swap:intent.swap,expires:w.time+.85};
  if(a.queued&&a.queued.expires<w.time)a.queued=null;
  if(a.queued?.dodge&&a.state==='recover'&&a.action&&a.action.elapsed>a.action.windup+a.action.active+a.action.recovery*.55){a.state='idle';a.action=null;}
  if(a.state==='idle'&&a.queued){intent={...intent,skill:a.queued.skill,dodge:a.queued.dodge,swap:a.queued.swap};a.queued=null;}
  a.prev={...a.pos};a.flash=Math.max(0,a.flash-dt);a.invulnerable=Math.max(0,a.invulnerable-dt);
  if(a.hp<=0)return;
  for(const key in a.cooldowns)a.cooldowns[key]=Math.max(0,a.cooldowns[key]-dt);
  const burning=a.statuses.burn||0;
  for(const key in a.statuses)if(key!=='burnSource')a.statuses[key]=Math.max(0,a.statuses[key]-dt);
  if(burning>0)tickBurn(w,a,Math.min(dt,burning));
  if(a.hp<=0)return;
  if(a.statuses.orbit>0&&a.statuses.orbitPulse<=0){a.statuses.orbitPulse=.6;radial(w,a,2.8,8,8,.1);effect(w,'ring',a.pos,2.8,0xb99eee,.35);}
  a.stamina=Math.min(a.maxStamina,a.stamina+dt*(a.action?10:a.guarding?12:25)*(a.build.charm==='flow'?1.2:1));
  a.poise=Math.min(a.maxPoise,a.poise+dt*9);
  if(a.state==='stagger'){a.stateTime-=dt;if(a.stateTime<=0)a.state='idle';a.guarding=false;return;}
  if(a.state==='dodge'){move(w,a,a.dodgeDir.x*12*dt,a.dodgeDir.z*12*dt);a.stateTime-=dt;if(a.stateTime<=0)a.state='idle';return;}
  if(!a.action||a.state==='recover'){const desired=intent.aim??(Math.hypot(intent.moveX,intent.moveZ)>.1?Math.atan2(intent.moveX,intent.moveZ):a.facing);a.facing+=clamp(angleDelta(a.facing,desired),-9*dt,9*dt);}
  a.guarding=intent.block&&!a.action&&a.stamina>0;a.guardTime=a.guarding?a.guardTime+dt:0;
  const magnitude=Math.min(1,Math.hypot(intent.moveX,intent.moveZ)),v=norm(intent.moveX,intent.moveZ);
  const motion=speed(a)*dt*magnitude*(a.action?.kind==='weapon'?(weaponById(a.action.id).shots?.8:.42):a.action?.kind==='ability'?.3:a.guarding?.48:1);
  move(w,a,v.x*motion,v.z*motion);
  startAction(w,a,intent);
  const action=a.action;if(!action)return;
  action.elapsed+=dt;
  if(action.elapsed<action.windup){a.state='windup';return;}
  if(action.elapsed<=action.windup+action.active){a.state='active';
    if(action.kind==='ability'){if(!action.fired){action.fired=true;executeAbility(w,a,action.id);}}
    else {const def=weaponById(action.id);
      if(def.shots){
        for(let i=0;i<def.shots;i++){
          const key='shot:'+i,delay=def.kind==='repeater'?i*.12:0;
          if(action.elapsed-action.windup+1e-8<delay||action.hitIds.includes(key))continue;
          action.hitIds.push(key);projectile(w,a,action.facing+(i-(def.shots-1)/2)*.025,def.damage,def.kind,def.projectileSpeed,def.pierce);
        }
        action.fired=action.hitIds.filter(id=>id.startsWith('shot:')).length===def.shots;
      }
      else {
        if(!action.fired&&def.kind==='pike'){const dv=direction(action.facing);for(let i=0;i<4;i++)move(w,a,dv.x*.2,dv.z*.2);}
        const hitPhase=def.kind==='twin'?Math.min(1,Math.floor((action.elapsed-action.windup)/action.active*2)):0;
        for(const target of w.actors){const hitKey=target.id+':'+hitPhase;
          if(target.side===a.side||action.hitIds.includes(hitKey)||!lineOfSight(w,a.pos,target.pos))continue;
          const reach=def.range+(def.kind==='blade'&&action.combo===2?.35:0);
          if(dist(a.pos,target.pos)>reach+.45||Math.abs(angleDelta(action.facing,facingTo(a.pos,target.pos)))>def.arc/2+.15)continue;
          let modifier=def.kind==='blade'&&action.combo===2?1.25:1;
          if(def.kind==='rapier'&&target.state==='recover')modifier*=1.55;
          if(def.kind==='halberd'){const spacing=dist(a.pos,target.pos);modifier*=spacing>=2.6?1.25:spacing<1.8?.55:1;}
          action.hitIds.push(hitKey);applyHit(w,a,target,def.damage*modifier,def.stagger,def.knockback,action.id);
        }
        if(!action.fired){action.fired=true;effect(w,'strike',a.pos,def.range,def.color,.22,undefined,action.facing);}
      }
    }
  } else if(action.elapsed<action.windup+action.active+action.recovery)a.state='recover';else {a.action=null;a.state='idle';}
}
function updateProjectiles(w:World,dt:number):void {
  for(const p of w.projectiles){
    const travelTime=Math.min(dt,Math.max(0,p.ttl));p.ttl-=dt;p.age+=travelTime;p.px=p.x;p.pz=p.z;
    const owner=w.actors.find(a=>a.id===p.owner);if(!owner||travelTime<=0){p.ttl=0;continue;}
    if(p.kind==='chakram'&&p.age>=(weaponById('chakram').range-.65)/p.speed){
      if(!p.returning){p.returning=true;p.hitIds=[];p.pierce=weaponById('chakram').pierce;}
      const dv=norm(owner.pos.x-p.x,owner.pos.z-p.z);p.dx=dv.x;p.dz=dv.z;
      if(dist(owner.pos,p)<.6){p.ttl=0;continue;}
    }
    p.x+=p.dx*p.speed*travelTime;p.z+=p.dz*p.speed*travelTime;
    if(w.obstacles.some(o=>segmentDistance({x:p.px,z:p.pz},p,o)<o.r+p.radius)){p.ttl=0;continue;}
    for(const a of w.actors){
      if(a.side===owner.side||p.hitIds.includes(a.id)||a.hp<=0||(p.kind==='chakram'&&p.pierce<0))continue;
      if(segmentDistance({x:p.px,z:p.pz},p,a.pos)<.55+p.radius){
        p.hitIds.push(a.id);const weapon=WEAPONS.find(item=>item.id===p.actionId);const hit=applyHit(w,owner,a,p.damage,weapon?.stagger??18,weapon?.knockback??.18,p.actionId??p.kind,{x:p.px,z:p.pz});
        if(hit&&p.status){a.statuses[p.status]=4;if(p.status==='burn')a.statuses.burnSource=w.actors.indexOf(owner);}
        if(p.pierce--<=0&&p.kind!=='chakram'){p.ttl=0;break;}
      }
    }
    if(Math.hypot(p.x,p.z)>w.arenaRadius+2&&p.kind!=='chakram')p.ttl=0;
  }
  w.projectiles=w.projectiles.filter(p=>p.ttl>0);
}
export function stepWorld(w:World,playerIntent:Intent,dt=1/60):void {
  if(w.result!=='running')return;w.time+=dt;w.tick++;
  if(w.mode==='realm')playerIntent={...IDLE,moveX:playerIntent.moveX,moveZ:playerIntent.moveZ,aim:playerIntent.aim};
  for(const e of w.effects)e.ttl-=dt;w.effects=w.effects.filter(e=>e.ttl>0);
  const player=w.actors[0];
  for(const a of w.actors){let intent=a.side==='player'?playerIntent:IDLE;
    if(a.ai){if(w.time>=a.ai.nextDecision){a.ai.intent=evaluateAI(w,a,player);a.ai.nextDecision=w.time+a.ai.reaction;}intent=a.ai.intent;}
    updateActor(w,a,intent,dt);
    if(a.ai){a.ai.intent={...a.ai.intent,skill:null,swap:false,dodge:false};}
  }
  for(let i=0;i<w.actors.length;i++)for(let j=i+1;j<w.actors.length;j++){const a=w.actors[i],b=w.actors[j];if(a.hp<=0||b.hp<=0)continue;const d=dist(a.pos,b.pos);if(d<1.1){const n=norm(a.pos.x-b.pos.x||.01,a.pos.z-b.pos.z);move(w,a,n.x*(1.1-d)/2,n.z*(1.1-d)/2);move(w,b,-n.x*(1.1-d)/2,-n.z*(1.1-d)/2);}}
  updateProjectiles(w,dt);
  if(w.mode!=='realm'){if(player.hp<=0)w.result='defeat';else if(w.actors.filter(a=>a.side==='enemy').every(a=>a.hp<=0))w.result='victory';}
}
export function summarizeCombat(w:World):{seconds:number;result:string;actors:Array<{id:string;hp:number;metrics:Actor['metrics']}>} {return{seconds:Math.round(w.time*10)/10,result:w.result,actors:w.actors.map(a=>({id:a.id,hp:Math.round(a.hp*10)/10,metrics:structuredClone(a.metrics)}))};}
