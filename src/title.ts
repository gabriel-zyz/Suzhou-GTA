import * as THREE from 'three';
import type { ThirdPersonCamera } from './player/camera';
import type { Traffic } from './vehicles/traffic';
import { helpHtml, settingsPane } from './pause';
import { L, lang, onLang, setLang, type Lang } from './lang';

type Item = 'start' | 'help' | 'settings';
const ITEMS: [Item, () => string][] = [['start', () => L('开始游戏', 'Start')], ['help', () => L('操作说明', 'Controls')], ['settings', () => L('设置', 'Settings')]];

/** A line at a time under the loading bar, every TIP_EVERY s. */
const TIPS: [string, string][] = [
  ['天上飞机，地上苏E：苏州的车牌是苏E和苏U。', "Suzhou's number plates start 苏E or 苏U."],
  ['走到车门边按 F 上车；车开得慢的时候按 F，能把司机拽下来。', 'Press F by a car door to get in; press F at a slow car to pull the driver out.'],
  ['按 M 打开大地图，点一下标目的地，紫色的线带你去。', 'Press M for the big map and click to set a waypoint: the purple line takes you there.'],
  ['坐公交按空格直接到下一站，按 G 打出租车直接到目的地。', 'On a bus, Space skips to the next stop; press G to take a taxi straight to your waypoint.'],
  ['去火车站南广场，只能坐平门码头的摆渡船。', 'The only way to the railway station’s South Square is the ferry from Ping Gate Pier.'],
  ['掉进河里别慌：游到河埠头的台阶或岸边的爬梯就能上岸。', 'Fell in the river? Swim to waterside steps or a ladder to climb out.'],
  ['对着矮墙、栏杆、花箱按空格，翻过去。', 'Press Space at a low wall, railing or planter to vault it.'],
  ['城墙有马道，走得上去。', 'The city walls have ramps: you can walk along the top.'],
  ['游戏里的 1 秒，是苏州的 1 分钟。', 'One second in the game is one minute in Suzhou.'],
  ['按 V 换视角，按住 C 往后看。', 'Press V to change the view; hold C to look behind.'],
  ['玩的时候按 H 看操作说明，按 Esc 暂停。', 'While playing, press H for the controls and Esc to pause.'],
];
const TIP_EVERY = 5;

/** How long the view takes to come down from the title's shots to the player (s). */
const BLEND = 1.6;
/** Each shot fades in and out from black over this long (s). */
const FADE = 0.7;

/**
 * The title's shots behind the menu: map metres (x east, y north, h up), the camera going from `from`
 * to `to` while looking from `at0` to `at1`, over `time` s. Round the spawn on 观前街, where the
 * traffic and the crowd are about the player (ISSUES P50). A `chase` shot follows a car of the traffic
 * nearby instead, from behind and above, swinging round from its side; with none about, it's as set.
 */
const SHOTS: { from: number[]; to: number[]; at0: number[]; at1: number[]; time: number; chase?: boolean }[] = [
  // Over the roofs north to 北寺塔: white walls, black tiles, the towers beyond.
  // (北寺塔 2.5 m east and 0.6 m north off 人民路's pavement since B152: the looks moved with it.)
  { from: [-30, 10, 52], to: [-55, 85, 40], at0: [-232.5, 800.6, 18], at1: [-267.5, 800.6, 22], time: 13 },
  // After a car (or 人民路 by 观前街's west end, the traffic going south).
  { from: [-163, 120, 7], to: [-158, 76, 12], at0: [-131, -60, 1], at1: [-128, -60, 0], time: 10, chase: true },
  // Down 观前街 at head height, among the people, westward past the player.
  { from: [60, 92, 3.4], to: [0, 80, 3.6], at0: [-150, 54, 3], at1: [-150, 50, 3.5], time: 11 },
];
/** How far round the spawn a car is looked for to follow (m). */
const CHASE_REACH = 350;

const smooth = (t: number) => t * t * (3 - 2 * t);

/**
 * The landing page (ISSUES P50): the logo with the loading bar and a tip at a time; once the town is
 * in, the menu over the town itself (shots by TitleCamera), Enter or a click on 开始游戏 to play.
 */
