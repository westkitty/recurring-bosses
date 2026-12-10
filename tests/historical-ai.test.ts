import { describe, expect, it } from 'vitest';
import type { Intent, World } from '../src/types';
import { abilityById, copyBuild, freshBuild, PRESETS, weaponById } from '../src/data';
import { angleDelta, applyHit, dist, evaluateAI, IDLE, lineOfSight, makeWorld, stepWorld } from '../src/combat';
import { validateChampion } from '../src/inheritance';
import { validateSave } from '../src/save';
import actualSaveText from '../docs/evidence/phase3-actual-save.json?raw';

// Deterministic policy/executor fixtures. These do not replace actual browser campaign proof.
const saved = validateSave(JSON.parse(actualSaveText));
const firstChampion = saved.champions[0];

function advance(w:World,seconds:number,intent:Intent=IDLE):void {
  for(let i=0;i<Math.ceil(seconds*60);i++)stepWorld(w,intent);
}

function historicalWorld(spacing=5):World {
  const w=makeWorld('exhibition',freshBuild(),firstChampion.build),[p,e]=w.actors;
  p.pos={x:0,z:0};p.prev={...p.pos};e.pos={x:0,z:-spacing};e.prev={...e.pos};
  e.ai!.nextDecision=0;
  return w;
}

function deferAbilities(w:World):void {
  for(const id of w.actors[1].build.abilities)w.actors[1].cooldowns[id]=100;
}

describe('historical champion identity and autonomous policy',()=>{
  it('accepts the actual phase-three save unchanged and preserves its exact source build',()=>{
    const original=JSON.stringify(saved),w=historicalWorld(),[p,e]=w.actors;
    expect(firstChampion.fingerprint).toBe('champion-v1-cb8dbd3cf6bd2aad');
    expect(firstChampion.build).toEqual({weapons:['longsword','chain-lash'],activeWeapon:0,abilities:['rush','mend','nova','ward'],armor:'balanced',charm:'vigor',upgrades:{power:1,vitality:1,haste:1}});
    expect(Object.isFrozen(firstChampion.build)).toBe(true);
    expect(e.build).toEqual(firstChampion.build);expect(e.build).not.toBe(firstChampion.build);
    expect(e.maxHp).toBe(150);expect(e.maxStamina).toBe(100);expect(e.maxPoise).toBe(60);
    advance(w,6,{...IDLE,block:true,aim:Math.PI});
    expect(e.metrics.attacks+Object.values(e.metrics.abilities).reduce((a,b)=>a+b,0)).toBeGreaterThan(0);
    expect(p.hp).toBeLessThanOrEqual(p.maxHp);
    expect(JSON.stringify(saved)).toBe(original);
    expect(validateChampion(firstChampion).fingerprint).toBe(firstChampion.fingerprint);
  });

  it('bases live decisions on current state rather than recorded input or the event log',()=>{
    const recorded=historicalWorld(),withoutEvents=historicalWorld();
    for(let i=0;i<300;i++){
      stepWorld(recorded,IDLE);stepWorld(withoutEvents,IDLE);withoutEvents.events=[];
    }
    const state=(w:World)=>w.actors.map(a=>({pos:a.pos,hp:a.hp,stamina:a.stamina,state:a.state,action:a.action,build:a.build,metrics:a.metrics,ai:a.ai}));
    expect(state(withoutEvents)).toEqual(state(recorded));
    expect(recorded.events.length).toBeGreaterThan(0);expect(withoutEvents.events).toHaveLength(0);
  });

  it('waits for the reaction clock before observing a changed target',()=>{
    const w=historicalWorld(2),e=w.actors[1];deferAbilities(w);e.ai!.nextDecision=.4;
    const initial={...e.pos};advance(w,.35);
    expect(e.pos).toEqual(initial);expect(e.metrics.attacks).toBe(0);
    advance(w,.1);expect(e.metrics.attacks).toBe(1);
    const oldAim=e.ai!.intent.aim,nextDecision=e.ai!.nextDecision,committed=e.action!.facing;
    w.actors[0].pos={x:5,z:0};advance(w,.1);
    expect(e.ai!.intent.aim).toBe(oldAim);expect(e.ai!.nextDecision).toBe(nextDecision);
    expect(e.action!.facing).toBe(committed);
    advance(w,.17);expect(e.ai!.intent.aim).not.toBe(oldAim);
    expect(e.ai!.reaction).toBe(.27);
  });
});

