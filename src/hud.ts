import { controls, groupHtml, promptHtml, type ControlMode } from './controls';
import { L } from './lang';

/** The first hint (H for the keys, Esc to pause) stays this long (s) after the game starts. */
const FIRST_HINT = 9;
/** How long the screen takes to go black skipping a ride (s). */
const FADE = 0.45;

const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;

/** DOM overlay: loader, location label, help panel, toasts. */
export class Hud {
  private readonly loader = $('loader');
  private readonly loaderText = $('loader-text');
  private readonly street = $('street');
  private readonly area = $('area');
  private readonly landmark = $('landmark');
  private readonly help = $('help');
  private readonly toast = $('toast');
  private readonly fps = $('fps');
  private readonly prompt = $('prompt');
  private readonly speedo = $('speedo');
  private readonly speed = $('speed');
  private readonly breath = $('stamina');
  private readonly breathBar = $('stamina-bar');
  private readonly clock = $('clock');
  private lastClock = '';
  private lastBreath = -1;
  private lastPrompt = '';
  private lastSpeed = -1;
  private toastTimer = 0;
  private helpMode: ControlMode | null = null;
  private lastStreet = '';
  private lastLandmark = '';
  private frames = 0;
  private fpsTime = 0;

  readonly minimapCanvas = $<HTMLCanvasElement>('minimap');

  setLoading(text: string): void {
    this.loaderText.textContent = text;
  }

  /** Shows a message on the loader with one button; resolves when it is pressed. */
  ask(text: string, button: string): Promise<void> {
    this.loader.classList.add('asking');
    this.setLoading(text);
    const b = document.createElement('button');
    b.id = 'loader-button';
    b.textContent = button;
    $('loader-status').append(b);
    return new Promise((resolve) => {
      b.addEventListener('click', () => {
        b.remove();
        this.loader.classList.remove('asking');
        this.setLoading(L('正在加载地图…', 'Loading the map…'));
        resolve();
      }, { once: true });
    });
  }

  fail(text: string): void {
    this.loader.classList.add('failed');
    this.setLoading(text);
  }

  show(debug: boolean): void {
    $('hud').hidden = false;
    this.fps.hidden = !debug;
    this.loader.classList.add('done');
    setTimeout(() => (this.loader.hidden = true), 600);
    // The keys come up only when asked for (H, ISSUES P48): at the start, a word on where they are.
    const hint = $('keyhint');
    hint.innerHTML = L('按 <kbd>H</kbd> 看操作说明　<kbd>Esc</kbd> 暂停', 'Press <kbd>H</kbd> for the controls　<kbd>Esc</kbd> to pause');
    hint.hidden = false;
    setTimeout(() => hint.classList.add('gone'), FIRST_HINT * 1000);
  }

  /** Where the player is: the street and landmark (in the chosen language already, lang.ts), the area under them. */
  setLocation(street: string, landmark: string, area?: string): void {
    const a = area ?? L('苏州古城 · SUZHOU OLD TOWN', 'SUZHOU OLD TOWN');
    if (this.area && this.area.textContent !== a) this.area.textContent = a;
    const s = street || L('街巷', 'Back lanes');
    if (s !== this.lastStreet) {
      this.lastStreet = s;
      this.street.textContent = s;
    }
    const l = landmark;
    if (l !== this.lastLandmark) {
      this.lastLandmark = l;
      this.landmark.textContent = l;
      this.landmark.hidden = !l;
    }
  }

  /** Contextual key hint, e.g. "按 F 上车" (its keys on key caps, ISSUES P48); empty hides it. */
  setPrompt(text: string): void {
    if (text === this.lastPrompt) return;
    this.lastPrompt = text;
    this.prompt.innerHTML = promptHtml(text);
    this.prompt.hidden = !text;
  }

  /** The prompt shown now ('' for none). */
  get promptText(): string {
    return this.lastPrompt;
  }

  /** Speed in m/s while driving, or null on foot. */
  setSpeed(mps: number | null): void {
    this.speedo.hidden = mps === null;
    if (mps === null) return;
    const kmh = Math.round(Math.abs(mps) * 3.6);
    if (kmh !== this.lastSpeed) {
      this.lastSpeed = kmh;
      this.speed.textContent = String(kmh);
    }
  }

  /** The game's time of day, "HH:MM" (world/clock.ts). */
  setClock(text: string): void {
    if (text === this.lastClock) return;
    this.lastClock = text;
    this.clock.textContent = text;
  }

  /** Breath on foot (0..1, ISSUES P43), shown only while it isn't full; null hides it. */
  setStamina(k: number | null): void {
    const v = k === null || k >= 0.999 ? -1 : Math.round(k * 100);
    if (v === this.lastBreath) return;
    this.lastBreath = v;
    this.breath.hidden = v < 0;
    if (v >= 0) {
      this.breathBar.style.width = `${v}%`;
      this.breath.classList.toggle('low', v < 30);
    }
  }

  /** H (ISSUES P48): the keys for what the player is doing now, or away again. */
  toggleHelp(mode: ControlMode): void {
    this.help.hidden = !this.help.hidden;
    $('keyhint').classList.add('gone');
    this.helpMode = null;
    if (!this.help.hidden) this.setHelpMode(mode);
  }

  /** While the keys are up, they follow what the player is doing (out of the car, into the water). */
  setHelpMode(mode: ControlMode): void {
    if (this.help.hidden || mode === this.helpMode) return;
    this.helpMode = mode;
    this.help.innerHTML = controls(mode).filter((g) => g.modes.includes(mode)).map(groupHtml).join('') + L('<div class="keys-foot">完整说明在暂停菜单里（<kbd>Esc</kbd>）· <kbd>H</kbd> 收起</div>', '<div class="keys-foot">All the keys are in the pause menu (<kbd>Esc</kbd>) · <kbd>H</kbd> to hide</div>');
  }

  get helpShown(): boolean {
    return !this.help.hidden;
  }

  /** To black and back (ISSUES P49), `then` done while it's black: a ride skipped, put down somewhere else. */
  fade(then: () => void): void {
    const f = $('fade');
    if (f.classList.contains('on')) return;
    f.classList.add('on');
    window.setTimeout(() => {
      then();
      window.setTimeout(() => f.classList.remove('on'), 250);
    }, FADE * 1000);
  }

  flash(text: string): void {
    this.toast.textContent = text;
    this.toast.classList.add('on');
    clearTimeout(this.toastTimer);
    this.toastTimer = window.setTimeout(() => this.toast.classList.remove('on'), 2200);
  }

  tick(dt: number, info: string): void {
    if (this.fps.hidden) return;
    this.frames++;
    this.fpsTime += dt;
    if (this.fpsTime >= 0.5) {
      this.fps.textContent = `${Math.round(this.frames / this.fpsTime)} fps · ${info}`;
      this.frames = 0;
      this.fpsTime = 0;
    }
  }
}
