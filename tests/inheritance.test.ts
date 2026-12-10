import { describe, expect, it } from 'vitest';
import { ABILITIES, BASELINES, PRESETS, freshBuild } from '../src/data';
import { IDLE, makeWorld, stepWorld } from '../src/combat';
import { ABILITY_INHERITANCE, analyzeBuild, buildFingerprint, createChampion, hash, validateBuild, validateChampion } from '../src/inheritance';
import type { Build, Campaign, Champion } from '../src/types';

/** Seeded schema fixtures; these records do not claim an input-driven campaign win. */
function completed(build: Build = freshBuild(), id = 'fixture-campaign'): Campaign {
  return {
    schemaVersion: 1, id, seed: 1234, startedAt: '2026-12-09T18:30:00.000Z',
    build: structuredClone(build), bout: 4, status: 'complete',
    encounters: BASELINES.map(item => ({ kind: 'baseline', id: item.id })),
    victories: BASELINES.map((item, index) => ({
      index, opponentId: item.id, duration: 20 + index, damageDealt: 150 + index,
      damageTaken: 30 + index, weapons: [...build.weapons], abilities: [...build.abilities]
    }))
  };
}

const mutable = (champion = createChampion(completed(), 1)): Champion => structuredClone(champion);

describe('validated inherited builds', () => {
  it('clones all mutable build fields while preserving valid duplicate weapon slots', () => {
    const original = freshBuild();
    original.weapons = ['pike', 'pike']; original.activeWeapon = 1;
    original.abilities = ['tether']; original.upgrades = { power: 1, vitality: 2, haste: 0 };
    const clone = validateBuild(original);
    expect(clone).toEqual(original);
    clone.weapons[0] = 'rapier'; clone.abilities.push('mend'); clone.upgrades.power = 0;
    expect(original.weapons).toEqual(['pike', 'pike']);
    expect(original.abilities).toEqual(['tether']); expect(original.upgrades.power).toBe(1);
  });

  const invalidBuilds: Array<[string, (build: Build) => unknown]> = [
    ['unknown weapon', build => ({ ...build, weapons: ['longsword', 'unsupported'] })],
    ['missing weapon', build => ({ ...build, weapons: ['longsword'] })],
    ['sparse weapons', build => ({ ...build, weapons: new Array(2) })],
    ['unknown ability', build => ({ ...build, abilities: ['unsupported'] })],
    ['duplicate abilities', build => ({ ...build, abilities: ['rush', 'rush'] })],
    ['no ability', build => ({ ...build, abilities: [] })],
    ['five abilities', build => ({ ...build, abilities: ['rush', 'mend', 'nova', 'ward', 'bolt'] })],
    ['sparse abilities', build => ({ ...build, abilities: new Array(1) })],
    ['unknown armor', build => ({ ...build, armor: 'constructor' })],
    ['unknown charm', build => ({ ...build, charm: 'unsupported' })],
    ['invalid active slot', build => ({ ...build, activeWeapon: 2 })],
    ['fractional active slot', build => ({ ...build, activeWeapon: .5 })],
    ['negative upgrade', build => ({ ...build, upgrades: { ...build.upgrades, power: -1 } })],
    ['fractional upgrade', build => ({ ...build, upgrades: { ...build.upgrades, vitality: .5 } })],
    ['nonfinite upgrade', build => ({ ...build, upgrades: { ...build.upgrades, haste: Infinity } })],
    ['individual cap', build => ({ ...build, upgrades: { power: 4, vitality: 0, haste: 0 } })],
    ['total campaign cap', build => ({ ...build, upgrades: { power: 2, vitality: 1, haste: 1 } })],
    ['unsupported build field', build => ({ ...build, invincible: true })],
    ['unsupported upgrade field', build => ({ ...build, upgrades: { ...build.upgrades, armor: 1 } })]
  ];
  it.each(invalidBuilds)('rejects %s', (_label, corrupt) => {
    expect(() => validateBuild(corrupt(freshBuild()))).toThrow();
  });

  it('rejects non-objects and requires every schema field', () => {
    for (const value of [null, [], {}, 'build']) expect(() => validateBuild(value)).toThrow();
    const build: Partial<Build> = freshBuild(); delete build.charm;
    expect(() => validateBuild(build)).toThrow();
  });
});

