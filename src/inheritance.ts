import type { Ability, BattleRecord, Build, Campaign, Champion, Style } from './types';
import { ABILITIES, ARMORS, BASELINES, CHARMS, WEAPONS, abilityById, buildStyle, weaponById } from './data';

const STYLES: Style[] = ['edge', 'bulwark', 'distance', 'conduit'];
const BUILD_KEYS = ['weapons', 'activeWeapon', 'abilities', 'armor', 'charm', 'upgrades'];
const RECORD_KEYS = ['index', 'opponentId', 'duration', 'damageDealt', 'damageTaken', 'weapons', 'abilities'];
const CHAMPION_KEYS = ['schemaVersion', 'id', 'campaignId', 'generation', 'seed', 'createdAt', 'build', 'style', 'styleInfluences', 'strengths', 'weaknesses', 'synergies', 'parentIds', 'victories', 'sourceVictories', 'fingerprint'];
const weaponIds = new Set(WEAPONS.map(item => item.id));
const abilityIds = new Set(ABILITIES.map(item => item.id));

function fail(label: string, detail: string): never { throw new Error(`${label}: ${detail}`); }

function record(value: unknown, label: string, keys: readonly string[]): Record<string, unknown> {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) fail(label, 'expected an object');
  const prototype = Object.getPrototypeOf(value);
  if (prototype !== Object.prototype && prototype !== null) fail(label, 'expected a plain object');
  const actual = Reflect.ownKeys(value);
  if (actual.length !== keys.length || actual.some(key => typeof key !== 'string' || !keys.includes(key))) fail(label, 'missing or unsupported fields');
  return value as Record<string, unknown>;
}

function integer(value: unknown, label: string, min: number, max = Number.MAX_SAFE_INTEGER): number {
  if (typeof value !== 'number' || !Number.isSafeInteger(value) || value < min || value > max) fail(label, `expected an integer from ${min} to ${max}`);
  return value;
}

function metric(value: unknown, label: string, max: number): number {
  if (typeof value !== 'number' || !Number.isFinite(value) || value < 0 || value > max) fail(label, `expected a finite number from 0 to ${max}`);
  return value;
}

function identifier(value: unknown, label: string, max = 128): string {
  if (typeof value !== 'string' || value.length < 1 || value.length > max || !/^[A-Za-z0-9_-]+$/u.test(value)) fail(label, `expected an alphanumeric, underscore or hyphen identifier of at most ${max} characters`);
  return value;
}

function isoDate(value: unknown, label: string): string {
  if (typeof value !== 'string') fail(label, 'expected a canonical ISO timestamp');
  const timestamp = Date.parse(value);
  if (!Number.isFinite(timestamp) || new Date(timestamp).toISOString() !== value) fail(label, 'expected a canonical ISO timestamp');
  return value;
}

function weapons(value: unknown, label: string): [string, string] {
  if (!Array.isArray(value) || value.length !== 2 || [...value].some(id => typeof id !== 'string' || !weaponIds.has(id))) fail(label, 'expected exactly two known weapon IDs');
  return [value[0], value[1]];
}

function abilities(value: unknown, label: string): string[] {
  if (!Array.isArray(value) || value.length < 1 || value.length > 4 || [...value].some(id => typeof id !== 'string' || !abilityIds.has(id)) || new Set(value).size !== value.length) fail(label, 'expected one to four unique known ability IDs');
  return [...value];
}

/** Return a clean mutable copy; a live actor is allowed to switch its active weapon. */
export function validateBuild(value: unknown): Build {
  const input = record(value, 'Build', BUILD_KEYS);
  const upgrades = record(input.upgrades, 'Build.upgrades', ['power', 'vitality', 'haste']);
  const power = integer(upgrades.power, 'Build.upgrades.power', 0, 3);
  const vitality = integer(upgrades.vitality, 'Build.upgrades.vitality', 0, 3);
  const haste = integer(upgrades.haste, 'Build.upgrades.haste', 0, 3);
  if (power + vitality + haste > 3) fail('Build.upgrades', 'the campaign budget is three total points');
  if (typeof input.armor !== 'string' || !Object.hasOwn(ARMORS, input.armor)) fail('Build.armor', 'unknown armor');
  if (typeof input.charm !== 'string' || !Object.hasOwn(CHARMS, input.charm)) fail('Build.charm', 'unknown charm');
  return {
    weapons: weapons(input.weapons, 'Build.weapons'),
    activeWeapon: integer(input.activeWeapon, 'Build.activeWeapon', 0, 1) as 0 | 1,
    abilities: abilities(input.abilities, 'Build.abilities'),
    armor: input.armor as Build['armor'], charm: input.charm as Build['charm'],
    upgrades: { power, vitality, haste }
  };
}

