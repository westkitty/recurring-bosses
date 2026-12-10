import type { BattleRecord, Build, Campaign, Encounter, World } from './types';
import { ABILITIES, ARMORS, BASELINES, CHARMS, WEAPONS } from './data';
import { validateBuild } from './inheritance';

export type Upgrade = keyof Build['upgrades'];
export type RewardOffer = { kind: 'weapon' | 'ability' | 'armor' | 'charm'; id: string; name: string; description: string };
const fail = (message: string): never => { throw new Error('Invalid campaign: ' + message); };
const object = (value: unknown, keys?: string[]): Record<string, unknown> => { if (value === null || typeof value !== 'object' || Array.isArray(value)) return fail('expected an object'); const o = value as Record<string, unknown>; if (Object.getPrototypeOf(o) !== Object.prototype && Object.getPrototypeOf(o) !== null) return fail('expected a plain object'); if (keys && (Reflect.ownKeys(o).length !== keys.length || Reflect.ownKeys(o).some(k => typeof k !== 'string' || !keys.includes(k)))) return fail('missing or unsupported fields'); return o; };
const identifier = (value: unknown, max = 160): string => typeof value === 'string' && value.length <= max && /^[A-Za-z0-9_-]{1,160}$/.test(value) ? value : fail('invalid identifier');
const number = (value: unknown, max: number): number => typeof value === 'number' && Number.isFinite(value) && value >= 0 && value <= max ? value : fail('invalid number');
const integer = (value: unknown, max: number): number => { const n = number(value, max); return Number.isInteger(n) ? n : fail('expected an integer'); };
const iso = (value: unknown): string => { if (typeof value !== 'string' || !Number.isFinite(Date.parse(value)) || new Date(value).toISOString() !== value) fail('invalid date'); return value as string; };

/** Explicit save boundary. No combat state or renderer object enters a campaign checkpoint. */
export function validateCampaign(value: unknown): Campaign {
  const c = object(value, ['schemaVersion', 'id', 'seed', 'startedAt', 'build', 'bout', 'status', 'encounters', 'victories']);
  if (c.schemaVersion !== 1) fail('unsupported schema version');
  const id = identifier(c.id, 128), seed = integer(c.seed, 0xffffffff), startedAt = iso(c.startedAt), build = validateBuild(c.build), bout = integer(c.bout, 4);
  if (!['ready', 'reward', 'complete'].includes(String(c.status))) fail('invalid status');
  const status = c.status as Campaign['status'];
  if (status === 'complete' ? bout !== 4 : status === 'reward' ? bout < 1 || bout > 3 : bout > 3) fail('status and encounter index disagree');
  if (!Array.isArray(c.encounters) || c.encounters.length !== 4) fail('exactly four encounters required');
  const encounters: Encounter[] = (c.encounters as unknown[]).map(value => { const e = object(value, ['kind', 'id']); if (e.kind !== 'baseline' && e.kind !== 'champion') fail('unknown encounter kind'); const id = identifier(e.id); if (e.kind === 'baseline' && !BASELINES.some(b => b.id === id)) fail('unknown baseline'); return { kind: e.kind as Encounter['kind'], id }; });
  if (!Array.isArray(c.victories) || c.victories.length !== bout) fail('victory count and encounter index disagree');
  const victories: BattleRecord[] = (c.victories as unknown[]).map((value, index) => {
    const r = object(value, ['index', 'opponentId', 'duration', 'damageDealt', 'damageTaken', 'weapons', 'abilities']); if (r.index !== index || r.opponentId !== encounters[index].id) fail('victory order or opponent mismatch');
    const equipment = validateBuild({ ...build, weapons: r.weapons, abilities: r.abilities });
    return { index, opponentId: encounters[index].id, duration: number(r.duration, 86400), damageDealt: number(r.damageDealt, 1e7), damageTaken: number(r.damageTaken, 1e7), weapons: equipment.weapons, abilities: equipment.abilities };
  });
  if (status === 'complete') {
    const last = victories[3];
    if (JSON.stringify(build.weapons) !== JSON.stringify(last.weapons) || JSON.stringify(build.abilities) !== JSON.stringify(last.abilities)) fail('equipment differs from the final recorded victory');
  }
  const awarded = Math.min(3, bout - (status === 'reward' ? 1 : 0));
  if (Object.values(build.upgrades).reduce((a, b) => a + b, 0) > awarded) fail('upgrade budget exceeds completed rewards');
  return { schemaVersion: 1, id, seed, startedAt, build, bout, status, encounters, victories };
}

