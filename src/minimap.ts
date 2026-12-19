import { BUS_STOP_STRIDE, DutyKind, RoadClass, type PolygonData, type WorldData } from './world/types';
import { L, place } from './lang';

const MAP_PX = 2560;
/** How far the radar shows round the player (m): standing, and at full speed (ISSUES P47). */
const VIEW_RADIUS_M = 220;
const FAST_RADIUS_M = 480;
/** The speed (m/s) at which the radar has pulled all the way out. */
const FAST = 22;

const COLORS = {
  bg: '#20252a',
  green: '#2e4834',
  water: '#2c5c70',
  plaza: '#4a4944',
  building: '#3b4148',
  road: ['#cfd3d8', '#aeb3b9', '#858a91', '#8a8173', '#5b5a55'],
  poi: '#e8b64c',
  ferry: '#8fd0e8',
  route: '#d65ae0',
};

/** What the map draws besides the world's own data: the station's square, its buildings, the ferry's round (ISSUES B74). */
export interface MapExtras { plazas: number[][]; buildings: number[][]; routes: number[][] }

/** The kinds of place marked on the maps with an icon (ISSUES P47). */
export type IconKind = 'hospital' | 'police' | 'fire' | 'bus' | 'ferry' | 'sight' | 'metro';
export interface MapIcon { kind: IconKind; x: number; y: number; name: string }
export interface MetroMap {
  stops:Map<string,{x:number;y:number;icon:MapIcon}>;
  links:{color:string;stops:string[]}[];
}
/** What each icon means, for the big map's key. */
export const ICON_NAMES: Record<IconKind, [string, string]> = {
  metro: ['地铁', 'Metro'], hospital: ['医院', 'Hospital'], police: ['派出所', 'Police'], fire: ['消防站', 'Fire station'], bus: ['公交站', 'Bus stop'], ferry: ['码头', 'Ferry pier'], sight: ['景点', 'Sight'],
};

/** An icon's place name in the chosen language (lang.ts); a bus stop says so. */
export const iconName = (ic: MapIcon): string => ic.kind === 'bus' ? (ic.name ? L(`${ic.name}（公交站）`, `${place(ic.name)} (bus stop)`) : '') : place(ic.name);

/** The places marked: hospitals, police and fire stations, the ferry's landings, bus stops, the sights. */
export function mapIcons(world: WorldData): MapIcon[] {
  const out: MapIcon[] = [];
  const duty = new Map((world.duty ?? []).map((d) => [d.n, d.k]));
  for (const p of world.pois) {
    const name = world.names[p.n] ?? '';
    if (p.k === 'duty') {
      const k = duty.get(p.n);
      out.push({ kind: k === DutyKind.Police ? 'police' : k === DutyKind.Fire ? 'fire' : 'hospital', x: p.x, y: p.y, name });
    } else if (p.k === 'ferry_terminal') out.push({ kind: 'ferry', x: p.x, y: p.y, name });
    else out.push({ kind: 'sight', x: p.x, y: p.y, name });
  }
  const stops = world.busStops ?? [];
  for (let i = 0; i + BUS_STOP_STRIDE - 1 < stops.length; i += BUS_STOP_STRIDE)
    out.push({ kind: 'bus', x: stops[i], y: stops[i + 1], name: world.names[stops[i + 3]] ?? '' });
  return out;
}

