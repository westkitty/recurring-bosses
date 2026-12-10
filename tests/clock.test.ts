import { describe, it, expect } from 'vitest';
import { FixedClock } from '../src/clock';
describe('fixed simulation clock', () => {
  it('bounds long-stall catch-up and clears pause debt', () => {
    const clock = new FixedClock(); let calls = 0;
    clock.advance(10, dt => { expect(dt).toBe(1 / 60); calls++; });
    expect(calls).toBe(5); expect(clock.accumulator).toBe(0);
    clock.advance(0.01, () => {}); clock.reset(); expect(clock.accumulator).toBe(0);
  });
});
