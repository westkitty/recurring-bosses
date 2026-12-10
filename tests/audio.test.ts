import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { AudioEngine, eventToCue } from '../src/audio';
import type { CombatEvent, World } from '../src/types';

class Parameter {
  value = 0;
  values: number[] = [];
  private set(value: number): this { if (!Number.isFinite(value)) throw new Error('Nonfinite audio parameter'); this.value = value; this.values.push(value); return this; }
  setValueAtTime(value: number): this { return this.set(value); }
  linearRampToValueAtTime(value: number): this { return this.set(value); }
  exponentialRampToValueAtTime(value: number): this { return this.set(value); }
  setTargetAtTime(value: number): this { return this.set(value); }
  cancelScheduledValues(): this { return this; }
}
class Node {
  disconnected = false;
  connect(node: Node): Node { return node; }
  disconnect(): void { this.disconnected = true; }
}
class Gain extends Node { gain = new Parameter(); }
class Filter extends Node { frequency = new Parameter(); Q = new Parameter(); type = ''; }
class Source extends Node {
  frequency = new Parameter(); type = ''; buffer: unknown; onended: (() => void) | null = null;
  started = false; ending: ReturnType<typeof setTimeout> | null = null;
  constructor(private readonly context: MockContext) { super(); }
  start(): void { this.started = true; }
  stop(at = this.context.currentTime): void {
    if (this.ending !== null) clearTimeout(this.ending);
    this.ending = null;
    if (!this.started) throw new Error('Not started');
    if (at <= this.context.currentTime) this.onended?.();
    else this.ending = setTimeout(() => { this.ending = null; this.onended?.(); }, (at - this.context.currentTime) * 1000);
  }
}
class MockContext {
  static instances: MockContext[] = [];
  static resumeError: Error | null = null;
  static resumeGate: Promise<void> | null = null;
  state = 'suspended'; sampleRate = 48000; destination = new Node();
  onstatechange: (() => void) | null = null;
  nodes: Node[] = []; sources: Source[] = []; gains: Gain[] = [];
  resumeCalls = 0; suspendCalls = 0; closeCalls = 0; buffers = 0;
  private elapsed = 0; private resumedAt = Date.now();
  constructor() { MockContext.instances.push(this); }
  get currentTime(): number { return this.elapsed + (this.state === 'running' ? (Date.now() - this.resumedAt) / 1000 : 0); }
  createGain(): Gain { const node = new Gain(); this.nodes.push(node); this.gains.push(node); return node; }
  createBiquadFilter(): Filter { const node = new Filter(); this.nodes.push(node); return node; }
  createOscillator(): Source { const node = new Source(this); this.nodes.push(node); this.sources.push(node); return node; }
  createBufferSource(): Source { return this.createOscillator(); }
  createBuffer(_channels: number, length: number): { getChannelData(): Float32Array } { this.buffers++; const data = new Float32Array(length); return { getChannelData: () => data }; }
  async resume(): Promise<void> {
    this.resumeCalls++;
    if (MockContext.resumeError) throw MockContext.resumeError;
    if (MockContext.resumeGate) await MockContext.resumeGate;
    if (this.state === 'closed') return;
    this.resumedAt = Date.now(); this.state = 'running'; this.onstatechange?.();
  }
  async suspend(): Promise<void> { this.suspendCalls++; this.elapsed = this.currentTime; this.state = 'suspended'; this.onstatechange?.(); }
  async close(): Promise<void> { this.closeCalls++; this.elapsed = this.currentTime; this.state = 'closed'; for (const source of this.sources) if (source.started) source.stop(); this.onstatechange?.(); }
}

const engines: AudioEngine[] = [];
const engine = (): AudioEngine => { const result = new AudioEngine(); engines.push(result); return result; };
const event = (tick: number, type = 'hit', actor = 'player', action = 'longsword'): CombatEvent => ({ tick, type, actor, action, target: 'opponent', value: 20, x: 0, z: 0 });
// Synthetic event-only fixtures. Audio reads these fields and never advances combat.
const world = (tick = 1, events: CombatEvent[] = []): World => ({ tick, events } as World);
const flush = async (): Promise<void> => { for (let i = 0; i < 6; i++) await Promise.resolve(); };

beforeEach(() => {
  vi.useFakeTimers();
  MockContext.instances = []; MockContext.resumeError = null; MockContext.resumeGate = null;
  vi.stubGlobal('AudioContext', MockContext);
});
afterEach(() => { engines.splice(0).forEach(value => value.dispose()); vi.clearAllTimers(); vi.useRealTimers(); vi.unstubAllGlobals(); });

