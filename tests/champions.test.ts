import { describe, expect, it } from 'vitest';
import { ABILITIES, BASELINES, PRESETS, freshBuild } from '../src/data';
import { IDLE, makeWorld, stepWorld } from '../src/combat';
import { ABILITY_INHERITANCE, createChampion } from '../src/inheritance';
import { encounterDetails, makeEncounterWorld, planExpedition } from '../src/champions';
import type { Build, Campaign, Champion, Encounter } from '../src/types';

/** Synthetic archive fixtures: no claim of a browser-earned victory. */
function champion(generation: number, build: Build = freshBuild(), id = `history-${generation}`): Champion {
  const campaign: Campaign = {
    schemaVersion: 1, id, seed: generation, startedAt: '2026-12-09T22:00:00.000Z',
    build: structuredClone(build), bout: 4, status: 'complete',
    encounters: BASELINES.map(item => ({ kind: 'baseline', id: item.id })),
    victories: BASELINES.map((item, index) => ({ index, opponentId: item.id, duration: 20,
      damageDealt: 140, damageTaken: 25, weapons: [...build.weapons], abilities: [...build.abilities] }))
  };
  return createChampion(campaign, generation);
}

describe('deterministic historical expedition selection', () => {
  it('preserves all four baselines with no history and uses the first three before the first champion', () => {
    const baselines = BASELINES.map(item => ({ kind: 'baseline', id: item.id }));
    expect(planExpedition([], 0)).toEqual(baselines); expect(planExpedition([], 0xffffffff)).toEqual(baselines);
    const first = champion(1);
    expect(planExpedition([first], 123)).toEqual([...baselines.slice(0, 3), { kind: 'champion', id: first.id }]);
  });

  it('is independent of archive array order and keeps the newest generation last', () => {
    const records = [champion(7), champion(2), champion(11), champion(3)];
    const before = JSON.stringify(records), selected = planExpedition(records, 29);
    expect(selected).toEqual(planExpedition([...records].reverse(), 29));
    expect(selected).toEqual(planExpedition([records[2], records[0], records[3], records[1]], 29));
    expect(selected).toEqual([
      { kind: 'baseline', id: 'bulwark' }, { kind: 'baseline', id: 'distance' },
      { kind: 'champion', id: 'champion-history-7' }, { kind: 'champion', id: 'champion-history-11' }
    ]);
    expect(JSON.stringify(records)).toBe(before);
    expect(() => planExpedition(Object.freeze([...records]) as unknown as Champion[], 29)).not.toThrow();
  });

  it('makes every older record selectable while bounding each expedition to two distinct historical opponents', () => {
    const records = Array.from({ length: 12 }, (_, index) => champion(index + 1));
    const reached = new Set<string>();
    for (let seed = 0; seed < 44; seed++) {
      const schedule = planExpedition(records, seed), historical = schedule.filter(item => item.kind === 'champion');
      expect(schedule).toHaveLength(4); expect(historical).toHaveLength(2);
      expect(new Set(historical.map(item => item.id)).size).toBe(2);
      expect(schedule[3].id).toBe(records[11].id); reached.add(schedule[2].id);
      expect(schedule[0].id).toBe(BASELINES[seed % 4].id);
      expect(schedule[1].id).toBe(BASELINES[(seed + 1) % 4].id);
    }
    expect([...reached].sort()).toEqual(records.slice(0, -1).map(item => item.id).sort());
  });

  it('returns fresh schedules and rejects malformed history or seeds', () => {
    const first = champion(1), second = champion(2), records = [first, second];
    const schedule = planExpedition(records, 0); schedule[0].id = 'invalid'; schedule.pop();
    expect(planExpedition(records, 0)).toHaveLength(4); expect(planExpedition(records, 0)[0].id).toBe('edge');
    expect(() => planExpedition([first, first], 0)).toThrow(/duplicate identities/);
    expect(() => planExpedition([first, champion(1, freshBuild(), 'other')], 0)).toThrow(/duplicate generations/);
    expect(() => planExpedition(new Array(1), 0)).toThrow();
    expect(() => planExpedition(Array(1001).fill(first), 0)).toThrow(/1000/);
    const corrupt = structuredClone(first); corrupt.fingerprint = 'changed';
    expect(() => planExpedition([corrupt], 0)).toThrow(/fingerprint/);
    for (const seed of [-1, .5, NaN, Infinity, 0x100000000]) expect(() => planExpedition(records, seed)).toThrow(/seed/);
  });
});

