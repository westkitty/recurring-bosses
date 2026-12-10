import type { Ability, Armor, Build, Charm, Style, Weapon } from './types';

export const STYLES: Record<Style, {name:string;description:string;color:number}> = {
  edge:{name:'Edge',description:'Commit, stagger, exploit recovery.',color:0xe8bc7c},
  bulwark:{name:'Bulwark',description:'Hold ground and turn defense into pressure.',color:0x8cbbe0},
  distance:{name:'Distance',description:'Control spacing and punish the approach.',color:0x89ddc9},
  conduit:{name:'Conduit',description:'Shape the arena with timed combat abilities.',color:0xbb9ee8}
};
export const ARMORS: Record<Armor,{name:string;description:string}> = {
  light:{name:'Light armor',description:'6.2 movement speed, 42 poise. No passive damage reduction.'},
  balanced:{name:'Balanced armor',description:'5.6 movement speed, 60 poise. Reduces incoming damage by 8%.'},
  heavy:{name:'Heavy armor',description:'4.9 movement speed, 80 poise, +15 vitality. Reduces incoming damage by 18%.'}
};
export const CHARMS: Record<Charm,{name:string;description:string}> = {
  vigor:{name:'Vigor',description:'+18 maximum vitality.'},
  focus:{name:'Focus',description:'Combat ability cooldowns are 10% shorter.'},
  edge:{name:'Edge',description:'Deal 8% more damage.'},
  flow:{name:'Flow',description:'Recover resolve 20% faster.'}
};

/** Values below are authoritative for both player and autonomous execution. */
export const WEAPONS: Weapon[] = [
  {id:'longsword',name:'Longsword',description:'Three-cut chain. The third cut reaches farther and hits 25% harder.',style:'edge',kind:'blade',damage:22,cost:15,windup:.23,active:.16,recovery:.3,range:2.75,arc:1.7,stagger:25,knockback:.35,shots:0,projectileSpeed:0,pierce:0,color:0xeac788},
  {id:'recurve',name:'Recurve bow',description:'A deliberate, precise arrow with an 18-unit reach. Reposition during its recovery.',style:'distance',kind:'bow',damage:19,cost:14,windup:.36,active:.08,recovery:.4,range:18,arc:.2,stagger:15,knockback:.15,shots:1,projectileSpeed:23,pierce:0,color:0x8bdcc5},
  {id:'rapier',name:'Rapier',description:'A narrow, quick thrust. Deals 55% more damage against an opponent in recovery.',style:'edge',kind:'rapier',damage:17,cost:12,windup:.18,active:.09,recovery:.23,range:3.1,arc:.42,stagger:12,knockback:.12,shots:0,projectileSpeed:0,pierce:0,color:0xefddba},
  {id:'greatblade',name:'Greatblade',description:'A slow, broad cleave strikes every opponent in its arc. A long recovery rewards careful commitment.',style:'edge',kind:'greatblade',damage:34,cost:27,windup:.58,active:.22,recovery:.62,range:3.4,arc:3.4,stagger:50,knockback:.9,shots:0,projectileSpeed:0,pierce:0,color:0xdca368},
  {id:'twin-knives',name:'Twin knives',description:'Two separate cuts per attack. Each can connect or miss independently; short reach demands close positioning.',style:'edge',kind:'twin',damage:11,cost:17,windup:.16,active:.26,recovery:.32,range:2,arc:1.25,stagger:12,knockback:.08,shots:0,projectileSpeed:0,pierce:0,color:0xf2c78c},
  {id:'warhammer',name:'Warhammer',description:'A heavy crushing strike with exceptional stagger. Drains twice as much resolve against a raised guard.',style:'bulwark',kind:'hammer',damage:30,cost:25,windup:.63,active:.13,recovery:.62,range:2.75,arc:1.5,stagger:85,knockback:1.3,shots:0,projectileSpeed:0,pierce:0,color:0x99bed7},
  {id:'halberd',name:'Halberd',description:'Keep the blade at distance: +25% damage beyond 2.6 units, but only 55% damage inside 1.8 units.',style:'bulwark',kind:'halberd',damage:24,cost:20,windup:.4,active:.15,recovery:.4,range:4.1,arc:1.3,stagger:36,knockback:.45,shots:0,projectileSpeed:0,pierce:0,color:0xaed0de},
  {id:'repeater',name:'Repeater',description:'Three rounds fire 0.12 seconds apart along a committed aim. Interrupting the burst prevents its remaining rounds.',style:'distance',kind:'repeater',damage:8,cost:23,windup:.24,active:.3,recovery:.5,range:15,arc:.12,stagger:9,knockback:.08,shots:3,projectileSpeed:27,pierce:0,color:0x8ee3c1},
  {id:'chakram',name:'Chakram',description:'A thrown ring travels outward, then returns. Each leg can strike an opponent once; movement changes the return path.',style:'distance',kind:'chakram',damage:14,cost:20,windup:.28,active:.08,recovery:.55,range:10,arc:.2,stagger:14,knockback:.12,shots:1,projectileSpeed:17,pierce:2,color:0x72d6d0},
  {id:'scepter',name:'Conduit scepter',description:'A large, slow orb passes through up to three opponents. Its visible approach leaves time to evade.',style:'conduit',kind:'orb',damage:28,cost:25,windup:.48,active:.08,recovery:.55,range:13,arc:.3,stagger:24,knockback:.3,shots:1,projectileSpeed:12,pierce:2,color:0xbd9de9},
  {id:'pike',name:'Pike',description:'A committed narrow thrust advances 0.8 units as it releases. Long reach, limited coverage.',style:'bulwark',kind:'pike',damage:25,cost:21,windup:.42,active:.15,recovery:.52,range:3.35,arc:.5,stagger:30,knockback:.7,shots:0,projectileSpeed:0,pierce:0,color:0xb5c7df},
  {id:'chain-lash',name:'Chain lash',description:'A long sweeping lash pulls connected opponents closer, creating a follow-up opening without bypassing collision.',style:'conduit',kind:'chain',damage:19,cost:18,windup:.32,active:.15,recovery:.43,range:4.8,arc:1.8,stagger:18,knockback:-.8,shots:0,projectileSpeed:0,pierce:0,color:0xcf9bdd}
];

