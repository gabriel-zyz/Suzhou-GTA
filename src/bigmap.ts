import { ICON_NAMES, iconName, drawArrow, drawIcon, drawPin, strokeRoute, type IconKind, type MapIcon, type Minimap } from './minimap';
import { L } from './lang';

/** Zoom limits (screen px per metre) and the zoom it opens at. */
const MIN_PPM = 0.25;
const MAX_PPM = 6;
const OPEN_PPM = 0.9;
/** A click this close (px) to an icon picks its place; this close to the waypoint takes it off. */
const PICK = 13;
/** The kinds in the key, in order. */
const KEY: IconKind[] = ['hospital', 'police', 'fire', 'ferry', 'bus', 'metro', 'sight'];

/**
 * The full-screen map (M, ISSUES P47): north up, dragged to pan, wheel to zoom round the pointer;
 * a click marks a waypoint (on a hospital, a landing, a sight: that place), a right click or a click
 * on the waypoint takes it off. The game stands still while it is open (main.ts).
 */
export class BigMap {
  readonly root = document.createElement('div');
  private readonly canvas = document.createElement('canvas');
  private readonly ctx = this.canvas.getContext('2d')!;
  private readonly title = document.createElement('div');
  isOpen = false;
  /** Centre of the view (map metres) and screen px per metre. */
  private cx = 0;
  private cy = 0;
  private ppm = OPEN_PPM;
  private player = { x: 0, y: 0, heading: 0 };
  private targetName = '';
  private metroTarget = false;
  /** The key's words and the hint, put in the chosen language each time it opens (lang.ts). */
  private readonly labels: [HTMLElement, IconKind][] = [];
  private readonly hint = document.createElement('div');

  /** `pick`: a waypoint was set (with the place's name, or '') or taken off (null). */
  constructor(private readonly minimap: Minimap, private readonly pick: (at: { x: number; y: number } | null, name: string) => void) {
    this.root.id = 'bigmap';
    this.root.hidden = true;
    this.title.className = 'bigmap-title';
    const key = document.createElement('div');
    key.className = 'bigmap-key';
    for (const k of KEY) {
      const row = document.createElement('div');
      const c = document.createElement('canvas');
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      c.width = c.height = 22 * dpr;
      const g = c.getContext('2d')!;
      g.scale(dpr, dpr);
      drawIcon(g, k, 11, 11, 7);
      const label = document.createElement('span');
      this.labels.push([label, k]);
      row.append(c, label);
      key.append(row);
    }
    this.hint.className = 'bigmap-hint';
    this.root.append(this.canvas, this.title, key, this.hint);
    document.body.append(this.root);

    let down: { x: number; y: number; cx: number; cy: number } | null = null, moved = false;
    this.canvas.addEventListener('mousedown', (e) => {
      if (e.button !== 0) return;
      down = { x: e.clientX, y: e.clientY, cx: this.cx, cy: this.cy };
      moved = false;
    });
    window.addEventListener('mousemove', (e) => {
      if (!down || !this.isOpen) return;
      const dx = e.clientX - down.x, dy = e.clientY - down.y;
      if (Math.hypot(dx, dy) > 4) moved = true;
      this.cx = down.cx - dx / this.ppm;
      this.cy = down.cy + dy / this.ppm;
      this.draw();
    });
    window.addEventListener('mouseup', (e) => {
      if (!down || !this.isOpen) return;
      down = null;
      if (!moved && e.button === 0) this.click(e.clientX, e.clientY);
    });
    this.canvas.addEventListener('contextmenu', (e) => {
      e.preventDefault();
      if (this.minimap.target) this.clear();
    });
    this.canvas.addEventListener('wheel', (e) => {
      e.preventDefault();
      // Round the pointer: the point under it stays put.
      const [mx, my] = this.toMap(e.clientX, e.clientY);
      this.ppm = Math.min(MAX_PPM, Math.max(MIN_PPM, this.ppm * Math.exp(-e.deltaY * 0.0015)));
      const [nx, ny] = this.toMap(e.clientX, e.clientY);
      this.cx += mx - nx;
      this.cy += my - ny;
      this.draw();
    }, { passive: false });
    window.addEventListener('resize', () => this.isOpen && this.draw());
  }

