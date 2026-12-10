import { describe, it, expect } from 'vitest';
import type { Actor, Build, Intent, World } from '../src/types';
import { ABILITIES, BASELINES, PRESETS, WEAPONS, abilityById, buildStyle, freshBuild, weaponById } from '../src/data';
import { IDLE, applyHit, dist, evaluateAI, makeActor, makeWorld, stepWorld } from '../src/combat';

function arena(weapon='longsword', spacing=2):World {
  const build=freshBuild();build.weapons=[weapon,weapon];build.activeWeapon=0;
  const w=makeWorld('practice',build,freshBuild());
  const [p,e]=w.actors;p.pos={x:0,z:0};p.prev={...p.pos};p.facing=Math.PI;
  e.ai=null;e.pos={x:0,z:-spacing};e.prev={...e.pos};e.facing=0;
  return w;
}
function advance(w:World,seconds:number,intent:Intent=IDLE):void {for(let i=0;i<Math.ceil(seconds*60);i++)stepWorld(w,intent);}
function strike(w:World):void {stepWorld(w,{...IDLE,attack:true,aim:Math.PI});}
function extraEnemy(w:World,id:string,x:number,z:number):Actor {
  const e=makeActor(id,id,'enemy',freshBuild(),{x,z});e.ai=null;w.actors.push(e);return e;
}
function hits(w:World,action?:string){return w.events.filter(event=>event.type==='hit'&&event.actor==='player'&&(!action||event.action===action));}