function deepFreeze<T>(value: T): T {
  if (value !== null && typeof value === 'object') {
    for (const child of Object.values(value)) deepFreeze(child);
    Object.freeze(value);
  }
  return value;
}

export type InheritedAbilityPolicy = {
  abilityId: string; executionId: string; treatment: 'direct'; style: Style;
  policy: Ability['policy'];
};

/** All sixteen abilities retain their actual ID and the shared executor's rules. */
export const ABILITY_INHERITANCE: Readonly<Record<string, InheritedAbilityPolicy>> = deepFreeze(Object.fromEntries(
  ABILITIES.map(ability => [ability.id, {
    abilityId: ability.id, executionId: ability.id, treatment: 'direct' as const,
    style: ability.style, policy: { ...ability.policy }
  }])
));

export type BuildAnalysis = Pick<Champion, 'style' | 'styleInfluences' | 'strengths' | 'weaknesses' | 'synergies'>;

const weaponStrength: Record<string, string> = {
  longsword: 'Longsword: the third chained cut deals 25% more damage and reaches 0.35 units farther.',
  recurve: 'Recurve bow: a 23-unit/second arrow reaches 18 units; movement continues at 80% during its action.',
  rapier: 'Rapier: a 0.18-second windup and 55% bonus damage against a target in recovery.',
  greatblade: 'Greatblade: a 3.4-radian cleave can hit every opponent in its arc for 34 base damage and 50 stagger.',
  'twin-knives': 'Twin knives: two independent cuts, each dealing 11 base damage, can connect within one attack.',
  warhammer: 'Warhammer: 85 stagger and twice the normal resolve drain against a raised front guard.',
  halberd: 'Halberd: 4.1 units of base reach and 25% bonus damage at distances of at least 2.6 units.',
  repeater: 'Repeater: three eight-damage rounds release 0.12 seconds apart along a committed aim.',
  chakram: 'Chakram: the outward and returning legs can each hit a target once; movement changes the return path.',
  scepter: 'Conduit scepter: a large, slow 28-damage orb can pass through up to three opponents.',
  pike: 'Pike: the 3.35-unit thrust advances up to 0.8 units before checking contact, subject to collision.',
  'chain-lash': 'Chain lash: 4.8 units of base reach and a pull of up to 0.8 units, stopped by collision and minimum separation.'
};

const number = (value: number): string => String(Number(value.toFixed(3)));

