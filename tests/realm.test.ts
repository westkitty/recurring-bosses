import { describe, expect, it } from 'vitest';
import type { Campaign, Champion, Intent, V2, World } from '../src/types';
import { BASELINES, freshBuild } from '../src/data';
import { dist, IDLE, makeWorld, stepWorld } from '../src/combat';
import { createChampion } from '../src/inheritance';
import { HALL_PAGE_SIZE, makeRealm, nearestRealmInteraction, REALM_INTERACTION_DISTANCE, REALM_LAYOUT, realmPage, stepRealm } from '../src/realm';

// Synthetic archive records exercise layout/paging only; they are not campaign evidence.
function history(count:number):Champion[] {
  return Array.from({length:count},(_,index)=>{
    const build=freshBuild();
    const campaign:Campaign={schemaVersion:1,id:`realm-fixture-${index+1}`,seed:index,startedAt:'2026-01-01T00:00:00.000Z',build,bout:4,status:'complete',encounters:BASELINES.map(item=>({kind:'baseline',id:item.id})),victories:BASELINES.map((item,bout)=>({index:bout,opponentId:item.id,duration:10,damageDealt:120,damageTaken:30,weapons:[...build.weapons],abilities:[...build.abilities]}))};
    return createChampion(campaign,index+1);
  });
}

function advance(w:World,seconds:number,intent:Intent):void {
  for(let tick=0;tick<Math.ceil(seconds*60);tick++)stepRealm(w,intent);
}

/** Only ordinary movement intents; no position assignment after constructing the world. */
function walkTo(w:World,goal:V2):void {
  const player=w.actors[0];
  for(let tick=0;tick<1500&&dist(player.pos,goal)>.12;tick++){
    const distance=dist(player.pos,goal);
    stepRealm(w,{...IDLE,moveX:(goal.x-player.pos.x)/distance,moveZ:(goal.z-player.pos.z)/distance});
  }
  expect(dist(player.pos,goal)).toBeLessThanOrEqual(.12);
}

describe('one physical realm layout',()=>{
  it('places all platforms and columns on the floor while keeping the north aisle clear',()=>{
    expect(REALM_LAYOUT.radius).toBe(46);expect(REALM_LAYOUT.spawn).toEqual({x:0,z:24});expect(REALM_LAYOUT.combatRadius).toBe(14);
    expect(REALM_LAYOUT.pedestals).toHaveLength(HALL_PAGE_SIZE);expect(REALM_LAYOUT.columns).toHaveLength(12);
    expect(REALM_LAYOUT.pedestals.map(item=>[item.position.x,item.position.z])).toEqual([-14,-19,-24,-29,-34,-39].flatMap(z=>[[-9,z],[9,z]]));
    for(const item of [...REALM_LAYOUT.pedestals,...REALM_LAYOUT.columns]){
      expect(Math.hypot(item.position.x,item.position.z)+item.radius+.55).toBeLessThan(REALM_LAYOUT.radius-.6);
      expect(Math.abs(item.position.x)-item.radius).toBeGreaterThan(4);
    }
    expect(REALM_LAYOUT.pedestals.every(item=>item.radius===1.4&&item.height===.48&&item.statueY===.5)).toBe(true);
    expect(new Set(REALM_LAYOUT.pedestals.map(item=>item.slot)).size).toBe(HALL_PAGE_SIZE);
    expect(Object.isFrozen(REALM_LAYOUT)).toBe(true);expect(Object.isFrozen(REALM_LAYOUT.pedestals[0].position)).toBe(true);
  });

  it('walks from the normal spawn to every station through the shared collision executor',()=>{
    for(const station of REALM_LAYOUT.stations){
      const w=makeRealm(freshBuild());walkTo(w,station.position);
      expect(nearestRealmInteraction(w,[])?.kind).toBe(station.kind);
      expect(nearestRealmInteraction(w,[])?.id).toBe(station.id);
      expect(w.result).toBe('running');
    }
  });

  it('walks the full center aisle and approaches every occupied pedestal within interaction reach',()=>{
    const champions=history(12),page=realmPage(champions,0);
    for(const placement of page.placements){
      const w=makeRealm(freshBuild());walkTo(w,{x:0,z:placement.position.z});
      walkTo(w,{x:Math.sign(placement.position.x)*6.6,z:placement.position.z});
      const interaction=nearestRealmInteraction(w,champions,0);
      expect(interaction?.kind).toBe('champion');expect(interaction?.id).toBe(placement.champion.id);
      expect(dist(w.actors[0].pos,placement.position)).toBeLessThan(REALM_INTERACTION_DISTANCE);
      expect(dist(w.actors[0].pos,placement.position)).toBeGreaterThan(REALM_LAYOUT.pedestals[placement.slot].radius+.55);
    }
  });

  it('blocks a direct path through a hall column and permits a route around it',()=>{
    const w=makeRealm(freshBuild(),{x:16,z:-10});advance(w,2,{...IDLE,moveZ:-1});
    expect(w.actors[0].pos.z).toBeGreaterThanOrEqual(-12.4-.001);
    expect(dist(w.actors[0].pos,{x:16,z:-14})).toBeGreaterThanOrEqual(1.6-.001);
    walkTo(w,{x:19,z:-10});walkTo(w,{x:19,z:-18});
    expect(w.actors[0].pos.z).toBeLessThan(-17.8);
  });

  it('enforces the circular boundary and settles restored positions without advancing realm time',()=>{
    const w=makeRealm(freshBuild());advance(w,12,{...IDLE,moveZ:1});
    expect(Math.hypot(w.actors[0].pos.x,w.actors[0].pos.z)).toBeCloseTo(45.4);
    expect(w.result).toBe('running');
    const outside=makeRealm(freshBuild(),{x:100,z:100});expect(Math.hypot(outside.actors[0].pos.x,outside.actors[0].pos.z)).toBeCloseTo(45.4);
    const column=makeRealm(freshBuild(),{x:16,z:-14});expect(dist(column.actors[0].pos,{x:16,z:-14})).toBeCloseTo(1.6);
    expect(column.time).toBe(0);expect(column.tick).toBe(0);expect(column.actors[0].prev).toEqual(column.actors[0].pos);
    expect(()=>makeRealm(freshBuild(),{x:NaN,z:0})).toThrow(/finite/);
  });
});

