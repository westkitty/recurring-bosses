import { DEFAULT_BINDINGS } from './input';
import type { Quality } from './types';

export type Preferences = { schemaVersion: 1; quality: Quality; sensitivity: number; reducedMotion: 'system' | 'on' | 'off'; muted: boolean; volume: number; bindings: Record<string, string> };
export const PREFERENCES_KEY = 'champion-preferences-v1';
const KEY = /^(Key[A-Z]|Digit[0-9]|Arrow(Up|Down|Left|Right)|Space|Tab|Escape|Shift(Left|Right)|Enter|Backquote|Minus|Equal|Bracket(Left|Right)|Backslash|Semicolon|Quote|Comma|Period|Slash)$/;
export function defaultPreferences(): Preferences { return { schemaVersion: 1, quality: 'medium', sensitivity: 1, reducedMotion: 'system', muted: false, volume: .35, bindings: { ...DEFAULT_BINDINGS } }; }
export function validatePreferences(value: unknown): Preferences {
  const defaults = defaultPreferences();
  if (!value || typeof value !== 'object' || (value as Record<string, unknown>).schemaVersion !== 1) return defaults;
  const v = value as Record<string, unknown>;
  if (v.quality === 'low' || v.quality === 'medium' || v.quality === 'high') defaults.quality = v.quality;
  if (typeof v.sensitivity === 'number' && Number.isFinite(v.sensitivity) && v.sensitivity >= .2 && v.sensitivity <= 3) defaults.sensitivity = v.sensitivity;
  if (v.reducedMotion === 'system' || v.reducedMotion === 'on' || v.reducedMotion === 'off') defaults.reducedMotion = v.reducedMotion;
  if (typeof v.muted === 'boolean') defaults.muted = v.muted;
  if (typeof v.volume === 'number' && Number.isFinite(v.volume) && v.volume >= 0 && v.volume <= 1) defaults.volume = v.volume;
  const bindings = v.bindings;
  if (bindings && typeof bindings === 'object') {
    const entries = Object.entries(bindings), keys = Object.keys(DEFAULT_BINDINGS);
    if (entries.length === keys.length && keys.every(k => Object.hasOwn(bindings, k)) && entries.every(([action, code]) => typeof code === 'string' && KEY.test(code) && (code !== 'Tab' || action === 'lock')) && new Set(entries.map(([, code]) => code === 'ShiftRight' ? 'ShiftLeft' : code)).size === keys.length) defaults.bindings = Object.fromEntries(entries);
  }
  return defaults;
}
export function readPreferences(store: Pick<Storage, 'getItem'>): Preferences { try { return validatePreferences(JSON.parse(store.getItem(PREFERENCES_KEY) || 'null')); } catch { return defaultPreferences(); } }
export function writePreferences(store: Pick<Storage, 'setItem'>, value: Preferences): boolean { try { store.setItem(PREFERENCES_KEY, JSON.stringify(validatePreferences(value))); return true; } catch { return false; } }
export function reduceMotion(value: Preferences, system: boolean): boolean { return value.reducedMotion === 'on' || (value.reducedMotion === 'system' && system); }
export function keyLabel(code: string): string { return code.replace(/^Key/, '').replace(/^Digit/, '').replace('ShiftLeft', 'Shift').replace('ShiftRight', 'Shift').replace('Arrow', ''); }