/** Mechanical facts and conditional combinations; this analysis never changes stats. */
export function analyzeBuild(value: Build): BuildAnalysis {
  const build = validateBuild(value);
  const selectedWeapons = [...new Set(build.weapons)].map(weaponById);
  const selectedAbilities = build.abilities.map(abilityById);
  const has = (id: string): boolean => build.abilities.includes(id);
  const hasWeapon = (id: string): boolean => build.weapons.includes(id);
  const ranged = selectedWeapons.filter(weapon => weapon.shots > 0);
  const melee = selectedWeapons.filter(weapon => weapon.shots === 0);
  const styleInfluences: Record<Style, number> = { edge: 0, bulwark: 0, distance: 0, conduit: 0 };
  for (const id of build.weapons) styleInfluences[weaponById(id).style] += 2;
  for (const ability of selectedAbilities) styleInfluences[ability.style] += 1;
  if (build.armor === 'heavy') styleInfluences.bulwark += 2;
  const maxHp = 120 + build.upgrades.vitality * 12 + (build.charm === 'vigor' ? 18 : 0) + (build.armor === 'heavy' ? 15 : 0);
  const strengths = [
    `${ARMORS[build.armor].name}: ${ARMORS[build.armor].description}`,
    `Maximum vitality: ${maxHp}; maximum resolve remains 100.`,
    `${CHARMS[build.charm].name} charm: ${CHARMS[build.charm].description}`,
    ...selectedWeapons.map(weapon => weaponStrength[weapon.id]),
    ...selectedAbilities.map(ability => `${ability.name}: ${ability.description}`)
  ];
  if (build.upgrades.power) strengths.push(`Power upgrades multiply outgoing damage by ${number(1 + build.upgrades.power * .06)} before charm and timed focus modifiers.`);
  if (build.upgrades.haste) strengths.push(`Haste upgrades multiply ability cooldowns by ${number(1 - build.upgrades.haste * .04)} before the Focus charm modifier.`);

  const weaknesses: string[] = [];
  if (build.armor === 'light') weaknesses.push('Light armor has 42 poise and no passive damage reduction.');
  else if (build.armor === 'heavy') weaknesses.push('Heavy armor moves at 4.9 units/second, compared with 5.6 balanced and 6.2 light.');
  else weaknesses.push('Balanced armor has 60 poise and 8% damage reduction; it cannot absorb attacks without limit.');
  if (!ranged.length) weaknesses.push(`Neither equipped weapon fires projectiles; the longest base melee reach is ${number(Math.max(...melee.map(weapon => weapon.range)))} units.`);
  if (!melee.length) weaknesses.push('Both weapons use projectiles with travel time; obstacles intercept them and close approaches leave no melee weapon to swap to.');
  const committed = selectedWeapons.filter(weapon => weapon.windup >= .48 || weapon.recovery >= .5);
  if (committed.length) weaknesses.push(`Committed attack windows: ${committed.map(weapon => `${weapon.name} ${number(weapon.windup)}s windup / ${number(weapon.recovery)}s recovery`).join('; ')}.`);
  if (hasWeapon('halberd')) weaknesses.push('Halberd deals only 55% of base damage inside 1.8 units.');
  const narrow = melee.filter(weapon => weapon.arc <= .5);
  if (narrow.length) weaknesses.push(`${narrow.map(weapon => weapon.name).join(' and ')} use narrow committed thrusts; turning after release does not redirect their contact arc.`);
  if (has('mend')) weaknesses.push('Second breath can be interrupted during its 0.7-second windup.');
  if (has('siphon')) weaknesses.push('Siphon pulse heals only after a legal hit; an evaded or obstructed pulse restores nothing.');
  if (!has('mend') && !has('siphon')) weaknesses.push('No equipped ability restores vitality.');
  if (has('blink')) weaknesses.push('Slipstep grants no invulnerability and cannot pass through obstacles.');
  weaknesses.push('All attacks and casts pay resolve and retain their windup, recovery and cooldown; generation grants no immunity or stat bonus.');

  const synergies: string[] = [];
  if (melee.length && ranged.length) synergies.push('A ranged and melee pair supports reach-based swaps: the policy requests the longer weapon outside reach and a melee weapon inside 2.3 units. Swapping requires idle state.');
  if (hasWeapon('halberd') && hasWeapon('warhammer')) synergies.push('Halberd covers longer spacing; the policy swaps from Halberd to Warhammer inside 2.3 units, avoiding the Halberd close-range penalty.');
  if (has('rush') && melee.length) synergies.push('Driving rush moves up to 3.84 units before its close strike, helping the equipped melee weapon enter reach while respecting collision.');
  if ((has('tether') || has('frost')) && ranged.length) synergies.push('A connected slow multiplies target movement speed by 0.55, giving equipped projectiles more time to cross the gap. It does not guarantee a hit.');
  if (hasWeapon('chain-lash') && ['nova', 'frost', 'siphon', 'orbit'].some(has)) synergies.push('Chain lash can pull a target toward the equipped close-area abilities; their own distance, line-of-sight and evasion checks still apply.');
  if (has('ward') && build.armor !== 'light') synergies.push(`${ARMORS[build.armor].name} and Iron ward multiply incoming damage by ${build.armor === 'heavy' ? '0.82 × 0.62' : '0.92 × 0.62'}, before guard, counter and the minimum-hit floor.`);
  if (has('focus') && (build.charm === 'edge' || build.upgrades.power > 0)) synergies.push(`Battle focus multiplies the existing damage modifier by 1.2: ${number(1 + build.upgrades.power * .06)} × ${build.charm === 'edge' ? '1.08' : '1'} × 1.2 while active.`);
  if (build.charm === 'focus' && build.upgrades.haste > 0) synergies.push(`Focus charm and haste upgrades multiply together: ability cooldowns are ${number(.9 * (1 - build.upgrades.haste * .04) * 100)}% of their base duration.`);
  if (build.charm === 'flow') synergies.push('Flow raises resolve regeneration to 30/second while idle, 14.4 while guarding and 12 during actions, supporting repeated legal casts and attacks.');
  return { style: buildStyle(build), styleInfluences, strengths, weaknesses, synergies };
}

