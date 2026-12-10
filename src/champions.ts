import type { Build, Champion, Encounter, World } from './types';
import { BASELINES, STYLES } from './data';
import { makeWorld } from './combat';
import { validateBuild, validateChampion } from './inheritance';

export type EncounterDetails = {
  kind: Encounter['kind']; id: string; label: string; build: Build; champion?: Champion;
};

function validSeed(value: number): number {
  if (!Number.isSafeInteger(value) || value < 0 || value > 0xffffffff) throw new Error('Encounter seed must be an unsigned 32-bit integer.');
  return value;
}

/** Work on independent, validated records. Generation, never input order, defines age. */
function history(champions: Champion[]): Champion[] {
  if (!Array.isArray(champions) || champions.length > 1000) throw new Error('Champion history must contain at most 1000 records.');
  const records = Array.from(champions, validateChampion);
  if (new Set(records.map(champion => champion.id)).size !== records.length) throw new Error('Champion history contains duplicate identities.');
  if (new Set(records.map(champion => champion.generation)).size !== records.length) throw new Error('Champion history contains duplicate generations.');
  return records.sort((a, b) => a.generation - b.generation || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
}

/** Four encounters, with at most two historical opponents and the newest always last. */
export function planExpedition(champions: Champion[], seed: number): Encounter[] {
  validSeed(seed);
  const records = history(champions);
  const baseline = (index: number): Encounter => ({ kind: 'baseline', id: BASELINES[index].id });
  if (!records.length) return BASELINES.map((_, index) => baseline(index));
  const latest: Encounter = { kind: 'champion', id: records[records.length - 1].id };
  if (records.length === 1) return [baseline(0), baseline(1), baseline(2), latest];
  const rotation = seed % BASELINES.length;
  const older = records[seed % (records.length - 1)];
  return [baseline(rotation), baseline((rotation + 1) % BASELINES.length), { kind: 'champion', id: older.id }, latest];
}

/** Resolve only real catalogue/snapshot IDs, and keep the live build separate from history. */
export function encounterDetails(encounter: Encounter, champions: Champion[]): EncounterDetails {
  if (!encounter || typeof encounter !== 'object' || Array.isArray(encounter)
    || Reflect.ownKeys(encounter).length !== 2 || !Object.hasOwn(encounter, 'kind') || !Object.hasOwn(encounter, 'id')
    || typeof encounter.id !== 'string' || (encounter.kind !== 'baseline' && encounter.kind !== 'champion')) throw new Error('Encounter must specify a supported kind and ID.');
  const records = history(champions);
  if (encounter.kind === 'baseline') {
    const baseline = BASELINES.find(item => item.id === encounter.id);
    if (!baseline) throw new Error('Unknown baseline encounter: ' + encounter.id);
    return { kind: 'baseline', id: baseline.id, label: baseline.name, build: validateBuild(baseline.build) };
  }
  const champion = records.find(item => item.id === encounter.id);
  if (!champion) throw new Error('Historical champion is missing: ' + encounter.id);
  return {
    kind: 'champion', id: champion.id,
    label: `Generation ${String(champion.generation).padStart(2, '0')} · ${STYLES[champion.style].name}`,
    build: validateBuild(champion.build), champion
  };
}

/** Historical opponents enter the same executor with their exact inherited equipment and stats. */
export function makeEncounterWorld(playerBuild: Build, encounter: Encounter, champions: Champion[], seed: number): World {
  const encounterSeed = validSeed(seed), details = encounterDetails(encounter, champions);
  const world = makeWorld('campaign', validateBuild(playerBuild), details.build, details.label);
  world.seed = encounterSeed;
  // Directional variety only: reaction timing, resources, ranges and damage remain shared.
  const enemy = world.actors.find(actor => actor.side === 'enemy');
  if (enemy?.ai) enemy.ai.strafe = encounterSeed % 2 === 0 ? -1 : 1;
  return world;
}