// These are isolated deterministic executor fixtures, not browser campaign evidence.
describe('usable combat catalogue',()=>{
  it('defines twelve weapons, sixteen inherited abilities and four distinct baseline builds',()=>{
    expect(WEAPONS).toHaveLength(12);expect(new Set(WEAPONS.map(w=>w.id)).size).toBe(12);
    expect(ABILITIES).toHaveLength(16);expect(new Set(ABILITIES.map(a=>a.id)).size).toBe(16);
    expect(BASELINES).toHaveLength(4);
    for(const baseline of BASELINES){
      expect(buildStyle(baseline.build)).toBe(baseline.id);
      expect(baseline.build).not.toBe(PRESETS[baseline.id]);
      baseline.build.weapons.forEach(id=>expect(weaponById(id)).toBeDefined());
      expect(baseline.build.abilities).toHaveLength(4);
      baseline.build.abilities.forEach(id=>expect(abilityById(id).policy.treatment.length).toBeGreaterThan(25));
    }
    for(const ability of ABILITIES){expect(ability.cost).toBeGreaterThan(0);expect(ability.cooldown).toBeGreaterThan(0);expect(ability.windup).toBeGreaterThan(0);expect(ability.policy.treatment).not.toMatch(/excluded|unsupported/i);}
  });

  for(const weapon of WEAPONS){
    it(`${weapon.name} has legal cost, windup and a damaging execution`,()=>{
      const w=arena(weapon.id,weapon.id==='pike'?3.6:weapon.shots?5:1.6),p=w.actors[0],e=w.actors[1];
      p.stamina=0;strike(w);expect(p.action).toBeNull();
      p.stamina=100;strike(w);expect(p.stamina).toBeCloseTo(100-weapon.cost);expect(p.state).toBe('windup');
      expect(e.hp).toBe(e.maxHp);
      advance(w,2.5);expect(p.metrics.attacks).toBe(1);expect(p.metrics.damageDealt).toBeGreaterThan(0);expect(e.hp).toBeLessThan(e.maxHp);
    });
  }

  const spacing:Record<string,number>={rush:4.5,mend:8,nova:2,ward:8,bolt:5,riposte:2,blink:8,tether:5,rupture:3,volley:5,siphon:2,frost:2,focus:8,haste:8,ember:5,orbit:2};
  const damages=new Set(['rush','nova','bolt','tether','rupture','volley','siphon','frost','ember','orbit']);
  for(const ability of ABILITIES){
    it(`${ability.name} executes its actual effect and obeys cost/cooldown`,()=>{
      const w=arena('longsword',spacing[ability.id]),p=w.actors[0],e=w.actors[1];p.build.abilities=[ability.id];p.hp=70;
      p.stamina=0;stepWorld(w,{...IDLE,skill:0});expect(p.action).toBeNull();expect(p.metrics.abilities[ability.id]).toBeUndefined();
      p.stamina=100;stepWorld(w,{...IDLE,skill:0,aim:Math.PI});expect(p.stamina).toBeCloseTo(100-ability.cost);expect(p.cooldowns[ability.id]).toBeCloseTo(ability.cooldown);expect(p.state).toBe('windup');
      advance(w,ability.id==='riposte'?.35:2.5);
      expect(w.events.filter(event=>event.type==='ability-fired'&&event.actor==='player'&&event.action===ability.id)).toHaveLength(1);
      if(damages.has(ability.id))expect(p.metrics.damageDealt).toBeGreaterThan(0);
      switch(ability.id){
        case 'rush': expect(p.pos.z).toBeLessThan(-3);break;
        case 'mend': expect(p.hp).toBe(102);break;
        case 'nova': expect(dist(p.pos,e.pos)).toBeGreaterThan(3.8);break;
        case 'ward': expect(p.statuses.ward).toBeGreaterThan(3);break;
        case 'riposte': expect(p.statuses.riposte).toBeGreaterThan(.5);break;
        case 'blink': expect(p.pos.z).toBeCloseTo(-4.8);expect(p.invulnerable).toBe(0);break;
        case 'tether': expect(e.statuses.slow).toBeGreaterThan(1);break;
        case 'rupture': expect(w.events.some(event=>event.type==='stagger'&&event.target===e.id)).toBe(true);break;
        case 'volley': expect(w.events.filter(event=>event.type==='projectile-fired'&&event.actor==='player'&&event.action==='volley')).toHaveLength(5);break;
        case 'siphon': expect(p.hp).toBe(90);break;
        case 'frost': expect(e.statuses.slow).toBeGreaterThan(1);break;
        case 'focus': expect(p.statuses.focus).toBeGreaterThan(4);break;
        case 'haste': expect(p.statuses.haste).toBeGreaterThan(3);expect(p.stamina).toBe(100);break;
        case 'ember': expect(e.statuses.burn).toBeGreaterThan(0);expect(e.statuses.burnSource).toBe(0);break;
        case 'orbit': expect(p.statuses.orbit).toBeGreaterThan(2);expect(p.metrics.damageDealt).toBeGreaterThan(15);break;
      }
      p.stamina=100;stepWorld(w,{...IDLE,skill:0});expect(p.metrics.abilities[ability.id]).toBe(1);
    });
  }
});