export class TitleScreen {
  private readonly root = document.getElementById('loader')!;
  private readonly bar = document.getElementById('loader-bar')!;
  private readonly tip = document.getElementById('loader-tip')!;
  private readonly menu = document.getElementById('title-menu')!;
  private readonly pane = document.getElementById('title-pane')!;
  readonly dim = document.getElementById('title-dim')!;
  private readonly buttons: HTMLButtonElement[] = [];
  private tipAt = Math.floor(Math.random() * TIPS.length);
  private tipTimer = 0;
  private selected = 0;
  private shown: Item | null = null;
  private view: ThirdPersonCamera | null = null;
  private go: (() => void) | null = null;

  constructor() {
    const loading = document.getElementById('loader-text')!;
    if (!loading.textContent) loading.textContent = L('正在加载地图…', 'Loading the map…');
    this.relabel();
    document.querySelectorAll<HTMLButtonElement>('#title-lang button').forEach((b) => b.addEventListener('click', () => setLang(b.dataset.lang as Lang)));
    onLang(() => this.relabel());
    this.nextTip();
    this.tipTimer = window.setInterval(() => this.nextTip(), TIP_EVERY * 1000);
    window.addEventListener('keydown', (e) => {
      if (!this.go) return;
      if (e.code === 'ArrowUp' || e.code === 'KeyW') this.select((this.selected + ITEMS.length - 1) % ITEMS.length);
      else if (e.code === 'ArrowDown' || e.code === 'KeyS') this.select((this.selected + 1) % ITEMS.length);
      else if (e.code === 'Enter' || e.code === 'Space') {
        // (Not when typing into the settings: the range and the menus take their own keys.)
        if (e.target instanceof HTMLInputElement || e.target instanceof HTMLSelectElement) return;
        e.preventDefault();
        this.choose(this.selected);
      } else if (e.code === 'Escape') this.close();
    });
  }

  /** How far the loading has got (0..1), or null while the town is built (no telling how far: the bar runs). */
  progress(f: number | null): void {
    this.bar.classList.toggle('busy', f === null);
    if (f !== null) this.bar.style.setProperty('--f', String(Math.min(1, Math.max(0, f))));
  }

  /** The town is in: the menu comes up over it. `start` is called from the click or key that chose 开始游戏 (so it may take the mouse). */
  open(view: ThirdPersonCamera, start: () => void): void {
    this.view = view;
    this.go = start;
    this.progress(1);
    ITEMS.forEach(([, label], i) => {
      const b = document.createElement('button');
      b.textContent = label();
      b.addEventListener('click', () => this.choose(i));
      b.addEventListener('mouseenter', () => this.select(i));
      this.buttons.push(b);
      this.menu.append(b);
    });
    this.select(0);
    this.menu.hidden = false;
    this.root.classList.add('ready');
  }

  /** No more tips, no more keys: the game has started. */
  stop(): void {
    this.go = null;
    window.clearInterval(this.tipTimer);
  }

  private select(i: number): void {
    this.selected = i;
    this.buttons.forEach((b, k) => b.classList.toggle('on', k === i));
  }

  private choose(i: number): void {
    this.select(i);
    const id = ITEMS[i][0];
    if (id === 'start') {
      const go = this.go;
      this.stop();
      this.close();
      go?.();
    } else if (this.shown === id) this.close();
    else this.show(id);
  }

  private show(id: Item): void {
    this.shown = id;
    this.pane.hidden = false;
    if (id === 'help') this.pane.innerHTML = helpHtml();
    else if (this.view) settingsPane(this.pane, this.view, () => {});
    this.pane.insertAdjacentHTML('beforeend', `<button class="title-close" aria-label="${L('收起', 'Close')}">✕</button>`);
    this.pane.querySelector('.title-close')?.addEventListener('click', () => this.close());
  }

  /** The title's words in the chosen language (lang.ts, ISSUES P52): the page's own (data-zh, data-en), the menu, the page open. */
  private relabel(): void {
    document.querySelectorAll<HTMLElement>('[data-zh]').forEach((el) => (el.innerHTML = (lang === 'en' ? el.dataset.en : el.dataset.zh) ?? ''));
    document.querySelectorAll<HTMLElement>('#title-lang button').forEach((b) => b.classList.toggle('on', b.dataset.lang === lang));
    document.title = L('地上苏E · 苏州古城开放世界', 'Gusu Rampage · Suzhou Old Town Open World');
    this.buttons.forEach((b, i) => (b.textContent = ITEMS[i][1]()));
    const tip = TIPS[(this.tipAt + TIPS.length - 1) % TIPS.length];
    if (this.tip.textContent) this.tip.textContent = L(`小贴士　${tip[0]}`, `Tip　${tip[1]}`);
    if (this.shown) this.show(this.shown);
  }

