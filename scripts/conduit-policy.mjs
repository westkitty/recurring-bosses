/** Browser acceptance controller: ordinary held keys and pulses only; never imported by the game. */
import {weaponById,abilityById} from '../src/data.ts';

export function makePolicy(config={}){
 const cfg={range:7.5,width:1.2,strafe:true,guard:true,dodge:true,heal:.78,ward:true,attackClose:true,...config};
 let side=-1,lastPulse=-100;
 return w=>{
  const [p,e]=w.actors,d=Math.hypot(p.pos.x-e.pos.x,p.pos.z-e.pos.z),r=Math.hypot(p.pos.x,p.pos.z);
  const weapon=weaponById(p.build.weapons[p.build.activeWeapon]);
  const ranged=weapon.shots>0,ready=p.state==='idle',canQueue=ready||(p.state==='recover'&&p.action&&p.action.elapsed>p.action.windup+p.action.active+p.action.recovery*.55);
  const output={held:[],pulse:[],why:[]};
  const use=id=>{const slot=p.build.abilities.indexOf(id),ab=slot<0?null:abilityById(id);return ab&&!(p.cooldowns[id]>0)&&p.stamina>=ab.cost?String(slot+1):null;};
  const pulse=(key,reason)=>{if(!key||w.time-lastPulse<.22)return false;output.pulse.push(key);output.why.push(reason);lastPulse=w.time;return true;};
  const preferred=ranged?cfg.range:Math.max(1.5,weapon.range-.65);
  let z=d>preferred+cfg.width?-1:d<preferred-cfg.width?1:0;
  let x=cfg.strafe?side:0;
  if(r>10.5){
   const yaw=Math.atan2(p.pos.x-e.pos.x,p.pos.z-e.pos.z),rightInward=-p.pos.x*Math.cos(yaw)+p.pos.z*Math.sin(yaw);
   if(Math.abs(rightInward)>.8)side=Math.sign(rightInward);
   x=side;if(z>0)z=0;
  }
  const threat=e.action?(e.action.kind==='weapon'?weaponById(e.action.id):abilityById(e.action.id)):null;
  const enemyMelee=!!threat&&(!(threat.shots>0))&&e.action.kind==='weapon';
  const remaining=e.action?e.action.windup-e.action.elapsed:Infinity;
  const incoming=e.state==='windup'&&d<(threat?.range??0)+1&&(enemyMelee||e.action?.kind==='ability');
  const projectileDanger=w.projectiles.some(pr=>{
   if(pr.owner===p.id)return false;
   const tx=p.pos.x-pr.x,tz=p.pos.z-pr.z,along=tx*pr.dx+tz*pr.dz;
   const across=Math.abs(tx*pr.dz-tz*pr.dx);
   return along>0&&along<pr.speed*.32&&across<.9;
  });
  const imminent=(incoming&&remaining<.25)||projectileDanger;
  if(cfg.mode==='melee'){x=incoming?side:0;z=d>weapon.range-.5?-1:d<1.5?1:0;}
  // Browser input arrives between simulation steps. Reserve the actual healing
  // cost instead of spending every newly recovered point while trying to escape.
  const healCost=p.build.abilities.includes('mend')?abilityById('mend').cost:0;
  const needsHealing=healCost>0&&!(p.cooldowns.mend>0)&&p.hp<p.maxHp*cfg.heal;
  if(needsHealing&&d<6.5)z=1;
  if(!p.queued&&canQueue){
   if(cfg.chain&&((ranged&&d<5.3)||(!ranged&&d>7.5))){pulse('q','range swap');}
   else if(cfg.openingBow&&weapon.shots===0&&w.time<1.5){pulse('q','opening bow');}
   else if(cfg.ward&&use('ward')&&!(p.statuses.ward>0)&&(d>5||incoming||p.hp<p.maxHp*.75)){pulse(use('ward'),'ward');}
   else if(needsHealing&&use('mend')&&(d>3.2||p.statuses.ward>0||e.state==='recover'||e.state==='stagger')){pulse(use('mend'),'mend');}
   else if(cfg.dodge&&imminent&&p.stamina>=22+(needsHealing?healCost:0)&&!(p.cooldowns.dodge>0)){z=1;x=side;pulse('Shift','evade');}
   else if(!needsHealing&&use('nova')&&d<3.5){pulse(use('nova'),'nova');}
   else if(!needsHealing&&cfg.spells&&use('orbit')&&d<3.4&&!p.statuses.orbit){pulse(use('orbit'),'orbit');}
   else if(!needsHealing&&cfg.spells&&use('ember')&&d>3&&d<8&&!e.statuses.burn){pulse(use('ember'),'ember');}
   else if(!needsHealing&&cfg.spells&&use('bolt')&&d>3&&d<12){pulse(use('bolt'),'bolt');}
   else if(use('haste')&&!p.statuses.haste&&(p.stamina<65||d<4)){pulse(use('haste'),'haste');}
   else if(cfg.rush&&use('rush')&&d>2.3&&d<5){pulse(use('rush'),'rush');}
  }
  const guarding=cfg.guard&&ready&&imminent&&!output.pulse.length;
  if(guarding)output.held.push('r');
  const recovery=e.state==='recover'||e.state==='stagger';
  const safeAttack=cfg.mode==='melee'?(recovery||(!incoming&&!e.statuses.riposte&&d>2.5)):(!imminent||!ready);
  if(!needsHealing&&!guarding&&!output.pulse.length&&!(e.statuses.riposte>0)&&d<weapon.range+.2&&p.stamina>weapon.cost+(cfg.reserve??10)&&safeAttack&&(cfg.attackClose||d>2.5))output.held.push('Space');
  if(x)output.held.push(x<0?'a':'d');if(z)output.held.push(z<0?'w':'s');
  return output;
 };
}