describe('mechanically distinct weapon rules',()=>{
  it('the longsword chain empowers its third cut',()=>{
    const w=arena('longsword',1.6);
    for(let i=0;i<3;i++){strike(w);advance(w,.7);}
    const damage=hits(w,'longsword').map(event=>event.value!);expect(damage).toHaveLength(3);expect(damage[1]).toBeCloseTo(damage[0]);expect(damage[2]).toBeCloseTo(damage[0]*1.25);
  });
  it('rapier punishes recovery without granting the bonus against an idle target',()=>{
    const idle=arena('rapier'),recover=arena('rapier'),e=recover.actors[1];
    e.state='recover';e.action={id:'greatblade',kind:'weapon',elapsed:.9,windup:.58,active:.22,recovery:2,facing:0,hitIds:[],fired:true,combo:0};
    strike(idle);strike(recover);advance(idle,.4);advance(recover,.4);
    expect(recover.actors[0].metrics.damageDealt).toBeCloseTo(idle.actors[0].metrics.damageDealt*1.55);
  });
  it('a narrow thrust misses an offset target while a broad cleave reaches multiple targets',()=>{
    const rapier=arena('rapier');rapier.actors[1].pos={x:1,z:-2};strike(rapier);advance(rapier,1);expect(hits(rapier)).toHaveLength(0);
    const great=arena('greatblade');great.actors[1].pos={x:1,z:-2};const second=extraEnemy(great,'second',-1.8,-1.6);strike(great);advance(great,1);
    expect(great.actors[1].hp).toBeLessThan(great.actors[1].maxHp);expect(second.hp).toBeLessThan(second.maxHp);
  });
  it('twin knives have exactly two independently resolved cuts',()=>{
    const w=arena('twin-knives',1.6);strike(w);advance(w,1);const cut=hits(w,'twin-knives');expect(cut).toHaveLength(2);expect(cut[1].tick).toBeGreaterThan(cut[0].tick);
  });
  it('warhammer doubles guard pressure and breaks ordinary poise',()=>{
    const a=arena(),b=arena();a.actors[1].guarding=true;b.actors[1].guarding=true;
    applyHit(a,a.actors[0],a.actors[1],30,0,0,'longsword');applyHit(b,b.actors[0],b.actors[1],30,0,0,'warhammer');
    expect(100-b.actors[1].stamina).toBeCloseTo((100-a.actors[1].stamina)*2);
    const w=arena('warhammer');strike(w);advance(w,.8);expect(w.actors[1].state).toBe('stagger');
  });
  it('halberd damage depends on its spacing sweet spot',()=>{
    const near=arena('halberd',1.3),far=arena('halberd',3.4);strike(near);strike(far);advance(near,1);advance(far,1);
    expect(far.actors[0].metrics.damageDealt/near.actors[0].metrics.damageDealt).toBeCloseTo(1.25/.55);
  });
  it('repeater rounds are separated in time and interruption cancels remaining rounds',()=>{
    const w=arena('repeater',8);strike(w);advance(w,1);
    const rounds=w.events.filter(event=>event.type==='projectile-fired'&&event.actor==='player');expect(rounds).toHaveLength(3);
    expect((rounds[1].tick-rounds[0].tick)/60).toBeCloseTo(.12,1);expect(rounds[2].tick).toBeGreaterThan(rounds[1].tick);
    const interrupted=arena('repeater',8);strike(interrupted);advance(interrupted,.25);
    expect(interrupted.events.filter(event=>event.type==='projectile-fired'&&event.actor==='player')).toHaveLength(1);
    applyHit(interrupted,interrupted.actors[1],interrupted.actors[0],1,100,0,'interrupt');advance(interrupted,.6);
    expect(interrupted.events.filter(event=>event.type==='projectile-fired'&&event.actor==='player')).toHaveLength(1);
  });
  it('chakram can hit once outward and once on its return',()=>{
    const w=arena('chakram',3);strike(w);advance(w,1.8);expect(hits(w,'chakram')).toHaveLength(2);expect(w.projectiles).toHaveLength(0);
  });
  it('the slow scepter orb pierces three targets, then stops before a fourth',()=>{
    const w=arena('scepter',2),second=extraEnemy(w,'second',0,-3.8),third=extraEnemy(w,'third',0,-5.6),fourth=extraEnemy(w,'fourth',0,-7.4);
    strike(w);advance(w,2);expect(w.actors[1].hp).toBeLessThan(w.actors[1].maxHp);expect(second.hp).toBeLessThan(second.maxHp);expect(third.hp).toBeLessThan(third.maxHp);expect(fourth.hp).toBe(fourth.maxHp);
  });
  it('pike advances on release and chain lash pulls a connected opponent',()=>{
    const pike=arena('pike',4);strike(pike);advance(pike,1);expect(pike.actors[0].pos.z).toBeCloseTo(-.8);expect(hits(pike,'pike')).toHaveLength(1);
    const chain=arena('chain-lash',4);strike(chain);advance(chain,1);expect(dist(chain.actors[0].pos,chain.actors[1].pos)).toBeCloseTo(3.2);
  });
});

