import { RoadClass, type PolygonData, type WorldData } from './world/types';

const MAP_PX = 2560;
const VIEW_RADIUS_M = 220;

const COLORS = {
  bg: '#20252a',
  green: '#2e4834',
  water: '#2c5c70',
  plaza: '#4a4944',
  building: '#3b4148',
  road: ['#cfd3d8', '#aeb3b9', '#858a91', '#8a8173', '#5b5a55'],
  poi: '#e8b64c',
  ferry: '#8fd0e8',
};

/** What the map draws besides the world's own data: the station's square, its buildings, the ferry's round (ISSUES B74). */
export interface MapExtras { plazas: number[][]; buildings: number[][]; routes: number[][] }

/** North-up map pre-rendered once, shown as a rotating radar around the player. */
export class Minimap {
  private readonly map = document.createElement('canvas');
  private readonly ctx: CanvasRenderingContext2D;
  private readonly scale: number; // map px per meter
  private readonly size: number;

  constructor(private readonly world: WorldData, canvas: HTMLCanvasElement, private readonly extras?: MapExtras) {
    const { minX, minY, maxX, maxY } = world.bounds;
    this.scale = MAP_PX / Math.max(maxX - minX, maxY - minY);
    this.map.width = Math.ceil((maxX - minX) * this.scale);
    this.map.height = Math.ceil((maxY - minY) * this.scale);
    this.renderMap();
    this.size = canvas.clientWidth || 200;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    canvas.width = canvas.height = this.size * dpr;
    this.ctx = canvas.getContext('2d')!;
    this.ctx.scale(dpr, dpr);
  }

  private px(x: number): number {
    return (x - this.world.bounds.minX) * this.scale;
  }

  private py(north: number): number {
    return (this.world.bounds.maxY - north) * this.scale;
  }

  private tracePath(ctx: CanvasRenderingContext2D, flat: number[], close: boolean): void {
    ctx.moveTo(this.px(flat[0]), this.py(flat[1]));
    for (let i = 2; i < flat.length; i += 2) ctx.lineTo(this.px(flat[i]), this.py(flat[i + 1]));
    if (close) ctx.closePath();
  }

  private fillPolys(ctx: CanvasRenderingContext2D, polys: PolygonData[], color: string): void {
    ctx.fillStyle = color;
    ctx.beginPath();
    for (const p of polys) {
      this.tracePath(ctx, p.p, true);
      for (const h of p.hl ?? []) this.tracePath(ctx, h, true);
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
    ctx.fillStyle = COLORS.poi;
    for (const p of this.world.pois) {
      ctx.beginPath();
      ctx.arc(this.px(p.x), this.py(p.y), 3.5, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  /** x/north in map space; cameraYaw and heading in scene radians. */
  draw(x: number, north: number, cameraYaw: number, heading: number): void {
    const ctx = this.ctx;
    const s = this.size, r = s / 2;
    const zoom = r / VIEW_RADIUS_M / this.scale;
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
    ctx.scale(1 / zoom, 1 / zoom);
    // Player arrow, in the same rotated frame as the map.
    ctx.rotate(Math.atan2(Math.cos(heading), Math.sin(heading)));
    ctx.fillStyle = '#ffffff';
    ctx.strokeStyle = '#111';
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.moveTo(9, 0);
    ctx.lineTo(-6, 6);
    ctx.lineTo(-3, 0);
    ctx.lineTo(-6, -6);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    ctx.restore();

    // North marker on the rim.
    const nx = r + Math.sin(cameraYaw) * (r - 12);
    const ny = r - Math.cos(cameraYaw) * (r - 12);
    ctx.fillStyle = '#e23b3b';
    ctx.font = 'bold 12px system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('N', nx, ny);
  }
}
