import 'fake-indexeddb/auto';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Campaign, Champion, Encounter, SaveData } from '../src/types';
import { BASELINES, freshBuild } from '../src/data';
import { createCampaign, validateCampaign } from '../src/campaign';
import { createChampion } from '../src/inheritance';
import { openSaveStore, validateSave, type SaveStore } from '../src/save';

const DATABASE = 'champion-lineage-v1';
const stores: SaveStore[] = [];

/** Explicit CPU validation fixtures. These records do NOT represent browser gameplay victories. */
function completedFixture(id: string, parent?: Champion, heavy = false): Campaign {
  const build = freshBuild();
  if (heavy) build.armor = 'heavy';
  const encounters: Encounter[] = BASELINES.map(baseline => ({ kind: 'baseline', id: baseline.id }));
  if (parent) encounters[3] = { kind: 'champion', id: parent.id };
  const ready = createCampaign(build, { id, seed: 47, startedAt: '2026-12-10T00:00:00.000Z', encounters });
  return validateCampaign({
    ...ready, bout: 4, status: 'complete',
    victories: encounters.map((encounter, index) => ({ index, opponentId: encounter.id, duration: 20 + index, damageDealt: 160, damageTaken: 30, weapons: [...build.weapons], abilities: [...build.abilities] }))
  });
}

function readyFixture(completed: Campaign): Campaign {
  return validateCampaign({ ...completed, bout: 0, status: 'ready', victories: [] });
}

function profile(champions: Champion[] = [], activeCampaign: Campaign | null = null): SaveData {
  return { schemaVersion: 1, champions, activeCampaign, completedCampaignIds: champions.map(champion => champion.campaignId) };
}

async function open(): Promise<SaveStore> {
  const store = await openSaveStore(); stores.push(store); return store;
}

async function finish(store: SaveStore, campaign: Campaign) {
  await store.setCampaign(readyFixture(campaign));
  return store.completeCampaign(campaign);
}

async function rawProfile(value?: unknown): Promise<unknown> {
  const database = await new Promise<IDBDatabase>((resolve, reject) => {
    const request = indexedDB.open(DATABASE, 1);
    request.onerror = () => reject(request.error);
    request.onsuccess = () => resolve(request.result);
  });
  try {
    return await new Promise((resolve, reject) => {
      const transaction = database.transaction('profile', value === undefined ? 'readonly' : 'readwrite');
      const request = value === undefined ? transaction.objectStore('profile').get('main') : transaction.objectStore('profile').put(value, 'main');
      let result: unknown;
      request.onsuccess = () => { result = request.result; };
      transaction.oncomplete = () => resolve(result);
      transaction.onabort = () => reject(transaction.error);
    });
  } finally { database.close(); }
}

beforeEach(async () => {
  await new Promise<void>((resolve, reject) => {
    const request = indexedDB.deleteDatabase(DATABASE);
    request.onsuccess = () => resolve(); request.onerror = () => reject(request.error);
    request.onblocked = () => reject(new Error('Test database deletion blocked by an unclosed connection'));
  });
});

afterEach(() => { vi.restoreAllMocks(); stores.splice(0).forEach(store => store.close()); });

describe('versioned save schema', () => {
  it('accepts an empty profile and rejects incompatible root shapes', () => {
    expect(validateSave(profile())).toEqual(profile());
    for (const bad of [null, [], { ...profile(), schemaVersion: 2 }, { ...profile(), extra: true }, { ...profile(), activeCampaign: undefined }]) expect(() => validateSave(bad)).toThrow();
    expect(() => validateSave({ ...profile(), champions: Array(1001).fill(null) })).toThrow(/1000/);
  });

  it('enforces unique identities/generations and exact completion-marker membership', () => {
    const first = createChampion(completedFixture('fixture-first'), 1);
    const sameGeneration = createChampion(completedFixture('fixture-other'), 1);
    expect(() => validateSave(profile([first, first]))).toThrow(/duplicate/);
    expect(() => validateSave(profile([first, sameGeneration]))).toThrow(/generation/);
    expect(() => validateSave({ ...profile([first]), completedCampaignIds: [] })).toThrow(/completion markers/);
    expect(() => validateSave({ ...profile([first]), completedCampaignIds: [first.campaignId, first.campaignId] })).toThrow(/completion markers/);
    expect(() => validateSave({ ...profile([first]), completedCampaignIds: ['unrelated'] })).toThrow(/completion markers/);
  });

  it('requires recorded parents to exist and have older generations', () => {
    const parent = createChampion(completedFixture('fixture-parent'), 2);
    const child = createChampion(completedFixture('fixture-child', parent), 3, [parent.id]);
    expect(() => validateSave(profile([child]))).toThrow(/missing parent/);
    expect(validateSave(profile([parent, child])).champions).toHaveLength(2);
    const youngerParent = createChampion(completedFixture('fixture-late-parent'), 4);
    const tooEarly = createChampion(completedFixture('fixture-too-early', youngerParent), 1, [youngerParent.id]);
    expect(() => validateSave(profile([youngerParent, tooEarly]))).toThrow(/older generation/);
    const omittedParent = createChampion(completedFixture('fixture-no-parent', parent), 3);
    expect(() => validateSave(profile([parent, omittedParent]))).toThrow(/recorded historical opponents/);
  });

  it('rejects missing active-campaign references and active/completed duplication', () => {
    const champion = createChampion(completedFixture('fixture-ancestor'), 1);
    const active = readyFixture(completedFixture('fixture-active', champion));
    expect(() => validateSave(profile([], active))).toThrow(/missing champion/);
    expect(validateSave(profile([champion], active)).activeCampaign?.id).toBe(active.id);
    expect(() => validateSave(profile([champion], readyFixture(completedFixture(champion.campaignId))))).toThrow(/completed campaign/);
  });
});

