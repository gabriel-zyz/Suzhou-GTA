const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;

/** DOM overlay: loader, location label, help panel, toasts. */
export class Hud {
  private readonly loader = $('loader');
  private readonly loaderText = $('loader-text');
  private readonly street = $('street');
  private readonly area = $('area');
  private readonly town = this.area?.textContent ?? '';
  private readonly landmark = $('landmark');
  private readonly help = $('help');
  private readonly toast = $('toast');
  private readonly fps = $('fps');
  private readonly prompt = $('prompt');
  private readonly speedo = $('speedo');
  private readonly speed = $('speed');
  private readonly breath = $('stamina');
  private readonly breathBar = $('stamina-bar');
  private lastBreath = -1;
  private lastPrompt = '';
  private lastSpeed = -1;
  private toastTimer = 0;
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
    this.loader.append(b);
    return new Promise((resolve) => {
      b.addEventListener('click', () => {
        b.remove();
        this.loader.classList.remove('asking');
        this.setLoading('正在加载地图…');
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
  }

  setLocation(street: string, landmark: string, area?: string): void {
    const a = area ?? this.town;
    if (this.area && this.area.textContent !== a) this.area.textContent = a;
    if (street !== this.lastStreet) {
      this.lastStreet = street;
      this.street.textContent = street || '街巷';
    }
    if (landmark !== this.lastLandmark) {
      this.lastLandmark = landmark;
      this.landmark.textContent = landmark;
      this.landmark.hidden = !landmark;
    }
  }

  /** Contextual key hint, e.g. "按 F 上车"; empty hides it. */
  setPrompt(text: string): void {
    if (text === this.lastPrompt) return;
    this.lastPrompt = text;
    this.prompt.textContent = text;
    this.prompt.hidden = !text;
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

  toggleHelp(): void {
    this.help.hidden = !this.help.hidden;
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
