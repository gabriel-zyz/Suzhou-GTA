import { L } from './lang';
import type { PostSettings } from './grade';

// The picture settings (ROADMAP phase 8 ②, ISSUES F15): three tiers after Taipei Rush's (low, middle,
// high: drawing pixels, shadows, antialiasing, how far the town is drawn, how many vehicles and people,
// texture size) and a 30-frames power saver, kept in this browser. Middle is the game as it was tuned
// before (F9: as smooth as Taipei Rush on an ordinary computer). ?quality=低|中|高 and ?fps=30 for one
// visit; the checks (?check) always run on middle at full frame rate, whatever is kept.

export type Tier = 'low' | 'mid' | 'high';

export interface TierSettings {
  label: string;
  /** Fewest and most drawing pixels per CSS pixel (resolution.ts; never more than the screen has; high never fewer than the screen's CSS pixels, or it'd look worse than middle when slow). */
  res: [number, number];
  /** The sun casts shadows at all (off on the low tier, as Taipei Rush's: a second pass of the town saved, ISSUES F21). */
  shadows: boolean;
  /** The sun's shadow map (px each way) and how far round the camera it reaches (m). */
  shadowMap: number;
  shadowReach: number;
  /** The near cascade's map (px each way) over the 50 m round the camera, 0 for none (world/cascades.ts, ISSUES B102; the high tier only: a second shadow pass costs the main thread a few ms). */
  shadowNear: number;
  /** Multisampling of the scene's buffer (grade.ts): 0 = none. */
  samples: number;
  /** The canals mirror the town; drawn every frame (1) or every other (2). */
  reflection: boolean;
  reflectEvery: number;
  /** How far things are drawn, against the middle tier: the city fog and every distance cull. */
  view: number;
  /** How many people and vehicles about, against the middle tier. */
  people: number;
  traffic: number;
  /** Every vehicle and walker not close to the player stepped every other frame (twice the step), not only those out of view (ISSUES F21). */
  halfRate: boolean;
  /** Textures this big or bigger (px, the longer side) are drawn at half size; 0 = all at full size. */
  halveFrom: number;
  /** Anisotropic filtering of the street surface and the signs (at most what the card does). */
  anisotropy: number;
  /** The picture pass's extras (grade.ts): ambient occlusion, bloom, vignette. */
  post: PostSettings;
}

export const TIERS: Record<Tier, TierSettings> = {
  low: { label: '低', res: [0.5, 1], shadows: false, shadowMap: 1024, shadowReach: 65, shadowNear: 1024, samples: 0, reflection: false, reflectEvery: 2, view: 0.6, people: 0.4, traffic: 0.45, halfRate: true, halveFrom: 512, anisotropy: 2, post: { ao: 0, aoRadius: 0.8, bloom: 0.5, vignette: 0.15 } },
  mid: { label: '中', res: [0.6, 1.5], shadows: true, shadowMap: 3072, shadowReach: 90, shadowNear: 0, samples: 4, reflection: true, reflectEvery: 2, view: 1, people: 0.8, traffic: 0.75, halfRate: false, halveFrom: 0, anisotropy: 8, post: { ao: 0.7, aoRadius: 0.8, bloom: 0.6, vignette: 0.18, clarity: 0.28, contrast: 1.07 } },
  high: { label: '高', res: [1, 2], shadows: true, shadowMap: 4096, shadowReach: 110, shadowNear: 2048, samples: 4, reflection: true, reflectEvery: 1, view: 1.3, people: 1.2, traffic: 1.2, halfRate: false, halveFrom: 0, anisotropy: 16, post: { ao: 0.85, aoRadius: 1.0, bloom: 0.7, vignette: 0.18, clarity: 0.32, contrast: 1.07 } },
};

export const TIER_ORDER: Tier[] = ['low', 'mid', 'high'];

/** A tier's name in the chosen language (lang.ts). */
export const tierLabel = (t: Tier): string => L(TIERS[t].label, { low: 'Low', mid: 'Medium', high: 'High' }[t]);

const STORE = 'suzhou-gta-quality';
const NAMES: Record<string, Tier> = { 低: 'low', low: 'low', 中: 'mid', mid: 'mid', 高: 'high', high: 'high' };

type Listener = (changed: { tier: boolean; fps: boolean }) => void;

class Quality {
  tier: Tier = 'mid';
  /** Frames a second: 60 (or what the screen does), or 30 to save power. */
  saver = false;
  /** The tier the textures were made at (they're only resized on loading). */
  readonly loadedTier: Tier;
  /** The checks: nothing kept. */
  private readonly checking: boolean;
  private readonly listeners: Listener[] = [];

  constructor() {
    const params = new URLSearchParams(location.search);
    this.checking = params.has('check');
    if (!this.checking) {
      try {
        const saved = JSON.parse(localStorage.getItem(STORE) ?? '{}');
        if (saved.tier in TIERS) this.tier = saved.tier;
        this.saver = saved.saver === true;
      } catch { /* no storage: the defaults */ }
      const q = NAMES[params.get('quality') ?? ''];
      if (q) this.tier = q;
      if (params.get('fps') === '30') this.saver = true;
    }
    this.loadedTier = this.tier;
  }

  get settings(): TierSettings {
    return TIERS[this.tier];
  }

  /** The textures as loaded (a change of tier resizes them only from the next visit). */
  get loaded(): TierSettings {
    return TIERS[this.loadedTier];
  }

  get fps(): number {
    return this.saver ? 30 : 60;
  }

  onChange(fn: Listener): void {
    this.listeners.push(fn);
  }

  set(change: { tier?: Tier; saver?: boolean }): void {
    const tier = change.tier !== undefined && change.tier !== this.tier;
    const fps = change.saver !== undefined && change.saver !== this.saver;
    if (!tier && !fps) return;
    if (change.tier) this.tier = change.tier;
    if (change.saver !== undefined) this.saver = change.saver;
    if (!this.checking) {
      try {
        localStorage.setItem(STORE, JSON.stringify({ tier: this.tier, saver: this.saver }));
      } catch { /* not kept */ }
    }
    for (const fn of this.listeners) fn({ tier, fps });
  }
}

export const quality = new Quality();
