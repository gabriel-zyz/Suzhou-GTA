// Lists of osmGrounds.mjs (a part of the build, scripts/gen/): data only. The part imports them; they are part of the
// generator's code (meta.build.code) like any import.

// ----- 丁3：OSM 的球场、操场、停车场 (ISSUES B189) -----
// OSM pitches, tracks and car parks in the old town that came out as bare ground against a street (the empty-frontage
// scan, 丁3 11-24), none in a landmark's range: [OSM way, what, note]. In each, the largest rectangle clear of the
// buildings, the streets and their pavements, the water and the lawns is found when the map is made (no house is
// cleared for it); too small, and the site is left as it is.
//   pitch: a football pitch (civic.courts kind 1); court: a hard court (kind 0, blue); parking: an asphalt lot,
//   bays in rows along its long side with a 6 m aisle, cars in some of them.
export const OSM_GROUNDS = [
  ['w837593210', 'pitch', 'OSM leisure=pitch sport=soccer, 十全街北 (293,-284)'],
  // (OSM leisure=track at 景范中学: the compact map leaves no room for an oval between its school blocks, so a court.)
  ['w915318268', 'court', 'OSM leisure=track, 景范中学 (-349,264)'],
  ['w538198320', 'parking', 'OSM amenity=parking (-107,198)'],
  // (w442705691 (184,55) left out: half of it is a tiled square already, the bays came out painted on the tiles, 丁3 blind look.)
  ['w560425568', 'parking', 'OSM amenity=parking (-68,-262)'],
  ['w442009794', 'parking', 'OSM amenity=parking (582,601)'],
];