describe('immutable and deterministic champion snapshots', () => {
  it('preserves the actual build and all four source victories without retaining input references', () => {
    const build = structuredClone(PRESETS.distance); build.upgrades = { power: 1, vitality: 1, haste: 1 };
    const campaign = completed(build), champion = createChampion(campaign, 1);
    expect(champion.id).toBe('champion-fixture-campaign');
    expect(champion.createdAt).toBe(campaign.startedAt);
    expect(champion.build).toEqual(build); expect(champion.sourceVictories).toEqual(campaign.victories);
    campaign.build.weapons[0] = 'warhammer'; campaign.build.abilities[0] = 'mend'; campaign.build.upgrades.power = 3;
    campaign.victories[3].weapons[0] = 'rapier'; campaign.victories[0].abilities[0] = 'ward'; campaign.victories[0].damageTaken = 999;
    expect(champion.build).toEqual(build);
    expect(champion.sourceVictories[3].weapons[0]).toBe('recurve');
    expect(champion.sourceVictories[0].abilities[0]).toBe('blink');
    expect(champion.sourceVictories[0].damageTaken).toBe(30);
  });

  it('deep freezes equipment, analysis, parents and nested battle records', () => {
    const champion = createChampion(completed(), 1);
    for (const value of [champion, champion.build, champion.build.weapons, champion.build.abilities,
      champion.build.upgrades, champion.styleInfluences, champion.strengths, champion.weaknesses,
      champion.synergies, champion.parentIds, champion.sourceVictories, champion.sourceVictories[0],
      champion.sourceVictories[0].weapons, champion.sourceVictories[0].abilities]) expect(Object.isFrozen(value)).toBe(true);
    expect(() => champion.build.abilities.push('bolt')).toThrow();
    expect(Reflect.set(champion.build.upgrades, 'power', 3)).toBe(false);
    expect(Reflect.set(champion.sourceVictories[0], 'damageDealt', 999)).toBe(false);
  });

  it('repeated completion and field-order changes produce identical identity, seed and fingerprint', () => {
    const campaign = completed(), first = createChampion(campaign, 1), second = createChampion(structuredClone(campaign), 1);
    expect(second).toEqual(first); expect(second).not.toBe(first);
    const reordered = { ...campaign, build: { upgrades: { haste: 0, vitality: 0, power: 0 }, charm: 'vigor', armor: 'balanced', abilities: [...campaign.build.abilities], activeWeapon: 0, weapons: [...campaign.build.weapons] } };
    expect(createChampion(reordered as Campaign, 1)).toEqual(first);
    expect(validateChampion(JSON.parse(JSON.stringify(first)))).toEqual(first);
    expect(hash('same seed 🜁')).toBe(hash('same seed 🜁'));
    expect(hash('different seed')).not.toBe(hash('same seed 🜁'));
  });

  it('separates campaign identity from build integrity without generation-based power growth', () => {
    const first = createChampion(completed(), 1);
    const otherCampaign = createChampion(completed(freshBuild(), 'another-campaign'), 1);
    expect(otherCampaign.id).not.toBe(first.id); expect(otherCampaign.seed).not.toBe(first.seed);
    const changedBuild = freshBuild(); changedBuild.upgrades.power = 1;
    const changed = createChampion(completed(changedBuild), 1);
    expect(changed.id).toBe(first.id); expect(changed.fingerprint).not.toBe(first.fingerprint);
    expect(changed.seed).not.toBe(first.seed); expect(buildFingerprint(changedBuild)).not.toBe(buildFingerprint(freshBuild()));
    const later = createChampion(completed(), 99);
    expect(later.build).toEqual(first.build); expect(later.seed).toBe(first.seed);
    expect(later.strengths).toEqual(first.strengths);
    const world = makeWorld('campaign', first.build, later.build), [player, opponent] = world.actors;
    expect(opponent.maxHp).toBe(player.maxHp); expect(opponent.maxPoise).toBe(player.maxPoise); expect(opponent.maxStamina).toBe(player.maxStamina);
    expect(Object.isFrozen(opponent.build)).toBe(false);
  });

  it('retains direct parent identity without mutating parent snapshots', () => {
    const parent = createChampion(completed(), 1);
    const campaign = completed(structuredClone(PRESETS.bulwark), 'child-campaign');
    campaign.encounters[3] = { kind: 'champion', id: parent.id };
    campaign.victories[3].opponentId = parent.id;
    const parents = [parent.id], child = createChampion(campaign, 2, parents);
    parents[0] = 'champion-unrelated';
    expect(child.parentIds).toEqual([parent.id]); expect(parent.build).toEqual(freshBuild());
    expect(validateChampion(child)).toEqual(child);
  });

  it('requires a completed four-bout campaign with matching source records and final equipment', () => {
    const corruptions: Array<(campaign: Campaign) => void> = [
      campaign => { campaign.status = 'reward'; },
      campaign => { campaign.bout = 3; },
      campaign => { campaign.victories.pop(); },
      campaign => { campaign.victories[2].index = 1; },
      campaign => { campaign.victories[1].opponentId = 'edge'; },
      campaign => { campaign.victories[0].damageDealt = NaN; },
      campaign => { campaign.victories[0].duration = -1; },
      campaign => { campaign.victories[0].duration = 86401; },
      campaign => { campaign.victories[0].abilities = ['unsupported']; },
      campaign => { campaign.build.weapons[0] = 'pike'; },
      campaign => { campaign.build.abilities[0] = 'focus'; },
      campaign => { campaign.encounters[0].kind = 'champion'; },
      campaign => { campaign.encounters = new Array(4); },
      campaign => { campaign.startedAt = '2026-12-09'; }
    ];
    for (const corrupt of corruptions) { const campaign = completed(); corrupt(campaign); expect(() => createChampion(campaign, 1)).toThrow(); }
    for (const generation of [0, -1, .5, NaN]) expect(() => createChampion(completed(), generation)).toThrow();
    for (const parents of [['champion-fixture-campaign'], ['champion-old', 'champion-old'], ['unknown'], Array.from({ length: 5 }, (_, index) => `champion-${index}`)]) expect(() => createChampion(completed(), 2, parents)).toThrow();
  });
});

