/** The sole simulation clock. Long stalls discard excess debt, never fast-forward combat. */
export class FixedClock {
  readonly step = 1 / 60;
  accumulator = 0;
  advance(delta: number, tick: (dt: number) => void): number {
    this.accumulator += Math.max(0, Math.min(delta, 0.1));
    let count = 0;
    while (this.accumulator >= this.step && count < 5) {
      tick(this.step); this.accumulator -= this.step; count++;
    }
    if (count === 5) this.accumulator = 0;
    return this.accumulator / this.step;
  }
  reset(): void { this.accumulator = 0; }
}