describe('legal historical weapon choices',()=>{
  it('uses the chain at distance and switches to the faster longsword at contact',()=>{
    const w=historicalWorld(5),[p,e]=w.actors;deferAbilities(w);
    stepWorld(w,IDLE);expect(e.build.activeWeapon).toBe(1);expect(e.action).toBeNull();
    p.pos={x:e.pos.x,z:e.pos.z+2};e.ai!.nextDecision=w.time;
    stepWorld(w,IDLE);expect(e.build.activeWeapon).toBe(0);
    expect(w.events.filter(event=>event.actor===e.id&&event.type==='swap')).toHaveLength(2);
    expect(firstChampion.build.activeWeapon).toBe(0);
  });

  it('retains either melee weapon in the hysteresis band',()=>{
    for(const slot of [0,1] as const){
      const w=historicalWorld(3),e=w.actors[1];deferAbilities(w);e.build.activeWeapon=slot;
      expect(evaluateAI(w,e,w.actors[0]).swap).toBe(false);
    }
  });

  it('does not switch or retarget an already committed chain attack',()=>{
    const w=historicalWorld(2),e=w.actors[1],def=weaponById('chain-lash');deferAbilities(w);
    e.build.activeWeapon=1;e.state='windup';
    e.action={id:def.id,kind:'weapon',elapsed:0,windup:def.windup,active:def.active,recovery:def.recovery,facing:0,hitIds:[],fired:false,combo:0};
    expect(evaluateAI(w,e,w.actors[0]).swap).toBe(false);
    advance(w,.2);expect(e.build.activeWeapon).toBe(1);expect(e.action?.id).toBe('chain-lash');expect(e.action?.facing).toBe(0);
  });

  it('preserves ranged-to-melee and halberd-to-hammer swaps without changing the edge opening',()=>{
    for(const [build,opening,expected] of [[freshBuild(),1,0],[copyBuild(PRESETS.bulwark),1,0],[copyBuild(PRESETS.edge),0,0]] as const){
      build.activeWeapon=opening;
      const w=makeWorld('practice',freshBuild(),build),[p,e]=w.actors;p.pos={x:0,z:0};e.pos={x:0,z:-2};e.ai!.nextDecision=0;deferAbilities(w);
      stepWorld(w,IDLE);expect(e.build.activeWeapon).toBe(expected);
    }
  });
});

function blinkWorld(blocked=false):World {
  const build=freshBuild();build.weapons=['recurve','recurve'];build.abilities=['blink'];build.charm='focus';build.upgrades.haste=1;
  const w=makeWorld('practice',build,build),[p,e]=w.actors;
  p.pos={x:0,z:2};p.prev={...p.pos};e.pos={x:0,z:-2};e.prev={...e.pos};e.ai!.nextDecision=0;
  if(blocked)w.obstacles=[{x:0,z:4,r:.5},{x:0,z:-4,r:.5}];
  return w;
}