describe('strict champion validation', () => {
  const corruptions: Array<[string, (champion: Champion) => unknown]> = [
    ['unsupported version', champion => ({ ...champion, schemaVersion: 2 })],
    ['identity mismatch', champion => ({ ...champion, id: 'champion-other' })],
    ['invalid date', champion => ({ ...champion, createdAt: 'yesterday' })],
    ['invalid generation', champion => ({ ...champion, generation: 0 })],
    ['unexpected seed', champion => ({ ...champion, seed: champion.seed ^ 1 })],
    ['invalid fingerprint', champion => ({ ...champion, fingerprint: 'bad' })],
    ['wrong style', champion => ({ ...champion, style: 'distance' })],
    ['wrong influence', champion => ({ ...champion, styleInfluences: { ...champion.styleInfluences, edge: 99 } })],
    ['invented strength', champion => ({ ...champion, strengths: [...champion.strengths, 'Invulnerability'] })],
    ['missing weakness', champion => ({ ...champion, weaknesses: [] })],
    ['invented synergy', champion => ({ ...champion, synergies: ['Instant unavoidable victory'] })],
    ['missing victory', champion => ({ ...champion, victories: 3 })],
    ['unknown content', champion => ({ ...champion, build: { ...champion.build, abilities: ['secret-attack'] } })],
    ['over-budget build', champion => ({ ...champion, build: { ...champion.build, upgrades: { power: 3, vitality: 3, haste: 3 } } })],
    ['unsupported metadata', champion => ({ ...champion, inputReplay: [1, 2, 3] })]
  ];
  it.each(corruptions)('rejects %s', (_label, corrupt) => expect(() => validateChampion(corrupt(mutable()))).toThrow());

  it('detects changed valid metrics, dates, gear and parent metadata through the content fingerprint', () => {
    const mutations: Array<(champion: Champion) => void> = [
      champion => { champion.sourceVictories[0].damageTaken += .1; },
      champion => { champion.createdAt = '2026-12-10T18:30:00.000Z'; },
      champion => { champion.generation++; },
      champion => { champion.parentIds = ['champion-old']; },
      champion => { champion.build.charm = 'flow'; }
    ];
    for (const mutate of mutations) { const champion = mutable(); mutate(champion); expect(() => validateChampion(champion)).toThrow(); }
  });

  it('returns an independent frozen reconstruction after a JSON restore', () => {
    const imported = mutable(), validated = validateChampion(imported);
    imported.build.weapons[0] = 'pike'; imported.sourceVictories[0].damageTaken = 900;
    expect(validated.build.weapons[0]).toBe('longsword'); expect(validated.sourceVictories[0].damageTaken).toBe(30);
    expect(Object.isFrozen(validated.sourceVictories[0])).toBe(true);
  });
});