describe('atomic IndexedDB persistence', () => {
  it('restores an active campaign after closing and reopening, with detached read values', async () => {
    const store = await open(), campaign = readyFixture(completedFixture('fixture-restore'));
    expect(await store.read()).toEqual(profile());
    await store.setCampaign(campaign);store.close();
    const reopened = await open(), restored = await reopened.read();
    expect(restored.activeCampaign).toEqual(campaign);
    restored.activeCampaign!.build.activeWeapon = 1;
    expect((await reopened.read()).activeCampaign!.build.activeWeapon).toBe(0);
    await expect(store.read()).rejects.toThrow(/closed/);
  });

  it('creates the champion, marker and active clear together and preserves the original on retry', async () => {
    const store = await open(), completed = completedFixture('fixture-complete');
    const first = await finish(store, completed);
    expect(first.created).toBe(true);
    expect(first.save.champions).toHaveLength(1);
    expect(first.save.activeCampaign).toBeNull();
    expect(first.save.completedCampaignIds).toEqual([completed.id]);
    expect(first.champion.build).toEqual(completed.build);
    expect(first.champion.sourceVictories).toEqual(completed.victories);
    expect(Object.isFrozen(first.champion.build)).toBe(true);
    const newerActive = readyFixture(completedFixture('fixture-next'));
    await store.setCampaign(newerActive);
    const retry = await store.completeCampaign(completedFixture(completed.id, undefined, true));
    expect(retry.created).toBe(false);
    expect(retry.champion).toEqual(first.champion);
    expect(retry.save.activeCampaign).toEqual(newerActive);
    expect(retry.save.champions).toHaveLength(1);
  });

  it('serializes concurrent completion attempts from separate connections', async () => {
    const first = await open(), second = await open(), completed = completedFixture('fixture-concurrent');
    await first.setCampaign(readyFixture(completed));
    const results = await Promise.all([first.completeCampaign(completed), second.completeCampaign(completed)]);
    expect(results.filter(result => result.created)).toHaveLength(1);
    expect(results[0].champion).toEqual(results[1].champion);
    const persisted = await first.read();
    expect(persisted.champions).toHaveLength(1);
    expect(persisted.completedCampaignIds).toEqual([completed.id]);
  });

  it('does not report success on request success when the transaction then aborts', async () => {
    const store = await open(), completed = completedFixture('fixture-abort');
    await store.setCampaign(readyFixture(completed));
    const before = await store.read(), original = IDBObjectStore.prototype.put;
    let requestSucceeded = false;
    const spy = vi.spyOn(IDBObjectStore.prototype, 'put').mockImplementationOnce(function (this: IDBObjectStore, value: unknown, key?: IDBValidKey) {
      const request = original.call(this, value, key);
      request.addEventListener('success', () => { requestSucceeded = true; this.transaction.abort(); }, { once: true });
      return request;
    });
    await expect(store.completeCampaign(completed)).rejects.toThrow(/transaction aborted.*previous profile remains unchanged/i);
    expect(requestSucceeded).toBe(true);
    spy.mockRestore();
    expect(await store.read()).toEqual(before);
    expect((await store.completeCampaign(completed)).created).toBe(true);
  });

  it('preserves the profile when a write throws quota failure', async () => {
    const store = await open(), completed = completedFixture('fixture-quota');
    await store.setCampaign(readyFixture(completed));const before = await store.read();
    const spy = vi.spyOn(IDBObjectStore.prototype, 'put').mockImplementationOnce(() => { throw new DOMException('Simulated quota failure', 'QuotaExceededError'); });
    await expect(store.completeCampaign(completed)).rejects.toThrow(/aborted.*quota/i);
    spy.mockRestore();expect(await store.read()).toEqual(before);
  });

  it('requires the active campaign and four completed victories', async () => {
    const store = await open(), completed = completedFixture('fixture-active-check');
    await expect(store.completeCampaign(completed)).rejects.toThrow(/currently active/);
    await store.setCampaign(readyFixture(completed));
    await expect(store.completeCampaign(readyFixture(completed))).rejects.toThrow(/four ordered victories/);
    await expect(store.completeCampaign(completedFixture('fixture-stale-other'))).rejects.toThrow(/currently active/);
    expect((await store.read()).champions).toHaveLength(0);
  });

  it('rejects accidental active replacement and stale progress while allowing explicit abandonment', async () => {
    const store = await open(), completed = completedFixture('fixture-progress');
    const ready = readyFixture(completed);await store.setCampaign(ready);
    await expect(store.setCampaign(readyFixture(completedFixture('fixture-replacement')))).rejects.toThrow(/Another campaign/);
    const progressed = validateCampaign({ ...ready, bout: 1, status: 'reward', victories: completed.victories.slice(0, 1) });
    await store.setCampaign(progressed);
    await expect(store.setCampaign(ready)).rejects.toThrow(/stale campaign/);
    expect((await store.read()).activeCampaign).toEqual(progressed);
    await store.setCampaign(null);
    await store.setCampaign(readyFixture(completedFixture('fixture-replacement')));
    expect((await store.read()).activeCampaign?.id).toBe('fixture-replacement');
  });

  it('restores ten immutable historical records through reopen and export/import', async () => {
    let store = await open(), parent: Champion | undefined;
    for (let i = 0; i < 10; i++) parent = (await finish(store, completedFixture('fixture-ten-' + i, parent))).champion;
    const before = await store.read(), exported = await store.exportJSON();store.close();store = await open();
    expect((await store.read()).champions).toEqual(before.champions);
    expect(before.champions.map(champion => champion.generation)).toEqual([1,2,3,4,5,6,7,8,9,10]);
    expect(before.champions[9].parentIds).toEqual([before.champions[8].id]);
    expect(await store.importJSON(exported)).toEqual(before);
    expect(await store.importJSON(exported)).toEqual(before);
  });

  it('surfaces corrupt existing data without resetting or overwriting it', async () => {
    const store = await open();
    const bad = { schemaVersion: 99, champions: [], activeCampaign: null, completedCampaignIds: [] };
    await rawProfile(bad);
    await expect(store.read()).rejects.toThrow(/unsupported schema/);
    await expect(store.setCampaign(readyFixture(completedFixture('fixture-corrupt')))).rejects.toThrow(/unsupported schema/);
    expect(await rawProfile()).toEqual(bad);
  });
});