/** An icon, upright, centred at (x, y) on a canvas, `r` px across its half. */
export function drawIcon(ctx: CanvasRenderingContext2D, kind: IconKind, x: number, y: number, r: number): void {
  ctx.save();
  ctx.translate(x, y);
  ctx.lineWidth = Math.max(1, r * 0.22);
  ctx.strokeStyle = 'rgba(0, 0, 0, 0.7)';
  const disc = (fill: string) => {
    ctx.fillStyle = fill;
    ctx.beginPath();
    ctx.arc(0, 0, r, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
  };
  const glyph = (text: string, color = '#fff') => {
    ctx.fillStyle = color;
    ctx.font = `bold ${Math.round(r * 1.25)}px 'PingFang SC', 'Noto Sans SC', 'Microsoft YaHei', sans-serif`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(text, 0, r * 0.06);
  };
  switch (kind) {
    case 'metro': disc('#007e75'); glyph('M'); break;
    case 'hospital': {
      // A white square with a red cross, as on China's hospital signs.
      ctx.fillStyle = '#fff';
      ctx.fillRect(-r, -r, r * 2, r * 2);
      ctx.strokeRect(-r, -r, r * 2, r * 2);
      ctx.fillStyle = '#b8322c';
      const a = r * 0.28, b = r * 0.75;
      ctx.fillRect(-a, -b, a * 2, b * 2);
      ctx.fillRect(-b, -a, b * 2, a * 2);
      break;
    }
    case 'police': disc('#1f4fa8'); glyph('警'); break;
    case 'fire': disc('#b8322c'); glyph('消'); break;
    case 'ferry': disc('#2f86a6'); glyph('渡'); break;
    case 'bus': {
      // A blue square, a white bus front in it.
      ctx.fillStyle = '#2a63b8';
      ctx.fillRect(-r, -r, r * 2, r * 2);
      ctx.strokeRect(-r, -r, r * 2, r * 2);
      ctx.fillStyle = '#fff';
      ctx.fillRect(-r * 0.6, -r * 0.65, r * 1.2, r * 1.1);
      ctx.fillStyle = '#2a63b8';
      ctx.fillRect(-r * 0.45, -r * 0.5, r * 0.9, r * 0.45);
      ctx.fillStyle = '#fff';
      ctx.fillRect(-r * 0.55, r * 0.45, r * 0.3, r * 0.3);
      ctx.fillRect(r * 0.25, r * 0.45, r * 0.3, r * 0.3);
      break;
    }
    case 'sight': {
      ctx.fillStyle = COLORS.poi;
      ctx.beginPath();
      ctx.arc(0, 0, r * 0.6, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      break;
    }
  }
  ctx.restore();
}

/** The waypoint's marker: a pink pin, its point at (x, y). */
export function drawPin(ctx: CanvasRenderingContext2D, x: number, y: number, r: number): void {
  ctx.save();
  ctx.translate(x, y);
  ctx.fillStyle = COLORS.route;
  ctx.strokeStyle = '#fff';
  ctx.lineWidth = Math.max(1.5, r * 0.25);
  ctx.beginPath();
  ctx.moveTo(0, 0);
  ctx.bezierCurveTo(-r * 0.4, -r * 0.9, -r, -r * 1.3, -r, -r * 2);
  ctx.arc(0, -r * 2, r, Math.PI, 0);
  ctx.bezierCurveTo(r, -r * 1.3, r * 0.4, -r * 0.9, 0, 0);
  ctx.fill();
  ctx.stroke();
  ctx.fillStyle = '#fff';
  ctx.beginPath();
  ctx.arc(0, -r * 2, r * 0.38, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();
}

/** The player's arrow, pointing along +x of the canvas's current frame. */
export function drawArrow(ctx: CanvasRenderingContext2D, k = 1): void {
  ctx.fillStyle = '#ffffff';
  ctx.strokeStyle = '#111';
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.moveTo(9 * k, 0);
  ctx.lineTo(-6 * k, 6 * k);
  ctx.lineTo(-3 * k, 0);
  ctx.lineTo(-6 * k, -6 * k);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();
}

/** The route as a thick line along map points, in whatever frame the canvas is in (`px`, `py` map metres to it). */
export function strokeRoute(ctx: CanvasRenderingContext2D, route: number[], px: (x: number) => number, py: (y: number) => number, width: number): void {
  if (route.length < 4) return;
  ctx.save();
  ctx.lineCap = ctx.lineJoin = 'round';
  ctx.beginPath();
  ctx.moveTo(px(route[0]), py(route[1]));
  for (let i = 2; i < route.length; i += 2) ctx.lineTo(px(route[i]), py(route[i + 1]));
  ctx.strokeStyle = 'rgba(0, 0, 0, 0.55)';
  ctx.lineWidth = width + 2;
  ctx.stroke();
  ctx.strokeStyle = COLORS.route;
  ctx.lineWidth = width;
  ctx.stroke();
  ctx.restore();
}

/** North-up map pre-rendered once, shown as a rotating radar around the player; the big map draws from it too. */
export class Minimap {
  metro?: MetroMap;
  routeHint='';
  readonly bounds:WorldData['bounds'];
  /** The whole map, north up, `scale` px per metre. */
  readonly map = document.createElement('canvas');
  readonly icons: MapIcon[];
  /** The waypoint (map metres) and the route to it, set by main.ts; null and empty when there is none. */
  target: { x: number; y: number } | null = null;
  route: number[] = [];
  private readonly ctx: CanvasRenderingContext2D;
  readonly scale: number; // map px per meter
  private readonly size: number;
  /** How far round the radar shows now (m), eased with speed. */
  radius = VIEW_RADIUS_M;

  constructor(private readonly world: WorldData, canvas: HTMLCanvasElement, private readonly extras?: MapExtras) {
    this.bounds={...world.bounds};
    if(extras)for(const b of extras.buildings){
      for(let i=1;i<b.length;i+=2)this.bounds.maxY=Math.max(this.bounds.maxY,b[i]+18);
    }
    const { minX, minY, maxX, maxY } = this.bounds;
    this.scale = MAP_PX / Math.max(maxX - minX, maxY - minY);
    this.map.width = Math.ceil((maxX - minX) * this.scale);
    this.map.height = Math.ceil((maxY - minY) * this.scale);
    this.icons = mapIcons(world);
    this.renderMap();
    this.size = canvas.clientWidth || 200;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    canvas.width = canvas.height = this.size * dpr;
    this.ctx = canvas.getContext('2d')!;
    this.ctx.scale(dpr, dpr);
  }

  px(x: number): number {
    return (x - this.world.bounds.minX) * this.scale;
  }

  py(north: number): number {
    return (this.bounds.maxY - north) * this.scale;
  }

  private tracePath(ctx: CanvasRenderingContext2D, flat: number[], close: boolean): void {
    ctx.moveTo(this.px(flat[0]), this.py(flat[1]));
    for (let i = 2; i < flat.length; i += 2) ctx.lineTo(this.px(flat[i]), this.py(flat[i + 1]));
    if (close) ctx.closePath();
  }

  private fillPolys(ctx: CanvasRenderingContext2D, polys: PolygonData[], color: string): void {
    ctx.fillStyle = color;
    ctx.beginPath();
    // (The rings left open: a fill closes each of them itself, to the same pixels, and closePath on a path of thirty
    // thousand rings goes through the whole path every time in Chrome: 2.5 s of the loading for the houses, 25 ms so.
    // ISSUES F25.)
    for (const p of polys) {
      this.tracePath(ctx, p.p, false);
      for (const h of p.hl ?? []) this.tracePath(ctx, h, false);
    }
    ctx.fill('evenodd');
  }

  private renderMap(): void {
    const ctx = this.map.getContext('2d')!;
    ctx.fillStyle = COLORS.bg;
    ctx.fillRect(0, 0, this.map.width, this.map.height);
    this.fillPolys(ctx, this.world.green, COLORS.green);
    this.fillPolys(ctx, this.world.water.polys, COLORS.water);
    ctx.lineCap = ctx.lineJoin = 'round';
    ctx.strokeStyle = COLORS.water;
    for (const w of this.world.water.lines) {
      ctx.lineWidth = Math.max(1, w.w * this.scale);
      ctx.beginPath();
      this.tracePath(ctx, w.p, false);
      ctx.stroke();
    }
    this.fillPolys(ctx, this.world.plazas, COLORS.plaza);
    this.fillPolys(ctx, this.world.buildings, COLORS.building);
    if (this.extras) {
      this.fillPolys(ctx, this.extras.plazas.map((p) => ({ p })), COLORS.plaza);
      this.fillPolys(ctx, this.extras.buildings.map((p) => ({ p })), COLORS.building);
      ctx.strokeStyle = COLORS.ferry;
      ctx.lineWidth = 2;
      ctx.setLineDash([5, 4]);
      for (const r of this.extras.routes) {
        ctx.beginPath();
        this.tracePath(ctx, r, false);
        ctx.stroke();
      }
      ctx.setLineDash([]);
    }
    for (let k = RoadClass.Footway; k >= RoadClass.Major; k--) {
      ctx.strokeStyle = COLORS.road[k];
      for (const r of this.world.roads) {
        if (r.k !== k) continue;
        ctx.lineWidth = Math.max(k === RoadClass.Footway ? 0.6 : 1.2, r.w * this.scale);
        ctx.beginPath();
        this.tracePath(ctx, r.p, false);
        ctx.stroke();
      }
    }
  }

  /** x/north in map space; cameraYaw and heading in scene radians; speed (m/s) pulls the radar out; dt (s) eases it. */
  draw(x: number, north: number, cameraYaw: number, heading: number, speed = 0, dt = 0): void {
    const ctx = this.ctx;
    const s = this.size, r = s / 2;
    const want = VIEW_RADIUS_M + (FAST_RADIUS_M - VIEW_RADIUS_M) * Math.min(1, Math.abs(speed) / FAST);
    // Out briskly as it speeds up, back in slowly once it slows.
    this.radius += (want - this.radius) * (1 - Math.exp(-(want > this.radius ? 1.5 : 0.5) * dt));
    const zoom = r / this.radius / this.scale;
    ctx.clearRect(0, 0, s, s);
    ctx.save();
    ctx.beginPath();
    ctx.arc(r, r, r - 2, 0, Math.PI * 2);
    ctx.clip();
    ctx.fillStyle = COLORS.bg;
    ctx.fillRect(0, 0, s, s);
    ctx.translate(r, r);
    // Rotate so the camera's forward direction points up.
    ctx.rotate(cameraYaw);
    ctx.scale(zoom, zoom);
    ctx.drawImage(this.map, -this.px(x), -this.py(north));
    // The route, as wide on screen whatever the zoom.
    strokeRoute(ctx, this.route, (mx) => this.px(mx) - this.px(x), (my) => this.py(my) - this.py(north), 3.5 / zoom);
    ctx.scale(1 / zoom, 1 / zoom);
    // Where a map point lands on the radar (px from its centre), upright.
    const c = Math.cos(cameraYaw), sn = Math.sin(cameraYaw), k = r / this.radius;
    const onRadar = (mx: number, my: number): [number, number] => {
      const dx = (mx - x) * k, dy = (north - my) * k;
      return [dx * c - dy * sn, dx * sn + dy * c];
    };
    ctx.rotate(-cameraYaw);
    // Icons upright, bus stops small and only when zoomed in; the sights small dots.
    const reach = this.radius * 1.05;
    for (const ic of this.icons) {
      if (Math.abs(ic.x - x) > reach || Math.abs(ic.y - north) > reach) continue;
      if (ic.kind === 'bus' && this.radius > 300) continue;
      const [ix, iy] = onRadar(ic.x, ic.y);
      if (ix * ix + iy * iy > (r - 6) * (r - 6)) continue;
      drawIcon(ctx, ic.kind, ix, iy, ic.kind === 'bus' ? 4.5 : ic.kind === 'sight' ? 5 : 7);
    }
    // The waypoint: on the radar, or pinned to its rim in its direction.
    if (this.target) {
      let [ix, iy] = onRadar(this.target.x, this.target.y);
      const d = Math.hypot(ix, iy), edge = r - 14;
      if (d > edge) { ix *= edge / d; iy *= edge / d; }
      drawPin(ctx, ix, iy + 2, 5);
    }
    ctx.rotate(cameraYaw);
    // Player arrow, in the same rotated frame as the map.
    ctx.rotate(Math.atan2(Math.cos(heading), Math.sin(heading)));
    drawArrow(ctx);
    ctx.restore();

    // North marker on the rim.
    const nx = r + Math.sin(cameraYaw) * (r - 12);
    const ny = r - Math.cos(cameraYaw) * (r - 12);
    ctx.fillStyle = '#b8322c';
    ctx.font = "bold 12px 'PingFang SC', 'Noto Sans SC', 'Microsoft YaHei', sans-serif";
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('N', nx, ny);
  }
}
