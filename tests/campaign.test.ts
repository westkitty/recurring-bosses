import { describe, expect, it } from 'vitest';
import { BASELINES, freshBuild } from '../src/data';
import { makeWorld } from '../src/combat';
import { createCampaign, recordVictory, rewardOffers, takeReward, validateCampaign } from '../src/campaign';

const start = () => createCampaign(freshBuild(), { id: 'fixture-campaign', seed: 42, startedAt: '2026-12-09T22:00:00.000Z' });
function won(c: ReturnType<typeof start>) { const w = makeWorld('campaign', c.build, BASELINES[c.bout].build); w.result = 'victory'; w.actors[1].hp = 0; w.time = 10; w.actors[0].metrics.damageDealt = 120; return w; }
describe('campaign transitions (synthetic fixtures, not gameplay evidence)', () => {
  it('starts with four real encounters and resets expedition upgrades', () => { const b = freshBuild(); b.upgrades.power = 3; const c = createCampaign(b); expect(c.build.upgrades.power).toBe(0); expect(c.encounters).toHaveLength(4); expect(c.victories).toEqual([]); });
  it('requires actual campaign victory state and rejects practice/exhibition/dead player', () => { const c = start(); for (const mode of ['practice', 'exhibition'] as const) { const w = won(c); w.mode = mode; expect(() => recordVictory(c, w, 'edge')).toThrow(); } const w = won(c); w.actors[0].hp = 0; expect(() => recordVictory(c, w, 'edge')).toThrow(); });
  it('does not accept a running world or a mismatched opponent', () => { const c = start(); const w = won(c); w.result = 'running'; expect(() => recordVictory(c, w, 'edge')).toThrow(); w.result = 'victory'; expect(() => recordVictory(c, w, 'conduit')).toThrow(); });
  it('offers deterministic acquired equipment and enforces one reward transition', () => { const c = recordVictory(start(), won(start()), 'edge'); expect(rewardOffers(c)).toEqual(rewardOffers(structuredClone(c))); const offer = rewardOffers(c)[0]; const next = takeReward(c, 'power', offer, 1); expect(next.build.weapons[1]).toBe(offer.id); expect(next.build.upgrades.power).toBe(1); expect(c.build.upgrades.power).toBe(0); expect(() => takeReward(next, 'power')).toThrow(); });
  it('finishes after four wins with exactly three available upgrade points', () => { let c = start(); for (let i = 0; i < 4; i++) { c = recordVictory(c, won(c), c.encounters[c.bout].id); if (c.status === 'reward') c = takeReward(c, 'power'); } expect(c.status).toBe('complete'); expect(c.victories.map(v => v.index)).toEqual([0, 1, 2, 3]); expect(c.build.upgrades.power).toBe(3); expect(() => recordVictory(c, won(start()), 'edge')).toThrow(); });
  it('rejects malformed checkpoints and unsupported loot', () => { expect(() => validateCampaign({ ...start(), bout: 2 })).toThrow(); expect(() => validateCampaign({ ...start(), schemaVersion: 2 })).toThrow(); const c = recordVictory(start(), won(start()), 'edge'); expect(() => takeReward(c, 'power', { kind: 'weapon', id: 'impossible', name: '', description: '' })).toThrow(); });
});