describe('real encounter resolution', () => {
  it('resolves baselines without sharing their mutable build objects', () => {
    const details = encounterDetails({ kind: 'baseline', id: 'edge' }, []);
    expect(details.label).toBe('The First Measure'); expect(details.champion).toBeUndefined();
    details.build.weapons[0] = 'pike'; details.build.abilities[0] = 'bolt'; details.build.upgrades.power = 3;
    expect(BASELINES[0].build).toEqual(PRESETS.edge);
    expect(encounterDetails({ kind: 'baseline', id: 'edge' }, []).build).toEqual(PRESETS.edge);
  });

  it('returns the exact historical equipment with a separate mutable build and validated frozen snapshot', () => {
    const build = structuredClone(PRESETS.distance); build.activeWeapon = 1; build.upgrades = { power: 1, vitality: 1, haste: 1 };
    const saved = champion(12, build), before = JSON.stringify(saved);
    const details = encounterDetails({ kind: 'champion', id: saved.id }, [saved]);
    expect(details.label).toBe('Generation 12 · Distance'); expect(details.build).toEqual(build);
    expect(details.champion).toEqual(saved); expect(details.champion).not.toBe(saved);
    expect(Object.isFrozen(details.champion!.build)).toBe(true); expect(Object.isFrozen(details.build)).toBe(false);
    details.build.weapons[0] = 'pike'; details.build.abilities.pop(); details.build.upgrades.power = 0;
    expect(JSON.stringify(saved)).toBe(before); expect(details.champion!.build).toEqual(build);
    expect(encounterDetails({ kind: 'champion', id: champion(1).id }, [champion(1)]).label).toBe('Generation 01 · Edge');
  });

  it('rejects missing, mismatched or unsupported identities instead of substituting a baseline', () => {
    const saved = champion(1);
    const invalid = [
      { kind: 'champion', id: 'champion-missing' }, { kind: 'baseline', id: 'unknown' },
      { kind: 'baseline', id: saved.id }, { kind: 'champion', id: 'edge' },
      { kind: 'unknown', id: 'edge' }, { kind: 'baseline', id: 'edge', boost: 10 }, null
    ];
    for (const value of invalid) expect(() => encounterDetails(value as Encounter, [saved])).toThrow();
    const corrupt = structuredClone(saved); corrupt.build.abilities = ['unknown'];
    expect(() => encounterDetails({ kind: 'champion', id: saved.id }, [corrupt])).toThrow();
  });
});

describe('shared historical combat rules', () => {
  it('creates a campaign world with exact inherited stats and no generation multiplier', () => {
    const inherited = structuredClone(PRESETS.bulwark);
    inherited.activeWeapon = 1; inherited.charm = 'focus'; inherited.upgrades = { power: 1, vitality: 1, haste: 1 };
    const saved = champion(50, inherited), playerBuild = freshBuild();
    const world = makeEncounterWorld(playerBuild, { kind: 'champion', id: saved.id }, [saved], 42);
    const reference = makeWorld('campaign', playerBuild, inherited), actor = world.actors[1], expected = reference.actors[1];
    expect(world.mode).toBe('campaign'); expect(world.seed).toBe(42); expect(world.result).toBe('running');
    expect(actor.label).toBe('Generation 50 · Bulwark'); expect(actor.build).toEqual(saved.build);
    expect(actor.maxHp).toBe(147); expect(actor.maxHp).toBe(expected.maxHp);
    expect(actor.maxPoise).toBe(80); expect(actor.maxPoise).toBe(expected.maxPoise);
    expect(actor.maxStamina).toBe(100); expect(actor.maxStamina).toBe(expected.maxStamina);
    expect(actor.ai!.reaction).toBe(expected.ai!.reaction); expect(actor.ai!.style).toBe(saved.style);
    expect(actor.action).toBeNull(); expect(actor.cooldowns).toEqual({}); expect(actor.statuses).toEqual({});
    actor.build.activeWeapon = 0; actor.build.abilities[0] = 'bolt'; actor.build.upgrades.vitality = 0;
    world.actors[0].build.weapons[0] = 'pike';
    expect(saved.build).toEqual(inherited); expect(playerBuild).toEqual(freshBuild());
  });

  it('limits seed variation to directional preference without changing inherited resources or capabilities', () => {
    const saved = champion(3, structuredClone(PRESETS.conduit)), encounter: Encounter = { kind: 'champion', id: saved.id };
    const even = makeEncounterWorld(freshBuild(), encounter, [saved], 12), odd = makeEncounterWorld(freshBuild(), encounter, [saved], 13);
    expect(even.actors[1].ai!.strafe).toBe(-1); expect(odd.actors[1].ai!.strafe).toBe(1);
    odd.seed = even.seed; odd.actors[1].ai!.strafe = even.actors[1].ai!.strafe;
    expect(odd).toEqual(even);
    expect(() => makeEncounterWorld(freshBuild(), encounter, [saved], -1)).toThrow();
  });

  it('preserves the direct inheritance mapping for every selected ability through world construction', () => {
    expect(ABILITIES).toHaveLength(16);
    for (const ability of ABILITIES) {
      const build = freshBuild(); build.abilities = [ability.id];
      const saved = champion(1, build, `capability-${ability.id}`);
      const world = makeEncounterWorld(freshBuild(), { kind: 'champion', id: saved.id }, [saved], 173);
      expect(world.actors[1].build.abilities).toEqual([ability.id]);
      expect(ABILITY_INHERITANCE[ability.id].executionId).toBe(ability.id);
      expect(ABILITY_INHERITANCE[ability.id].policy).toEqual(ability.policy);
      expect(world.actors[1].build).toEqual(saved.build);
    }
  });

  it('lets a historical opponent initiate and land attacks while the player supplies no recorded input', () => {
    const saved = champion(8, structuredClone(PRESETS.bulwark));
    const world = makeEncounterWorld(freshBuild(), { kind: 'champion', id: saved.id }, [saved], 42);
    for (let tick = 0; tick < 1200 && world.result === 'running' && !(world.actors[1].metrics.attacks > 0 && world.actors[1].metrics.damageDealt > 0); tick++) stepWorld(world, IDLE);
    const opponent = world.actors[1];
    expect(world.actors[0].metrics.attacks).toBe(0); expect(world.actors[0].metrics.abilities).toEqual({});
    expect(opponent.metrics.attacks).toBeGreaterThan(0); expect(opponent.metrics.damageDealt).toBeGreaterThan(0);
    const attackIds = world.events.filter(event => event.type === 'attack-start' && event.actor === opponent.id).map(event => event.action);
    expect(attackIds.every(id => saved.build.weapons.includes(id!))).toBe(true);
  });
});
