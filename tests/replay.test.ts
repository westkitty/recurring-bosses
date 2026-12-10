import { afterEach, describe, expect, it, vi } from 'vitest';
import * as combat from '../src/combat';
import { freshBuild } from '../src/data';
import { ReplayRecorder, REPLAY_LIMITS, sampleReplay, type ReplayClip } from '../src/replay';
import type { Actor, Effect, Projectile, World } from '../src/types';

// Presentation recorder fixtures only. They do not claim browser gameplay wins.
const world = (): World => combat.makeWorld('practice', freshBuild(), freshBuild());
function stamp(value: World, time: number, tick = Math.round(time * 60)): void { value.time = time; value.tick = tick; }
function projectile(id = 1, x = 0): Projectile {
  return { id, owner: 'player', actionId: 'recurve', x, z: 0, px: x - .1, pz: 0, dx: 1, dz: 0, speed: 12, damage: 20, radius: .2, ttl: 1, pierce: 1, hitIds: [], kind: 'arrow', color: 0xffaa55, age: 0 };
}
function effect(id = 1): Effect { return { id, kind: 'ring', x: 0, z: 0, radius: 2, ttl: .5, maxTtl: .5, color: 0xffaa55 }; }
function finish(recorder: ReplayRecorder): ReplayClip {
  const clip = recorder.finish(); expect(clip).not.toBeNull(); return clip!;
}

afterEach(() => vi.restoreAllMocks());

