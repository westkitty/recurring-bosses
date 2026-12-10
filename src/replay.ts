import type { ActionState, Actor, Build, Effect, Projectile, V2, World } from './types';

/** Presentation-only history. Caps apply independently of combat/event-log size. */
export const REPLAY_LIMITS = Object.freeze({
  duration: 45, sampleRate: 15, capacity: 676,
  actors: 8, projectiles: 96, effects: 96, obstacles: 64,
  abilities: 4, recordEntries: 32, abilityMetrics: 16, hitIds: 8,
  idLength: 160, textLength: 160,
});

type Immutable<T> = T extends readonly (infer Item)[] ? readonly Immutable<Item>[]
  : T extends object ? { readonly [Key in keyof T]: Immutable<T[Key]> } : T;

export type ReplayActorMetadata = Immutable<Pick<Actor, 'id' | 'label' | 'side' | 'build' | 'maxHp' | 'maxStamina' | 'maxPoise'>>;
type ActorPose = Pick<Actor, 'pos' | 'prev' | 'facing' | 'hp' | 'stamina' | 'poise' | 'state' | 'action' | 'stateTime' | 'invulnerable' | 'flash' | 'guarding' | 'guardTime' | 'combo' | 'lastAttack' | 'dodgeDir' | 'cooldowns' | 'statuses' | 'metrics'>;
export type ReplayActorSnapshot = Immutable<ActorPose> & { readonly metadata: ReplayActorMetadata };
type ReplayWorldMetadata = Immutable<Pick<World, 'mode' | 'arenaRadius' | 'obstacles' | 'seed'>>;

export interface ReplayFrame {
  readonly time: number;
  readonly tick: number;
  readonly result: World['result'];
  readonly world: ReplayWorldMetadata;
  readonly actors: readonly ReplayActorSnapshot[];
  readonly projectiles: readonly Immutable<Projectile>[];
  readonly effects: readonly Immutable<Effect>[];
}

export interface ReplayClip {
  readonly schemaVersion: 1;
  readonly startTime: number;
  readonly endTime: number;
  readonly duration: number;
  readonly sampleRate: number;
  readonly frameCount: number;
  readonly frames: readonly ReplayFrame[];
}

export interface ReplayDiagnostics {
  frameCount: number;
  capacity: number;
  sampleRate: number;
  maxDuration: number;
  duration: number;
  startTime: number | null;
  endTime: number | null;
  acceptedSamples: number;
  skippedSamples: number;
  discardedFrames: number;
  actorSnapshots: number;
  projectileSnapshots: number;
  effectSnapshots: number;
  metadataVersions: number;
  worldVersions: number;
  truncatedActors: number;
  truncatedProjectiles: number;
  truncatedEffects: number;
}

const EPSILON = 1e-8;
const finite = (value: number, fallback = 0): number => Number.isFinite(value) ? value : fallback;
const text = (value: string, limit = REPLAY_LIMITS.idLength): string => value.slice(0, limit);
const position = (value: Readonly<V2>): V2 => ({ x: finite(value.x), z: finite(value.z) });

function immutable<T>(value: T): Immutable<T> {
  if (value !== null && typeof value === 'object' && !Object.isFrozen(value)) {
    for (const child of Object.values(value)) immutable(child);
    Object.freeze(value);
  }
  return value as Immutable<T>;
}

function numericRecord(source: Readonly<Record<string, number>>, limit: number = REPLAY_LIMITS.recordEntries): Record<string, number> {
  const result: Record<string, number> = Object.create(null);
  let count = 0;
  for (const key in source) {
    if (!Object.hasOwn(source, key)) continue;
    result[text(key)] = finite(source[key]);
    if (++count >= limit) break;
  }
  return result;
}

function copyBuild(source: Immutable<Build>): Build {
  return {
    weapons: [text(source.weapons[0]), text(source.weapons[1])], activeWeapon: source.activeWeapon,
    abilities: source.abilities.slice(0, REPLAY_LIMITS.abilities).map(id => text(id)),
    armor: source.armor, charm: source.charm,
    upgrades: { power: finite(source.upgrades.power), vitality: finite(source.upgrades.vitality), haste: finite(source.upgrades.haste) },
  };
}

function copyAction(source: Immutable<ActionState> | null): ActionState | null {
  if (!source) return null;
  return {
    id: text(source.id), kind: source.kind, elapsed: finite(source.elapsed), windup: finite(source.windup),
    active: finite(source.active), recovery: finite(source.recovery), facing: finite(source.facing),
    hitIds: source.hitIds.slice(0, REPLAY_LIMITS.hitIds).map(id => text(id)), fired: source.fired, combo: finite(source.combo),
  };
}