describe('complete chronological hall paging',()=>{
  it('covers fourteen records exactly once across two pages without mutating frozen history',()=>{
    const champions=Object.freeze(history(14).reverse()),before=JSON.stringify(champions);
    const first=realmPage(champions,0),second=realmPage(champions,1);
    expect(first.pageCount).toBe(2);expect(first.total).toBe(14);expect(first.placements).toHaveLength(12);expect(second.placements).toHaveLength(2);
    const all=[...first.placements,...second.placements].map(item=>item.champion);
    expect(all.map(champion=>champion.generation)).toEqual(Array.from({length:14},(_,i)=>i+1));
    expect(new Set(all.map(champion=>champion.id)).size).toBe(14);
    expect(second.placements.map(item=>item.slot)).toEqual([0,1]);
    expect(JSON.stringify(champions)).toBe(before);
    expect(first.placements[0].champion).toBe(champions[13]);
  });

  it('clamps requested pages and retains the oldest full page as newer records arrive',()=>{
    const champions=history(14),oldPage=realmPage(champions.slice(0,12),0);
    expect(realmPage(champions,-2).page).toBe(0);expect(realmPage(champions,999).page).toBe(1);
    expect(realmPage(champions,1.9).page).toBe(1);expect(realmPage(champions,NaN).page).toBe(0);
    expect(realmPage(champions,0).placements.map(item=>item.champion.id)).toEqual(oldPage.placements.map(item=>item.champion.id));
    expect(realmPage([],5)).toEqual({page:0,pageCount:1,total:0,placements:[]});
  });

  it('interacts only with occupied slots from the selected page',()=>{
    const champions=history(14),position={x:-6.6,z:-14};
    expect(nearestRealmInteraction(position,champions,0)?.id).toBe(champions[0].id);
    expect(nearestRealmInteraction(position,champions,1)?.id).toBe(champions[12].id);
    expect(nearestRealmInteraction({x:-6.6,z:-19},champions,1)).toBeNull();
    expect(nearestRealmInteraction(position,[])).toBeNull();
    expect(nearestRealmInteraction({x:0,z:40},champions,0)).toBeNull();
  });
});

describe('walking has no combat or campaign outcome',()=>{
  it('contains only the player and ignores all combat commands while retaining movement',()=>{
    const build=freshBuild(),before=JSON.stringify(build),w=makeRealm(build),p=w.actors[0];
    expect(w.mode).toBe('realm');expect(w.actors).toHaveLength(1);expect(p.ai).toBeNull();expect(w.result).toBe('running');
    const combatCommands:Intent={moveX:0,moveZ:-1,attack:true,block:true,dodge:true,skill:0,swap:true};
    advance(w,2,combatCommands);stepWorld(w,combatCommands);
    expect(p.pos.z).toBeLessThan(15);expect(p.action).toBeNull();expect(p.queued).toBeNull();expect(p.guarding).toBe(false);
    expect(p.metrics.attacks).toBe(0);expect(p.metrics.dodges).toBe(0);expect(p.metrics.abilities).toEqual({});
    expect(p.cooldowns).toEqual({});expect(p.stamina).toBe(100);expect(p.hp).toBe(p.maxHp);
    expect(p.build.activeWeapon).toBe(build.activeWeapon);expect(JSON.stringify(build)).toBe(before);
    expect(w.projectiles).toHaveLength(0);expect(w.effects).toHaveLength(0);expect(w.events).toHaveLength(0);expect(w.result).toBe('running');
  });

  it('does not convert an empty enemy list into a victory and rejects use on combat worlds',()=>{
    const w=makeRealm(freshBuild());advance(w,10,IDLE);expect(w.result).toBe('running');
    expect(w.time).toBeCloseTo(10);expect(w.tick).toBe(600);
    expect(()=>stepRealm(makeWorld('practice',freshBuild(),freshBuild()),IDLE)).toThrow(/realm world/);
  });
});