  /** Opens it centred on the player (map metres, heading in scene radians). */
  open(x: number, y: number, heading: number): void {
    this.player = { x, y, heading };
    this.cx = x;
    this.cy = y;
    this.ppm = OPEN_PPM;
    this.isOpen = true;
    this.root.hidden = false;
    for (const [label, k] of this.labels) label.textContent = L(...ICON_NAMES[k]);
    this.hint.innerHTML = L('拖动平移 · 滚轮缩放 · 点一下标目的地 · 右键或再点目的地取消 · <kbd>M</kbd> 关闭', 'Drag to pan · wheel to zoom · click to set a waypoint · right-click or click it again to clear · <kbd>M</kbd> to close');
    document.exitPointerLock?.();
    this.draw();
  }

  close(): void {
    this.isOpen = false;
    this.root.hidden = true;
  }

  /** Screen px to map metres, and back. */
  private toMap(sx: number, sy: number): [number, number] {
    return [this.cx + (sx - innerWidth / 2) / this.ppm, this.cy - (sy - innerHeight / 2) / this.ppm];
  }

  private toScreen(mx: number, my: number): [number, number] {
    return [innerWidth / 2 + (mx - this.cx) * this.ppm, innerHeight / 2 - (my - this.cy) * this.ppm];
  }

  /** Icons shown at this zoom: bus stops only close in. */
  private shown(ic: MapIcon): boolean {
    if(ic.kind==='metro'&&this.minimap.metro&&this.ppm<1.55)return false;
    return ic.kind !== 'bus' || this.ppm > 1.1;
  }

  private click(sx: number, sy: number): void {
    const t = this.minimap.target;
    if (t) {
      const [px, py] = this.toScreen(t.x, t.y);
      if (Math.hypot(px - sx, py - sy - 10) < PICK + 4) { this.clear(); return; }
    }
    let best: MapIcon | null = null, bestD = PICK;
    if(this.minimap.metro&&this.ppm<1.55)for(const stop of this.minimap.metro.stops.values()){
      const [px,py]=this.toScreen(stop.x,stop.y);
      const d=Math.hypot(px-sx,py-sy);
      if(d<bestD){bestD=d;best=stop.icon;}
    }
    for (const ic of this.minimap.icons) {
      if (!this.shown(ic)) continue;
      const [px, py] = this.toScreen(ic.x, ic.y);
      const d = Math.hypot(px - sx, py - sy);
      if (d < bestD) { bestD = d; best = ic; }
    }
    const [mx, my] = best ? [best.x, best.y] : this.toMap(sx, sy);
    this.targetName = best ? iconName(best) : '';
    this.metroTarget = best?.kind === 'metro';
    this.pick({ x: mx, y: my }, this.targetName);
  }

  private clear(): void {
    this.targetName = '';
    this.metroTarget = false;
    this.pick(null, '');
  }

