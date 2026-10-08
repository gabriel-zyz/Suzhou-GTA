// The black-and-white graffiti of the design (docs/art-style.html「街头和破旧」, ISSUES B48), ported from
// its graffiti(): black, white and greys only, hand-sprayed letters nobody can read. No font: each
// "letter" is two or three random strokes (a stem, a bowl either way, a diagonal, a peak, a hook, a
// ring, a bar, a zigzag), three to six of them crowded together, overlapping, bouncing and leaning,
// so they never spell a word, nor anyone's real name.
//
// Four kinds: throw (white bubble letters, fat black outline, a black 3-D shadow, grey shine, a
// sparkle or two), block (black bubbles rimmed white, a thin black line outside), wild (thinner,
// arrows off the strokes, cuts across them), hand (a joined-up scrawl, one or two lines, a swash
// thrown back under it, now and then a little crown). Paint runs down from the letters' feet.

export type GraffitiKind = 'throw' | 'block' | 'wild' | 'hand';
type Pt = [number, number];

const TAU = Math.PI * 2;
const INK = '#141414', PAINT = '#f1efe8';

function glyphStrokes(r: () => number): Pt[][] {
  const P = (x: number, y: number): Pt => [x + (r() - 0.5) * 0.08, y + (r() - 0.5) * 0.08];
  const arc = (cx: number, cy: number, rx: number, ry: number, a0: number, span: number, n = 7) =>
    Array.from({ length: n }, (_, i) => { const a = a0 + (span * i) / (n - 1); return P(cx + Math.cos(a) * rx, cy + Math.sin(a) * ry); });
  const parts: (() => Pt[])[] = [
    () => [P(0.15 + r() * 0.2, 0.05), P(0.2 + r() * 0.2, 0.5), P(0.1 + r() * 0.25, 0.95)],
    () => arc(0.45, 0.5, 0.3 + r() * 0.12, 0.4, -Math.PI / 2 + (r() - 0.5), Math.PI * (0.9 + r() * 0.7)),
    () => arc(0.55, 0.5, 0.3, 0.38 + r() * 0.1, Math.PI / 2 + (r() - 0.5), Math.PI * (0.9 + r() * 0.6)),
    () => [P(0.1, 0.1 + r() * 0.2), P(0.5, 0.5), P(0.9, 0.85 + r() * 0.1)],
    () => [P(0.1, 0.9), P(0.45 + r() * 0.1, 0.1), P(0.85, 0.9)],
    () => [P(0.6, 0.05), P(0.6, 0.75), ...arc(0.4, 0.75, 0.2, 0.2, 0, Math.PI, 5)],
    () => arc(0.5, 0.35 + r() * 0.3, 0.22, 0.2, r() * TAU, TAU * 0.92, 9),
    () => [P(0.05, 0.4 + r() * 0.2), P(0.95, 0.35 + r() * 0.2)],
    () => [P(0.1, 0.15), P(0.35, 0.85), P(0.6, 0.2), P(0.9, 0.8)],
  ];
  const n = 2 + (r() < 0.45 ? 1 : 0), out: Pt[][] = [];
  for (let i = 0; i < n; i++) out.push(parts[Math.floor(r() * parts.length)]());
  return out;
}

/** One stroke: quadratic curves through the midpoints, round-ended like spray. */
function strokePath(g: CanvasRenderingContext2D, pts: Pt[]): void {
  g.beginPath(); g.moveTo(pts[0][0], pts[0][1]);
  for (let i = 1; i < pts.length - 1; i++) g.quadraticCurveTo(pts[i][0], pts[i][1], (pts[i][0] + pts[i + 1][0]) / 2, (pts[i][1] + pts[i + 1][1]) / 2);
  const e = pts[pts.length - 1]; g.lineTo(e[0], e[1]);
}

/** A row of made-up letters in canvas pixels: (x, y) the top left, w by h the whole piece. */
function graffitiWord(r: () => number, x: number, y: number, w: number, h: number, { count = 3 + Math.floor(r() * 4), overlap = 0.68, bounce = 0.12, slant = 0.25 } = {}): Pt[][][] {
  const gw = w / (1 + (count - 1) * overlap), word: Pt[][][] = [];
  for (let k = 0; k < count; k++) {
    const s = 0.85 + r() * 0.3, ox = x + k * gw * overlap, oy = y + (r() - 0.5) * h * bounce + (1 - s) * h * 0.5;
    word.push(glyphStrokes(r).map((st) => st.map(([u, v]): Pt => [ox + (u * gw + (1 - v) * h * slant * 0.4) * s, oy + v * h * s])));
  }
  return word;
}