describe('bounded real-frame recording', () => {
  it('requires two advancing simulation frames and samples repeated render/fixed updates at 15 Hz', () => {
    const recorder = new ReplayRecorder(), source = world();
    expect(recorder.finish()).toBeNull();
    expect(recorder.capture(source)).toBe(true);
    for (let index = 0; index < 20; index++) expect(recorder.capture(source)).toBe(false);
    expect(recorder.finish()).toBeNull();
    for (let tick = 1; tick <= 180; tick++) { stamp(source, tick / 60, tick); recorder.capture(source); }
    const clip = finish(recorder);
    expect(clip.frameCount).toBe(46); expect(clip.duration).toBe(3);
    expect(clip.frames.map(frame => frame.tick)).toEqual(Array.from({ length: 46 }, (_, index) => index * 4));
    expect(recorder.diagnostics().sampleRate).toBe(15);
  });

  it('holds steady capacity and metadata after twelve thousand accepted snapshots despite a growing event log', () => {
    const recorder = new ReplayRecorder(), source = world();
    source.projectiles = [projectile()]; source.effects = [effect()];
    let middleBytes = 0;
    for (let index = 0; index < 12000; index++) {
      stamp(source, index / 15, index * 4);
      source.actors[0].pos.x = index % 10;
      source.events.push({ tick: source.tick, type: 'memory-probe', actor: 'player', x: index, z: 0 });
      expect(recorder.capture(source)).toBe(true);
      if (index === 5999) middleBytes = JSON.stringify(finish(recorder)).length;
    }
    const clip = finish(recorder), stats = recorder.diagnostics(), serialized = JSON.stringify(clip);
    expect(stats.frameCount).toBe(REPLAY_LIMITS.capacity);
    expect(stats.acceptedSamples).toBe(12000);
    expect(stats.discardedFrames).toBe(12000 - REPLAY_LIMITS.capacity);
    expect(stats.duration).toBeCloseTo(45, 8);
    expect(stats.actorSnapshots).toBe(REPLAY_LIMITS.capacity * 2);
    expect(stats.projectileSnapshots).toBe(REPLAY_LIMITS.capacity);
    expect(stats.effectSnapshots).toBe(REPLAY_LIMITS.capacity);
    expect(stats.metadataVersions).toBe(2); expect(stats.worldVersions).toBe(1);
    expect(serialized).not.toContain('memory-probe'); expect(serialized).not.toContain('"events"');
    expect(serialized.length).toBeLessThan(middleBytes * 1.03);
    expect(clip.startTime).toBeCloseTo(clip.endTime - 45, 8);
  });

  it('does not fabricate frames across a long capture gap and resets automatically on clock rollback', () => {
    const recorder = new ReplayRecorder(), source = world(); recorder.capture(source);
    stamp(source, 100); recorder.capture(source);
    expect(recorder.diagnostics().frameCount).toBe(1); expect(recorder.finish()).toBeNull();
    stamp(source, 100.1); recorder.capture(source); const oldClip = finish(recorder);
    expect(oldClip.frameCount).toBe(2); expect(oldClip.duration).toBeCloseTo(.1);
    stamp(source, 0); recorder.capture(source);
    expect(recorder.finish()).toBeNull(); expect(recorder.diagnostics().acceptedSamples).toBe(1);
    expect(oldClip.startTime).toBe(100); expect(oldClip.frameCount).toBe(2);
  });

  it('retains the actual terminal result between cadence samples without duplicating the result tick', () => {
    const recorder = new ReplayRecorder(), source = world(); recorder.capture(source);
    stamp(source, .05, 3); source.result = 'victory'; source.actors[1].hp = 0; source.actors[1].state = 'dead';
    expect(recorder.capture(source)).toBe(true); expect(recorder.capture(source)).toBe(false);
    const clip = finish(recorder);
    expect(clip.frameCount).toBe(2); expect(clip.duration).toBe(.05);
    expect(sampleReplay(clip, clip.duration).result).toBe('victory');
    expect(sampleReplay(clip, clip.duration).actors[1].state).toBe('dead');
  });

  it('caps every retained collection and string, keeping nonfinite payload numbers JSON-safe', () => {
    const recorder = new ReplayRecorder(), source = world(), base = source.actors[0];
    source.actors = Array.from({ length: REPLAY_LIMITS.actors + 3 }, (_, index) => {
      const actor = structuredClone(base); actor.id = 'actor-' + index; actor.label = 'L'.repeat(2000);
      actor.statuses = Object.fromEntries(Array.from({ length: 100 }, (_, key) => ['status-' + key, key === 0 ? NaN : key]));
      actor.cooldowns = { ...actor.statuses }; actor.metrics.abilities = { ...actor.statuses };
      actor.build.abilities.push('bolt', 'ember', 'tether'); actor.pos.x = Infinity;
      actor.action = { id: 'longsword', kind: 'weapon', elapsed: 0, windup: .2, active: .1, recovery: .2, facing: 0, hitIds: Array.from({ length: 30 }, (_, key) => 'hit-' + key), fired: false, combo: 0 };
      return actor;
    });
    source.projectiles = Array.from({ length: REPLAY_LIMITS.projectiles + 7 }, (_, index) => ({ ...projectile(index), ttl: Infinity, hitIds: Array(30).fill('hit') }));
    source.effects = Array.from({ length: REPLAY_LIMITS.effects + 5 }, (_, index) => ({ ...effect(index), text: 'T'.repeat(2000), angle: NaN }));
    source.obstacles = Array.from({ length: 100 }, (_, index) => ({ x: index, z: 0, r: 1 }));
    recorder.capture(source); stamp(source, .1); recorder.capture(source);
    const clip = finish(recorder), frame = clip.frames[0], stats = recorder.diagnostics();
    expect(frame.actors).toHaveLength(REPLAY_LIMITS.actors);
    expect(frame.projectiles).toHaveLength(REPLAY_LIMITS.projectiles); expect(frame.effects).toHaveLength(REPLAY_LIMITS.effects);
    expect(frame.world.obstacles).toHaveLength(REPLAY_LIMITS.obstacles);
    expect(frame.actors[0].metadata.label).toHaveLength(REPLAY_LIMITS.textLength);
    expect(frame.actors[0].metadata.build.abilities).toHaveLength(REPLAY_LIMITS.abilities);
    expect(Object.keys(frame.actors[0].statuses)).toHaveLength(REPLAY_LIMITS.recordEntries);
    expect(Object.keys(frame.actors[0].cooldowns)).toHaveLength(REPLAY_LIMITS.recordEntries);
    expect(Object.keys(frame.actors[0].metrics.abilities)).toHaveLength(REPLAY_LIMITS.abilityMetrics);
    expect(frame.actors[0].action!.hitIds).toHaveLength(REPLAY_LIMITS.hitIds);
    expect(frame.projectiles[0].hitIds).toHaveLength(REPLAY_LIMITS.hitIds);
    expect(frame.effects[0].text).toHaveLength(REPLAY_LIMITS.textLength);
    expect(stats.truncatedActors).toBe(6); expect(stats.truncatedProjectiles).toBe(14); expect(stats.truncatedEffects).toBe(10);
    const assertFinite = (value: unknown): void => {
      if (typeof value === 'number') expect(Number.isFinite(value)).toBe(true);
      else if (value && typeof value === 'object') Object.values(value).forEach(assertFinite);
    };
    assertFinite(clip); expect(() => sampleReplay(JSON.parse(JSON.stringify(clip)), .05)).not.toThrow();
  });
});

