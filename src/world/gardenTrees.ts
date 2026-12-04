import { inRing } from './junctionFills';
import { TREE_STRIDE, TreeKind } from './types';

// The trees of the two Blender gardens (拙政园, 狮子林) kept clear of the buildings modelled there (园林修一批, ISSUES B216):
// no trunk in a hall or pavilion, no crown through a roof (狮子林 荷花厅's pine, the 五松园 pines through the exit
// gallery, szl q36 q38) or through the garden's own wall below its coping. The crowns are the stand-ins' (props.ts COARSE,
// the pine its pads) in metres for a tree of size 1: reach out from the trunk, and the bottom and top of the leaves.
const CROWNS: Partial<Record<number, [number, number, number]>> = {
  [TreeKind.Camphor]: [2.6, 2.3, 6.1], [TreeKind.CamphorStreet]: [2.6, 2.3, 6.1],
  [TreeKind.Plane]: [3.1, 4.6, 8.0], [TreeKind.PlaneStreet]: [3.1, 4.6, 8.0],
  [TreeKind.Willow]: [1.8, 1.6, 5.2], [TreeKind.Osmanthus]: [1.7, 0.8, 3.5],
  [TreeKind.Pine]: [3.0, 2.0, 5.3], [TreeKind.Maple]: [1.7, 1.4, 3.4],
  [TreeKind.Ginkgo]: [1.9, 2.5, 9.1], [TreeKind.GinkgoGold]: [2.0, 3.1, 9.5], [TreeKind.GinkgoGoldStreet]: [2.0, 3.1, 9.5],
  [TreeKind.CrapeMyrtle]: [1.7, 2.0, 4.0], [TreeKind.Palm]: [1.2, 2.9, 4.7], [TreeKind.Metasequoia]: [1.5, 2.8, 12.4],
  // (Its pads reach 1.8 m out from the trunk and 1.3 m on: the pine's 3.0 left 天泉亭's roof under a pad, ISSUES B219.)
  [TreeKind.GardenPine]: [3.2, 2.0, 5.5],
};
/** How far into a roof's plan a crown may brush (its outer quarter). */
const BRUSH = 0.75;

/** A roof or a wall the crowns stay out of: its plan (a map ring, flat x, y), and the heights its body takes. */
export interface GardenSolid { ring: number[]; low: number; high: number; name: string; open?: boolean; pad?: number; line?: [number, number, number, number] }

function distToRing(x: number, y: number, ring: number[]): number {
  let best = Infinity;
  for (let i = 0; i < ring.length; i += 2) {
    const ax = ring[i], ay = ring[i + 1], bx = ring[(i + 2) % ring.length], by = ring[(i + 3) % ring.length];
    const dx = bx - ax, dy = by - ay, L2 = dx * dx + dy * dy;
    const t = L2 ? Math.max(0, Math.min(1, ((x - ax) * dx + (y - ay) * dy) / L2)) : 0;
    best = Math.min(best, Math.hypot(x - ax - t * dx, y - ay - t * dy));
  }
  return best;
}

/** What a tree at (x, y) of this size and kind runs into: the first solid, and whether its trunk stands in it. */
export function treeHits(x: number, y: number, size: number, kind: number, solids: GardenSolid[]): { solid: GardenSolid; trunk: boolean } | null {
  const crown = CROWNS[kind];
  for (const s of solids) {
    // (pad: the eaves out past the plan; a wall's ring is a thin strip, a trunk in it only if in the masonry.)
    const pad = s.pad ?? 0, edge = distToRing(x, y, s.ring), inside = inRing(x, y, s.ring) || edge < pad;
    if (inside && !s.open) return { solid: s, trunk: true };
    if (!crown) continue;
    const [reach, bottom, top] = crown;
    if (bottom * size >= s.high || top * size <= s.low) continue;
    if (inside || edge < reach * size * BRUSH + pad) return { solid: s, trunk: false };
  }
  return null;
}