  private close(): void {
    this.shown = null;
    this.pane.hidden = true;
    this.pane.innerHTML = '';
  }

  private nextTip(): void {
    this.tip.classList.remove('in');
    // (Out, then the next one in.)
    window.setTimeout(() => {
      const tip = TIPS[this.tipAt++ % TIPS.length];
      this.tip.textContent = L(`小贴士　${tip[0]}`, `Tip　${tip[1]}`);
      this.tip.classList.add('in');
    }, 250);
  }
}

/**
 * The camera behind the title (ISSUES P50): SHOTS one after another, fading through black; when the
 * game starts it comes down from where it is to the player's own view over BLEND s.
 */
export class TitleCamera {
  private shot = 0;
  private t = 0;
  /** Leaving: the pose it left from, and how far down to the player (0..1). */
  private leaving = -1;
  private readonly fromPos = new THREE.Vector3();
  private readonly fromQuat = new THREE.Quaternion();
  private readonly look = new THREE.Vector3();
  /** The car followed in a chase shot (its traffic id), 0 for none; and whether the camera has been put on it yet. */
  private car = 0;
  private onCar = false;
  private readonly chase = new THREE.Vector3();
  private readonly aim = new THREE.Vector3();

  constructor(private readonly dim: HTMLElement, private readonly traffic: Traffic, private readonly centre: { x: number; y: number }) {}

  get done(): boolean {
    return this.leaving >= 1;
  }

  /** Off to the player: from the pose it's at now. */
  leave(camera: THREE.Camera): void {
    this.fromPos.copy(camera.position);
    this.fromQuat.copy(camera.quaternion);
    this.leaving = 0;
    this.dim.style.opacity = '0';
  }

  /** Puts the camera where the title wants it this frame; leaving, `camera` holds the game's own pose to blend into. */
  place(camera: THREE.PerspectiveCamera, dt: number): void {
    if (this.leaving >= 0) {
      this.leaving = Math.min(1, this.leaving + dt / BLEND);
      const k = smooth(this.leaving);
      camera.position.lerpVectors(this.fromPos, camera.position, k);
      camera.quaternion.slerpQuaternions(this.fromQuat, camera.quaternion, k);
      return;
    }
    let s = SHOTS[this.shot];
    this.t += dt;
    if (this.t > s.time) {
      this.t -= s.time;
      this.shot = (this.shot + 1) % SHOTS.length;
      s = SHOTS[this.shot];
      this.car = s.chase ? this.traffic.carToFollow(this.centre.x, this.centre.y, CHASE_REACH) : 0;
      this.onCar = false;
    }
    const k = smooth(this.t / s.time);
    const car = this.car ? this.traffic.whereIs(this.car) : null;
    // Lost (gone from the traffic): to black now, and on to the next shot.
    if (this.car && !car) {
      this.car = 0;
      this.t = Math.max(this.t, s.time - FADE);
    }
    if (car) {
      // Behind and above, coming round from its right side; eased after it, not stuck to it.
      const fx = Math.sin(car.heading), fy = -Math.cos(car.heading);
      const swing = (1 - k) * 0.5, bx = fx * Math.cos(swing) + fy * Math.sin(swing), by = fy * Math.cos(swing) - fx * Math.sin(swing);
      const x = car.x - bx * 9, y = car.y - by * 9, h = car.z + 4.2 - k * 1.2;
      // (Its own: the camera has the game's view put in it each frame before this.)
      if (this.onCar) this.chase.lerp(this.aim.set(x, h, -y), 1 - Math.exp(-6 * dt));
      else this.chase.set(x, h, -y);
      this.onCar = true;
      this.look.set(car.x + fx * 6, car.z + 1, -(car.y + fy * 6));
    }
    if (this.onCar) {
      // (Lost, it holds where it was while it goes to black.)
      camera.position.copy(this.chase);
      camera.lookAt(this.look);
    } else {
      const at = (a: number[], b: number[], i: number) => a[i] + (b[i] - a[i]) * k;
      camera.position.set(at(s.from, s.to, 0), at(s.from, s.to, 2), -at(s.from, s.to, 1));
      camera.lookAt(this.look.set(at(s.at0, s.at1, 0), at(s.at0, s.at1, 2), -at(s.at0, s.at1, 1)));
    }
    // Black at each cut, so the jump from one shot to the next isn't seen.
    const edge = Math.min(this.t, s.time - this.t);
    this.dim.style.opacity = edge < FADE ? (1 - edge / FADE).toFixed(3) : '0';
  }
}
