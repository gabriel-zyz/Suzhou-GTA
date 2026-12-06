import { BuildingStyle, RoofKind, type BuildingData, type WorldData } from './types';
import { L } from '../lang';

/** `onProgress`: what's happening, and how much of the map is in (0..1) when that's known. */
export async function loadWorld(region: string, onProgress: (text: string, fraction?: number) => void): Promise<WorldData> {
  const res = await fetch(`${import.meta.env.BASE_URL}data/${region}.json`);
  if (!res.ok || !res.body) throw new Error(L(`地图数据加载失败（HTTP ${res.status}）`, `Couldn't load the map data (HTTP ${res.status})`));
  const total = Number(res.headers.get('content-length')) || 0;
  const reader = res.body.getReader();
  const chunks: Uint8Array[] = [];
  let received = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    chunks.push(value);
    received += value.length;
    onProgress(`${L('正在加载地图…', 'Loading the map…')} ${total ? `${Math.round((received / total) * 100)}%` : `${(received / 1048576).toFixed(1)} MB`}`, total ? received / total : undefined);
  }
  const bytes = new Uint8Array(received);
  let offset = 0;
  for (const c of chunks) {
    bytes.set(c, offset);
    offset += c.length;
  }
  const world = JSON.parse(new TextDecoder().decode(bytes)) as WorldData;
  expandInfill(world);
  return world;
}

/** Turns the compact infill boxes into regular gabled traditional buildings. */
export function expandInfill(world: WorldData): void {
  const f = world.infill ?? [];
  for (let i = 0; i + 6 < f.length; i += 7) {
    const [cx, cy, ang, hl, hw, h, fronts] = f.slice(i, i + 7);
    const c = Math.cos(ang), s = Math.sin(ang);
    const p: number[] = [];
    // Counter-clockwise corners, matching the outer-ring convention.
    for (const [u, v] of [[-hl, -hw], [hl, -hw], [hl, hw], [-hl, hw]]) p.push(cx + u * c - v * s, cy + u * s + v * c);
    const b: BuildingData = { p, h, s: BuildingStyle.Traditional, g: [cx, cy, ang, hl, hw, RoofKind.Gable] };
    // (256: along a 大马路 or 小马路, whitewashed, ISSUES B42.)
    if (fronts & 256) b.wt = 1;
    // (512: the old wear grade, B44.)
    if (fronts & 512) b.od = 1;
    // (1024: an empty old house, B50.)
    if (fronts & 1024) b.vc = 1;
    // (2048: freshly whitewashed all round, 观前街's since its 2020 renovation, B228.)
    if (fronts & 2048) { b.nw = 1; b.ww = 1; }
    const fr: number[] = [];
    for (let e = 0; e < 4; e++) {
      const code = (fronts >> (e * 2)) & 3;
      if (code) fr.push(e, code);
    }
    if (fr.length) b.fr = fr;
    world.buildings.push(b);
  }
}
