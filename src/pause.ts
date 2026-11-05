import { controls, groupHtml } from './controls';
import { L, lang, setLang, type Lang } from './lang';
import { ThirdPersonCamera } from './player/camera';
import { TIERS, TIER_ORDER, quality, tierLabel, type Tier } from './quality';
import { STEERING_RANGE, setSteering, steering } from './vehicles/steering';

type Page = 'resume' | 'map' | 'help' | 'settings';
const ITEMS: [Page, () => string][] = [['resume', () => L('继续游戏', 'Resume')], ['map', () => L('地图', 'Map')], ['help', () => L('操作说明', 'Controls')], ['settings', () => L('设置', 'Settings')]];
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
  /** In the settings, the row the keys are on (-1: the menu on the left; ISSUES P48). */
  private row = -1;
  private readonly items: HTMLButtonElement[] = [];
  private readonly pane = document.createElement('div');
  private side!: HTMLElement;

  /** `onMap`: the map was chosen (the menu has closed). `resume`: back to the game (the mouse is asked for again). */
  constructor(private readonly view: ThirdPersonCamera, private readonly onMap: () => void, private readonly resume: () => void) {
    this.root.id = 'pause';
    this.root.hidden = true;
    const side = document.createElement('nav');
    side.className = 'pause-side';
    side.innerHTML = '<div class="pause-brand"><span class="plate"></span><div><div class="pause-title"></div><div class="pause-sub"></div></div></div>';
    ITEMS.forEach(([id], i) => {
      const b = document.createElement('button');
      b.dataset.page = id;
      b.addEventListener('click', () => this.choose(i));
      b.addEventListener('mouseenter', () => this.select(i));
      this.items.push(b);
      side.append(b);
    });
    const foot = document.createElement('div');
    foot.className = 'pause-foot';
    side.append(foot);
    this.side = side;
    this.pane.className = 'pause-pane';
    this.shot.className = 'pause-shot';
    this.root.append(this.shot, side, this.pane);
    document.body.append(this.root);

    window.addEventListener('keydown', (e) => {
      if (!this.isOpen) return;
      // In the settings (ISSUES P48): ↑ ↓ from row to row (↑ off the first back to the menu), ← → change it, Enter too.
      if (this.row >= 0) {
        const rows = this.rows();
        e.preventDefault();
        if (e.code === 'ArrowUp' || e.code === 'KeyW') this.setRow(this.row - 1);
        else if (e.code === 'ArrowDown' || e.code === 'KeyS') this.setRow(Math.min(rows.length - 1, this.row + 1));
        else if (e.code === 'ArrowLeft' || e.code === 'KeyA') this.adjust(rows[this.row], -1);
        else if (e.code === 'ArrowRight' || e.code === 'KeyD' || e.code === 'Enter' || e.code === 'Space') this.adjust(rows[this.row], 1);
        return;
      }
      if ((e.code === 'ArrowRight' || e.code === 'KeyD' || e.code === 'Enter' || e.code === 'Space') && ITEMS[this.selected][0] === 'settings') {
        e.preventDefault();
        this.setRow(0);
        return;
      }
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
    this.label();
    this.isOpen = true;
    this.openedAt = performance.now();
    this.needsShot = true;
    this.root.hidden = false;
    this.row = -1;
    this.select(0);
    this.show('help');
    document.exitPointerLock?.();
  }

  /** The menu's words in the chosen language (lang.ts). */
  private label(): void {
    this.side.querySelector('.pause-title')!.textContent = L('暂停', 'Paused');
    this.side.querySelector('.pause-brand .plate')!.textContent = L('苏E', 'GUSU');
    this.side.querySelector('.pause-sub')!.textContent = L('地上苏E · PAUSED', 'GUSU RAMPAGE');
    this.items.forEach((b, i) => (b.textContent = ITEMS[i][1]()));
    this.side.querySelector('.pause-foot')!.innerHTML = L('<div><kbd>Esc</kbd> 回到游戏</div><div><kbd>↑</kbd><kbd>↓</kbd> 选　<kbd>Enter</kbd> 确定</div><div>设置里 <kbd>←</kbd><kbd>→</kbd> 改</div>',
      '<div><kbd>Esc</kbd> Back to the game</div><div><kbd>↑</kbd><kbd>↓</kbd> Select　<kbd>Enter</kbd> OK</div><div>In Settings <kbd>←</kbd><kbd>→</kbd> change</div>');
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

  /** The settings' rows (a control each). */
  private rows(): HTMLElement[] {
    return this.page === 'settings' ? [...this.pane.querySelectorAll<HTMLElement>('.pause-set')] : [];
  }

  /** The keys onto settings row `i` (-1 back to the menu on the left). */
  private setRow(i: number): void {
    const rows = this.rows();
    this.row = rows.length ? Math.max(-1, Math.min(rows.length - 1, i)) : -1;
    rows.forEach((r, k) => r.classList.toggle('key-on', k === this.row));
    rows[this.row]?.scrollIntoView({ block: 'nearest' });
  }

  /** A setting stepped one way or the other by the keys: the next option, a notch of the slider, a box ticked or not. */
  private adjust(row: HTMLElement | undefined, by: number): void {
    const el = row?.querySelector<HTMLInputElement | HTMLSelectElement>('input, select');
    if (!el) return;
    if (el instanceof HTMLSelectElement) el.selectedIndex = Math.max(0, Math.min(el.options.length - 1, el.selectedIndex + by));
    else if (el.type === 'checkbox') el.checked = !el.checked;
    else if (el.type === 'range') el.value = String(Number(el.value) + by * Number(el.step || 1));
    el.dispatchEvent(new Event('input'));
    // (The language redraws the pane: the same row again.)
    this.setRow(this.row);
  }

  private select(i: number): void {
    this.selected = i;
    this.items.forEach((b, k) => b.classList.toggle('on', k === i));
    const id = ITEMS[i][0];
    if (id !== 'settings') this.row = -1;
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
    else settingsPane(this.pane, this.view, () => {
      this.label();
      // (Redrawn in the new language: not kept as it was.)
      this.pane.innerHTML = '';
      this.show('settings');
    });
  }
}

/** Every key, for the pause menu and the title (ISSUES P50). */
export function helpHtml(): string {
  return `<h2>${L('操作说明', 'Controls')}</h2><div class="pause-keys">${controls().map(groupHtml).join('')}</div><p class="pause-note">${L('玩的时候按 <kbd>H</kbd> 只看眼下用得上的键；走到车门、码头、矮墙边，画面下方会提示按什么键。',
    'While playing, <kbd>H</kbd> shows just the keys you need right now; by a car door, a pier or a low wall, a prompt at the bottom says which key to press.')}</p>`;
}

/** What each picture tier does, under its menu (quality.ts, ISSUES F15). */
const TIER_NOTES: Record<Tier, () => string> = {
  low: () => L('低配电脑：画面像素少，影子粗，没有抗锯齿和河面倒影，看得近，人和车少四成，贴图减半，最省内存',
    'Low-end computers: fewer pixels, coarse shadows, no anti-aliasing or river reflections, shorter view, 40% fewer people and cars, half-size textures, least memory'),
  mid: () => L('一般电脑：照原来的样子', 'Ordinary computers: the standard look'),
  high: () => L('好电脑：像素最多，影子细，看得更远，人和车多两成', 'Fast computers: most pixels, fine shadows, longer view, 20% more people and cars'),
};

/** The settings, filled into `pane` and wired to the camera and the picture (quality.ts), for the pause menu and the title (ISSUES P50, F15); `relabel` redraws after the language changes (lang.ts, ISSUES P52). */
export function settingsPane(pane: HTMLElement, view: ThirdPersonCamera, relabel: () => void): void {
  const v = view.views, r = ThirdPersonCamera.SENSITIVITY_RANGE;
  const options = (names: string[], at: number) => names.map((n, i) => `<option value="${i}"${i === at ? ' selected' : ''}>${n}</option>`).join('');
  const tierNote = () => TIER_NOTES[quality.tier]() + (quality.tier !== quality.loadedTier && (TIERS[quality.tier].halveFrom || quality.loaded.halveFrom) ? L('。贴图大小重新打开游戏后才变', '. Texture size changes the next time the game is opened') : '');
  const saverText = (on: boolean) => on ? L('开：每秒 30 帧，笔记本省电', 'On: 30 frames a second, saves laptop battery') : L('关：跟屏幕一样快', 'Off: as fast as the screen');
  const invertText = (on: boolean) => on ? L('开：往上推往下看', 'On: push up to look down') : L('关：往上推往上看', 'Off: push up to look up');
  const langs: [Lang, string][] = [['zh', '中文'], ['en', 'English']];
  pane.innerHTML = `<h2>${L('设置', 'Settings')}</h2>
    <label class="pause-set"><span>${L('语言', 'Language')}</span><select name="lang">${langs.map(([l, n]) => `<option value="${l}"${l === lang ? ' selected' : ''}>${n}</option>`).join('')}</select></label>
    <label class="pause-set"><span>${L('画质', 'Graphics')}</span><select name="tier">${TIER_ORDER.map((t) => `<option value="${t}"${t === quality.tier ? ' selected' : ''}>${tierLabel(t)}</option>`).join('')}</select></label>
    <p class="pause-note pause-tier">${tierNote()}</p>
    <label class="pause-set"><span>${L('30 帧省电', '30 fps saver')}</span><input type="checkbox" name="saver"${quality.saver ? ' checked' : ''}><output>${saverText(quality.saver)}</output></label>
    <label class="pause-set"><span>${L('鼠标灵敏度', 'Mouse sensitivity')}</span><input type="range" name="sensitivity" min="${r.min}" max="${r.max}" step="5" value="${Math.round(view.sensitivity * 100)}"><output>${Math.round(view.sensitivity * 100)}%</output></label>
    <label class="pause-set"><span>${L('载具转向灵敏度', 'Vehicle steering')}</span><input type="range" name="steering" min="${STEERING_RANGE.min}" max="${STEERING_RANGE.max}" step="${STEERING_RANGE.step}" value="${Math.round(steering.value * 100)}"><output>${Math.round(steering.value * 100)}%</output></label>
    <label class="pause-set"><span>${L('鼠标上下反过来', 'Invert mouse Y')}</span><input type="checkbox" name="invertY"${view.invertY ? ' checked' : ''}><output>${invertText(view.invertY)}</output></label>
    <label class="pause-set"><span>${L('走路视角', 'View on foot')}</span><select name="footView">${options(v.foot, v.footView)}</select></label>
    <label class="pause-set"><span>${L('开车视角', 'View driving')}</span><select name="driveView">${options(v.drive, v.driveView)}</select></label>
    <p class="pause-note">${L('设置存在这台电脑的浏览器里。玩的时候也能按 <kbd>[</kbd> <kbd>]</kbd> 调灵敏度，按 <kbd>V</kbd> 换视角。',
      'Settings are kept in this browser. While playing, <kbd>[</kbd> <kbd>]</kbd> change the sensitivity and <kbd>V</kbd> changes the view.')}</p>`;
  pane.querySelectorAll('input, select').forEach((el) => el.addEventListener('input', () => apply(el as HTMLInputElement | HTMLSelectElement)));

  function apply(el: HTMLInputElement | HTMLSelectElement): void {
    const out = el.parentElement?.querySelector('output');
    if (el.name === 'lang') {
      setLang(el.value as Lang);
      relabel();
    } else if (el.name === 'tier') {
      quality.set({ tier: el.value as Tier });
      const note = pane.querySelector('.pause-tier');
      if (note) note.textContent = tierNote();
    } else if (el.name === 'saver') {
      const on = (el as HTMLInputElement).checked;
      quality.set({ saver: on });
      if (out) out.textContent = saverText(on);
    } else if (el.name === 'sensitivity') {
      view.configure({ sensitivity: Number(el.value) });
      if (out) out.textContent = `${el.value}%`;
    } else if (el.name === 'steering') {
      // A and D in a car or on a bike: how quickly the wheel turns and how much lock it keeps at speed (ISSUES P59).
      setSteering(Number(el.value));
      if (out) out.textContent = `${el.value}%`;
    } else if (el.name === 'invertY') {
      const on = (el as HTMLInputElement).checked;
      view.configure({ invertY: on });
      if (out) out.textContent = invertText(on);
    } else if (el.name === 'footView') view.configure({ footView: Number(el.value) });
    else if (el.name === 'driveView') view.configure({ driveView: Number(el.value) });
  }
}
