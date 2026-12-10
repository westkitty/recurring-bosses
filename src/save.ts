import type { Campaign, Champion, SaveData } from './types';
import { createChampion, validateBuild, validateChampion } from './inheritance';
import { validateCampaign } from './campaign';

const DATABASE = 'champion-lineage-v1';
const STORE = 'profile';
const KEY = 'main';
const MAX_CHAMPIONS = 1000;
const MAX_IMPORT_BYTES = 5 * 1024 * 1024;
const ROOT_FIELDS = ['schemaVersion', 'champions', 'activeCampaign', 'completedCampaignIds'];

export interface SaveStore {
  read(): Promise<SaveData>;
  setCampaign(campaign: Campaign | null): Promise<SaveData>;
  completeCampaign(campaign: Campaign): Promise<{ save: SaveData; champion: Champion; created: boolean }>;
  exportJSON(): Promise<string>;
  importJSON(text: string): Promise<SaveData>;
  close(): void;
}

const emptySave = (): SaveData => ({ schemaVersion: 1, champions: [], activeCampaign: null, completedCampaignIds: [] });
function invalid(message: string): never { throw new Error('Invalid save: ' + message); }
const reason = (error: unknown): string => error instanceof Error ? error.message : String(error);

/** Object property order is irrelevant; array order and every snapshot field are retained. */
function canonical(value: unknown): string {
  if (Array.isArray(value)) return '[' + value.map(canonical).join(',') + ']';
  if (value !== null && typeof value === 'object') {
    const object = value as Record<string, unknown>;
    return '{' + Object.keys(object).sort().map(key => JSON.stringify(key) + ':' + canonical(object[key])).join(',') + '}';
  }
  return JSON.stringify(value);
}

function checkedCampaign(value: unknown): Campaign {
  const campaign = validateCampaign(value);
  return { ...campaign, build: validateBuild(campaign.build) };
}

function validateShape(value: unknown, deferReferences: boolean): SaveData {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) invalid('expected an object');
  const prototype = Object.getPrototypeOf(value);
  if (prototype !== Object.prototype && prototype !== null) invalid('expected a plain object');
  const ownKeys = Reflect.ownKeys(value);
  if (ownKeys.length !== ROOT_FIELDS.length || ownKeys.some(key => typeof key !== 'string' || !ROOT_FIELDS.includes(key))) invalid('missing or unsupported root fields');
  const input = value as Record<string, unknown>;
  if (input.schemaVersion !== 1) invalid('unsupported schema version');
  if (!Array.isArray(input.champions) || input.champions.length > MAX_CHAMPIONS) invalid('champions must be an array of at most 1000 records');
  if (!Array.isArray(input.completedCampaignIds) || input.completedCampaignIds.length > MAX_CHAMPIONS || input.completedCampaignIds.some(id => typeof id !== 'string')) invalid('invalid completion markers');
  const champions = input.champions.map(validateChampion);
  const ids = new Set(champions.map(champion => champion.id));
  const generations = new Set(champions.map(champion => champion.generation));
  const campaignIds = new Set(champions.map(champion => champion.campaignId));
  const markers = new Set(input.completedCampaignIds as string[]);
  if (ids.size !== champions.length) invalid('duplicate champion ID');
  if (generations.size !== champions.length) invalid('duplicate champion generation');
  if (campaignIds.size !== champions.length) invalid('duplicate champion campaign ID');
  if (markers.size !== input.completedCampaignIds.length || markers.size !== campaignIds.size || [...campaignIds].some(id => !markers.has(id))) invalid('completion markers must exactly match champion campaign IDs');
  const activeCampaign = input.activeCampaign === null ? null : checkedCampaign(input.activeCampaign);
  const save: SaveData = { schemaVersion: 1, champions, activeCampaign, completedCampaignIds: [...input.completedCampaignIds] as string[] };
  if (!deferReferences) validateReferences(save);
  return save;
}