/** Deterministic unsigned FNV-style hash of UTF-16 code units; not a signature. */
export function hash(value: string): number {
  let result = 0x811c9dc5;
  for (let i = 0; i < value.length; i++) result = Math.imul(result ^ value.charCodeAt(i), 0x01000193);
  return result >>> 0;
}

function digest(value: string): string {
  return hash(value).toString(16).padStart(8, '0') + hash(`\u0001${value}`).toString(16).padStart(8, '0');
}

export function buildFingerprint(value: Build): string {
  return `build-v1-${digest(JSON.stringify(validateBuild(value)))}`;
}

function championSeed(campaignId: string, build: Build): number {
  return hash(`champion-seed-v1|${campaignId}|${buildFingerprint(build)}`);
}

function battleRecords(value: unknown): BattleRecord[] {
  if (!Array.isArray(value) || value.length !== 4) fail('Champion.sourceVictories', 'expected exactly four victories');
  return Array.from(value, (item, index) => {
    const entry = record(item, `Victory ${index}`, RECORD_KEYS);
    if (entry.index !== index) fail(`Victory ${index}.index`, 'victories must be contiguous and zero-based');
    const opponentId = identifier(entry.opponentId, `Victory ${index}.opponentId`, 137);
    if (!BASELINES.some(baseline => baseline.id === opponentId) && !opponentId.startsWith('champion-')) fail(`Victory ${index}.opponentId`, 'unknown baseline or champion identity');
    if (opponentId.startsWith('champion-')) identifier(opponentId.slice(9), `Victory ${index}.opponentId campaign`);
    return {
      index, opponentId, duration: metric(entry.duration, `Victory ${index}.duration`, 86400),
      damageDealt: metric(entry.damageDealt, `Victory ${index}.damageDealt`, 1e7),
      damageTaken: metric(entry.damageTaken, `Victory ${index}.damageTaken`, 1e7),
      weapons: weapons(entry.weapons, `Victory ${index}.weapons`), abilities: abilities(entry.abilities, `Victory ${index}.abilities`)
    };
  });
}

function parents(value: unknown, ownId: string): string[] {
  if (!Array.isArray(value) || value.length > 4 || new Set(value).size !== value.length) fail('Champion.parentIds', 'expected up to four unique direct parent IDs');
  return Array.from(value, (item, index) => {
    const id = identifier(item, `Champion.parentIds[${index}]`, 137);
    if (!id.startsWith('champion-') || id === ownId) fail('Champion.parentIds', 'invalid or self-referential champion identity');
    identifier(id.slice(9), `Champion.parentIds[${index}] campaign`);
    return id;
  });
}

function validateFinalEquipment(build: Build, records: BattleRecord[]): void {
  const last = records[3];
  if (JSON.stringify(build.weapons) !== JSON.stringify(last.weapons) || JSON.stringify(build.abilities) !== JSON.stringify(last.abilities)) fail('Champion.build', 'equipment differs from the final recorded victory');
}

function snapshotFingerprint(value: Omit<Champion, 'fingerprint'>): string {
  return `champion-v1-${digest(JSON.stringify(value))}`;
}