describe('immutable metadata and independent presentation worlds', () => {
  it('reuses actor/build metadata until it changes and preserves the actual active-weapon transition', () => {
    const recorder = new ReplayRecorder(), source = world();
    recorder.capture(source); stamp(source, .1); recorder.capture(source);
    source.actors[0].build.activeWeapon = 1; stamp(source, .2); recorder.capture(source);
    const clip = finish(recorder);
    expect(clip.frames[0].actors[0].metadata).toBe(clip.frames[1].actors[0].metadata);
    expect(clip.frames[1].actors[0].metadata).not.toBe(clip.frames[2].actors[0].metadata);
    expect(clip.frames[0].actors[1].metadata).toBe(clip.frames[2].actors[1].metadata);
    expect(recorder.diagnostics().metadataVersions).toBe(3);
    expect(sampleReplay(clip, .15).actors[0].build.activeWeapon).toBe(0);
    expect(sampleReplay(clip, .2).actors[0].build.activeWeapon).toBe(1);
    source.actors[0].build.weapons[0] = 'warhammer'; source.actors[0].build.upgrades.power = 99;
    expect(clip.frames[2].actors[0].metadata.build.weapons[0]).toBe('longsword');
    expect(clip.frames[2].actors[0].metadata.build.upgrades.power).toBe(0);
  });

  it('does not mutate the source, deeply freezes clips, and releases recorder history on reset', () => {
    const recorder = new ReplayRecorder(), source = world();
    source.projectiles = [projectile()]; source.effects = [effect()];
    const original = JSON.stringify(source); recorder.capture(source); expect(JSON.stringify(source)).toBe(original);
    stamp(source, .1); const second = JSON.stringify(source); recorder.capture(source); expect(JSON.stringify(source)).toBe(second);
    const clip = finish(recorder), bytes = JSON.stringify(clip);
    expect(Object.isFrozen(clip)).toBe(true); expect(Object.isFrozen(clip.frames)).toBe(true);
    expect(Object.isFrozen(clip.frames[0].actors[0].metadata.build.upgrades)).toBe(true);
    expect(Object.isFrozen(clip.frames[0].actors[0].statuses)).toBe(true);
    expect(Object.isFrozen(clip.frames[0].projectiles[0])).toBe(true);
    expect(Object.isFrozen(clip.frames[0].world.obstacles)).toBe(true);
    expect(() => Object.defineProperty(clip.frames[0], 'time', { value: -10 })).toThrow();
    recorder.reset(); expect(recorder.finish()).toBeNull();
    expect(recorder.diagnostics()).toMatchObject({ frameCount: 0, duration: 0, startTime: null, endTime: null, actorSnapshots: 0, metadataVersions: 0, worldVersions: 0 });
    expect(JSON.stringify(clip)).toBe(bytes);
    const sample = sampleReplay(clip, .05);
    sample.actors[0].build.weapons[0] = 'pike'; sample.actors[0].pos.x = 100;
    sample.projectiles[0].hitIds.push('changed'); sample.effects[0].ttl = -10; sample.obstacles.length = 0;
    expect(JSON.stringify(clip)).toBe(bytes); expect(JSON.stringify(source)).toBe(second);
  });

  it('clones changed world geometry once and reconstructs its captured version', () => {
    const recorder = new ReplayRecorder(), source = world(); source.obstacles = [{ x: 2, z: 3, r: 1 }];
    recorder.capture(source); stamp(source, .1); recorder.capture(source);
    source.obstacles[0].x = 5; source.arenaRadius = 20; stamp(source, .2); recorder.capture(source);
    const clip = finish(recorder);
    expect(clip.frames[0].world).toBe(clip.frames[1].world);
    expect(clip.frames[1].world).not.toBe(clip.frames[2].world);
    expect(sampleReplay(clip, .1).obstacles).toEqual([{ x: 2, z: 3, r: 1 }]);
    expect(sampleReplay(clip, .2).arenaRadius).toBe(20); expect(recorder.diagnostics().worldVersions).toBe(2);
  });
});