/** An arrowhead poking out of a stroke's end. */
function arrowHead(g: CanvasRenderingContext2D, pts: Pt[], size: number): void {
  const a = pts[pts.length - 2], b = pts[pts.length - 1], ang = Math.atan2(b[1] - a[1], b[0] - a[0]);
  g.save(); g.translate(b[0], b[1]); g.rotate(ang);
  g.beginPath(); g.moveTo(size, 0); g.lineTo(-size * 0.3, -size * 0.75); g.lineTo(-size * 0.3, size * 0.75); g.closePath(); g.restore();
}

function drip(g: CanvasRenderingContext2D, x: number, y: number, len: number, wid: number): void {
  g.fillStyle = 'rgba(20,20,20,0.85)';
  g.fillRect(x - wid / 2, y, wid, len);
  g.beginPath(); g.arc(x, y + len, wid * 0.85, 0, TAU); g.fill();
}

/** Joined-up handwriting: narrow, tall, leaning, up and down with now and then a loop. */
const HAND_SHAPES: Pt[][] = [
  [[0.1, 0.45], [0.35, 0.4], [0.45, 1]],
  [[0.08, 0.45], [0.25, 0.42], [0.32, 1], [0.42, 0.45], [0.6, 0.42], [0.68, 1]],
  [[0.3, 0.3], [0.28, 0], [0.1, 0.25], [0.2, 1]],
  [[0.05, 0.55], [0.3, 0.45], [0.38, 0.75], [0.2, 1], [0.05, 0.8], [0.3, 0.5], [0.45, 1]],
  [[0.12, 1], [0.28, 0.5], [0.3, 1.3], [0.1, 1.38], [0.18, 1.1], [0.45, 1]],
  [[0.15, 1], [0.3, 0.42], [0.36, 1]],
  [[0.32, 0.45], [0.05, 0.62], [0.36, 0.95], [0.4, 1]],
];

