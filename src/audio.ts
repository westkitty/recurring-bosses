import type { CombatEvent, World } from './types';

export type AudioScene = 'realm' | 'combat' | 'construction' | 'menu' | 'replay';
export type AudioPreferences = { muted: boolean; volume: number };
export type AudioCueKind = 'swing' | 'projectile' | 'charge' | 'cast' | 'hit' | 'block' | 'parry' | 'dodge' | 'swap' | 'heal' | 'stagger' | 'defeat';
export type AudioCue = Readonly<{ kind: AudioCueKind; pitch: number; strength: number; actor: string; action: string; playerFell: boolean }>;
export type AudioStats = {
  available: boolean; unlocked: boolean; contextState: string; scene: AudioScene;
  muted: boolean; volume: number; paused: boolean; hidden: boolean; disposed: boolean;
  activeVoices: number; peakVoices: number; maxVoices: number; timerActive: boolean;
  processedEvents: number; playedCues: number; droppedCues: number; ambienceNotes: number;
  cursorTick: number; retainedEventReferences: number; throttleEntries: number; lastError: string | null;
};

const MAX_VOICES = 16;
const MAX_CUES_PER_UPDATE = 8;
const MAX_THROTTLE_KEYS = 64;
const clamp = (value: number, minimum: number, maximum: number): number => Math.max(minimum, Math.min(maximum, value));
const reason = (error: unknown): string => error instanceof Error ? error.message : String(error);
const cueTypes: Readonly<Record<string, AudioCueKind>> = Object.freeze({
  'attack-start': 'swing', 'projectile-fired': 'projectile', 'ability-start': 'charge',
  'ability-fired': 'cast', hit: 'hit', block: 'block', parry: 'parry', dodge: 'dodge',
  swap: 'swap', heal: 'heal', stagger: 'stagger', defeat: 'defeat',
});

/** Pure mapping. Per-frame burn is deliberately silent; it is not a new impact. */
export function eventToCue(event: Readonly<CombatEvent>): AudioCue | null {
  const kind = Object.hasOwn(cueTypes, event.type) ? cueTypes[event.type] : undefined;
  if (!kind || !Number.isFinite(event.tick)) return null;
  if ((kind === 'hit' || kind === 'heal') && !(typeof event.value === 'number' && Number.isFinite(event.value) && event.value > 0)) return null;
  const action = event.action ?? '';
  let tone = 0;
  for (let i = 0; i < action.length; i++) tone = (Math.imul(tone, 31) + action.charCodeAt(i)) >>> 0;
  return Object.freeze({ kind, pitch: .9 + (tone % 9) * .025, strength: kind === 'hit' ? clamp((event.value ?? 20) / 40, .25, 1) : .7, actor: event.actor, action, playerFell: kind === 'defeat' && event.target === 'player' });
}

type Source = OscillatorNode | AudioBufferSourceNode;
type Voice = { source: Source; filter: BiquadFilterNode; gain: GainNode; category: 'music' | 'effect'; finished: boolean };
type VoiceSpec = { frequency: number; endFrequency?: number; duration: number; level: number; wave?: OscillatorType; noise?: boolean; cutoff?: number; category: Voice['category']; delay?: number };
type ContextConstructor = new (options?: AudioContextOptions) => AudioContext;

function contextConstructor(): ContextConstructor | undefined {
  const scope = globalThis as typeof globalThis & { webkitAudioContext?: ContextConstructor };
  return scope.AudioContext ?? scope.webkitAudioContext;
}

const scores: Readonly<Record<AudioScene, { root: number; ratios: readonly number[]; beat: number; duration: number; level: number }>> = {
  menu: { root: 98, ratios: [1, 1.5, 2, 1.25, 1.5, 1], beat: 1.55, duration: 2.5, level: .018 },
  realm: { root: 110, ratios: [1, 1.5, 2.25, 2, 1.25, 1.5, 2, 1], beat: 1.2, duration: 2.7, level: .02 },
  combat: { root: 82.4069, ratios: [1, 1, 1.5, 1.25, 1, 1.5, 2, 1.25], beat: .48, duration: .42, level: .026 },
  construction: { root: 146.8324, ratios: [1, 1.25, 1.5, 2, 2.5, 3, 2, 1.5], beat: .68, duration: 1.7, level: .024 },
  replay: { root: 123.4708, ratios: [2, 1.5, 1.25, 1, 1.5, 2], beat: 1.35, duration: 2.4, level: .016 },
};

