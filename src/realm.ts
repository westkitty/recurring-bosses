import type { Build, Champion, Intent, V2, World } from './types';
import { STYLES } from './data';
import { dist, IDLE, makeWorld, stepWorld } from './combat';

export const HALL_PAGE_SIZE=12;
export const REALM_INTERACTION_DISTANCE=3;
export type RealmStationKind='armory'|'practice'|'expedition'|'archive';
export type RealmInteraction={kind:RealmStationKind|'champion';id:string;label:string;position:V2};
export type RealmPlacement={slot:number;position:V2;champion:Champion};
export type RealmPage={page:number;pageCount:number;total:number;placements:RealmPlacement[]};

const point=(x:number,z:number):V2=>Object.freeze({x,z});
const rows=[-14,-19,-24,-29,-34,-39] as const;

/** One coordinate source for rendering, physical collision, walking and interaction. */
export const REALM_LAYOUT=Object.freeze({
  radius:46,
  spawn:point(0,24),
  combatRadius:14,
  combatCenter:point(0,0),
  stations:Object.freeze([
    Object.freeze({kind:'armory' as const,id:'armory',label:'Armory',position:point(12,16)}),
    Object.freeze({kind:'practice' as const,id:'practice',label:'Practice ring',position:point(-12,16)}),
    Object.freeze({kind:'expedition' as const,id:'expedition',label:'Begin expedition',position:point(0,20)}),
    Object.freeze({kind:'archive' as const,id:'archive',label:'Champion archive',position:point(0,-10)}),
  ]),
  pedestals:Object.freeze(rows.flatMap((z,row)=>[-9,9].map((x,side)=>Object.freeze({slot:row*2+side,position:point(x,z),radius:1.4,height:.48,statueY:.5})))),
  columns:Object.freeze(rows.flatMap((z,row)=>[-16,16].map((x,side)=>Object.freeze({id:`column-${row*2+side}`,position:point(x,z),radius:1.05})))),
});

/** Generation order is independent of save-array order; paging never removes history. */
export function realmPage(champions:readonly Champion[],requestedPage=0):RealmPage {
  const ordered=[...champions].sort((a,b)=>a.generation-b.generation||(a.id<b.id?-1:a.id>b.id?1:0));
  const pageCount=Math.max(1,Math.ceil(ordered.length/HALL_PAGE_SIZE));
  const page=Math.max(0,Math.min(pageCount-1,Number.isFinite(requestedPage)?Math.floor(requestedPage):0));
  return{page,pageCount,total:ordered.length,placements:ordered.slice(page*HALL_PAGE_SIZE,(page+1)*HALL_PAGE_SIZE).map((champion,slot)=>({slot,position:{...REALM_LAYOUT.pedestals[slot].position},champion}))};
}

/** A single player walks the same physical floor; the central ring is visual in realm mode. */
export function makeRealm(build:Build,spawn:V2=REALM_LAYOUT.spawn):World {
  if(!Number.isFinite(spawn.x)||!Number.isFinite(spawn.z))throw new Error('Realm spawn must have finite coordinates.');
  const world=makeWorld('realm',build,build);
  world.actors=world.actors.slice(0,1);world.arenaRadius=REALM_LAYOUT.radius;
  world.obstacles=[...REALM_LAYOUT.pedestals,...REALM_LAYOUT.columns].map(item=>({x:item.position.x,z:item.position.z,r:item.radius}));
  world.actors[0].pos={...spawn};world.actors[0].prev={...spawn};
  // Resolve a restored position against the shared collision law without advancing time.
  stepWorld(world,IDLE,0);world.tick=0;world.actors[0].prev={...world.actors[0].pos};
  return world;
}

/** World-space walking only. Camera-relative device conversion remains the caller's job. */
export function stepRealm(world:World,intent:Intent,dt=1/60):void {
  if(world.mode!=='realm')throw new Error('stepRealm requires a realm world.');
  stepWorld(world,intent,dt);
}

/** Empty pedestal slots are deliberately absent from the interaction candidates. */
export function nearestRealmInteraction(worldOrPosition:World|V2,champions:readonly Champion[],page=0):RealmInteraction|null {
  const position='actors' in worldOrPosition?worldOrPosition.actors.find(actor=>actor.side==='player')?.pos:worldOrPosition;
  if(!position)return null;
  const candidates:RealmInteraction[]=[
    ...REALM_LAYOUT.stations.map(station=>({...station,position:{...station.position}})),
    ...realmPage(champions,page).placements.map(({position:place,champion})=>({kind:'champion' as const,id:champion.id,label:`Generation ${String(champion.generation).padStart(2,'0')} · ${STYLES[champion.style].name}`,position:place})),
  ];
  let nearest:RealmInteraction|null=null,distance=REALM_INTERACTION_DISTANCE;
  for(const candidate of candidates){const candidateDistance=dist(position,candidate.position);if(candidateDistance<=distance){nearest=candidate;distance=candidateDistance;}}
  return nearest;
}
