/**
 * The buildings-and-materials batch (ISSUES B272, 12-19; the user: 「不要管我以前的裁决，用你的标准把质量做到极致」):
 * every change here behind a URL switch, the new look by default, `=0` (or the old value) for the old one, so a
 * picture can be taken both ways in one build. Read in one place so the atlas (facadeAtlas.ts), the facades' shader
 * (buildings.ts), the walls' dirt (realWalls.ts), the ground (surfaceDetail.ts) and the bridges (canals.ts) agree.
 */
const q = new URLSearchParams(typeof location === 'undefined' ? '' : location.search);
const on = (name: string) => q.get(name) !== '0';
const num = (name: string, now: number) => (q.has(name) ? Number(q.get(name)) : now);

export const BUILD_KNOB = {
  /** ① A pitched roof's gable ends closed (verge board along the rake), its eaves with thickness, a hip roof's eaves too (?rverge=0). */
  verge: on('rverge'),
  /** ① The eaves' edge a row of drip tiles and round cover-tile ends, cut out against the sky (?rdrip=0: a straight dark strip). */
  drip: on('rdrip'),
  /** ② Under the eaves rafters and the grey 望砖 between them, not one dark plane (?rrafter=0). */
  rafter: on('rrafter'),
  /** ② How much of the sky's light the eaves' underside keeps, against the other undersides' WALL_KNOB.soffit (?rrafterlift; 1 = as the others). */
  rafterLift: num('rrafterlift', 1.3),
  /** ③ The whitewash rows of the atlas without the hard-edged streaks restarting at every storey line (?rplaster=0: as before). */
  plaster: on('rplaster'),
  /** ④ An ordinary house's tiles: the multiplier over the 小青瓦 picture, a grey (?rtile=hex, as before a9abae). */
  tile: q.get('rtile') ? `#${q.get('rtile')!.replace('#', '')}` : '#c4c6c9',
  /** ④ Tiles one by one: some newer, some broken or sunk, moss in the pans near the eaves (?rtilevar=0). */
  tileVar: on('rtilevar'),
  /** ⑤ The paving's and the stone's block-to-block shade differences, a multiplier (?rpavetone; 1 as before). */
  paveTone: num('rpavetone', 0.35),
  /** ⑤ The pedestrian streets' granite slabs (观前街, Row.Tiles): their own shade multiplier, less damped than the rest,
   *  and their joints drawn dark and a centimetre wide, as gq_commons_08 shows (?rgrantone; 1 the old tones; B272 评审). */
  granTone: num('rgrantone', 0.6),
  /** ⑤ The joints between paving slabs dark, the slabs' faces polished and dirtied across the joints by world position (?rpavewear=0). */
  paveWear: on('rpavewear'),
  /** ⑥ The asphalt's and the lanes' concrete wear, patches and cracks, a multiplier (?rroadwear; 0 as before). */
  roadWear: num('rroadwear', 1),
  /** ⑦ The plinth (勒脚) with a sloped top, its height and grey by the house, damp and moss (?rplinth=0). */
  plinth: on('rplinth'),
  /** ⑧ How far the walls' dirt is from grey: mould green, runs tea-brown (?rwhue; 1 as before). */
  wallHue: num('rwhue', 2.2),
  /** ⑧ The whitewash come off with a lifted edge and a shadow under it (?rpeel=0). */
  peel: on('rpeel'),
  /** ⑨ Timber fronts with a grain, a sheen of oil paint, weathered grey at the foot (?rwood=0). */
  wood: on('rwood'),
  /** ⑩ 人民路's bridge decks laid in the road's own asphalt, their ends not a dark step across the road (?rdeck=0). */
  deck: on('rdeck'),
  /** ⑩ The 0.6 m of the deck's tarmac carried on over the street at a sloped end, over the seam (?rdeckstrip=0: the end face alone). */
  deckStrip: on('rdeckstrip'),
};

/**
 * The shader parts of this batch at run time (1 on, 0 off), for timing them against themselves in one page
 * (`window.__buildFx`, scratchpad ab3.js `js:`): the tiles one by one, the paving's wear, the timber, the roads' wear,
 * the eaves' and plinths' marked faces. The atlas, the colours and the geometry are fixed at load.
 */
export const BUILD_FX = { value: 1 };
if (typeof window !== 'undefined') (window as unknown as { __buildFx: typeof BUILD_FX }).__buildFx = BUILD_FX;