/**
 * Original oscillator/noise synthesis; no audio files, network requests or game
 * state writes. All voices (including music) share one sixteen-voice budget.
 * Call unlock directly from a user gesture. Its Promise always settles safely.
 */
export class AudioEngine {
  private context: AudioContext | null = null;
  private master: GainNode | null = null;
  private music: GainNode | null = null;
  private effects: GainNode | null = null;
  private noiseBuffer: AudioBuffer | null = null;
  private readonly voices = new Set<Voice>();
  private timer: ReturnType<typeof setInterval> | null = null;
  private unlocking: Promise<void> | null = null;
  private transition: Promise<void> | null = null;
  private available = !!contextConstructor();
  private unlocked = false;
  private disposed = false;
  private paused = false;
  private hidden = typeof document !== 'undefined' && document.hidden;
  private readonly visibilityDocument = typeof document !== 'undefined' ? document : null;
  private preferences: AudioPreferences = { muted: false, volume: .6 };
  private scene: AudioScene = 'menu';
  private note = 0;
  private nextNoteAt = 0;
  private peakVoices = 0;
  private processedEvents = 0;
  private playedCues = 0;
  private droppedCues = 0;
  private ambienceNotes = 0;
  private lastError: string | null = null;
  private world: World | null = null;
  private worldTick = -1;
  private lastEvent: CombatEvent | null = null;
  private cursorTick = -1;
  private cursorCountAtTick = 0;
  private readonly throttle = new Map<string, number>();
  private readonly visibilityChanged = (): void => {
    this.hidden = this.visibilityDocument?.hidden ?? false;
    this.reconcileActivity();
  };

  constructor() {
    this.visibilityDocument?.addEventListener('visibilitychange', this.visibilityChanged);
  }

  async unlock(): Promise<void> {
    if (this.disposed) return;
    if (this.unlocked) { this.reconcileActivity(); return; }
    if (this.unlocking) return this.unlocking;
    this.unlocking = (async () => {
      try {
        const Constructor = contextConstructor();
        this.available = !!Constructor;
        if (!Constructor) { this.lastError = 'Web Audio is unavailable in this browser.'; return; }
        if (!this.context) {
          const context = new Constructor({ latencyHint: 'interactive' });
          this.context = context;
          this.master = context.createGain();
          this.music = context.createGain();
          this.effects = context.createGain();
          this.master.gain.setValueAtTime(0, context.currentTime);
          this.music.gain.setValueAtTime(.55, context.currentTime);
          this.effects.gain.setValueAtTime(.8, context.currentTime);
          this.music.connect(this.master); this.effects.connect(this.master); this.master.connect(context.destination);
          this.noiseBuffer = context.createBuffer(1, Math.max(1, Math.floor(context.sampleRate * .5)), context.sampleRate);
          const noise = this.noiseBuffer.getChannelData(0);
          let seed = 0x51f15e;
          for (let i = 0; i < noise.length; i++) { seed ^= seed << 13; seed ^= seed >>> 17; seed ^= seed << 5; noise[i] = (seed >>> 0) / 0xffffffff * 2 - 1; }
          context.onstatechange = () => {
            if (this.disposed || this.context !== context) return;
            if (context.state !== 'running') { this.stopScheduler(); this.stopVoices(); }
            else if (this.shouldRun()) this.startScheduler();
          };
          this.updateMaster();
        }
        const context = this.context;
        if (context.state !== 'running') await context.resume();
        if (this.disposed || context !== this.context) return;
        this.unlocked = context.state === 'running';
        if (this.unlocked) { this.lastError = null; this.reconcileActivity(); }
        else this.lastError = 'Audio remains suspended. Try another user gesture.';
      } catch (error) { this.lastError = 'Audio could not start: ' + reason(error); }
    })().finally(() => { this.unlocking = null; });
    return this.unlocking;
  }