function copyMetrics(source: Immutable<Actor['metrics']>): Actor['metrics'] {
  return {
    damageDealt: finite(source.damageDealt), damageTaken: finite(source.damageTaken), blocks: finite(source.blocks),
    dodges: finite(source.dodges), attacks: finite(source.attacks), abilities: numericRecord(source.abilities, REPLAY_LIMITS.abilityMetrics),
  };
}

function copyProjectile(source: Immutable<Projectile>): Projectile {
  return {
    id: finite(source.id), owner: text(source.owner), x: finite(source.x), z: finite(source.z),
    px: finite(source.px), pz: finite(source.pz), dx: finite(source.dx), dz: finite(source.dz),
    speed: finite(source.speed), damage: finite(source.damage), radius: finite(source.radius), ttl: finite(source.ttl),
    pierce: finite(source.pierce), hitIds: source.hitIds.slice(0, REPLAY_LIMITS.hitIds).map(id => text(id)),
    kind: text(source.kind), color: finite(source.color), age: finite(source.age),
    ...(source.actionId === undefined ? {} : { actionId: text(source.actionId) }),
    ...(source.status === undefined ? {} : { status: text(source.status) }),
    ...(source.returning === undefined ? {} : { returning: source.returning }),
  };
}

function copyEffect(source: Immutable<Effect>): Effect {
  return {
    id: finite(source.id), kind: text(source.kind), x: finite(source.x), z: finite(source.z), radius: finite(source.radius),
    ttl: finite(source.ttl), maxTtl: finite(source.maxTtl), color: finite(source.color),
    ...(source.angle === undefined ? {} : { angle: finite(source.angle) }),
    ...(source.text === undefined ? {} : { text: text(source.text, REPLAY_LIMITS.textLength) }),
  };
}

function metadataKey(actor: Actor): string {
  const build = actor.build;
  return JSON.stringify([
    text(actor.id), text(actor.label, REPLAY_LIMITS.textLength), actor.side,
    finite(actor.maxHp), finite(actor.maxStamina), finite(actor.maxPoise),
    text(build.weapons[0]), text(build.weapons[1]), build.activeWeapon,
    build.abilities.slice(0, REPLAY_LIMITS.abilities).map(id => text(id)), build.armor, build.charm,
    finite(build.upgrades.power), finite(build.upgrades.vitality), finite(build.upgrades.haste),
  ]);
}

/** A fixed-capacity ring. Repeated render frames do not manufacture simulation frames. */
export class ReplayRecorder {
  private ring: Array<ReplayFrame | undefined> = new Array(REPLAY_LIMITS.capacity);
  private head = 0;
  private size = 0;
  private epoch = 0;
  private bucket = -1;
  private observedTime = -Infinity;
  private observedTick = -Infinity;
  private accepted = 0;
  private skipped = 0;
  private discarded = 0;
  private truncation = { actors: 0, projectiles: 0, effects: 0 };
  private actorMetadata = new Map<string, { key: string; value: ReplayActorMetadata }>();
  private worldMetadata: { key: string; value: ReplayWorldMetadata } | null = null;

  reset(): void {
    this.ring.fill(undefined); this.head = 0; this.size = 0; this.epoch = 0; this.bucket = -1;
    this.observedTime = -Infinity; this.observedTick = -Infinity;
    this.accepted = 0; this.skipped = 0; this.discarded = 0;
    this.truncation = { actors: 0, projectiles: 0, effects: 0 };
    this.actorMetadata.clear(); this.worldMetadata = null;
  }

  private frame(index: number): ReplayFrame { return this.ring[(this.head + index) % REPLAY_LIMITS.capacity]!; }
  private discardOldest(): void {
    this.ring[this.head] = undefined;
    this.head = (this.head + 1) % REPLAY_LIMITS.capacity;
    this.size--; this.discarded++;
  }