function snapshot(campaignId: string, generation: number, createdAt: string, build: Build, parentIds: string[], sourceVictories: BattleRecord[]): Champion {
  const content: Omit<Champion, 'fingerprint'> = {
    schemaVersion: 1, id: `champion-${campaignId}`, campaignId, generation,
    seed: championSeed(campaignId, build), createdAt, build, ...analyzeBuild(build),
    parentIds, victories: 4, sourceVictories
  };
  return deepFreeze({ ...content, fingerprint: snapshotFingerprint(content) });
}

/** Completion is a transaction concern; this pure function requires a completed campaign. */
export function createChampion(campaign: Campaign, generation: number, parentIds: string[] = []): Champion {
  const input = record(campaign, 'Campaign', ['schemaVersion', 'id', 'seed', 'startedAt', 'build', 'bout', 'status', 'encounters', 'victories']);
  if (input.schemaVersion !== 1) fail('Campaign.schemaVersion', 'unsupported version');
  if (input.status !== 'complete' || input.bout !== 4) fail('Campaign', 'all four bouts must be complete');
  const campaignId = identifier(input.id, 'Campaign.id');
  integer(input.seed, 'Campaign.seed', 0, 0xffffffff);
  const createdAt = isoDate(input.startedAt, 'Campaign.startedAt');
  const build = validateBuild(input.build), sourceVictories = battleRecords(input.victories);
  if (!Array.isArray(input.encounters) || input.encounters.length !== 4) fail('Campaign.encounters', 'expected exactly four encounters');
  Array.from(input.encounters).forEach((item, index) => {
    const encounter = record(item, `Encounter ${index}`, ['kind', 'id']);
    if (encounter.kind !== 'baseline' && encounter.kind !== 'champion') fail(`Encounter ${index}.kind`, 'unsupported encounter kind');
    if (encounter.id !== sourceVictories[index].opponentId) fail(`Encounter ${index}`, 'victory does not match the scheduled opponent');
    const baseline = BASELINES.some(item => item.id === encounter.id);
    if ((encounter.kind === 'baseline') !== baseline) fail(`Encounter ${index}.kind`, 'kind and opponent identity disagree');
  });
  validateFinalEquipment(build, sourceVictories);
  return snapshot(campaignId, integer(generation, 'Champion.generation', 1), createdAt, build, parents(parentIds, `champion-${campaignId}`), sourceVictories);
}

/** Strictly reconstruct from trusted definitions, then compare all derived metadata. */
export function validateChampion(value: unknown): Champion {
  const input = record(value, 'Champion', CHAMPION_KEYS);
  if (input.schemaVersion !== 1) fail('Champion.schemaVersion', 'unsupported version');
  const campaignId = identifier(input.campaignId, 'Champion.campaignId');
  if (input.id !== `champion-${campaignId}`) fail('Champion.id', 'identity does not match campaign');
  const generation = integer(input.generation, 'Champion.generation', 1);
  const createdAt = isoDate(input.createdAt, 'Champion.createdAt');
  const build = validateBuild(input.build), sourceVictories = battleRecords(input.sourceVictories);
  const parentIds = parents(input.parentIds, input.id as string);
  if (input.victories !== 4) fail('Champion.victories', 'expected exactly four victories');
  validateFinalEquipment(build, sourceVictories);
  const expected = snapshot(campaignId, generation, createdAt, build, parentIds, sourceVictories);
  if (integer(input.seed, 'Champion.seed', 0, 0xffffffff) !== expected.seed) fail('Champion.seed', 'seed does not match campaign and build');
  if (input.style !== expected.style) fail('Champion.style', 'style does not match build');
  const influences = record(input.styleInfluences, 'Champion.styleInfluences', STYLES);
  if (STYLES.some(style => influences[style] !== expected.styleInfluences[style])) fail('Champion.styleInfluences', 'influences do not match build');
  for (const field of ['strengths', 'weaknesses', 'synergies'] as const) {
    if (!Array.isArray(input[field]) || JSON.stringify(input[field]) !== JSON.stringify(expected[field])) fail(`Champion.${field}`, 'analysis does not match build');
  }
  if (input.fingerprint !== expected.fingerprint) fail('Champion.fingerprint', 'snapshot content changed or is corrupt');
  return expected;
}