  setPreferences(preferences: AudioPreferences): void {
    if (this.disposed) return;
    this.preferences = { muted: !!preferences.muted, volume: Number.isFinite(preferences.volume) ? clamp(preferences.volume, 0, 1) : this.preferences.volume };
    this.updateMaster();
    this.reconcileActivity();
  }

  setScene(scene: AudioScene): void {
    if (this.disposed || scene === this.scene) return;
    this.scene = scene;
    this.note = 0; this.nextNoteAt = 0;
    this.stopVoices('music');
    if (this.canSound()) this.musicTick();
  }

  setPaused(paused: boolean): void {
    if (this.disposed) return;
    this.paused = !!paused;
    this.reconcileActivity();
  }

  /** Consume append-only events, including a trimmed ring, without replaying history. */
  update(world: World): void {
    if (this.disposed) return;
    const reset = world !== this.world || world.tick < this.worldTick;
    if (reset) {
      this.world = world; this.lastEvent = null; this.cursorTick = -1; this.cursorCountAtTick = 0;
      this.throttle.clear();
    }
    this.worldTick = world.tick;
    const events = world.events;
    const tail = events[events.length - 1];
    if (tail && tail === this.lastEvent) return;
    const boundary = this.lastEvent ? events.lastIndexOf(this.lastEvent) : -1;
    let seenAtCursor = 0, playedThisUpdate = 0;
    for (let i = boundary >= 0 ? boundary + 1 : 0; i < events.length; i++) {
      const event = events[i];
      if (boundary < 0 && !reset) {
        if (event.tick < this.cursorTick) continue;
        if (event.tick === this.cursorTick && ++seenAtCursor <= this.cursorCountAtTick) continue;
      }
      this.processedEvents++;
      // An already-running world supplied for the first time must not burst its
      // entire previous battle. Locked/muted/paused frames still advance cursor.
      if (event.tick < world.tick - 12 || !this.canSound()) continue;
      const cue = eventToCue(event);
      if (!cue) continue;
      const key = cue.kind + '|' + cue.actor + '|' + cue.action;
      const previous = this.throttle.get(key);
      if ((previous !== undefined && event.tick - previous < 5) || playedThisUpdate >= MAX_CUES_PER_UPDATE) { this.droppedCues++; continue; }
      if (this.throttle.size >= MAX_THROTTLE_KEYS && !this.throttle.has(key)) this.throttle.clear();
      this.throttle.set(key, event.tick);
      playedThisUpdate++;
      if (this.playCue(cue)) this.playedCues++; else this.droppedCues++;
    }
    this.lastEvent = tail ?? null;
    if (tail) {
      this.cursorTick = tail.tick;
      this.cursorCountAtTick = 0;
      for (let i = events.length - 1; i >= 0 && events[i].tick === tail.tick; i--) this.cursorCountAtTick++;
    }
  }