/** Paints one piece into the box (x, y, w, h) on a transparent canvas. */
export function paintGraffiti(g: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, kind: GraffitiKind, r: () => number, drips = 4): void {
  g.save(); g.lineCap = 'round'; g.lineJoin = 'round';
  g.translate(x + w / 2, y + h / 2); g.rotate((r() - 0.5) * 0.1); g.translate(-x - w / 2, -y - h / 2);
  const ends: Pt[] = [];
  if (kind === 'hand') {
    const lines = r() < 0.5 ? 2 : 1, lh = h / (lines + 0.25), lw = Math.max(1.5, lh * 0.075);
    g.strokeStyle = INK; g.lineWidth = lw; g.fillStyle = INK;
    for (let l = 0; l < lines; l++) {
      const top = y + l * lh * 1.1 + lh * 0.1, base = top + lh * (0.75 - l * 0.12), H = base - top;
      const sl = H * 0.32, X = (u: number, v: number) => u + ((base - v) / H) * sl;
      const start = x + l * w * 0.06 + lw, end = x + w * (l ? 0.85 : 0.95) - H * 0.4;
      let px = start, pts: Pt[] = [[X(px, base), base]], first: Pt | null = null;
      const strokes: Pt[][] = [];
      while (px < end) {
        const sh = HAND_SHAPES[Math.floor(r() * HAND_SHAPES.length)], k = 0.8 + r() * 0.5, jy = (r() - 0.5) * 0.08;
        for (const [u, v] of sh) { const vy = base - (1 - v) * H * (v < 0.35 ? 1 : 0.8 + jy); pts.push([X(px + u * H * k, vy), vy]); }
        if (!first) first = pts[2];
        px += sh[sh.length - 1][0] * H * k;
        if (r() < 0.14 && px < end - H) { strokes.push(pts); px += H * 0.18; pts = [[X(px, base), base]]; }
      }
      strokes.push(pts);
      for (const st of strokes) { strokePath(g, st); g.stroke(); }
      if (r() < 0.6) { // a t-bar across it
        const tx = start + (end - start) * (0.3 + r() * 0.5), ty = base - H * 0.62;
        g.beginPath(); g.moveTo(X(tx - H * 0.15, ty), ty); g.lineTo(X(tx + H * 0.35, ty - H * 0.05), ty - H * 0.05); g.stroke();
      }
      // The swash thrown back under the line.
      const last = pts[pts.length - 1];
      g.beginPath(); g.moveTo(last[0], last[1]); g.quadraticCurveTo(last[0] + lh * 0.25, base + lh * 0.12, x + l * w * 0.06 + (end - x) * 0.25, base + lh * 0.1); g.stroke();
      ends.push([last[0], last[1] + lw]);
      if (!l && first && r() < 0.5) { // a little crown over the first letter
        const cx = first[0], cy = top - lh * 0.06, s2 = lh * 0.14;
        g.beginPath(); g.moveTo(cx - s2, cy); g.lineTo(cx - s2, cy - s2); g.lineTo(cx - s2 / 2, cy - s2 * 0.5); g.lineTo(cx, cy - s2 * 1.2); g.lineTo(cx + s2 / 2, cy - s2 * 0.5); g.lineTo(cx + s2, cy - s2); g.lineTo(cx + s2, cy); g.closePath(); g.stroke();
      }
    }
  } else {
    const thin = kind === 'wild', core = h * (thin ? 0.12 : 0.2), edge = h * (thin ? 0.035 : 0.05);
    const word = graffitiWord(r, x + core, y + core + edge, w - core * 2.6, h - core * 2.2 - edge * 2, { overlap: thin ? 0.72 : 0.62, slant: 0.2 });
    const block = kind === 'block', rim = block ? PAINT : INK;
    const each = (gl: Pt[][]) => { for (const st of gl) { strokePath(g, st); g.stroke(); } };
    if (!block) { // the 3-D shadow: the whole word again, down and to the right, in black
      g.save(); g.translate(core * 0.35, core * 0.3); g.strokeStyle = INK; g.lineWidth = core + edge * 2;
      word.forEach(each);
      g.restore();
    }
    const grad = g.createLinearGradient(0, y, 0, y + h);
    grad.addColorStop(0, block ? '#2a2a2a' : '#ffffff'); grad.addColorStop(1, block ? '#050505' : '#c9c7c0');
    // Letter by letter, the rim then the core, each over the one before.
    word.forEach((gl, k) => {
      if (block) { g.strokeStyle = INK; g.lineWidth = core + edge * 4; each(gl); }
      g.strokeStyle = rim; g.lineWidth = core + edge * 2; each(gl);
      if (thin && r() < 0.6) { g.fillStyle = INK; arrowHead(g, gl[Math.floor(r() * gl.length)], core * 1.6); g.fill(); }
      g.strokeStyle = grad; g.lineWidth = core; each(gl);
      if (thin && k % 2) { // a cut across it
        const st = gl[0], m = st[Math.floor(st.length / 2)];
        g.strokeStyle = INK; g.lineWidth = Math.max(1, edge * 0.8);
        g.beginPath(); g.moveTo(m[0] - core * 0.7, m[1] - core * 0.2); g.lineTo(m[0] + core * 0.7, m[1] + core * 0.2); g.stroke();
      }
      for (const st of gl) if (r() < 0.5) { const p = st.reduce((a, b) => (b[1] > a[1] ? b : a)); ends.push([p[0], p[1] + core / 2 + edge * (block ? 2 : 1)]); }
    });
    // Shine.
    g.fillStyle = block ? 'rgba(245,243,236,0.9)' : 'rgba(140,140,136,0.55)';
    const shines = 3 + Math.floor(r() * 3);
    for (let i = 0; i < shines; i++) {
      const st = word[Math.floor(r() * word.length)][0], p = st[Math.floor(r() * st.length)];
      g.beginPath(); g.ellipse(p[0] - core * 0.15, p[1] - core * 0.15, core * 0.18, core * 0.07, -0.6, 0, TAU); g.fill();
    }
    if (!block) { // a sparkle or two at the corners, white rimmed black
      const n = 1 + Math.floor(r() * 2);
      for (let i = 0; i < n; i++) {
        const sx = x + w * (r() < 0.5 ? 0.04 + r() * 0.1 : 0.86 + r() * 0.1), sy = y + h * (0.05 + r() * 0.2), s = core * (0.6 + r() * 0.4), q = s * 0.22;
        g.beginPath(); g.moveTo(sx, sy - s); g.lineTo(sx + q, sy - q); g.lineTo(sx + s, sy); g.lineTo(sx + q, sy + q); g.lineTo(sx, sy + s); g.lineTo(sx - q, sy + q); g.lineTo(sx - s, sy); g.lineTo(sx - q, sy - q); g.closePath();
        g.fillStyle = PAINT; g.fill(); g.strokeStyle = INK; g.lineWidth = Math.max(1, edge * 0.7); g.stroke();
      }
    }
  }
  g.restore();
  for (let i = 0; i < drips && ends.length; i++) {
    const [ex, ey] = ends[Math.floor(r() * ends.length)];
    drip(g, ex + (r() - 0.5) * 4, ey, h * (0.08 + r() * 0.3), Math.max(1.5, h * 0.012));
  }
}