describe('ability legality and finite effects',()=>{
  it('ward and focus apply their documented modifiers',()=>{
    const base=arena(),buffed=arena();buffed.actors[0].statuses.focus=7;buffed.actors[1].statuses.ward=6;
    applyHit(base,base.actors[0],base.actors[1],20,0,0,'test');applyHit(buffed,buffed.actors[0],buffed.actors[1],20,0,0,'test');
    expect(buffed.actors[0].metrics.damageDealt/base.actors[0].metrics.damageDealt).toBeCloseTo(1.2*.62);
  });
  it('riposte consumes one front counter and rear attacks bypass it',()=>{
    const w=arena(),p=w.actors[0],e=w.actors[1];p.statuses.riposte=1.1;applyHit(w,e,p,20,0,0,'test');
    expect(p.statuses.riposte).toBe(0);expect(e.state).toBe('stagger');expect(p.maxHp-p.hp).toBeCloseTo(20*.92*.15);
    const rear=arena();rear.actors[0].statuses.riposte=1.1;rear.actors[0].facing=0;applyHit(rear,rear.actors[1],rear.actors[0],20,0,0,'test');expect(rear.actors[0].statuses.riposte).toBe(1.1);
  });
  it('a dodged tether or frost hit applies no slow, and siphon cannot heal without a hit',()=>{
    for(const id of ['tether','frost','siphon']){
      const w=arena('longsword',2);w.actors[0].build.abilities=[id];w.actors[0].hp=70;w.actors[1].invulnerable=2;
      stepWorld(w,{...IDLE,skill:0,aim:Math.PI});advance(w,1);expect(w.actors[1].statuses.slow||0).toBe(0);expect(w.actors[0].hp).toBe(70);expect(w.actors[0].metrics.damageDealt).toBe(0);
    }
  });
  it('forward movement abilities respect obstacle collision',()=>{
    for(const id of ['blink','rush']){
      const w=arena('longsword',8);w.actors[0].build.abilities=[id];w.obstacles=[{x:0,z:-2,r:.5}];
      stepWorld(w,{...IDLE,skill:0,aim:Math.PI});advance(w,1);expect(w.actors[0].pos.z).toBeGreaterThan(-2);expect(w.actors[0].invulnerable).toBe(0);
    }
  });
  it('burn can finish an actor, attributes damage, and produces normal defeat state',()=>{
    const w=arena(),p=w.actors[0],e=w.actors[1];e.hp=.1;e.statuses.burn=1;e.statuses.burnSource=0;
    advance(w,.2);expect(w.result).toBe('victory');expect(e.hp).toBe(0);expect(e.state).toBe('dead');expect(p.metrics.damageDealt).toBeCloseTo(.1);expect(e.metrics.damageTaken).toBeCloseTo(.1);expect(w.events.some(event=>event.type==='defeat'&&event.action==='ember-burn')).toBe(true);
  });
  it('burn expires and does not retain a hidden invulnerable final hit point',()=>{
    const w=arena(),p=w.actors[0],e=w.actors[1];e.statuses.burn=.5;e.statuses.burnSource=0;
    advance(w,1);const damage=p.metrics.damageDealt;expect(damage).toBeCloseTo(3*.5*.92);expect(e.statuses.burn).toBe(0);advance(w,1);expect(p.metrics.damageDealt).toBe(damage);
  });
  it('projectile lifetime enforces each declared outward range',()=>{
    for(const id of ['recurve','repeater','scepter']){
      const w=arena(id,40);w.arenaRadius=60;strike(w);let farthest=0;
      for(let i=0;i<180;i++){
        const refs=[...w.projectiles];stepWorld(w,IDLE);
        for(const projectile of new Set([...refs,...w.projectiles]))if(projectile.owner==='player')farthest=Math.max(farthest,Math.hypot(projectile.x,projectile.z));
      }
      expect(farthest).toBeGreaterThan(weaponById(id).range-.5);expect(farthest).toBeLessThanOrEqual(weaponById(id).range+.001);expect(w.projectiles).toHaveLength(0);expect(w.actors[1].hp).toBe(w.actors[1].maxHp);
    }
    const w=arena('longsword',40);w.arenaRadius=60;w.actors[0].build.abilities=['bolt'];stepWorld(w,{...IDLE,skill:0,aim:Math.PI});let farthest=0;
    for(let i=0;i<180;i++){const refs=[...w.projectiles];stepWorld(w,IDLE);for(const projectile of new Set([...refs,...w.projectiles]))farthest=Math.max(farthest,Math.hypot(projectile.x,projectile.z));}
    expect(farthest).toBeCloseTo(13);
  });
  it('both sides use the same costs, cooldowns and windup for every inherited ability',()=>{
    for(const ability of ABILITIES){
      const b=freshBuild();b.abilities=[ability.id];const w=makeWorld('practice',b,b),p=w.actors[0],e=w.actors[1];
      e.ai!.nextDecision=100;e.ai!.intent={...IDLE,skill:0,aim:0};stepWorld(w,{...IDLE,skill:0,aim:Math.PI});
      expect(e.stamina).toBe(p.stamina);expect(e.cooldowns[ability.id]).toBe(p.cooldowns[ability.id]);expect(e.action?.windup).toBe(p.action?.windup);expect(e.action?.id).toBe(ability.id);
    }
  });
  it('baseline tactical policies choose different distances and defensive behavior without extra abilities',()=>{
    const distances:number[]=[];
    for(const baseline of BASELINES){
      const w=makeWorld('practice',freshBuild(),baseline.build),p=w.actors[0],e=w.actors[1];
      p.pos={x:0,z:0};e.pos={x:0,z:5};p.state='windup';p.action={id:'recurve',kind:'weapon',elapsed:.1,windup:.36,active:.08,recovery:.4,facing:0,hitIds:[],fired:false,combo:0};
      const intent=evaluateAI(w,e,p);distances.push(e.ai!.preferredRange);
      if(baseline.id==='bulwark')expect(intent.block).toBe(true);
      if(intent.skill!==null)expect(baseline.build.abilities[intent.skill]).toBeDefined();
    }
    expect(new Set(distances).size).toBe(4);
  });
});

