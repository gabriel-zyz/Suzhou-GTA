// A parked vehicle's outline and the carriageway it may not stand out into: one copy for build-mini's last pass
// (lib/kerbBand.mjs, which takes such cars out) and scripts/invariants.mjs check 1 (which finds them), so the two
// can't measure apart (R77 r12: build-mini's raster of corners let two cars stand in the lanes the check then found,
// 无名1672 (-478.6,-946.9) and 无名22 (14.7,840)).

/** src/world/turnLanes.ts PARKING_BAY. */
export const PARKING_BAY = 2.2;
/** How far in from a carriageway's edge a car parked along the kerb reaches (a car's width and a little). */
export const KERB_PARKING = 2.0;
/** A seam along a carriageway's edge that doesn't count. */
export const SEAM = 0.3;
/** Outline points this far apart. */
export const STEP = 0.25;

/** world.vehicles type: 0 a car, 2 a bus-sized one, 1 and 3 a bike or an e-bike (null: not a car). Half length, half width. */
export const vehicleHalf = (type) => (type === 2 ? [5, 1.25] : type === 1 || type === 3 ? null : [2.1, 0.85]);
/** A bike's or an e-bike's body, half length and half width (R90: a body, not one point; 叶家弄's e-bike stood 1.5 m out). */
export const TWO_WHEEL_HALF = [0.9, 0.3];
/** How far in from a carriageway's edge a bike or an e-bike parked along the wall or the kerb may reach (R90). */
export const TWO_WHEEL_KERB = 0.7;
export const isTwoWheel = (type) => type === 1 || type === 3;

/** The four corners of a parked vehicle, a bike's among them. */
export function vehicleCorners(x, y, h, type) {
  const [hl, hw] = vehicleHalf(type) ?? TWO_WHEEL_HALF, c = Math.cos(h), s = Math.sin(h);
  return [[hl, hw], [-hl, hw], [-hl, -hw], [hl, -hw]].map(([u, w]) => [x + u * c - w * s, y + u * s + w * c]);
}

/** Points round a parked vehicle's outline every STEP (its corners among them), and its middle. */
export function vehicleOutline(x, y, h, type) {
  const P = vehicleCorners(x, y, h, type);
  const out = [[x, y]];
  for (let k = 0; k < 4; k++) {
    const [ax, ay] = P[k], [bx, by] = P[(k + 1) % 4], n = Math.max(1, Math.ceil(Math.hypot(bx - ax, by - ay) / STEP));
    for (let i = 0; i < n; i++) out.push([ax + ((bx - ax) * i) / n, ay + ((by - ay) * i) / n]);
  }
  return out;
}

/**
 * carriagewayAt(x, y, margin, parked) on the game's own geometry (src/dev/nodeWorld.ts): the street edge whose
 * carriageway (x, y) is on, more than `margin` in from its edge, not in a planted belt; with `parked`, the strip along
 * the kerb a parked car may take (KERB_PARKING, or the painted bays) doesn't count; `parked` a number: a strip that wide
 * (TWO_WHEEL_KERB for a bike). `T`: src/world/types.ts.
 */
export function carriageways({ graph, belts }, T) {
  const { RoadClass, RoadStandard } = T;
  const carEdge = (e) => e.k <= RoadClass.Minor && !e.elevated && (e.s === null || e.s <= RoadStandard.Lane || (e.k < RoadClass.Minor && e.s === RoadStandard.Pedestrian));
  const driveHalf = (e) => (e.s === RoadStandard.Pedestrian && e.oneway ? Math.min(e.w / 2, 3) : e.w / 2);
  const carriagewayAt = (x, y, margin = SEAM, parked = false) => {
    if (belts.contains(x, y)) return null;
    let hit = null;
    graph.forEachNear(x, y, 16, (e, _s, d) => {
      if (hit || !carEdge(e) || d >= driveHalf(e) - margin) return;
      // A parked car or bike along the kerb is where it is in the old town (the user 11-08: 贴路缘停的照现实留着),
      // in the bays painted along it (ISSUES R56) or not; only one standing out in the lanes counts.
      if (parked && d >= driveHalf(e) - (typeof parked === 'number' ? parked : e.bays ? PARKING_BAY : KERB_PARKING) - 0.2) return;
      hit = e;
    });
    return hit;
  };
  return { carEdge, driveHalf, carriagewayAt };
}

/** The first outline point of a parked vehicle standing out in the lanes, with its edge; or null. */
export function standsOut(carriagewayAt, x, y, h, type) {
  for (const [px, py] of vehicleOutline(x, y, h, type)) {
    const e = carriagewayAt(px, py, SEAM, isTwoWheel(type) ? TWO_WHEEL_KERB : true);
    if (e) return { x: px, y: py, e };
  }
  return null;
}