export function createCampaign(build: Build, options: { id?: string; seed?: number; startedAt?: string; encounters?: Encounter[] } = {}): Campaign {
  return validateCampaign({ schemaVersion: 1, id: options.id ?? crypto.randomUUID(), seed: options.seed ?? crypto.getRandomValues(new Uint32Array(1))[0], startedAt: options.startedAt ?? new Date().toISOString(), build: { ...structuredClone(build), upgrades: { power: 0, vitality: 0, haste: 0 } }, bout: 0, status: 'ready', encounters: options.encounters ?? BASELINES.map(b => ({ kind: 'baseline', id: b.id })), victories: [] });
}

/** The only progression transition consumes an actual, completed campaign world. */
export function recordVictory(campaign: Campaign, world: World, opponentId: string): Campaign {
  const c = validateCampaign(campaign);
  if (c.status !== 'ready' || c.bout >= 4 || opponentId !== c.encounters[c.bout].id) throw new Error('This encounter is not awaiting a victory.');
  if (world.mode !== 'campaign' || world.result !== 'victory' || !world.actors[0] || world.actors[0].hp <= 0 || !world.actors.some(a => a.side === 'enemy') || world.actors.some(a => a.side === 'enemy' && a.hp > 0)) throw new Error('Only a completed campaign battle can advance the expedition.');
  const player = world.actors[0];
  const build = validateBuild(player.build);
  if (JSON.stringify(build.upgrades) !== JSON.stringify(c.build.upgrades)) throw new Error('Upgrades changed outside an expedition reward.');
  const record: BattleRecord = { index: c.bout, opponentId, duration: world.time, damageDealt: player.metrics.damageDealt, damageTaken: player.metrics.damageTaken, weapons: [...build.weapons], abilities: [...build.abilities] };
  return validateCampaign({ ...c, build, bout: c.bout + 1, status: c.bout === 3 ? 'complete' : 'reward', victories: [...c.victories, record] });
}

/** Stable loot offers belong to the saved campaign seed and completed encounter. */
export function rewardOffers(campaign: Campaign): RewardOffer[] {
  const c = validateCampaign(campaign); if (c.status !== 'reward') return [];
  const pick = <T>(items: T[], salt: number): T => items[((c.seed ^ Math.imul(c.bout + salt, 2654435761)) >>> 0) % items.length];
  const weapon = pick(WEAPONS.filter(w => !c.build.weapons.includes(w.id)), 1);
  const ability = pick(ABILITIES.filter(a => !c.build.abilities.includes(a.id)), 2);
  const armor = pick(Object.entries(ARMORS).filter(([id]) => id !== c.build.armor), 3);
  const charm = pick(Object.entries(CHARMS).filter(([id]) => id !== c.build.charm), 4);
  return [{ kind: 'weapon', id: weapon.id, name: weapon.name, description: weapon.description }, { kind: 'ability', id: ability.id, name: ability.name, description: ability.description }, { kind: 'armor', id: armor[0], ...armor[1] }, { kind: 'charm', id: charm[0], ...charm[1] }];
}

export function takeReward(campaign: Campaign, upgrade: Upgrade, offer: RewardOffer | null = null, slot = 0): Campaign {
  const c = validateCampaign(campaign);
  if (c.status !== 'reward') throw new Error('This expedition has no unclaimed reward.');
  if (!['power', 'vitality', 'haste'].includes(upgrade)) throw new Error('Unknown upgrade.');
  const build = structuredClone(c.build); build.upgrades[upgrade]++;
  if (offer) {
    if (!rewardOffers(c).some(o => o.kind === offer.kind && o.id === offer.id)) throw new Error('That item was not offered by this encounter.');
    if (offer.kind === 'weapon') { if (slot !== 0 && slot !== 1) throw new Error('Choose a weapon slot.'); build.weapons[slot] = offer.id; }
    if (offer.kind === 'ability') { if (!Number.isInteger(slot) || slot < 0 || slot > Math.min(3, build.abilities.length)) throw new Error('Choose an ability slot.'); build.abilities[slot] = offer.id; }
    if (offer.kind === 'armor') build.armor = offer.id as Build['armor'];
    if (offer.kind === 'charm') build.charm = offer.id as Build['charm'];
  }
  return validateCampaign({ ...c, build: validateBuild(build), status: 'ready' });
}