/** Every selectable ability has an explicit, directly inherited execution policy. */
export const ABILITIES: Ability[] = [
  {id:'rush',name:'Driving rush',description:'Commit to a short forward charge and strike. The charge respects collision.',style:'edge',icon:'↗',cost:24,cooldown:6,windup:.2,recovery:.35,range:5.5,damage:27,color:0xf4c27c,policy:{role:'move',minRange:3,maxRange:6,treatment:'Same directional charge; committed aim, damage, resource cost and collision limits.'}},
  {id:'mend',name:'Second breath',description:'Recover up to 32 vitality. Can be interrupted during the windup.',style:'bulwark',icon:'✚',cost:32,cooldown:15,windup:.7,recovery:.3,range:0,damage:0,color:0x9be0ae,policy:{role:'heal',minRange:0,maxRange:30,treatment:'Identical heal, cost, interruptible windup and cooldown; chosen when injured.'}},
  {id:'nova',name:'Ring of force',description:'A close radial strike that interrupts and pushes enemies away.',style:'conduit',icon:'◎',cost:29,cooldown:9,windup:.55,recovery:.4,range:4,damage:28,color:0xbda6f0,policy:{role:'attack',minRange:0,maxRange:3.7,treatment:'Same visible windup and avoidable radial damage, stagger and push.'}},
  {id:'ward',name:'Iron ward',description:'Reduce incoming damage by 38% for six seconds. Defense still costs resolve.',style:'bulwark',icon:'⬡',cost:22,cooldown:12,windup:.28,recovery:.2,range:0,damage:0,color:0x8fccec,policy:{role:'defend',minRange:0,maxRange:8,treatment:'Identical six-second mitigation, never invulnerability; chosen under threat.'}},
  {id:'bolt',name:'Piercing bolt',description:'Launch an orb that can pass through two opponents within 13 units.',style:'conduit',icon:'◆',cost:20,cooldown:5,windup:.3,recovery:.3,range:13,damage:26,color:0xa8adf2,policy:{role:'attack',minRange:2,maxRange:13,treatment:'Same committed projectile, bounded reach, penetration, cost and cooldown.'}},
  {id:'riposte',name:'Measured counter',description:'For 1.1 seconds, the next front hit deals 85% less damage and staggers its attacker. Rear hits bypass the counter.',style:'bulwark',icon:'◇',cost:17,cooldown:7,windup:.12,recovery:.18,range:0,damage:0,color:0xc4e1ed,policy:{role:'defend',minRange:0,maxRange:5,treatment:'Same one-hit front counter window; no instant reaction and no rear protection.'}},
  {id:'blink',name:'Slipstep',description:'Move 4.8 units in the committed direction. Collision remains active; this grants no invulnerability.',style:'distance',icon:'»',cost:24,cooldown:6,windup:.16,recovery:.2,range:4.8,damage:0,color:0x91e5d3,policy:{role:'move',minRange:4,maxRange:14,treatment:'Identical directional displacement with collision and recovery; no teleport through obstacles.'}},
  {id:'tether',name:'Binding filament',description:'A narrow forward snare deals damage and slows a connected target for four seconds. Sidestep, dodge, or break line of sight.',style:'distance',icon:'⌁',cost:20,cooldown:8,windup:.42,recovery:.3,range:8,damage:13,color:0x86dedc,policy:{role:'control',minRange:2,maxRange:8,treatment:'Same committed front cone, damage-gated slow, line of sight and evasive counterplay.'}},
  {id:'rupture',name:'Fault strike',description:'Break the ground three units ahead in a 2.5-unit radius. A long windup precedes a powerful stagger.',style:'bulwark',icon:'✦',cost:31,cooldown:10,windup:.65,recovery:.45,range:5.5,damage:30,color:0xe2bb9b,policy:{role:'attack',minRange:1.5,maxRange:5,treatment:'Same offset ground strike, visible commitment, collision checks and recovery.'}},
  {id:'volley',name:'Fan of arrows',description:'Five arrows fan across a committed forward angle. Spread covers space; distance separates the arrows.',style:'distance',icon:'⋔',cost:29,cooldown:8,windup:.4,recovery:.4,range:13,damage:10,color:0x9bd9bc,policy:{role:'attack',minRange:2,maxRange:12,treatment:'Same five-projectile spread, reach, damage, shared cost and cooldown.'}},
  {id:'siphon',name:'Siphon pulse',description:'Strike nearby opponents and restore up to 20 vitality only if the pulse connects.',style:'conduit',icon:'◉',cost:27,cooldown:10,windup:.5,recovery:.3,range:3.8,damage:20,color:0xd3a1df,policy:{role:'heal',minRange:0,maxRange:3.8,treatment:'Same close damage and conditional heal; cannot heal from an evaded or obstructed hit.'}},
  {id:'frost',name:'Winter ring',description:'A short radial burst deals damage and slows connected opponents for 3.5 seconds.',style:'conduit',icon:'❄',cost:25,cooldown:9,windup:.45,recovery:.35,range:3.6,damage:12,color:0xa4d9f0,policy:{role:'control',minRange:0,maxRange:3.6,treatment:'Same radial burst, damage-gated slow, dodge window and line-of-sight requirements.'}},
  {id:'focus',name:'Battle focus',description:'Deal 20% more damage for seven seconds. Casting costs time and resolve.',style:'edge',icon:'△',cost:18,cooldown:14,windup:.3,recovery:.2,range:0,damage:0,color:0xe8c7a2,policy:{role:'attack',minRange:0,maxRange:20,treatment:'Identical timed damage modifier, cast commitment, cost and cooldown; no hidden stat increase.'}},
  {id:'haste',name:'Quickening',description:'Move 28% faster for six seconds and recover up to 30 resolve after casting.',style:'distance',icon:'≋',cost:16,cooldown:13,windup:.18,recovery:.2,range:0,damage:0,color:0x9de6c9,policy:{role:'move',minRange:0,maxRange:20,treatment:'Same temporary speed and resolve restoration; normal collision, costs and cooldown.'}},
  {id:'ember',name:'Ember fan',description:'Three embers ignite connected opponents for four seconds. Burning deals 3 damage per second before defenses and can finish a foe.',style:'conduit',icon:'♨',cost:25,cooldown:9,windup:.38,recovery:.35,range:10,damage:9,color:0xedac84,policy:{role:'control',minRange:2,maxRange:10,treatment:'Same avoidable projectiles and attributed, finite burn; no status through a dodged hit.'}},
  {id:'orbit',name:'Orbiting blades',description:'For five seconds, blades pulse around you every 0.6 seconds. Nearby opponents can dodge each pulse or leave its 2.8-unit radius.',style:'edge',icon:'⊚',cost:30,cooldown:13,windup:.45,recovery:.35,range:2.8,damage:8,color:0xc9b1eb,policy:{role:'attack',minRange:0,maxRange:3.5,treatment:'Same short-range timed pulses with line of sight, dodge windows and finite duration.'}}
];