  /** Redraws (after the waypoint or its route changes, too). */
  draw(): void {
    if (!this.isOpen) return;
    // Its middle stays over the map.
    const { minX, minY, maxX, maxY } = this.minimap.bounds;
    this.cx = Math.min(maxX, Math.max(minX, this.cx));
    this.cy = Math.min(maxY, Math.max(minY, this.cy));
    const dpr = Math.min(window.devicePixelRatio || 1, 2), W = innerWidth, H = innerHeight;
    if (this.canvas.width !== Math.round(W * dpr) || this.canvas.height !== Math.round(H * dpr)) {
      this.canvas.width = Math.round(W * dpr);
      this.canvas.height = Math.round(H * dpr);
    }
    const ctx = this.ctx, m = this.minimap;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.fillStyle = '#161a1e';
    ctx.fillRect(0, 0, W, H);
    // The pre-rendered map, scaled to this zoom.
    const k = this.ppm / m.scale;
    ctx.setTransform(dpr * k, 0, 0, dpr * k, dpr * (W / 2 - m.px(this.cx) * k), dpr * (H / 2 - m.py(this.cy) * k));
    ctx.imageSmoothingEnabled = true;
    ctx.drawImage(m.map, 0, 0);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    if(m.metro){
      ctx.save();
      ctx.globalAlpha=this.ppm<1.55?.91:.47;
      ctx.lineCap=ctx.lineJoin='round';
      for(const line of m.metro.links){
        ctx.beginPath();
        for(const name of line.stops){
          const stop=m.metro.stops.get(name);
          if(stop)ctx.lineTo(...this.toScreen(stop.x,stop.y));
        }
        ctx.lineWidth=5;ctx.strokeStyle='#172028';ctx.stroke();
        ctx.lineWidth=3.1;ctx.strokeStyle=line.color;ctx.stroke();
      }
      ctx.restore();
    }
    strokeRoute(ctx, m.route, (x) => this.toScreen(x, 0)[0], (y) => this.toScreen(0, y)[1], 4);
    // Icons, and the names of the places that matter (the sights' only close in).
    ctx.font = "600 12px 'PingFang SC', 'Noto Sans SC', 'Microsoft YaHei', sans-serif";
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    const order: IconKind[] = ['bus', 'sight', 'ferry', 'fire', 'police', 'hospital', 'metro'];
    for (const kind of order) for (const ic of m.icons) {
      if (ic.kind !== kind || !this.shown(ic)) continue;
      const [sx, sy] = this.toScreen(ic.x, ic.y);
      if (sx < -20 || sy < -20 || sx > W + 20 || sy > H + 20) continue;
      drawIcon(ctx, ic.kind, sx, sy, ic.kind === 'bus' ? 6 : ic.kind === 'sight' ? 6 : 8);
      const named = ic.kind === 'metro' ? this.ppm > 2 : ic.kind === 'sight' ? this.ppm > 1.4 : ic.kind !== 'bus' || this.ppm > 2.2;
      const name = named ? iconName(ic) : '';
      if (name) {
        ctx.lineWidth = 3;
        ctx.strokeStyle = 'rgba(10, 12, 14, 0.85)';
        ctx.strokeText(name, sx + 11, sy);
        ctx.fillStyle = '#f3efe6';
        ctx.fillText(name, sx + 11, sy);
      }
    }
    if(m.metro&&this.ppm<1.55)for(const [name,stop] of m.metro.stops){
      const [x,y]=this.toScreen(stop.x,stop.y);
      drawIcon(ctx,'metro',x,y,8);
      if(this.ppm>.32){
        ctx.lineWidth=3;ctx.strokeStyle='#102126';
        ctx.strokeText(iconName({...stop.icon,name}),x+11,y);
        ctx.fillStyle='#dcfff8';ctx.fillText(iconName({...stop.icon,name}),x+11,y);
      }
    }
    // The player, and the waypoint.
    const [px, py] = this.toScreen(this.player.x, this.player.y);
    ctx.save();
    ctx.translate(px, py);
    ctx.rotate(Math.atan2(Math.cos(this.player.heading), Math.sin(this.player.heading)));
    drawArrow(ctx, 1.3);
    ctx.restore();
    if (m.target) {
      const [tx, ty] = this.toScreen(m.target.x, m.target.y);
      drawPin(ctx, tx, ty, 7);
    }
    this.title.textContent = m.target ? L(`目的地：${this.targetName || '地图上标的点'}${m.route.length ? '' : '（找不到路）'}`, `Waypoint: ${this.targetName || 'marked on the map'}${m.route.length ? '' : ' (no route)'}`) : L('苏州古城', 'Suzhou Old Town');
    // A station pin already appears at the end of the itinerary. Keep the
    // destination on its own line only when it is a separate place.
    const itinerary = m.target && m.routeHint;
    this.title.classList.toggle('bigmap-itinerary', !!itinerary);
    if (itinerary) {
      this.title.textContent = this.metroTarget ? itinerary : this.title.textContent + '\n' + itinerary;
    }
  }
}