describe('actual capability inheritance and build analysis', () => {
  it('maps every selectable ability directly and lets autonomous policy start and fire it through the shared executor', () => {
    expect(Object.keys(ABILITY_INHERITANCE).sort()).toEqual(ABILITIES.map(ability => ability.id).sort());
    expect(ABILITIES).toHaveLength(16);
    for (const ability of ABILITIES) {
      const mapping = ABILITY_INHERITANCE[ability.id];
      expect(mapping.executionId).toBe(ability.id); expect(mapping.treatment).toBe('direct');
      expect(mapping.policy).toEqual(ability.policy); expect(Object.isFrozen(mapping.policy)).toBe(true);
      const build = freshBuild(); build.weapons = ['longsword', 'longsword']; build.abilities = [ability.id];
      const champion = createChampion(completed(build, `ability-${ability.id}`), 1);
      const world = makeWorld('campaign', freshBuild(), champion.build), [player, opponent] = world.actors;
      const close = ['nova', 'ward', 'riposte', 'rupture', 'siphon', 'frost', 'orbit'].includes(ability.id);
      player.pos = { x: 0, z: 0 }; opponent.pos = { x: 0, z: close ? -2.5 : -6 };
      player.prev = { ...player.pos }; opponent.prev = { ...opponent.pos };
      player.facing = Math.PI; opponent.facing = 0; opponent.ai!.nextDecision = 0;
      if (ability.id === 'mend' || ability.id === 'siphon') opponent.hp = opponent.maxHp * .4;
      if (ability.id === 'ward' || ability.id === 'riposte') {
        player.state = 'windup'; player.action = { id: 'longsword', kind: 'weapon', elapsed: 0, windup: .23, active: .16, recovery: .3, facing: Math.PI, hitIds: [], fired: false, combo: 0 };
      }
      stepWorld(world, IDLE);
      expect(opponent.action?.id, ability.id).toBe(ability.id);
      expect(opponent.action?.windup, ability.id).toBe(ability.windup);
      expect(opponent.cooldowns[ability.id], ability.id).toBe(ability.cooldown);
      expect(opponent.stamina, ability.id).toBe(100 - ability.cost);
      for (let tick = 0; tick < 100 && !world.events.some(event => event.type === 'ability-fired' && event.actor === opponent.id && event.action === ability.id); tick++) stepWorld(world, IDLE);
      expect(world.events.some(event => event.type === 'ability-fired' && event.actor === opponent.id && event.action === ability.id), ability.id).toBe(true);
      expect(opponent.build.abilities).toEqual([ability.id]);
    }
  });

  it('distinguishes the four styles and derives weighted influence from actual equipment', () => {
    for (const style of ['edge', 'bulwark', 'distance', 'conduit'] as const) expect(analyzeBuild(PRESETS[style]).style).toBe(style);
    const analyses = Object.values(PRESETS).map(analyzeBuild);
    expect(new Set(analyses.map(analysis => JSON.stringify(analysis.strengths))).size).toBe(4);
    expect(new Set(analyses.map(analysis => JSON.stringify(analysis.weaknesses))).size).toBe(4);
    expect(analyses[1].styleInfluences).toEqual({ edge: 0, bulwark: 10, distance: 0, conduit: 0 });
    const hybrid = freshBuild(); hybrid.weapons = ['longsword', 'scepter']; hybrid.abilities = ['frost', 'ward', 'focus', 'mend'];
    hybrid.armor = 'heavy'; hybrid.charm = 'edge'; hybrid.upgrades = { power: 1, vitality: 1, haste: 1 };
    const analysis = analyzeBuild(hybrid);
    expect(analysis.styleInfluences).toEqual({ edge: 3, bulwark: 4, distance: 0, conduit: 3 });
    expect(analysis.style).toBe('bulwark');
    expect(analysis.strengths).toContain('Maximum vitality: 147; maximum resolve remains 100.');
    expect(analysis.synergies.some(text => text.includes('0.82 × 0.62'))).toBe(true);
    expect(analysis.synergies.some(text => text.includes('1.06 × 1.08 × 1.2'))).toBe(true);
    expect(analysis.synergies.some(text => text.includes('0.55'))).toBe(true);
  });
});