describe('autonomous melee spacing regression',()=>{
  it('the bulwark baseline closes and lands a weapon attack on a stationary guard',()=>{
    const w=makeWorld('practice',freshBuild(),PRESETS.bulwark),[p,e]=w.actors;
    for(let i=0;i<360&&w.result==='running';i++)stepWorld(w,{...IDLE,block:true,aim:Math.atan2(e.pos.x-p.pos.x,e.pos.z-p.pos.z)});
    expect(w.events.some(event=>event.actor===e.id&&event.type==='attack-start'&&event.action==='halberd')).toBe(true);
    expect(w.events.some(event=>event.actor===e.id&&event.type==='hit'&&event.action==='halberd'&&event.value!>0)).toBe(true);
  });

  for(const [style,weaponId,spacing] of [['bulwark','halberd',4.5],['conduit','chain-lash',5.2]] as const){
    it(`${style} closes the gap just beyond ${weaponId} reach instead of circling outside it`,()=>{
      const build=structuredClone(PRESETS[style]);build.activeWeapon=1;
      const w=makeWorld('practice',freshBuild(),build),[p,e]=w.actors;
      p.pos={x:0,z:0};e.pos={x:0,z:-spacing};e.ai!.nextDecision=0;
      for(const id of e.build.abilities)e.cooldowns[id]=10;
      advance(w,.75,{...IDLE,block:true,aim:Math.PI});
      expect(w.events.some(event=>event.actor===e.id&&event.type==='attack-start'&&event.action===weaponId)).toBe(true);
      expect(w.events.some(event=>event.actor===e.id&&event.type==='hit'&&event.action===weaponId)).toBe(true);
    });
  }
});