describe('procedural audio cues and gesture lifecycle', () => {
  it('maps immutable impacts and actions while ignoring burn, unknown names and zero damage', () => {
    const frozen = Object.freeze(event(1)); const before = JSON.stringify(frozen);
    expect(eventToCue(frozen)?.kind).toBe('hit'); expect(JSON.stringify(frozen)).toBe(before);
    expect(eventToCue(event(1, 'ability-fired', 'opponent', 'nova'))?.kind).toBe('cast');
    expect(eventToCue({ ...event(1, 'defeat'), target: 'player' })?.playerFell).toBe(true);
    expect(eventToCue(event(1, 'burn'))).toBeNull(); expect(eventToCue(event(1, 'toString'))).toBeNull();
    expect(eventToCue({ ...event(1), value: 0 })).toBeNull();
  });

  it('creates no context until unlock, coalesces gesture calls, and allocates one noise buffer', async () => {
    const audio = engine(); audio.setScene('realm'); audio.update(world(1, [event(1)]));
    expect(MockContext.instances).toHaveLength(0); expect(audio.stats().playedCues).toBe(0);
    await Promise.all([audio.unlock(), audio.unlock(), audio.unlock()]); await flush();
    const context = MockContext.instances[0];
    expect(MockContext.instances).toHaveLength(1); expect(context.resumeCalls).toBe(1); expect(context.buffers).toBe(1);
    expect(audio.stats().unlocked).toBe(true); expect(audio.stats().timerActive).toBe(true);
    await audio.unlock(); expect(context.resumeCalls).toBe(1);
  });

  it('contains unavailable and rejected autoplay attempts and permits a later gesture retry', async () => {
    vi.stubGlobal('AudioContext', undefined); const unavailable = engine();
    await expect(unavailable.unlock()).resolves.toBeUndefined(); expect(unavailable.stats().available).toBe(false);
    vi.stubGlobal('AudioContext', MockContext); MockContext.resumeError = new Error('Gesture denied');
    const audio = engine(); await expect(audio.unlock()).resolves.toBeUndefined();
    expect(audio.stats().unlocked).toBe(false); expect(audio.stats().lastError).toContain('Gesture denied'); expect(audio.stats().activeVoices).toBe(0);
    MockContext.resumeError = null; await audio.unlock(); await flush();
    expect(audio.stats().unlocked).toBe(true); expect(MockContext.instances).toHaveLength(1); expect(MockContext.instances[0].buffers).toBe(1);
  });

  it('immediately removes all voices and scheduling while muted, paused or hidden', async () => {
    const doc = Object.assign(new EventTarget(), { hidden: false }); vi.stubGlobal('document', doc);
    const audio = engine(); await audio.unlock(); await flush();
    expect(audio.stats().activeVoices).toBeGreaterThan(0);
    audio.setPreferences({ muted: true, volume: .5 });
    expect(audio.stats().activeVoices).toBe(0); expect(audio.stats().timerActive).toBe(false); await flush();
    expect(MockContext.instances[0].state).toBe('suspended');
    audio.setPreferences({ muted: false, volume: .5 }); await flush(); expect(audio.stats().activeVoices).toBeGreaterThan(0);
    audio.setPaused(true); expect(audio.stats().activeVoices).toBe(0); await flush();
    doc.hidden = true; doc.dispatchEvent(new Event('visibilitychange')); audio.setPaused(false); await flush();
    expect(audio.stats().activeVoices).toBe(0); expect(audio.stats().timerActive).toBe(false);
    doc.hidden = false; doc.dispatchEvent(new Event('visibilitychange')); await flush();
    expect(audio.stats().timerActive).toBe(true);
  });

  it('clamps preferences and never schedules nonfinite volume', async () => {
    const audio = engine(); audio.setPreferences({ muted: false, volume: 3 }); await audio.unlock(); await flush();
    expect(audio.stats().volume).toBe(1);
    audio.setPreferences({ muted: false, volume: NaN }); expect(audio.stats().volume).toBe(1);
    audio.setPreferences({ muted: false, volume: -5 }); await flush();
    expect(audio.stats().volume).toBe(0); expect(audio.stats().activeVoices).toBe(0); expect(audio.stats().timerActive).toBe(false);
    expect(MockContext.instances[0].gains[0].gain.values.every(Number.isFinite)).toBe(true);
  });

  it('uses distinct procedural scores and does not catch up suspended music', async () => {
    const audio = engine(); await audio.unlock(); await flush();
    const context = MockContext.instances[0], menuFrequency = context.sources[0].frequency.values[0];
    audio.setScene('combat');
    expect(context.sources.at(-1)?.frequency.values[0]).not.toBe(menuFrequency);
    expect(audio.stats().scene).toBe('combat');
    audio.setPaused(true); await flush(); const notes = audio.stats().ambienceNotes;
    vi.advanceTimersByTime(120000); expect(audio.stats().ambienceNotes).toBe(notes);
    audio.setPaused(false); await flush(); expect(audio.stats().ambienceNotes - notes).toBe(1);
  });
});