function validateReferences(save: SaveData): void {
  const byId = new Map(save.champions.map(champion => [champion.id, champion]));
  for (const champion of save.champions) {
    const encountered = new Set(champion.sourceVictories.map(record => record.opponentId).filter(id => id.startsWith('champion-')));
    if (encountered.size !== champion.parentIds.length || champion.parentIds.some(id => !encountered.has(id))) invalid('champion parents must match its recorded historical opponents');
    for (const parentId of champion.parentIds) {
      const parent = byId.get(parentId);
      if (!parent) invalid('missing parent champion: ' + parentId);
      if (parent.generation >= champion.generation) invalid('a parent must have an older generation');
    }
  }
  const active = save.activeCampaign;
  if (active) {
    if (save.completedCampaignIds.includes(active.id)) invalid('a completed campaign cannot also be active');
    for (const encounter of active.encounters) if (encounter.kind === 'champion' && !byId.has(encounter.id)) invalid('active campaign references a missing champion: ' + encounter.id);
  }
}

/** Strict schema boundary. Invalid or incompatible profiles are never replaced by an empty save. */
export function validateSave(value: unknown): SaveData {
  return validateShape(value, false);
}

function assertProgress(previous: Campaign, next: Campaign): void {
  if (previous.id !== next.id) throw new Error('Another campaign is active. Explicitly abandon it before starting a different campaign.');
  if (previous.seed !== next.seed || previous.startedAt !== next.startedAt || canonical(previous.encounters) !== canonical(next.encounters)) throw new Error('An active campaign identity and encounter schedule cannot change.');
  if (next.bout < previous.bout || canonical(next.victories.slice(0, previous.victories.length)) !== canonical(previous.victories)) throw new Error('A stale campaign update cannot discard recorded victories.');
  if (next.bout === previous.bout && previous.status === 'ready' && next.status === 'reward') throw new Error('A claimed campaign reward cannot become unclaimed.');
}

type Operation<T> = { result: T; write?: SaveData };

class IndexedSaveStore implements SaveStore {
  private closed = false;

  constructor(private readonly database: IDBDatabase) {
    database.onversionchange = () => this.close();
    database.onclose = () => { this.closed = true; };
  }

  /** No await inside a transaction: its fresh read, validation and optional single write stay atomic. */
  private transaction<T>(mode: IDBTransactionMode, operate: (current: SaveData) => Operation<T>): Promise<T> {
    return new Promise((resolve, reject) => {
      if (this.closed) { reject(new Error('Save storage is closed. Reopen it before continuing.')); return; }
      let transaction: IDBTransaction;
      try { transaction = this.database.transaction(STORE, mode); }
      catch (error) { reject(new Error('Save transaction could not start: ' + reason(error), { cause: error })); return; }
      let result: T, hasResult = false, failure: unknown;
      transaction.oncomplete = () => {
        if (failure || !hasResult) reject(new Error('Save transaction did not produce a validated result: ' + reason(failure ?? 'missing result')));
        else resolve(result);
      };
      transaction.onabort = () => reject(new Error('Save transaction aborted; the previous profile remains unchanged. ' + reason(failure ?? transaction.error ?? 'AbortError'), { cause: failure ?? transaction.error }));
      transaction.onerror = () => { failure ??= transaction.error; };
      const store = transaction.objectStore(STORE);
      const request = store.get(KEY);
      request.onerror = () => { failure = request.error; };
      request.onsuccess = () => {
        try {
          const current = request.result === undefined ? emptySave() : validateSave(request.result);
          const operation = operate(current);
          result = operation.result; hasResult = true;
          if (operation.write) {
            const write = store.put(validateSave(operation.write), KEY);
            write.onerror = () => { failure = write.error; };
          }
        } catch (error) {
          failure = error;
          try { transaction.abort(); } catch { /* The terminal transaction event still owns settlement. */ }
        }
      };
    });
  }

  read(): Promise<SaveData> {
    return this.transaction('readonly', current => ({ result: current }));
  }

  async setCampaign(campaign: Campaign | null): Promise<SaveData> {
    const next = campaign === null ? null : checkedCampaign(campaign);
    return this.transaction('readwrite', current => {
      if (next && current.completedCampaignIds.includes(next.id)) throw new Error('That campaign already has a preserved champion.');
      if (next && current.activeCampaign) assertProgress(current.activeCampaign, next);
      const save = validateSave({ ...current, activeCampaign: next });
      return { result: save, write: save };
    });
  }