describe('save imports preserve existing progress', () => {
  it('rejects complete checkpoints with unrecorded final equipment before any IndexedDB write', async () => {
    const store = await open(); await finish(store, completedFixture('fixture-preserved-before-final-mismatch'));
    const before = await store.read(), exported = await store.exportJSON();
    const put = vi.spyOn(IDBObjectStore.prototype, 'put');
    for (const kind of ['weapon', 'ability'] as const) {
      const complete = completedFixture('fixture-invalid-final-' + kind);
      if (kind === 'weapon') complete.build.weapons[0] = 'rapier'; else complete.build.abilities[0] = 'bolt';
      await expect(store.importJSON(JSON.stringify(profile([], complete)))).rejects.toThrow(/equipment differs from the final recorded victory/);
      expect(await store.read()).toEqual(before);
      expect(await store.exportJSON()).toBe(exported);
    }
    expect(put).not.toHaveBeenCalled();
  });

  it('imports a consistent completed checkpoint and can commit its matching champion', async () => {
    const store = await open(), complete = completedFixture('fixture-valid-final-import');
    expect((await store.importJSON(JSON.stringify(profile([], complete)))).activeCampaign).toEqual(complete);
    const result = await store.completeCampaign(complete);
    expect(result.created).toBe(true); expect(result.save.activeCampaign).toBeNull();
    expect(result.champion.build.weapons).toEqual(complete.victories[3].weapons);
    expect(result.champion.build.abilities).toEqual(complete.victories[3].abilities);
  });

  it('merges new records and active references against existing history without clearing current progress', async () => {
    const store = await open(), first = (await finish(store, completedFixture('fixture-import-first'))).champion;
    const current = readyFixture(completedFixture('fixture-import-active', first));await store.setCampaign(current);
    const second = createChampion(completedFixture('fixture-import-second', first), 2, [first.id]);
    const merged = await store.importJSON(JSON.stringify(profile([second])));
    expect(merged.champions.map(champion => champion.id)).toEqual([first.id, second.id]);
    expect(merged.activeCampaign).toEqual(current);
    expect(await store.importJSON(JSON.stringify(profile([], current)))).toEqual(merged);
  });

  it('imports an active campaign whose champion reference already exists locally', async () => {
    const store = await open(), first = (await finish(store, completedFixture('fixture-local-parent'))).champion;
    const active = readyFixture(completedFixture('fixture-imported-active', first));
    const merged = await store.importJSON(JSON.stringify(profile([], active)));
    expect(merged.activeCampaign).toEqual(active);
    expect(merged.champions).toEqual([first]);
  });

  it('rejects changed valid snapshots, corrupt fingerprints and generation collisions atomically', async () => {
    const store = await open(), first = (await finish(store, completedFixture('fixture-immutable'))).champion;
    const before = await store.read();
    const changed = createChampion(completedFixture(first.campaignId, undefined, true), first.generation);
    await expect(store.importJSON(JSON.stringify(profile([changed])))).rejects.toThrow(/immutable champion snapshot/);
    const corrupt = structuredClone(first);corrupt.fingerprint += 'changed';
    await expect(store.importJSON(JSON.stringify(profile([corrupt])))).rejects.toThrow(/fingerprint/);
    const collision = createChampion(completedFixture('fixture-generation-collision'), first.generation);
    await expect(store.importJSON(JSON.stringify(profile([collision])))).rejects.toThrow(/generation/);
    expect(await store.read()).toEqual(before);
  });

  it('rejects any different imported active snapshot while preserving both current history and progress', async () => {
    const store = await open(), completed = completedFixture('fixture-current-import');
    const current = readyFixture(completed);await store.setCampaign(current);const before = await store.read();
    await expect(store.importJSON(JSON.stringify(profile([], readyFixture(completedFixture('fixture-other-active')))))).rejects.toThrow(/replace active campaign progress/);
    const later = validateCampaign({ ...current, bout: 1, status: 'reward', victories: completed.victories.slice(0, 1) });
    await expect(store.importJSON(JSON.stringify(profile([], later)))).rejects.toThrow(/replace active campaign progress/);
    expect(await store.read()).toEqual(before);
  });

  it('rejects oversized, invalid, incompatible and dangling-reference imports without changing storage', async () => {
    const store = await open(), first = (await finish(store, completedFixture('fixture-safe-before-import'))).champion;
    const before = await store.read();
    await expect(store.importJSON('x'.repeat(5 * 1024 * 1024 + 1))).rejects.toThrow(/5 MiB/);
    await expect(store.importJSON('{')).rejects.toThrow(/valid JSON/);
    await expect(store.importJSON(JSON.stringify({ ...profile(), schemaVersion: 2 }))).rejects.toThrow(/schema/);
    await expect(store.importJSON(JSON.stringify({ ...profile(), completedCampaignIds: ['unknown'] }))).rejects.toThrow(/completion markers/);
    const absent = createChampion(completedFixture('fixture-absent-parent'), 2);
    const child = createChampion(completedFixture('fixture-orphan', absent), 3, [absent.id]);
    await expect(store.importJSON(JSON.stringify(profile([child])))).rejects.toThrow(/missing parent/);
    await expect(store.importJSON(JSON.stringify(profile([], readyFixture(completedFixture('fixture-dangling-active', absent)))))).rejects.toThrow(/missing champion/);
    expect(await store.read()).toEqual(before);expect(before.champions[0]).toEqual(first);
  });

  it('uses the highest existing generation instead of record count for the next champion', async () => {
    const store = await open(), seventh = createChampion(completedFixture('fixture-generation-seven'), 7);
    await store.importJSON(JSON.stringify(profile([seventh])));
    const next = await finish(store, completedFixture('fixture-generation-eight', seventh));
    expect(next.champion.generation).toBe(8);
    expect(next.save.champions).toHaveLength(2);
  });
});
