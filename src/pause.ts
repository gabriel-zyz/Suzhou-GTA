import { CONTROLS, groupHtml } from './controls';
import { ThirdPersonCamera } from './player/camera';
import { TIERS, TIER_ORDER, quality, type Tier } from './quality';

type Page = 'resume' | 'map' | 'help' | 'settings';
const ITEMS: [Page, string][] = [['resume', '继续游戏'], ['map', '地图'], ['help', '操作说明'], ['settings', '设置']];
/** An Esc this soon (s) after the menu came up is the same press that let go of the mouse: not a second one. */
const DEBOUNCE = 0.3;

/**
 * The pause menu (ISSUES P48): Esc or P, letting go of the mouse, or leaving the tab brings it up and
 * the game stands still (main.ts). Resume, the big map, every key, and the settings (mouse
 * sensitivity, mouse up and down the other way round, the views on foot and driving).
 */
export class PauseMenu {
  readonly root = document.createElement('div');
  isOpen = false;
  /** The game's last frame wants copying in behind the menu (main.ts draws it and calls snap). */
  needsShot = false;
  /** That frame: the game's own canvas isn't drawn while paused, and the browser may let it go blank. */
  private readonly shot = document.createElement('canvas');
  /** When it came up (performance.now(), ms). */
  private openedAt = 0;
  private page: Page = 'help';
  private selected = 0;
  private readonly items: HTMLButtonElement[] = [];
  private readonly pane = document.createElement('div');

  /** `onMap`: the map was chosen (the menu has closed). `resume`: back to the game (the mouse is asked for again). */
  constructor(private readonly view: ThirdPersonCamera, private readonly onMap: () => void, private readonly resume: () => void) {
    this.root.id = 'pause';
    this.root.hidden = true;
    const side = document.createElement('nav');
    side.className = 'pause-side';
    side.innerHTML = '<div class="pause-brand"><span class="plate">苏E</span><div><div class="pause-title">暂停</div><div class="pause-sub">地上苏E · PAUSED</div></div></div>';
    ITEMS.forEach(([id, label], i) => {
      const b = document.createElement('button');
      b.textContent = label;
      b.dataset.page = id;
      b.addEventListener('click', () => this.choose(i));
      b.addEventListener('mouseenter', () => this.select(i));
      this.items.push(b);
      side.append(b);
    });
    const foot = document.createElement('div');
    foot.className = 'pause-foot';
    foot.innerHTML = '<div><kbd>Esc</kbd> 回到游戏</div><div><kbd>↑</kbd><kbd>↓</kbd> 选　<kbd>Enter</kbd> 确定</div>';
    side.append(foot);
    this.pane.className = 'pause-pane';
    this.shot.className = 'pause-shot';
    this.root.append(this.shot, side, this.pane);
    document.body.append(this.root);

    window.addEventListener('keydown', (e) => {
      if (!this.isOpen) return;
      if (e.code === 'ArrowUp' || e.code === 'KeyW') this.select((this.selected + ITEMS.length - 1) % ITEMS.length);
      else if (e.code === 'ArrowDown' || e.code === 'KeyS') this.select((this.selected + 1) % ITEMS.length);
      else if (e.code === 'Enter' || e.code === 'Space') {
        e.preventDefault();
        this.choose(this.selected);
      }
    });
  }

  open(): void {
    if (this.isOpen) return;
    this.isOpen = true;
    this.openedAt = performance.now();
    this.needsShot = true;
    this.root.hidden = false;
    this.select(0);
    this.show('help');
    document.exitPointerLock?.();
  }

  /** Copies the game's frame, just drawn (WebGL keeps it only till the frame is over), in behind the menu. */
  snap(from: HTMLCanvasElement): void {
    this.needsShot = false;
    this.shot.width = from.width;
    this.shot.height = from.height;
    this.shot.getContext('2d')?.drawImage(from, 0, 0);
  }

  /** Esc or P while it is up: shut, unless it's the same press that brought it up. */
  key(): void {
    if (performance.now() - this.openedAt > DEBOUNCE * 1000) this.close(true);
  }

  close(back = false): void {
    if (!this.isOpen) return;
    this.isOpen = false;
    this.root.hidden = true;
    if (back) this.resume();
  }

  private select(i: number): void {
    this.selected = i;
    this.items.forEach((b, k) => b.classList.toggle('on', k === i));
    const id = ITEMS[i][0];
    if (id === 'help' || id === 'settings') this.show(id);
  }

  private choose(i: number): void {
    this.select(i);
    const id = ITEMS[i][0];
    if (id === 'resume') this.close(true);
    else if (id === 'map') {
      this.close();
      this.onMap();
    }
  }