  /** Returns true only when an actual new source frame was retained. Clock rollback starts a fresh clip. */
  capture(world: World): boolean {
    if (!Number.isFinite(world.time) || !Number.isFinite(world.tick)) { this.skipped++; return false; }
    if (world.time < this.observedTime - EPSILON || world.tick < this.observedTick) this.reset();
    this.observedTime = world.time; this.observedTick = world.tick;
    const previous = this.size ? this.frame(this.size - 1) : null;
    if (previous && (world.time <= previous.time + EPSILON || world.tick <= previous.tick)) { this.skipped++; return false; }
    if (!previous) this.epoch = world.time;
    const bucket = Math.floor((world.time - this.epoch + EPSILON) * REPLAY_LIMITS.sampleRate);
    const terminal = previous?.result === 'running' && world.result !== 'running';
    if (previous && bucket <= this.bucket && !terminal) { this.skipped++; return false; }
    this.bucket = bucket;

    const obstacles = world.obstacles.slice(0, REPLAY_LIMITS.obstacles).map(obstacle => ({ ...position(obstacle), r: finite(obstacle.r) }));
    const worldKey = JSON.stringify([world.mode, finite(world.arenaRadius), finite(world.seed), obstacles]);
    if (this.worldMetadata?.key !== worldKey) this.worldMetadata = {
      key: worldKey, value: immutable({ mode: world.mode, arenaRadius: finite(world.arenaRadius), seed: finite(world.seed), obstacles }),
    };
    const present = new Set<string>();
    const actors: ReplayActorSnapshot[] = [];
    for (const actor of world.actors.slice(0, REPLAY_LIMITS.actors)) {
      const id = text(actor.id);
      if (present.has(id)) continue;
      present.add(id);
      const key = metadataKey(actor);
      let metadata = this.actorMetadata.get(id);
      if (metadata?.key !== key) {
        metadata = { key, value: immutable({
          id, label: text(actor.label, REPLAY_LIMITS.textLength), side: actor.side, build: copyBuild(actor.build),
          maxHp: finite(actor.maxHp), maxStamina: finite(actor.maxStamina), maxPoise: finite(actor.maxPoise),
        }) };
        this.actorMetadata.set(id, metadata);
      }
      actors.push(immutable({
        metadata: metadata.value, pos: position(actor.pos), prev: position(actor.prev), facing: finite(actor.facing),
        hp: finite(actor.hp), stamina: finite(actor.stamina), poise: finite(actor.poise), state: actor.state,
        action: copyAction(actor.action), stateTime: finite(actor.stateTime), invulnerable: finite(actor.invulnerable),
        flash: finite(actor.flash), guarding: actor.guarding, guardTime: finite(actor.guardTime), combo: finite(actor.combo),
        lastAttack: finite(actor.lastAttack), dodgeDir: position(actor.dodgeDir), cooldowns: numericRecord(actor.cooldowns),
        statuses: numericRecord(actor.statuses), metrics: copyMetrics(actor.metrics),
      }));
    }
    for (const id of this.actorMetadata.keys()) if (!present.has(id)) this.actorMetadata.delete(id);
    const frame: ReplayFrame = immutable({
      time: world.time, tick: world.tick, result: world.result, world: this.worldMetadata!.value, actors,
      projectiles: world.projectiles.slice(0, REPLAY_LIMITS.projectiles).map(copyProjectile),
      effects: world.effects.slice(0, REPLAY_LIMITS.effects).map(copyEffect),
    });
    this.truncation.actors += Math.max(0, world.actors.length - REPLAY_LIMITS.actors);
    this.truncation.projectiles += Math.max(0, world.projectiles.length - REPLAY_LIMITS.projectiles);
    this.truncation.effects += Math.max(0, world.effects.length - REPLAY_LIMITS.effects);
    if (this.size === REPLAY_LIMITS.capacity) this.discardOldest();
    this.ring[(this.head + this.size) % REPLAY_LIMITS.capacity] = frame; this.size++; this.accepted++;
    while (this.size > 1 && frame.time - this.frame(0).time > REPLAY_LIMITS.duration + EPSILON) this.discardOldest();
    return true;
  }

  /** Does not reset the recorder. Returned clips remain immutable across later captures and reset. */
  finish(): ReplayClip | null {
    if (this.size < 2) return null;
    const frames = Array.from({ length: this.size }, (_, index) => this.frame(index));
    const startTime = frames[0].time, endTime = frames[frames.length - 1].time;
    if (endTime <= startTime) return null;
    return immutable({ schemaVersion: 1, startTime, endTime, duration: endTime - startTime, sampleRate: REPLAY_LIMITS.sampleRate, frameCount: frames.length, frames });
  }

  diagnostics(): ReplayDiagnostics {
    const metadata = new Set<ReplayActorMetadata>(), worlds = new Set<ReplayWorldMetadata>();
    let actorSnapshots = 0, projectileSnapshots = 0, effectSnapshots = 0;
    for (let index = 0; index < this.size; index++) {
      const frame = this.frame(index); worlds.add(frame.world);
      actorSnapshots += frame.actors.length; projectileSnapshots += frame.projectiles.length; effectSnapshots += frame.effects.length;
      for (const actor of frame.actors) metadata.add(actor.metadata);
    }
    const startTime = this.size ? this.frame(0).time : null, endTime = this.size ? this.frame(this.size - 1).time : null;
    return {
      frameCount: this.size, capacity: REPLAY_LIMITS.capacity, sampleRate: REPLAY_LIMITS.sampleRate, maxDuration: REPLAY_LIMITS.duration,
      duration: startTime === null || endTime === null ? 0 : endTime - startTime, startTime, endTime,
      acceptedSamples: this.accepted, skippedSamples: this.skipped, discardedFrames: this.discarded,
      actorSnapshots, projectileSnapshots, effectSnapshots, metadataVersions: metadata.size, worldVersions: worlds.size,
      truncatedActors: this.truncation.actors, truncatedProjectiles: this.truncation.projectiles, truncatedEffects: this.truncation.effects,
    };
  }
}

