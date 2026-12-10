import type { Armor, Build, Charm, Style } from './types';
import { ABILITIES, PRESETS, STYLES, WEAPONS, copyBuild, weaponById } from './data';

/** The armory edits a private draft. Only Apply hands a validated choice to the game. */
export function openArmory(host: HTMLElement, current: Build, apply: (build: Build) => void, cancel: () => void, preview?: (build: Build) => void): void {
  let draft=copyBuild(current),slot:0|1=0;
  const redraw=(focus?:string)=>{
    host.innerHTML=`<div class="armory-panel" role="dialog" aria-modal="true" aria-labelledby="armory-title">
      <header class="armory-header"><div><p class="eyebrow">MAKE SOMETHING WORTH FIGHTING</p><h2 id="armory-title">Your next adversary<br>starts here.</h2></div><button id="armory-cancel" class="text-button">CLOSE ×</button></header>
      <div class="style-presets" aria-label="Starting styles">${(Object.keys(STYLES) as Style[]).map(id=>`<button id="preset-${id}" data-preset="${id}" style="--accent:#${STYLES[id].color.toString(16)}"><span>${STYLES[id].name}</span><small>${STYLES[id].description}</small></button>`).join('')}</div>
      <div class="armory-columns"><section><p class="micro-heading">01 / CHOOSE TWO WEAPONS · SWITCH WITH Q</p><div class="weapon-slots"><button id="slot-0" class="${slot===0?'selected':''}" data-slot="0">Ⅰ ${weaponById(draft.weapons[0]).name}</button><button id="slot-1" class="${slot===1?'selected':''}" data-slot="1">Ⅱ ${weaponById(draft.weapons[1]).name}</button></div>
      <div class="weapon-grid">${WEAPONS.map(w=>`<button id="equip-${w.id}" data-equip="${w.id}" class="gear-card ${draft.weapons[slot]===w.id?'selected':''}" aria-pressed="${draft.weapons[slot]===w.id}"><span class="card-family">${STYLES[w.style].name}</span><strong>${w.name}</strong><span>${w.description}</span><small>${w.damage} impact · ${w.cost} resolve · ${w.range}m reach</small></button>`).join('')}</div></section>
      <section><p class="micro-heading">02 / EQUIP UP TO FOUR ABILITIES · ${draft.abilities.length}/4</p><div class="ability-grid">${ABILITIES.map(a=>{const index=draft.abilities.indexOf(a.id);return`<button id="ability-${a.id}" data-ability="${a.id}" class="ability-card ${index>=0?'selected':''}" aria-pressed="${index>=0}"><span class="ability-number">${index>=0?index+1:'+'}</span><strong>${a.name}</strong><span>${a.description}</span><small>${a.cost} resolve · ${a.cooldown}s cooldown</small></button>`;}).join('')}</div></section></div>
      <section class="equipment-row"><label>ARMOR<select id="armor"><option value="light">Light · 6.2m/s · 42 poise</option><option value="balanced">Balanced · 5.6m/s · 8% mitigation</option><option value="heavy">Heavy · 4.9m/s · 18% mitigation</option></select></label><label>TALISMAN<select id="charm"><option value="vigor">Vigor · +18 vitality</option><option value="focus">Focus · 10% shorter ability cooldowns</option><option value="edge">Edge · 8% more impact</option><option value="flow">Flow · 20% faster resolve recovery</option></select></label><label>OPENING WEAPON<select id="opening"><option value="0">Ⅰ ${weaponById(draft.weapons[0]).name}</option><option value="1">Ⅱ ${weaponById(draft.weapons[1]).name}</option></select></label></section>
      <footer class="armory-footer"><p id="armory-status" role="status">Styles are starting points. Every weapon and ability can be combined.</p><button id="armory-apply" class="primary" ${draft.abilities.length===0?'disabled':''}>APPLY LOADOUT <span>↗</span></button></footer></div>`;
    const q=(id:string)=>host.querySelector<HTMLElement>('#'+id)!;
    (q('armor') as HTMLSelectElement).value=draft.armor;(q('charm') as HTMLSelectElement).value=draft.charm;(q('opening') as HTMLSelectElement).value=String(draft.activeWeapon);
    q('armory-cancel').onclick=cancel;q('armory-apply').onclick=()=>{if(draft.abilities.length>0)apply(copyBuild(draft));};
    host.querySelectorAll<HTMLButtonElement>('[data-preset]').forEach(b=>b.onclick=()=>{const upgrades={...draft.upgrades};draft=copyBuild(PRESETS[b.dataset.preset as Style]);draft.upgrades=upgrades;redraw(b.id);});
    host.querySelectorAll<HTMLButtonElement>('[data-slot]').forEach(b=>b.onclick=()=>{slot=Number(b.dataset.slot) as 0|1;redraw(b.id);});
    host.querySelectorAll<HTMLButtonElement>('[data-equip]').forEach(b=>b.onclick=()=>{draft.weapons[slot]=b.dataset.equip!;redraw(b.id);});
    host.querySelectorAll<HTMLButtonElement>('[data-ability]').forEach(b=>b.onclick=()=>{const id=b.dataset.ability!;if(draft.abilities.includes(id))draft.abilities=draft.abilities.filter(a=>a!==id);else if(draft.abilities.length<4)draft.abilities.push(id);else {q('armory-status').textContent='Four abilities are equipped. Remove one to make room.';return;}redraw(b.id);});
    q('armor').onchange=e=>{draft.armor=(e.target as HTMLSelectElement).value as Armor;preview?.(draft);};
    q('charm').onchange=e=>{draft.charm=(e.target as HTMLSelectElement).value as Charm;preview?.(draft);};
    q('opening').onchange=e=>{draft.activeWeapon=Number((e.target as HTMLSelectElement).value) as 0|1;preview?.(draft);};
    const panel=host.querySelector<HTMLElement>('.armory-panel')!;
    panel.onkeydown=e=>{if(e.key==='Escape'){e.preventDefault();cancel();}if(e.key==='Tab'){const items=Array.from(panel.querySelectorAll<HTMLElement>('button:not(:disabled),select'));const first=items[0],last=items[items.length-1];if(e.shiftKey&&document.activeElement===first){e.preventDefault();last.focus();}else if(!e.shiftKey&&document.activeElement===last){e.preventDefault();first.focus();}}};
    preview?.(draft);if(focus)q(focus)?.focus({preventScroll:true});else q('armory-cancel').focus({preventScroll:true});
  };
  redraw();
}
