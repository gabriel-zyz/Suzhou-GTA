// Keeps the frame rate at the screen's 60 a second on ordinary computers: the scene is drawn at
// fewer pixels when frames run long and more when there is room, between the fewest and most drawing
// pixels per CSS pixel the picture tier allows (never more than the screen has). Frames are timed between animation frames, so
// whatever holds them up counts. Each change is a trial: fewer pixels that don't make the frames
// quicker (they're held up by something else) are taken back, and so are more pixels that make
// them slow, and that step isn't tried again for a while. ?res=1.25 fixes the scale instead.
// The fewest and most pixels go with the picture tier, and the frame times aimed at with the
// 30-frames power saver (quality.ts, ISSUES F15).

/** A typical frame longer than this (in frames at the rate aimed at) misses the refresh: fewer pixels. */
const SLOW = 60 / 57;
/** Typical frames this quick for a while (in frames): on time with room, more pixels. */
const QUICK = 60 / 59.3;
/**
 * The same at 30 a second: every other refresh drawn, the gaps between them wander more (a refresh
 * late, the next one early), so a little more slack; a missed one is 1.5 frames.
 */
const SLOW_30 = 1.2;
const QUICK_30 = 1.04;
/** Seconds of frames looked at before each decision, and of quick frames before trying more pixels. */
const WINDOW = 1;
const PATIENCE = 4;
/** Seconds to leave out after starting (shaders compiling, the town streaming in) and after each change. */
const WARM_UP = 4;
const SETTLE = 0.5;
/**
 * Fewer pixels are kept unless the frames get slower than this much (frame times wander as the
 * view changes); below PROVE they must make the frames quicker, so a computer held up by
 * something else isn't left blurred for nothing.
 */
const WORSE = 1.05;
const PROVE = 0.75;
/** Seconds before trying again a step that didn't work. */
const NO_HELP = 20;

export class Resolution {
  /** Drawing pixels per CSS pixel now. */
  scale: number;
  private min: number;
  private max: number;
  private most: number;
  /** Seconds a frame at the rate aimed at. */
  private frame = 1 / 60;
  private readonly fixed: boolean;
  private readonly times: number[] = [];
  private elapsed = 0;
  private quickFor = 0;
  private skip = WARM_UP;
  /** Just changed from `from`, where frames typically took `before` (s): kept only if it works out. */
  private trial: { from: number; before: number; up: boolean } | null = null;
  /** No lower than `floor` and no higher than `ceiling` until their time runs out (a step that didn't work). */
  private floor: number;
  private floorFor = 0;
  private floorAt = 0;
  private ceiling: number;
  private ceilingFor = 0;
  /** What it decided and why, the last few dozen times (for scripts/fps-compare.mjs). */
  readonly log: string[] = [];

  constructor(private readonly apply: (scale: number) => void, range: [number, number], fixed?: number) {
    [this.min, this.max] = range;
    this.floor = this.min;
    this.ceiling = this.max;
    this.most = Math.min(window.devicePixelRatio || 1, this.max);
    this.fixed = fixed !== undefined && Number.isFinite(fixed);
    this.scale = this.fixed ? fixed! : Math.min(this.most, 1);
    apply(this.scale);
  }

  /** Another tier's fewest and most pixels, and frames a second aimed at: starts trying afresh. */
  configure(range: [number, number], fps: number): void {
    [this.min, this.max] = range;
    this.most = Math.min(window.devicePixelRatio || 1, this.max);
    this.frame = 1 / fps;
    this.floor = this.min;
    this.ceiling = this.max;
    this.floorFor = this.ceilingFor = 0;
    this.trial = null;
    this.times.length = 0;
    this.elapsed = this.quickFor = 0;
    this.skip = SETTLE;
    if (!this.fixed) this.set(Math.min(Math.max(this.scale, this.min), this.most));
  }

  /** Call once a frame with the seconds since the last one (unclamped). */
  tick(seconds: number): void {
    // A hidden tab, or a long stall: not a frame to go by.
    if (this.fixed || !(seconds > 0) || seconds > 0.25) return;
    this.floorFor = Math.max(0, this.floorFor - seconds);
    if (this.floorFor === 0) this.floor = this.min;
    this.ceilingFor = Math.max(0, this.ceilingFor - seconds);
    if (this.ceilingFor === 0) this.ceiling = this.max;
    const saving = this.frame > 1 / 45;
    const slow = (saving ? SLOW_30 : SLOW) * this.frame, quick = (saving ? QUICK_30 : QUICK) * this.frame;
    if (this.skip > 0) {
      this.skip -= seconds;
      return;
    }
    this.times.push(seconds);
    this.elapsed += seconds;
    if (this.elapsed < WINDOW) return;
    const sorted = this.times.slice().sort((a, b) => a - b);
    // Most frames, not the middle one: a fifth of them late is a stutter.
    const typical = sorted[Math.floor(sorted.length * 0.8)];
    this.times.length = 0;
    this.elapsed = 0;
    if (this.log.length > 60) this.log.shift();
    this.log.push(`${this.scale.toFixed(2)} ${(typical * 1000).toFixed(1)}ms${this.trial ? ` trial(${this.trial.up ? 'up' : 'down'} from ${this.trial.from})` : ''}`);

    if (this.trial) {
      const { from, before, up } = this.trial;
      this.trial = null;
      if (up ? typical > slow : typical > before * (this.scale < PROVE ? 1 : WORSE)) {
        // Didn't work: back to where it was, and not that way again for a while.
        if (up) { this.ceiling = from; this.ceilingFor = NO_HELP; }
        else { this.floor = from; this.floorFor = NO_HELP; this.floorAt = before; }
        this.set(from);
        return;
      }
    }
    // Looking back up a flight can bring the whole town into view. A
    // failed trial in the cheaper view shouldn't lock this one for 20s.
    // Require a sustained rise in frame time, not a single slow frame.
    if (this.floorFor > 0 && typical > Math.max(2 * this.frame, this.floorAt * 1.5)) {
      this.floorFor = 0;
      this.floor = this.min;
    }
    const lowest = Math.max(this.min, this.floor), highest = Math.min(this.most, this.ceiling);
    if (typical > slow && this.scale > lowest + 0.01) {
      // Fewer pixels by about as much as the frame ran over (filling them goes with the area).
      const k = Math.max(0.8, Math.min(0.94, (slow / typical) ** 0.75));
      this.trial = { from: this.scale, before: typical, up: false };
      this.set(Math.max(lowest, this.scale * k));
      this.quickFor = 0;
    } else if (typical < quick && this.scale < highest - 0.01) {
      this.quickFor += WINDOW;
      if (this.quickFor >= PATIENCE) {
        this.trial = { from: this.scale, before: typical, up: true };
        this.set(Math.min(highest, this.scale + 0.1));
        this.quickFor = 0;
      }
    } else this.quickFor = 0;
  }

  private set(scale: number): void {
    const s = Math.round(scale * 20) / 20;
    if (Math.abs(s - this.scale) < 0.01) return;
    this.scale = s;
    this.skip = SETTLE;
    this.apply(s);
  }
}