/**
 * The trees with those in a solid taken out, those by the garden's wall stepped in off it, and those whose crown runs
 * into a roof cut back (to 0.55 of their size at the least, then taken out): world.trees' layout, [x, y, size, kind] each.
 */
export function clearOfGardenSolids(trees: number[], solids: GardenSolid[], within: (x: number, y: number) => boolean): number[] {
  const out: number[] = [];
  for (let i = 0; i + TREE_STRIDE <= trees.length; i += TREE_STRIDE) {
    const [x, y, size, town] = trees.slice(i, i + TREE_STRIDE);
    if (!within(x, y)) { out.push(...trees.slice(i, i + TREE_STRIDE)); continue; }
    // The gardens' pines grown as black pines (realTrees.ts GardenPine), not the town's stacked plates (ISSUES B219).
    const kind = town === TreeKind.Pine ? TreeKind.GardenPine : town;
    let px = x, py = y, s = size, hit = treeHits(x, y, s, kind, solids);
    // Against the garden's wall: stepped in off it (up to 2 m), keeping the crowns that show over the wall from the street.
    for (let k = 0; k < 3 && hit?.solid.line; k++) {
      const [ax, ay, bx, by] = hit.solid.line, dx = bx - ax, dy = by - ay, L2 = dx * dx + dy * dy;
      const t = Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / L2)), qx = ax + t * dx, qy = ay + t * dy;
      const d = Math.hypot(px - qx, py - qy), need = (CROWNS[kind]?.[0] ?? 0.5) * s * BRUSH + 0.3;
      // (Off the wall's line, to the garden's side: the trunk's own side, or the inner normal for one in the masonry.)
      const nx = d > 0.01 ? (px - qx) / d : -dy / Math.sqrt(L2), ny = d > 0.01 ? (py - qy) / d : dx / Math.sqrt(L2);
      if (Math.hypot(qx + nx * need - x, qy + ny * need - y) > 2) break;
      px = qx + nx * need; py = qy + ny * need;
      hit = treeHits(px, py, s, kind, solids);
    }
    if (hit && hit.solid.line) { px = x; py = y; hit = treeHits(x, y, s, kind, solids); }
    while (hit && !hit.trunk && s > size * 0.56) { s *= 0.9; hit = treeHits(px, py, s, kind, solids); }
    if (hit) { gardenTreeLog.removed.push(`${hit.solid.name}(${x.toFixed(1)},${y.toFixed(1)})`); continue; }
    if (s !== size || px !== x) gardenTreeLog.trimmed.push(`(${x.toFixed(1)},${y.toFixed(1)}) ×${(s / size).toFixed(2)} 挪 ${Math.hypot(px - x, py - y).toFixed(1)} m`);
    out.push(px, py, s, kind);
  }
  return out;
}

/** What clearOfGardenSolids did, by garden solid's name (for the unstuck check's line): trees taken out and cut back. */
export const gardenTreeLog: { removed: string[]; trimmed: string[] } = { removed: [], trimmed: [] };

/** A garden's wall as a solid: the strip along its outline, as high as its coping (gardenWalls.ts). */
export function gardenWallSolids(ring: number[], name: string, height = 3.34): GardenSolid[] {
  const out: GardenSolid[] = [];
  for (let i = 0; i < ring.length; i += 2) {
    const ax = ring[i], ay = ring[i + 1], bx = ring[(i + 2) % ring.length], by = ring[(i + 3) % ring.length];
    const L = Math.hypot(bx - ax, by - ay);
    if (L < 0.05) continue;
    const nx = (-(by - ay) / L) * 0.2, ny = ((bx - ax) / L) * 0.2;
    out.push({ ring: [ax + nx, ay + ny, bx + nx, by + ny, bx - nx, by - ny, ax - nx, ay - ny], low: 0, high: height, name, line: [ax, ay, bx, by] });
  }
  return out;
}
