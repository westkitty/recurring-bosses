import { describe, it, expect } from 'vitest';
import { freshBuild, weaponById } from '../src/data';
import { IDLE, applyHit, evaluateAI, lineOfSight, makeWorld, segmentDistance, stepWorld } from '../src/combat';
describe('authoritative combat', () => {
  it('has swept collision and occlusion independent of visual meshes', () => {
    expect(segmentDistance({x:0,z:0},{x:0,z:20},{x:.3,z:10})).toBeCloseTo(.3);
    const w=makeWorld('practice',freshBuild(),freshBuild());w.obstacles=[{x:0,z:0,r:1}];
    expect(lineOfSight(w,{x:0,z:-3},{x:0,z:3})).toBe(false);
  });
  it('enforces costs, windup, and cooldown for both sides', () => {
    const w=makeWorld('practice',freshBuild(),freshBuild());w.actors[1].ai=null;
    const p=w.actors[0];p.stamina=0;stepWorld(w,{...IDLE,attack:true});expect(p.action).toBeNull();
    p.stamina=100;stepWorld(w,{...IDLE,skill:2});expect(p.state).toBe('windup');expect(p.cooldowns.nova).toBeGreaterThan(8);
    const hp=w.actors[1].hp;for(let i=0;i<5;i++)stepWorld(w,IDLE);expect(w.actors[1].hp).toBe(hp);
    const before=p.stamina;stepWorld(w,{...IDLE,skill:2});expect(p.stamina).toBeGreaterThanOrEqual(before);
  });
  it('blocks only front attacks and damage never comes from geometry', () => {
    const w=makeWorld('practice',freshBuild(),freshBuild()),p=w.actors[0],e=w.actors[1];
    p.guarding=true;p.facing=Math.PI;const before=p.hp;applyHit(w,e,p,20,0,0,'test');const blocked=before-p.hp;
    p.guarding=false;const before2=p.hp;applyHit(w,e,p,20,0,0,'test');expect(before2-p.hp).toBeGreaterThan(blocked*4);
    expect(p.metrics.blocks).toBe(1);expect(p.stamina).toBeLessThan(100);
  });
  it('dodge avoids damage only during its bounded evasive window', () => {
    const w=makeWorld('practice',freshBuild(),freshBuild()),p=w.actors[0],e=w.actors[1];e.ai=null;
    stepWorld(w,{...IDLE,dodge:true});const hp=p.hp;expect(applyHit(w,e,p,20,0,0,'test')).toBe(false);expect(p.hp).toBe(hp);
    for(let i=0;i<30;i++)stepWorld(w,IDLE);expect(applyHit(w,e,p,20,0,0,'test')).toBe(true);
  });
  it('AI makes legal tactical requests and ordinary attacks can win/lose', () => {
    const w=makeWorld('practice',freshBuild(),freshBuild()),p=w.actors[0],e=w.actors[1];
    p.pos={x:0,z:1};e.pos={x:0,z:-1};e.build.abilities=[];e.build.weapons=['longsword','longsword'];
    const decision=evaluateAI(w,e,p);expect(decision.attack).toBe(true);expect(decision.aim).toBeDefined();
    for(let i=0;i<6000&&w.result==='running';i++)stepWorld(w,IDLE);
    expect(w.result).toBe('defeat');expect(e.metrics.damageDealt).toBeGreaterThan(0);
    expect(p.state).toBe('dead');expect(weaponById('longsword').windup).toBeGreaterThan(.2);
  });
  it('inactive opponents do not mirror player input and obstacle separation stays radial', () => {
    const w=makeWorld('practice',freshBuild(),freshBuild()); const e=w.actors[1];e.ai=null;
    const pos={...e.pos};stepWorld(w,{...IDLE,moveX:1,attack:true});expect(e.pos).toEqual(pos);expect(e.action).toBeNull();
    w.obstacles=[{x:0,z:0,r:1}];const p=w.actors[0];p.pos={x:0,z:.2};stepWorld(w,IDLE);
    expect(p.pos.x).toBe(0);expect(p.pos.z).toBeCloseTo(1.55);
  });

  it('buffers a tactical ability through weapon recovery without bypassing its cost', () => {
    const w=makeWorld('practice',freshBuild(),freshBuild());w.actors[1].ai=null;const p=w.actors[0];
    stepWorld(w,{...IDLE,attack:true});stepWorld(w,{...IDLE,skill:3});
    for(let i=0;i<70;i++)stepWorld(w,IDLE);
    expect(p.metrics.abilities.ward).toBe(1);expect(p.statuses.ward).toBeGreaterThan(0);expect(p.cooldowns.ward).toBeGreaterThan(10);
  });

  it('can turn during recovery without changing the committed attack direction', () => {
    const b=freshBuild();b.activeWeapon=1;const w=makeWorld('practice',b,freshBuild());w.actors[1].ai=null;const p=w.actors[0];p.facing=0;
    stepWorld(w,{...IDLE,attack:true,aim:0});const committed=p.action!.facing;
    for(let i=0;i<35;i++)stepWorld(w,{...IDLE,aim:1});
    expect(p.state).toBe('recover');expect(p.facing).toBeGreaterThan(.5);expect(p.action!.facing).toBe(committed);
  });

});
