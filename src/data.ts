import type { Ability, Build, Style, Weapon } from './types';
export const STYLES: Record<Style, {name:string;description:string;color:number}> = {
  edge:{name:'Edge',description:'Commit, stagger, exploit recovery.',color:0xe8bc7c},
  bulwark:{name:'Bulwark',description:'Hold ground and turn defense into pressure.',color:0x8cbbe0},
  distance:{name:'Distance',description:'Control spacing and punish the approach.',color:0x89ddc9},
  conduit:{name:'Conduit',description:'Shape the arena with timed combat abilities.',color:0xbb9ee8}
};
export const WEAPONS: Weapon[] = [
  {id:'longsword',name:'Longsword',description:'Three-cut chain. The third cut reaches wider and hits harder.',style:'edge',kind:'blade',damage:22,cost:15,windup:.23,active:.16,recovery:.3,range:2.75,arc:1.7,stagger:25,knockback:.35,shots:0,projectileSpeed:0,pierce:0,color:0xeac788},
  {id:'recurve',name:'Recurve bow',description:'A deliberate, long-range arrow. Reposition during its recovery.',style:'distance',kind:'bow',damage:19,cost:14,windup:.36,active:.08,recovery:.4,range:18,arc:.2,stagger:15,knockback:.15,shots:1,projectileSpeed:23,pierce:0,color:0x8bdcc5}
];
export const ABILITIES: Ability[] = [
  {id:'rush',name:'Driving rush',description:'Commit to a short forward charge and strike.',style:'edge',icon:'↗',cost:24,cooldown:6,windup:.2,recovery:.35,range:5.5,damage:27,color:0xf4c27c,policy:{role:'move',minRange:3,maxRange:6,treatment:'Same directional charge; committed aim and collision limits.'}},
  {id:'mend',name:'Second breath',description:'Recover 32 vitality. Can be interrupted during the windup.',style:'bulwark',icon:'✚',cost:32,cooldown:15,windup:.7,recovery:.3,range:0,damage:0,color:0x9be0ae,policy:{role:'heal',minRange:0,maxRange:30,treatment:'Identical heal, cost, interruptible windup and cooldown.'}},
  {id:'nova',name:'Ring of force',description:'A close radial strike that interrupts and pushes enemies away.',style:'conduit',icon:'◎',cost:29,cooldown:9,windup:.55,recovery:.4,range:4,damage:28,color:0xbda6f0,policy:{role:'attack',minRange:0,maxRange:3.7,treatment:'Same visible windup and avoidable radial damage.'}},
  {id:'ward',name:'Iron ward',description:'Reduce incoming damage for six seconds. Defense still costs stamina.',style:'bulwark',icon:'⬡',cost:22,cooldown:12,windup:.28,recovery:.2,range:0,damage:0,color:0x8fccec,policy:{role:'defend',minRange:0,maxRange:8,treatment:'Identical timed mitigation, never invulnerability.'}}
];
export const weaponById = (id: string): Weapon => { const value=WEAPONS.find(w=>w.id===id); if(!value)throw new Error('Unknown weapon: '+id);return value; };
export const abilityById = (id: string): Ability => { const value=ABILITIES.find(a=>a.id===id);if(!value)throw new Error('Unknown ability: '+id);return value; };
export const freshBuild = (): Build => ({weapons:['longsword','recurve'],activeWeapon:0,abilities:['rush','mend','nova','ward'],armor:'balanced',charm:'vigor',upgrades:{power:0,vitality:0,haste:0}});
export function buildStyle(build: Build): Style {
  const scores:Record<Style,number>={edge:0,bulwark:0,distance:0,conduit:0};
  build.weapons.forEach(id=>scores[weaponById(id).style]+=2);
  build.abilities.forEach(id=>scores[abilityById(id).style]++);
  if(build.armor==='heavy')scores.bulwark+=2;
  return (Object.keys(scores) as Style[]).sort((a,b)=>scores[b]-scores[a])[0];
}
export const copyBuild = (build:Build):Build => structuredClone(build);