const mix = (a: number, b: number, amount: number): number => a * (1 - amount) + b * amount;
const mixPosition = (a: Readonly<V2>, b: Readonly<V2>, amount: number): V2 => ({ x: mix(a.x, b.x, amount), z: mix(a.z, b.z, amount) });
const mixAngle = (a: number, b: number, amount: number): number => a + Math.atan2(Math.sin(b) * Math.cos(a) - Math.cos(b) * Math.sin(a), Math.cos(b) * Math.cos(a) + Math.sin(b) * Math.sin(a)) * amount;

function sampleActor(frame: ReplayActorSnapshot, next: ReplayActorSnapshot | undefined, amount: number): Actor {
  const metadata = frame.metadata, action = copyAction(frame.action);
  if (action && next?.action && frame.state === next.state && action.id === next.action.id && action.kind === next.action.kind && action.combo === next.action.combo && action.facing === next.action.facing && next.action.elapsed >= action.elapsed) {
    action.elapsed = mix(action.elapsed, next.action.elapsed, amount);
  }
  return {
    id: metadata.id, label: metadata.label, side: metadata.side, build: copyBuild(metadata.build),
    maxHp: metadata.maxHp, maxStamina: metadata.maxStamina, maxPoise: metadata.maxPoise,
    pos: next ? mixPosition(frame.pos, next.pos, amount) : position(frame.pos),
    prev: next ? mixPosition(frame.prev, next.prev, amount) : position(frame.prev),
    facing: next ? mixAngle(frame.facing, next.facing, amount) : frame.facing,
    hp: frame.hp, stamina: frame.stamina, poise: frame.poise, state: frame.state, action,
    stateTime: frame.stateTime, invulnerable: frame.invulnerable, flash: frame.flash,
    guarding: frame.guarding, guardTime: frame.guardTime, combo: frame.combo, lastAttack: frame.lastAttack,
    dodgeDir: position(frame.dodgeDir), cooldowns: numericRecord(frame.cooldowns), statuses: numericRecord(frame.statuses),
    metrics: copyMetrics(frame.metrics), ai: null, queued: null,
  };
}

/**
 * Sample relative clip seconds. Position/angle interpolation never executes an action.
 * Health, equipment, action phases and entity lifecycles change only on captured frames.
 * The returned World is independent of both the source world and the frozen clip.
 */
export function sampleReplay(clip: ReplayClip, seconds: number): World {
  if (clip.frames.length < 2) throw new RangeError('A replay needs at least two recorded frames.');
  const elapsed = Number.isNaN(seconds) ? 0 : Math.max(0, Math.min(clip.duration, seconds));
  const time = Math.min(clip.endTime, Math.max(clip.startTime, clip.startTime + elapsed));
  let low = 0, high = clip.frames.length - 1;
  while (low < high) {
    const middle = Math.ceil((low + high) / 2);
    if (clip.frames[middle].time <= time) low = middle; else high = middle - 1;
  }
  const frame = clip.frames[low], next = clip.frames[Math.min(low + 1, clip.frames.length - 1)];
  const amount = next.time > frame.time ? Math.max(0, Math.min(1, (time - frame.time) / (next.time - frame.time))) : 0;
  const actors = frame.actors.map(actor => sampleActor(actor, next.actors.find(candidate => candidate.metadata.id === actor.metadata.id && candidate.metadata.side === actor.metadata.side), amount));
  const projectiles = frame.projectiles.map(value => {
    const projectile = copyProjectile(value), following = next.projectiles.find(candidate => candidate.id === value.id && candidate.owner === value.owner && candidate.kind === value.kind);
    if (following) {
      projectile.x = mix(value.x, following.x, amount); projectile.z = mix(value.z, following.z, amount);
      projectile.px = mix(value.px, following.px, amount); projectile.pz = mix(value.pz, following.pz, amount);
      projectile.ttl = mix(value.ttl, following.ttl, amount); projectile.age = mix(value.age, following.age, amount);
    }
    return projectile;
  });
  const effects = frame.effects.map(value => {
    const effect = copyEffect(value), following = next.effects.find(candidate => candidate.id === value.id && candidate.kind === value.kind);
    if (following) {
      effect.x = mix(value.x, following.x, amount); effect.z = mix(value.z, following.z, amount);
      effect.ttl = mix(value.ttl, following.ttl, amount);
    }
    return effect;
  });
  return {
    actors, projectiles, effects, events: [], time, tick: frame.tick, mode: frame.world.mode, result: frame.result,
    arenaRadius: frame.world.arenaRadius, seed: frame.world.seed,
    obstacles: frame.world.obstacles.map(obstacle => ({ ...position(obstacle), r: obstacle.r })),
  };
}