describe('pure presentation sampling', () => {
  it('interpolates existing poses and shortest facing arcs, with relative-time clamping and JSON round-trip support', () => {
    const recorder = new ReplayRecorder(), source = world(); stamp(source, 10);
    source.actors[0].pos = { x: 0, z: 0 }; source.actors[0].prev = { x: -.1, z: 0 }; source.actors[0].facing = Math.PI - .1;
    source.projectiles = [projectile(1, 0)]; recorder.capture(source);
    stamp(source, 10.2); source.actors[0].pos.x = 2; source.actors[0].prev.x = 1.9; source.actors[0].facing = -Math.PI + .1;
    source.projectiles[0].x = 4; source.projectiles[0].px = 3.9; recorder.capture(source);
    const clip = finish(recorder), midpoint = sampleReplay(clip, .1);
    expect(midpoint.time).toBeCloseTo(10.1); expect(midpoint.actors[0].pos.x).toBeCloseTo(1);
    expect(midpoint.actors[0].prev.x).toBeCloseTo(.9); expect(midpoint.actors[0].facing).toBeCloseTo(Math.PI);
    expect(midpoint.projectiles[0].x).toBeCloseTo(2);
    expect(sampleReplay(clip, -5).time).toBe(10); expect(sampleReplay(clip, NaN).time).toBe(10);
    expect(sampleReplay(clip, Infinity).time).toBe(10.2); expect(sampleReplay(clip, 99).actors[0].pos.x).toBe(2);
    expect(sampleReplay(JSON.parse(JSON.stringify(clip)), .1)).toEqual(midpoint);
  });

  it('never revives removed entities or shows a projectile/effect before its captured birth', () => {
    const recorder = new ReplayRecorder(), source = world(); recorder.capture(source);
    stamp(source, .1); source.projectiles = [projectile(1)]; source.effects = [effect(1)]; recorder.capture(source);
    stamp(source, .2); source.projectiles = [projectile(2)]; source.effects = []; source.actors = [source.actors[0]]; recorder.capture(source);
    const clip = finish(recorder);
    expect(sampleReplay(clip, .05).projectiles).toHaveLength(0); expect(sampleReplay(clip, .05).effects).toHaveLength(0);
    expect(sampleReplay(clip, .15).projectiles.map(value => value.id)).toEqual([1]);
    expect(sampleReplay(clip, .15).effects.map(value => value.id)).toEqual([1]);
    const final = sampleReplay(clip, .2);
    expect(final.projectiles.map(value => value.id)).toEqual([2]); expect(final.effects).toHaveLength(0); expect(final.actors).toHaveLength(1);
  });

  it('never executes AI, queued input, attacks, healing or cooldown progression while scrubbing', () => {
    const recorder = new ReplayRecorder(), source = world(), player = source.actors[0];
    player.action = { id: 'nova', kind: 'ability', elapsed: .1, windup: .2, active: .1, recovery: .3, facing: 0, hitIds: [], fired: false, combo: 0 };
    player.state = 'windup'; player.queued = { skill: 1, dodge: true, swap: true, expires: 10 };
    player.hp = 50; player.stamina = 20; player.cooldowns.nova = 7; player.statuses.burn = 3; player.statuses.ward = 5;
    player.metrics.abilities = { nova: 1 }; recorder.capture(source);
    stamp(source, .1); player.action.elapsed = .15; recorder.capture(source);
    const clip = finish(recorder), original = JSON.stringify(source), clipBytes = JSON.stringify(clip);
    const step = vi.spyOn(combat, 'stepWorld').mockImplementation(() => { throw new Error('Replay executed combat'); });
    const ai = vi.spyOn(combat, 'evaluateAI').mockImplementation(() => { throw new Error('Replay executed AI'); });
    for (let index = 0; index < 1000; index++) {
      const sample = sampleReplay(clip, (index % 101) / 1000), actor: Actor = sample.actors[0];
      expect(actor.hp).toBe(50); expect(actor.stamina).toBe(20); expect(actor.cooldowns.nova).toBe(7);
      expect(actor.statuses.burn).toBe(3); expect(actor.statuses.ward).toBe(5); expect(actor.metrics.abilities.nova).toBe(1);
      expect(actor.action?.fired).toBe(false); expect(actor.queued).toBeNull(); expect(sample.actors.every(value => value.ai === null)).toBe(true);
      expect(sample.events).toHaveLength(0); expect(sample.projectiles).toHaveLength(0); expect(sample.effects).toHaveLength(0);
    }
    expect(step).not.toHaveBeenCalled(); expect(ai).not.toHaveBeenCalled();
    expect(JSON.stringify(source)).toBe(original); expect(JSON.stringify(clip)).toBe(clipBytes);
  });
});
