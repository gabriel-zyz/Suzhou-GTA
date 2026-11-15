// The sweep grid's cells and which of them are through (docs/sweep.md), shared by the generator (build-mini, roadCheck,
// frontageCheck) and the checks (sweepGate, frontageLint, roadLint, surfaceDiff). Its own file so the generator does not
// import sweepGate: buildStamp.mjs hashes the generator's code apart from the checks' (CHECK_ONLY), and a check edited no
// longer makes the compact map stale (ISSUES T54).

import { readFileSync } from 'node:fs';
import { join } from 'node:path';

/** The grid (grid-sweep.mjs): 500 m cells of the real map, columns A–H west to east, rows 1–10 north to south. */
const CELL = 500, X0 = -2000, Y0 = -2550;
export const COLS = 'ABCDEFGH', ROWS = 10;
/** The cell's box in core metres: [x0, y0, x1, y1]. */
export function cellBox(id) {
  const col = COLS.indexOf(id[0].toUpperCase()), row = +id.slice(1);
  if (col < 0 || !(row >= 1 && row <= ROWS)) throw new Error(`没有 ${id} 这一格（A–H 列，1–10 行）`);
  const x0 = X0 + col * CELL, y1 = Y0 + (ROWS - row + 1) * CELL;
  return [x0, y1 - CELL, x0 + CELL, y1];
}

/** sweep.md 进度表里扫完（✓）的格：格号、日期、条目号。 */
export function sweptCells(root) {
  const md = readFileSync(join(root, 'docs/sweep.md'), 'utf8');
  const out = [];
  for (const line of md.split('\n')) {
    const c = line.split('|').map((s) => s.trim());
    if (!/^[A-H]\d+$/.test(c[1] ?? '') || c[8] !== '✓') continue;
    out.push({ id: c[1], date: c[9], refs: [...new Set((c[10].split(/[：:]/)[0].match(/[BR]\d+/g) ?? []))] });
  }
  return out;
}