  stats(): AudioStats {
    return { available: this.available, unlocked: this.unlocked, contextState: this.disposed ? 'closed' : this.context?.state ?? (this.available ? 'locked' : 'unavailable'), scene: this.scene, muted: this.preferences.muted, volume: this.preferences.volume, paused: this.paused, hidden: this.hidden, disposed: this.disposed, activeVoices: this.voices.size, peakVoices: this.peakVoices, maxVoices: MAX_VOICES, timerActive: this.timer !== null, processedEvents: this.processedEvents, playedCues: this.playedCues, droppedCues: this.droppedCues, ambienceNotes: this.ambienceNotes, cursorTick: this.cursorTick, retainedEventReferences: this.lastEvent ? 1 : 0, throttleEntries: this.throttle.size, lastError: this.lastError };
  }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    this.visibilityDocument?.removeEventListener('visibilitychange', this.visibilityChanged);
    this.stopScheduler(); this.stopVoices();
    this.throttle.clear(); this.lastEvent = null; this.world = null;
    const context = this.context;
    if (context) context.onstatechange = null;
    for (const node of [this.music, this.effects, this.master]) { try { node?.disconnect(); } catch { /* Already disconnected. */ } }
    this.music = this.effects = this.master = null; this.noiseBuffer = null; this.context = null;
    if (context && context.state !== 'closed') { try { void context.close().catch(() => {}); } catch { /* A context may already be closing. */ } }
  }

  private shouldRun(): boolean {
    return !this.disposed && this.unlocked && !this.paused && !this.hidden && !this.preferences.muted && this.preferences.volume > 0;
  }

  private canSound(): boolean { return this.shouldRun() && this.context?.state === 'running'; }

  private updateMaster(): void {
    if (!this.master || !this.context) return;
    const volume = this.preferences.muted ? 0 : this.preferences.volume * this.preferences.volume * .65;
    this.master.gain.cancelScheduledValues(this.context.currentTime);
    this.master.gain.setTargetAtTime(volume, this.context.currentTime, .025);
  }

  /** One coalescing transition handles rapid pause/mute changes without a queue. */
  private reconcileActivity(): void {
    if (!this.shouldRun()) { this.stopScheduler(); this.stopVoices(); }
    const context = this.context;
    if (!context || !this.unlocked || this.disposed || this.transition) return;
    this.transition = (async () => {
      for (;;) {
        const wanted = this.shouldRun();
        if (context.state === 'closed' || this.disposed || context !== this.context) return;
        if (wanted && context.state !== 'running') await context.resume();
        else if (!wanted && context.state === 'running') await context.suspend();
        if (wanted === this.shouldRun()) break;
      }
      if (this.canSound()) this.startScheduler();
    })().catch(error => { this.lastError = 'Audio state could not change: ' + reason(error); this.stopScheduler(); this.stopVoices(); }).finally(() => { this.transition = null; });
  }

  private startScheduler(): void {
    if (!this.canSound() || this.timer !== null) return;
    this.nextNoteAt = 0;
    this.musicTick();
    this.timer = setInterval(() => this.musicTick(), 120);
  }

  private stopScheduler(): void {
    if (this.timer !== null) clearInterval(this.timer);
    this.timer = null;
  }

  private musicTick(): void {
    if (!this.canSound() || !this.context) return;
    const now = this.context.currentTime;
    if (now < this.nextNoteAt) return;
    const score = scores[this.scene];
    const frequency = score.root * score.ratios[this.note % score.ratios.length];
    const sounded = this.voice({ frequency, endFrequency: frequency * 1.002, duration: score.duration, level: score.level, wave: this.scene === 'combat' ? 'triangle' : 'sine', category: 'music' });
    if (this.scene !== 'combat' && this.note % 2 === 0) this.voice({ frequency: frequency * 2, duration: score.duration * .75, level: score.level * .3, wave: 'triangle', category: 'music', delay: .08 });
    if (sounded) this.ambienceNotes++;
    this.note++;
    // Never catch up an interval backlog after suspension or a long frame.
    this.nextNoteAt = now + score.beat;
  }

  private playCue(cue: AudioCue): boolean {
    const pitch = cue.pitch, level = .055 * cue.strength;
    const tone = (frequency: number, endFrequency: number, duration: number, amount = 1, wave: OscillatorType = 'triangle', delay = 0): boolean => this.voice({ frequency: frequency * pitch, endFrequency: endFrequency * pitch, duration, level: level * amount, wave, category: 'effect', delay });
    const noise = (cutoff: number, duration: number, amount = 1): boolean => this.voice({ frequency: 100, duration, level: level * amount, noise: true, cutoff, category: 'effect' });
    switch (cue.kind) {
      case 'swing': return noise(1400, .11, .45);
      case 'projectile': return tone(260, 440, .09, .4);
      case 'charge': return tone(145, 210, .16, .25, 'sine');
      case 'cast': { const first = tone(330, 520, .2, .65); tone(660, 780, .15, .22, 'sine', .045); return first; }
      case 'hit': { const first = tone(135, 48, .13, 1.25); noise(1900, .07, .6); return first; }
      case 'block': { const first = tone(740, 410, .16, .7); noise(3500, .045, .4); return first; }
      case 'parry': { const first = tone(880, 1320, .23, .85); tone(1760, 1760, .15, .25, 'sine', .06); return first; }
      case 'dodge': return noise(650, .16, .4);
      case 'swap': return tone(230, 180, .065, .35);
      case 'heal': { const first = tone(392, 523.25, .36, .5, 'sine'); tone(587.33, 783.99, .4, .3, 'sine', .08); return first; }
      case 'stagger': return noise(480, .2, .8);
      case 'defeat': { const first = tone(cue.playerFell ? 146.83 : 220, cue.playerFell ? 55 : 440, .65, .9, 'sine'); tone(cue.playerFell ? 110 : 330, cue.playerFell ? 41.2 : 660, .8, .35, 'triangle', .08); return first; }
    }
  }

  private voice(spec: VoiceSpec): boolean {
    const context = this.context;
    if (!context || !this.canSound() || !this.music || !this.effects) return false;
    if (spec.category === 'music' && this.voices.size >= MAX_VOICES - 4) return false;
    if (this.voices.size >= MAX_VOICES) {
      const oldestMusic = [...this.voices].find(voice => voice.category === 'music');
      const oldest = oldestMusic ?? this.voices.values().next().value;
      if (oldest) this.stopVoice(oldest);
    }
    let source: Source | null = null, filter: BiquadFilterNode | null = null, gain: GainNode | null = null;
    try {
      const start = context.currentTime + .012 + (spec.delay ?? 0), end = start + spec.duration;
      if (spec.noise) { const noise = context.createBufferSource(); noise.buffer = this.noiseBuffer; source = noise; }
      else {
        const oscillator = context.createOscillator(); oscillator.type = spec.wave ?? 'sine';
        oscillator.frequency.setValueAtTime(clamp(spec.frequency, 20, 6000), start);
        oscillator.frequency.exponentialRampToValueAtTime(clamp(spec.endFrequency ?? spec.frequency, 20, 6000), end);
        source = oscillator;
      }
      filter = context.createBiquadFilter(); filter.type = 'lowpass';
      filter.frequency.setValueAtTime(spec.cutoff ?? 4200, start); filter.Q.setValueAtTime(.5, start);
      gain = context.createGain();
      gain.gain.setValueAtTime(.0001, start);
      gain.gain.linearRampToValueAtTime(clamp(spec.level, .0001, .12), start + Math.min(.035, spec.duration * .2));
      gain.gain.exponentialRampToValueAtTime(.0001, end);
      source.connect(filter); filter.connect(gain); gain.connect(spec.category === 'music' ? this.music : this.effects);
      const voice: Voice = { source, filter, gain, category: spec.category, finished: false };
      this.voices.add(voice); this.peakVoices = Math.max(this.peakVoices, this.voices.size);
      source.onended = () => this.finishVoice(voice);
      source.start(start); source.stop(end + .02);
      return true;
    } catch (error) {
      this.lastError = 'An audio voice could not start: ' + reason(error);
      for (const voice of this.voices) if (voice.source === source) this.stopVoice(voice);
      try { source?.stop(); } catch { /* A source may not have started. */ }
      for (const node of [source, filter, gain]) { try { node?.disconnect(); } catch { /* Partial graph cleanup. */ } }
      return false;
    }
  }

  private finishVoice(voice: Voice): void {
    if (voice.finished) return;
    voice.finished = true; voice.source.onended = null;
    this.voices.delete(voice);
    for (const node of [voice.source, voice.filter, voice.gain]) { try { node.disconnect(); } catch { /* Idempotent cleanup. */ } }
  }

  private stopVoice(voice: Voice): void {
    try { voice.source.stop(); } catch { /* Already stopped or ended. */ }
    this.finishVoice(voice);
  }

  private stopVoices(category?: Voice['category']): void {
    for (const voice of [...this.voices]) if (!category || voice.category === category) this.stopVoice(voice);
  }
}