describe('directional retreat uses the shared ability executor',()=>{
  it('pays the same blink cost and cooldown while committing both sides to their requested movement',()=>{
    const w=blinkWorld(),[p,e]=w.actors,def=abilityById('blink');
    stepWorld(w,{...IDLE,moveZ:1,skill:0,aim:Math.PI});
    expect(p.action?.id).toBe('blink');expect(e.action?.id).toBe('blink');
    expect(p.stamina).toBe(100-def.cost);expect(e.stamina).toBe(p.stamina);
    expect(p.cooldowns.blink).toBeCloseTo(def.cooldown*.96*.9);expect(e.cooldowns.blink).toBe(p.cooldowns.blink);
    expect(Math.abs(angleDelta(p.action!.facing,0))).toBeLessThan(.001);
    expect(Math.abs(angleDelta(e.action!.facing,Math.PI))).toBeLessThan(.001);
    const committed=e.action!.facing;advance(w,.2,{...IDLE,moveZ:-1,aim:0});
    expect(p.pos.z).toBeGreaterThan(6);expect(e.pos.z).toBeLessThan(-6);
    expect(e.action?.facing).toBe(committed);expect(p.invulnerable).toBe(0);expect(e.invulnerable).toBe(0);
  });

  it('keeps retreat collision and cooldown enforcement identical for player and opponent',()=>{
    const w=blinkWorld(true),[p,e]=w.actors;
    stepWorld(w,{...IDLE,moveZ:1,skill:0,aim:Math.PI});advance(w,.25,IDLE);
    expect(p.pos.z).toBeLessThanOrEqual(2.95+.001);expect(e.pos.z).toBeGreaterThanOrEqual(-2.95-.001);
    expect(p.metrics.abilities.blink).toBe(1);expect(e.metrics.abilities.blink).toBe(1);
    advance(w,.3,IDLE);stepWorld(w,{...IDLE,skill:0});
    expect(p.metrics.abilities.blink).toBe(1);expect(e.metrics.abilities.blink).toBe(1);
    expect(p.hp).toBe(p.maxHp);expect(e.hp).toBe(e.maxHp);
    const depleted=blinkWorld();for(const actor of depleted.actors)actor.stamina=0;
    stepWorld(depleted,{...IDLE,skill:0,moveZ:1});
    expect(depleted.actors.every(actor=>actor.action===null&&!actor.cooldowns.blink)).toBe(true);
  });
});

describe('bounded positioning after a lack of damage contact',()=>{
  it('moves a stalled actor around an obstruction using ordinary collision-limited movement',()=>{
    const w=historicalWorld(3.55),[p,e]=w.actors;deferAbilities(w);e.build.activeWeapon=1;
    w.obstacles=[{x:0,z:-2,r:1}];w.time=7.9;e.ai!.nextDecision=w.time;e.ai!.lastContact=0;e.ai!.observedDamage=0;
    expect(lineOfSight(w,e.pos,p.pos)).toBe(false);
    const start={...e.pos},health=[p.hp,e.hp],build=JSON.stringify(e.build);
    advance(w,1.1);
    expect(dist(start,e.pos)).toBeGreaterThan(1);expect(Math.abs(e.pos.x)).toBeGreaterThan(1);
    expect(dist(e.pos,w.obstacles[0])).toBeGreaterThanOrEqual(1.55-.001);
    expect(Math.hypot(e.pos.x,e.pos.z)).toBeLessThanOrEqual(w.arenaRadius-.6+.001);
    expect([p.hp,e.hp]).toEqual(health);expect(JSON.stringify(e.build)).toBe(build);
    expect(e.metrics.damageDealt).toBe(0);expect(e.metrics.damageTaken).toBe(0);
    expect(e.ai!.intent.attack).toBe(false);expect(e.ai!.intent.skill).toBeNull();
  });

  it('bounds the positioning interval and resets the contact clock only after actual damage',()=>{
    const w=historicalWorld(3),[p,e]=w.actors;deferAbilities(w);e.build.activeWeapon=1;
    w.time=8.2;e.ai!.lastContact=0;e.ai!.observedDamage=0;
    expect(evaluateAI(w,e,p).attack).toBe(false);
    e.metrics.attacks++;evaluateAI(w,e,p);expect(e.ai!.lastContact).toBe(0);
    w.time=9.6;expect(evaluateAI(w,e,p).attack).toBe(true);
    w.time=12.2;expect(evaluateAI(w,e,p).attack).toBe(false);
    applyHit(w,p,e,5,0,0,'fixture-contact');evaluateAI(w,e,p);
    expect(e.ai!.lastContact).toBe(w.time);expect(e.ai!.observedDamage).toBe(e.metrics.damageTaken);
    expect(evaluateAI(w,e,p).attack).toBe(true);
  });

  it('initializes absent transient contact fields without changing a saved build',()=>{
    const w=historicalWorld(3),e=w.actors[1];deferAbilities(w);e.build.activeWeapon=1;w.time=20;
    delete e.ai!.lastContact;delete e.ai!.observedDamage;
    const before=JSON.stringify(e.build);evaluateAI(w,e,w.actors[0]);
    expect(e.ai!.lastContact).toBe(20);expect(e.ai!.observedDamage).toBe(0);expect(JSON.stringify(e.build)).toBe(before);
  });
});