export const weaponById = (id: string): Weapon => { const value=WEAPONS.find(w=>w.id===id); if(!value)throw new Error('Unknown weapon: '+id);return value; };
export const abilityById = (id: string): Ability => { const value=ABILITIES.find(a=>a.id===id);if(!value)throw new Error('Unknown ability: '+id);return value; };
export const freshBuild = (): Build => ({weapons:['longsword','recurve'],activeWeapon:0,abilities:['rush','mend','nova','ward'],armor:'balanced',charm:'vigor',upgrades:{power:0,vitality:0,haste:0}});
export const copyBuild = (build:Build):Build => structuredClone(build);
export const PRESETS: Record<Style, Build> = {
  edge:{weapons:['longsword','twin-knives'],activeWeapon:0,abilities:['rush','riposte','haste','mend'],armor:'light',charm:'edge',upgrades:{power:0,vitality:0,haste:0}},
  bulwark:{weapons:['warhammer','halberd'],activeWeapon:0,abilities:['ward','riposte','rupture','mend'],armor:'heavy',charm:'vigor',upgrades:{power:0,vitality:0,haste:0}},
  distance:{weapons:['recurve','chakram'],activeWeapon:0,abilities:['blink','tether','volley','haste'],armor:'light',charm:'flow',upgrades:{power:0,vitality:0,haste:0}},
  conduit:{weapons:['scepter','chain-lash'],activeWeapon:0,abilities:['bolt','nova','ember','orbit'],armor:'balanced',charm:'focus',upgrades:{power:0,vitality:0,haste:0}}
};
export const BASELINES: Array<{id:Style;name:string;description:string;build:Build}> = [
  {id:'edge',name:'The First Measure',description:'An advancing duelist with fast combinations, a short counter and light armor. Punish a committed attack.',build:copyBuild(PRESETS.edge)},
  {id:'bulwark',name:'The Guarded Measure',description:'A patient heavy defender. It guards under threat, staggers careless attacks, and exposes long recovery windows.',build:copyBuild(PRESETS.bulwark)},
  {id:'distance',name:'The Distant Measure',description:'A mobile ranged opponent that preserves space with projectiles, snares and repositioning.',build:copyBuild(PRESETS.distance)},
  {id:'conduit',name:'The Fourth Measure',description:'A combat caster that alternates slow penetrating shots with close control. Its casts remain interruptible.',build:copyBuild(PRESETS.conduit)}
];
export function buildStyle(build: Build): Style {
  const scores:Record<Style,number>={edge:0,bulwark:0,distance:0,conduit:0};
  build.weapons.forEach(id=>scores[weaponById(id).style]+=2);
  build.abilities.forEach(id=>scores[abilityById(id).style]++);
  if(build.armor==='heavy')scores.bulwark+=2;
  return (Object.keys(scores) as Style[]).sort((a,b)=>scores[b]-scores[a])[0];
}
