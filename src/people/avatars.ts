import type { Character } from './characters';

// Which Rocketbox avatar (bake-avatars.mjs, bodyMesh.ts AvatarShape) each kind of person is drawn
// as: the one whose clothes are nearest theirs (ISSUES P19). The avatar's photographed clothes are
// recoloured to the person's own (figures.ts avatarMaterial), and their hats and what they carry go
// on as before; so a delivery rider is the man in the work shirt, in yellow, with a helmet on.
// Without the avatars (or for anyone not listed) people are drawn as before, from the painted parts.

const AVATAR_OF: Record<string, string> = {
  hero: 'm10',
  // Men.
  officeMan: 'mshirt', middleMan: 'mshirt', drunk: 'mshirt', chef: 'mshirt', pajamaUncle: 'mshirt', hanfuBoy: 'mshirt',
  suitMan: 'mbiz', suitShorts: 'mbiz',
  youngMan: 'm09', boss: 'm09', studentBoy: 'm09', pupil: 'm09', boyKid: 'm09',
  collegeBoy: 'mhood', singer: 'mhood', dogGuy: 'mhood',
  coder: 'mrider', riderY: 'mrider', riderB: 'mrider', deliveryWalker: 'mrider', dancer: 'mrider',
  courier: 'mwork', worker: 'mwork', photographer: 'mwork',
  guard: 'mguard', warden: 'mguard', police: 'mguard',
  gymGuy: 'msport', baller: 'msport', shirtless: 'msport',
  grandpa: 'mshorts', touristMan: 'mshorts', foreigner: 'mshorts', bellyUncle: 'mshorts',
  taichi: 'mold', cadre: 'mold', fisher: 'mold', boatman: 'mold', monk: 'mold', teaUncle: 'mold', birdUncle: 'mold', longJohns: 'mold', backwards: 'mold',
  // Women.
  auntie: 'fauntie', sweeper: 'fauntie', granny: 'fauntie', flowerGranny: 'fauntie', boatwoman: 'fauntie', elderCouple: 'fauntie', dogAuntie: 'fauntie',
  officeWoman: 'fskirt', hanfuGirl: 'fskirt', pingtan: 'fskirt', qipaoLady: 'fskirt', touristWoman: 'fskirt', crossdresser: 'fskirt',
  careerWoman: 'fbiz',
  fashionAuntie: 'fblazer', shopGirl: 'fblazer', mom: 'fblazer',
  influencer: 'f03',
  collegeGirl: 'f12', artStudent: 'f12', studentGirl: 'f12', girlKid: 'f12', teenGirl: 'f12',
  danceAuntie: 'fcasual', foreignerW: 'fcasual', barista: 'fcasual', sunAuntie: 'fcasual', guide: 'fcasual',
  runner: 'fsport',
  doctor: 'fnurse', nurse: 'fnurse',
  // 瑞光塔's woman (ISSUES B197): the long-haired head, recoloured red all over.
  ruiguangLady: 'fskirt',
};

/** The avatar a kind of person is drawn as, or null. */
export function avatarFor(ch: Character): string | null {
  return ch.avatarId ?? AVATAR_OF[ch.id] ?? null;
}

/**
 * The colours an avatar is dressed in for a kind of person (sRGB): top, bottom, shoes, hair. A long
 * gown or a qipao (whose 'bottom' is the robe's own) is all the top's colour.
 */
export function avatarColours(ch: Character): [string, string, string, string] {
  const gown = (ch.bottom === 'longskirt' || ch.bottom === 'pencil') && ch.bottomColor.toLowerCase() === '#ffffff';
  return [ch.top.c, gown ? ch.top.c : ch.bottomColor, ch.shoeColor, ch.hairColor];
}
