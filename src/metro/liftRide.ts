// Through-car access at 南门4 and 望星桥苏大2. A separate landing door on
// each end opens only once the car has stopped flush with that floor.
export class LiftRide {
  y = 6;
  upward = false;
  elapsed = 0;
  busy = false;
  reset(top: boolean) {
    this.y = top ? 12 : 6;
    this.upward = top;
    this.elapsed = 0;
    this.busy = false;
  }
  approach(depth: number, delta: number) {
    if (this.busy) return;
    if ((this.y === 12 && delta > 0 && depth >= 2.06) || (this.y === 6 && delta < 0 && depth <= 1.94)) {
      this.elapsed = 0;
      this.busy = true;
      this.upward = this.y === 6;
    }
  }
  tick(dt: number) {
    if (!this.busy) return;
    this.elapsed += dt;
    const t = Math.max(0, Math.min(1, (this.elapsed - 0.88) / 4.24));
    const k = t * t * (3 - 2 * t);
    this.y = 6 + 6 * (this.upward ? k : 1 - k);
    if (this.elapsed >= 6) this.reset(this.upward);
  }
  opening(top: boolean) {
    if (this.y !== (top ? 12 : 6)) return 0;
    if (!this.busy) return 1;
    const u = top === this.upward ? (this.elapsed - 5.14) / 0.86 : 1 - this.elapsed / 0.86;
    return Math.max(0, Math.min(1, u));
  }
}