  private show(page: Page): void {
    if (page === this.page && this.pane.childElementCount) return;
    this.page = page;
    if (page === 'help') this.pane.innerHTML = helpHtml();
    else settingsPane(this.pane, this.view);
  }
}

/** Every key, for the pause menu and the title (ISSUES P50). */
export function helpHtml(): string {
  return `<h2>操作说明</h2><div class="pause-keys">${CONTROLS.map(groupHtml).join('')}</div><p class="pause-note">玩的时候按 <kbd>H</kbd> 只看眼下用得上的键；走到车门、码头、矮墙边，画面下方会提示按什么键。</p>`;
}

/** What each picture tier does, under its menu (quality.ts, ISSUES F15). */
const TIER_NOTES: Record<Tier, string> = {
  low: '低配电脑：画面像素少，影子粗，没有抗锯齿和河面倒影，看得近，人和车少四成，贴图减半，最省内存',
  mid: '一般电脑：照原来的样子',
  high: '好电脑：像素最多，影子细，看得更远，人和车多两成',
};

/** The settings, filled into `pane` and wired to the camera and the picture (quality.ts), for the pause menu and the title (ISSUES P50, F15). */
export function settingsPane(pane: HTMLElement, view: ThirdPersonCamera): void {
  const v = view.views, r = ThirdPersonCamera.SENSITIVITY_RANGE;
  const options = (names: string[], at: number) => names.map((n, i) => `<option value="${i}"${i === at ? ' selected' : ''}>${n}</option>`).join('');
  const tierNote = () => TIER_NOTES[quality.tier] + (quality.tier !== quality.loadedTier && (TIERS[quality.tier].halveFrom || quality.loaded.halveFrom) ? '。贴图大小重新打开游戏后才变' : '');
  pane.innerHTML = `<h2>设置</h2>
    <label class="pause-set"><span>画质</span><select name="tier">${TIER_ORDER.map((t) => `<option value="${t}"${t === quality.tier ? ' selected' : ''}>${TIERS[t].label}</option>`).join('')}</select></label>
    <p class="pause-note pause-tier">${tierNote()}</p>
    <label class="pause-set"><span>30 帧省电</span><input type="checkbox" name="saver"${quality.saver ? ' checked' : ''}><output>${quality.saver ? '开：每秒 30 帧，笔记本省电' : '关：跟屏幕一样快'}</output></label>
    <label class="pause-set"><span>鼠标灵敏度</span><input type="range" name="sensitivity" min="${r.min}" max="${r.max}" step="5" value="${Math.round(view.sensitivity * 100)}"><output>${Math.round(view.sensitivity * 100)}%</output></label>
    <label class="pause-set"><span>鼠标上下反过来</span><input type="checkbox" name="invertY"${view.invertY ? ' checked' : ''}><output>${view.invertY ? '开：往上推往下看' : '关：往上推往上看'}</output></label>
    <label class="pause-set"><span>走路视角</span><select name="footView">${options(v.foot, v.footView)}</select></label>
    <label class="pause-set"><span>开车视角</span><select name="driveView">${options(v.drive, v.driveView)}</select></label>
    <p class="pause-note">设置存在这台电脑的浏览器里。玩的时候也能按 <kbd>[</kbd> <kbd>]</kbd> 调灵敏度，按 <kbd>V</kbd> 换视角。</p>`;
  pane.querySelectorAll('input, select').forEach((el) => el.addEventListener('input', () => apply(el as HTMLInputElement | HTMLSelectElement)));

  function apply(el: HTMLInputElement | HTMLSelectElement): void {
    const out = el.parentElement?.querySelector('output');
    if (el.name === 'tier') {
      quality.set({ tier: el.value as Tier });
      const note = pane.querySelector('.pause-tier');
      if (note) note.textContent = tierNote();
    } else if (el.name === 'saver') {
      const on = (el as HTMLInputElement).checked;
      quality.set({ saver: on });
      if (out) out.textContent = on ? '开：每秒 30 帧，笔记本省电' : '关：跟屏幕一样快';
    } else if (el.name === 'sensitivity') {
      view.configure({ sensitivity: Number(el.value) });
      if (out) out.textContent = `${el.value}%`;
    } else if (el.name === 'invertY') {
      const on = (el as HTMLInputElement).checked;
      view.configure({ invertY: on });
      if (out) out.textContent = on ? '开：往上推往下看' : '关：往上推往上看';
    } else if (el.name === 'footView') view.configure({ footView: Number(el.value) });
    else if (el.name === 'driveView') view.configure({ driveView: Number(el.value) });
  }
}