describe('bounded event and voice processing', () => {
  it('consumes muted history once, handles same-tick appends, cloned logs and ring overwrite', () => {
    const audio = engine(); audio.setPreferences({ muted: true, volume: 1 });
    const w = world(1, [event(1)]); const original = JSON.stringify(w);
    audio.update(w); audio.update(w); expect(audio.stats().processedEvents).toBe(1); expect(JSON.stringify(w)).toBe(original);
    w.events.push(event(1, 'block')); audio.update(w); expect(audio.stats().processedEvents).toBe(2);
    w.events = w.events.map(item => ({ ...item })); audio.update(w); expect(audio.stats().processedEvents).toBe(2);
    w.events = Array.from({ length: 1200 }, (_, index) => event(index + 2)); w.tick = 1201; audio.update(w);
    expect(audio.stats().processedEvents).toBe(1202);
    w.events.splice(0, 120); w.events.push(event(1202)); w.tick = 1202; audio.update(w); audio.update(w);
    expect(audio.stats().processedEvents).toBe(1203); expect(audio.stats().retainedEventReferences).toBe(1); expect(audio.stats().playedCues).toBe(0);
  });

  it('does not replay locked/paused history when sound resumes and accepts a new timeline', async () => {
    const audio = engine(), w = world(1, [event(1)]); audio.update(w);
    await audio.unlock(); await flush(); audio.update(w); expect(audio.stats().playedCues).toBe(0);
    w.tick = 7; w.events.push(event(7)); audio.update(w); expect(audio.stats().playedCues).toBe(1);
    audio.setPaused(true); w.tick = 14; w.events.push(event(14)); audio.update(w); await flush();
    audio.setPaused(false); await flush(); audio.update(w); expect(audio.stats().playedCues).toBe(1);
    w.tick = 1; w.events = [event(1)]; audio.update(w); expect(audio.stats().playedCues).toBe(2);
    const stale = world(1000, [event(1), event(1000)]); audio.update(stale); expect(audio.stats().playedCues).toBe(3);
  });

  it('caps effect bursts and total live voices, coalesces projectile fans and frees finished nodes', async () => {
    const audio = engine(); await audio.unlock(); await flush();
    const fan = world(1, Array.from({ length: 3 }, () => event(1, 'projectile-fired', 'player', 'ember')));
    audio.update(fan); expect(audio.stats().playedCues).toBe(1);
    const burst = world(10, Array.from({ length: 80 }, (_, index) => event(10, 'hit', 'actor-' + index)));
    audio.update(burst); expect(audio.stats().playedCues).toBe(9); expect(audio.stats().droppedCues).toBeGreaterThan(0);
    for (let i = 0; i < 100; i++) { burst.tick += 6; burst.events.push(event(burst.tick, 'hit', 'extra-' + i)); audio.update(burst); }
    expect(audio.stats().activeVoices).toBeLessThanOrEqual(16); expect(audio.stats().peakVoices).toBeLessThanOrEqual(16); expect(audio.stats().throttleEntries).toBeLessThanOrEqual(64);
    vi.advanceTimersByTime(5000); expect(audio.stats().activeVoices).toBeLessThan(10);
    expect(MockContext.instances[0].sources.filter(source => source.disconnected).length).toBeGreaterThan(100);
  });

  it('disposes voices, graph, timers and visibility listeners even during a pending unlock', async () => {
    let release!: () => void;
    MockContext.resumeGate = new Promise<void>(resolve => { release = resolve; });
    const doc = Object.assign(new EventTarget(), { hidden: false }); vi.stubGlobal('document', doc);
    const audio = engine(), pending = audio.unlock();
    audio.dispose(); audio.dispose(); release(); await pending; await flush();
    await audio.unlock(); doc.hidden = true; doc.dispatchEvent(new Event('visibilitychange'));
    const context = MockContext.instances[0];
    expect(audio.stats().disposed).toBe(true); expect(audio.stats().contextState).toBe('closed');
    expect(audio.stats().activeVoices).toBe(0); expect(audio.stats().timerActive).toBe(false); expect(audio.stats().retainedEventReferences).toBe(0);
    expect(context.closeCalls).toBe(1); expect(context.nodes.every(node => node.disconnected)).toBe(true); expect(vi.getTimerCount()).toBe(0);
  });
});