  async completeCampaign(campaign: Campaign): Promise<{ save: SaveData; champion: Champion; created: boolean }> {
    const completed = checkedCampaign(campaign);
    if (completed.status !== 'complete' || completed.bout !== 4 || completed.victories.length !== 4 || completed.victories.some((record, index) => record.index !== index)) throw new Error('Champion creation requires a completed campaign with four ordered victories.');
    return this.transaction<{ save: SaveData; champion: Champion; created: boolean }>('readwrite', current => {
      const existing = current.champions.find(champion => champion.campaignId === completed.id);
      if (existing) return { result: { save: current, champion: existing, created: false } };
      if (!current.activeCampaign || current.activeCampaign.id !== completed.id) throw new Error('Only the currently active campaign can create a champion.');
      assertProgress(current.activeCampaign, completed);
      if (current.champions.length >= MAX_CHAMPIONS) throw new Error('The 1000-champion save limit is reached. Existing history has been preserved.');
      const generation = Math.max(0, ...current.champions.map(champion => champion.generation)) + 1;
      const parents = [...new Set(completed.encounters.filter(encounter => encounter.kind === 'champion').map(encounter => encounter.id))];
      const champion = createChampion(completed, generation, parents);
      const save = validateSave({ schemaVersion: 1, champions: [...current.champions, champion], activeCampaign: null, completedCampaignIds: [...current.completedCampaignIds, completed.id] });
      return { result: { save, champion: save.champions[save.champions.length - 1], created: true }, write: save };
    });
  }

  async exportJSON(): Promise<string> {
    return JSON.stringify(await this.read(), null, 2);
  }

  async importJSON(text: string): Promise<SaveData> {
    if (typeof text !== 'string' || text.length > MAX_IMPORT_BYTES || new TextEncoder().encode(text).byteLength > MAX_IMPORT_BYTES) throw new Error('Save import exceeds the 5 MiB text limit.');
    let parsed: unknown;
    try { parsed = JSON.parse(text); }
    catch (error) { throw new Error('Save import is not valid JSON.', { cause: error }); }
    // References may resolve to already preserved records; validate the merged graph before writing.
    const imported = validateShape(parsed, true);
    return this.transaction('readwrite', current => {
      const byId = new Map(current.champions.map(champion => [champion.id, champion]));
      for (const incoming of imported.champions) {
        const existing = byId.get(incoming.id);
        if (existing && (existing.fingerprint !== incoming.fingerprint || canonical(existing) !== canonical(incoming))) throw new Error('Import conflicts with an immutable champion snapshot: ' + incoming.id);
        if (!existing) byId.set(incoming.id, incoming);
      }
      let activeCampaign = current.activeCampaign;
      if (imported.activeCampaign) {
        if (activeCampaign && (activeCampaign.id !== imported.activeCampaign.id || canonical(activeCampaign) !== canonical(imported.activeCampaign))) throw new Error('Import would replace active campaign progress. Export or explicitly abandon the current campaign first.');
        activeCampaign ??= imported.activeCampaign;
      }
      const champions = [...byId.values()].sort((a, b) => a.generation - b.generation);
      const save = validateSave({ schemaVersion: 1, champions, activeCampaign, completedCampaignIds: champions.map(champion => champion.campaignId) });
      return { result: save, write: save };
    });
  }

  close(): void {
    if (this.closed) return;
    this.closed = true;
    this.database.close();
  }
}

export function openSaveStore(): Promise<SaveStore> {
  return new Promise((resolve, reject) => {
    let request: IDBOpenDBRequest;
    try {
      if (typeof indexedDB === 'undefined') throw new Error('IndexedDB is unavailable in this browser.');
      request = indexedDB.open(DATABASE, 1);
    } catch (error) { reject(new Error('Save storage is unavailable: ' + reason(error), { cause: error })); return; }
    let settled = false;
    request.onupgradeneeded = () => { if (!request.result.objectStoreNames.contains(STORE)) request.result.createObjectStore(STORE); };
    request.onerror = () => { if (!settled) { settled = true; reject(new Error('Save storage could not open: ' + reason(request.error), { cause: request.error })); } };
    request.onblocked = () => { if (!settled) { settled = true; reject(new Error('Save storage is blocked by another open tab. Close older game tabs, then retry.')); } };
    request.onsuccess = () => {
      const database = request.result;
      if (settled) { database.close(); return; }
      settled = true;
      if (!database.objectStoreNames.contains(STORE)) { database.close(); reject(new Error('Save storage has an incompatible profile store. Existing data was not modified.')); return; }
      resolve(new IndexedSaveStore(database));
    };
  });
}
