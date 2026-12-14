import * as THREE from 'three';
import type { HairKind, HatKind, PropKind, ShoeKind } from './body';

// Who walks the old town: the player and the kinds of people on the streets,
// each with clothes painted into shared texture atlases (see figures.ts).

export type Role = 'walk' | 'rider' | 'rower';
export type Bottom = 'pants' | 'wide' | 'shorts' | 'skirt' | 'longskirt' | 'pencil';
export type Sleeve = 'long' | 'short' | 'none' | 'wide';
/** What the hands are doing; most show a carried thing (see HOLD_PROP). */
export type Hold =
  | 'phone' | 'selfie' | 'fan' | 'umbrella' | 'basket' | 'briefcase' | 'handbag' | 'shopping' | 'cane' | 'coffee' | 'tea'
  | 'tanghulu' | 'flowers' | 'broom' | 'parcel' | 'rod' | 'foldfan' | 'flag' | 'birdcage' | 'clutch' | 'ball' | 'behind'
  | 'beer' | 'melon' | 'leash' | 'clap' | 'takeout';

export const HOLD_PROP: Record<Hold, PropKind | null> = {
  phone: 'phone', selfie: 'phone', fan: 'fan', umbrella: 'umbrella', basket: 'basket', briefcase: 'briefcase', handbag: 'handbag',
  shopping: 'shopping', cane: 'cane', coffee: 'coffee', tea: 'tea', tanghulu: 'tanghulu', flowers: 'flowers', broom: 'broom',
  parcel: 'parcel', rod: 'rod', foldfan: 'foldfan', flag: 'flag', birdcage: 'birdcage', clutch: 'clutch', ball: 'ball', behind: null,
  beer: 'beer', melon: 'melon', leash: null, clap: null, takeout: 'takeout',
};

type TopPattern =
  | 'tee' | 'polo' | 'shirt' | 'plaidShirt' | 'floral' | 'tank' | 'sport' | 'jersey' | 'rider' | 'vest' | 'hanfu' | 'robe' | 'monk'
  | 'uniform' | 'pupil' | 'dress' | 'workJacket' | 'security' | 'chef' | 'qipao' | 'mandarin' | 'cardigan' | 'hoodie' | 'sweater'
  | 'fishvest' | 'bluePrint' | 'whitecoat' | 'warden' | 'apron' | 'suit' | 'blazer' | 'pajama' | 'denimJacket' | 'bomber' | 'blouse' | 'shopVest'
  | 'bare' | 'tropical';

export interface Top {
  p: TopPattern;
  c: string;
  c2?: string;
  c3?: string;
  text?: string;
  tucked?: boolean;
  tie?: string;
  lanyard?: boolean;
  rolled?: boolean;
}

/** Cloth on the arms and legs: grey textures tinted per person, or coloured patterns drawn as they are. */
export type FabricKind =
  | 'plain' | 'denim' | 'pleat' | 'floral' | 'plaid' | 'stripes' | 'hanfuSkirt' | 'cuff' | 'qipao' | 'houndstooth' | 'pajama'
  | 'bluePrint' | 'sunsleeve' | 'band' | 'sideStripe' | 'hem' | 'hairy' | 'tropical' | 'skin';
export interface Fabric { k: FabricKind; c?: string; c2?: string }
export const TINTED: FabricKind[] = ['plain', 'denim', 'pleat', 'hairy', 'skin'];
/** Bare arms and legs: white, tinted with the skin colour, with the muscles painted in. */
export const SKIN_FABRIC: Fabric = { k: 'skin' };

export interface Face {
  stubble?: boolean;
  wrinkles?: boolean;
  lips?: string;
  brows?: 'thick' | 'thin';
  blush?: boolean;
  mustache?: boolean;
  eyes?: string;
  liner?: boolean;
  /** Red in the face (had a few). */
  flush?: boolean;
  /** How they look (docs/art-style.html EXPR); by default picked from the id. */
  expr?: Expr;
}
export type Expr = 'calm' | 'smile' | 'talk' | 'frown' | 'tired' | 'smirk';

export interface Character {
  id: string;
  name: string;
  sex: 'm' | 'f';
  /** 'kid' and 'teen' are minors, who never appear in the town (isMinor). */
  age: 'kid' | 'teen' | 'young' | 'adult' | 'old';
  scale: number;
  build?: 'thin' | 'stout' | 'belly';
  /** Extra sideways scale on top of the build (the player is a little solid). */
  wide?: number;
  skin: string;
  hair: HairKind;
  hairColor: string;
  hat?: HatKind;
  hatColor?: string;
  face?: Face;
  top: Top;
  sleeve: Sleeve;
  sleeveColor: string;
  sleeveFabric?: Fabric;
  /** Forearms in something else: 防晒袖套 sun sleeves. */
  forearm?: { color: string; fabric?: Fabric };
  bottom: Bottom;
  bottomColor: string;
  bottomFabric?: Fabric;
  /** Bare legs or tights below a skirt or shorts (default: skin), and their texture (hairy legs). */
  legColor?: string;
  legFabric?: Fabric;
  shoe: ShoeKind;
  shoeColor: string;
  /** Drawn as an avatar but with the painted hair (body.ts hairShape) over its own: 瑞光塔's woman, her hair down her back (ISSUES B197). */
  hairOver?: boolean;
  hold?: Hold;
  props?: PropKind[];
  /** Colours of carried things (white parts of the prop take it). */
  tints?: Partial<Record<PropKind, string>>;
  /** How often each role picks this person (default: walking, 1). */
  roles?: Partial<Record<Role, number>>;
  /** Walks unsteadily (drunk), backwards for exercise, or runs everywhere (late with an order). */
  gait?: 'drunk' | 'backward' | 'run';
  /** Colour of the insulated delivery box (外卖箱) on the back of their scooter, when riding. */
  box?: string;
  /** Dances with both hands off the handlebars when riding. */
  dance?: boolean;
  /** Out with a dog on a lead (the left hand). */
  dog?: 'shiba' | 'bichon';
  /** Explicit Rocketbox avatar id (bake-avatars.mjs), overriding avatars.ts default lookup. */
  avatarId?: string;
  /** Keep the Rocketbox avatar's native photographed colours (shirts, ties, stripes, badges) without recolouring. */
  nativeColors?: boolean;
}

// ---------- palette ----------
const SKIN = { fair: '#ecc9a9', light: '#e2b894', mid: '#d9a880', warm: '#c99470', tan: '#b88560', pink: '#f0cdb8', dark: '#8a5a3c' };
// Black hair is a deep brown in daylight, not a hole (ISSUES B95; was #17130f / #2a1e17).
const HAIR = { black: '#2a211b', dark: '#3a2b22', brown: '#4a3326', dyed: '#6b4630', grey: '#8f8b86', white: '#d6d2ca', blond: '#c9a35e', wine: '#5a2a2e' };
const BLACK = '#25272b', NAVY = '#2b3a54', GREY = '#767b80', KHAKI = '#a39478';

/**
 * The player (docs/art-style.html, 主角): back in Suzhou after years away from old enemies. A 板寸
 * crew cut, gold aviators with orange-red mirrored lenses, a black short-sleeved shirt printed with
 * big green leaves, palm fronds and cream lotus flowers worn loose over off-white (米白) trousers.
 */
export const HERO: Character = {
  id: 'hero', name: '主角', sex: 'm', age: 'adult', scale: 1.0, wide: 1.05, skin: '#d8a67f', hair: 'crew', hairColor: HAIR.black,
  face: { brows: 'thick', expr: 'smirk' },
  top: { p: 'tropical', c: '#141517' }, sleeve: 'short', sleeveColor: '#ffffff', sleeveFabric: { k: 'tropical' },
  bottom: 'pants', bottomColor: '#d6ccb4', shoe: 'sneaker', shoeColor: '#e9e7e1', props: ['aviators'], roles: { walk: 0 },
};

export const PEOPLE: Character[] = [
  { id: 'auntie', name: '买菜阿姨', sex: 'f', age: 'adult', scale: 0.93, build: 'stout', skin: SKIN.mid, hair: 'perm', hairColor: HAIR.dark, face: { wrinkles: true, lips: '#a5545a' },
    top: { p: 'floral', c: '#6e3346', c2: '#f3e6ea', c3: '#e2b224' }, sleeve: 'short', sleeveColor: '#ffffff', sleeveFabric: { k: 'floral', c: '#6e3346', c2: '#f3e6ea' },
    bottom: 'pants', bottomColor: BLACK, shoe: 'leather', shoeColor: '#2a2624', hold: 'basket', roles: { walk: 3, rider: 0.6 } },
  { id: 'grandpa', name: '摇蒲扇的大爷', sex: 'm', age: 'old', scale: 0.95, build: 'thin', skin: SKIN.tan, hair: 'bald', hairColor: HAIR.grey, face: { wrinkles: true },
    top: { p: 'tank', c: '#eeebe2' }, sleeve: 'none', sleeveColor: SKIN.tan, bottom: 'shorts', bottomColor: GREY, shoe: 'cloth', shoeColor: '#1e1e1e', hold: 'fan', tints: { fan: '#d8c08a' }, roles: { walk: 2 } },
  { id: 'riderY', name: '外卖骑手', sex: 'm', age: 'young', scale: 1.0, skin: SKIN.warm, hair: 'short', hairColor: HAIR.black, hat: 'helmet', hatColor: '#e2b224', face: { stubble: true },
    top: { p: 'rider', c: '#e2b224' }, sleeve: 'long', sleeveColor: '#ffffff', sleeveFabric: { k: 'band', c: '#e2b224' }, bottom: 'pants', bottomColor: BLACK, shoe: 'sneaker', shoeColor: '#2a2b2e',
    hold: 'takeout', tints: { takeout: '#f0c22e' }, gait: 'run', box: '#f2c230', roles: { walk: 1.2, rider: 12 } },
  { id: 'riderB', name: '外卖骑手（蓝）', sex: 'm', age: 'young', scale: 1.02, skin: SKIN.mid, hair: 'short', hairColor: HAIR.black, hat: 'helmet', hatColor: '#2f78c8',
    top: { p: 'rider', c: '#2f78c8' }, sleeve: 'long', sleeveColor: '#ffffff', sleeveFabric: { k: 'band', c: '#2f78c8' }, bottom: 'pants', bottomColor: NAVY, shoe: 'sneaker', shoeColor: '#2a2b2e',
    hold: 'takeout', tints: { takeout: '#3d86d6' }, gait: 'run', box: '#2f78c8', roles: { walk: 1, rider: 10 } },
  { id: 'hanfuGirl', name: '汉服游客', sex: 'f', age: 'young', scale: 0.94, skin: SKIN.fair, hair: 'bun', hairColor: HAIR.black, face: { lips: '#b23b3f', blush: true, liner: true },
    top: { p: 'hanfu', c: '#ece7dc', c2: '#7d9bab', c3: '#a84e5a' }, sleeve: 'wide', sleeveColor: '#ffffff', sleeveFabric: { k: 'cuff', c: '#ece7dc', c2: '#7d9bab' },
    bottom: 'longskirt', bottomColor: '#ffffff', bottomFabric: { k: 'hanfuSkirt', c: '#7d9bab', c2: '#a84e5a' }, shoe: 'cloth', shoeColor: '#efe9e0', hold: 'umbrella', tints: { umbrella: '#b5463a' }, roles: { walk: 1.2 } },
  { id: 'hanfuBoy', name: '汉服男生', sex: 'm', age: 'young', scale: 1.0, skin: SKIN.light, hair: 'bun', hairColor: HAIR.black,
    top: { p: 'robe', c: '#3e5f55', c2: '#d8cfb8', c3: '#1e1f22' }, sleeve: 'wide', sleeveColor: '#ffffff', sleeveFabric: { k: 'cuff', c: '#3e5f55', c2: '#2e463f' },
    bottom: 'longskirt', bottomColor: '#ffffff', bottomFabric: { k: 'hem', c: '#3e5f55', c2: '#2e463f' }, shoe: 'boot', shoeColor: '#1e1f22', hold: 'foldfan', roles: { walk: 0.5 } },
  { id: 'officeMan', name: '上班族', sex: 'm', age: 'adult', scale: 1.02, skin: SKIN.light, hair: 'sidepart', hairColor: HAIR.black,
    top: { p: 'shirt', c: '#eef0f2', c2: '#9fb4d4', tie: '#8e2a33', lanyard: true, tucked: true }, sleeve: 'long', sleeveColor: '#eef0f2',
    bottom: 'pants', bottomColor: NAVY, shoe: 'leather', shoeColor: '#1b1b1d', hold: 'briefcase', props: ['glasses'], roles: { walk: 3, rider: 1.5 } },
  { id: 'officeWoman', name: '白领女士', sex: 'f', age: 'adult', scale: 0.95, skin: SKIN.fair, hair: 'bob', hairColor: HAIR.dark, face: { lips: '#b9555f', liner: true },
    top: { p: 'blouse', c: '#efe6dc', c2: '#c9b9a6', tucked: true }, sleeve: 'long', sleeveColor: '#efe6dc',
    bottom: 'skirt', bottomColor: '#4a4d52', legColor: '#d9b79c', shoe: 'heel', shoeColor: '#1b1b1d', hold: 'coffee', props: ['satchel'], tints: { satchel: '#7a4b35' }, roles: { walk: 2.5, rider: 1 } },
  { id: 'studentGirl', name: '中学生（女）', sex: 'f', age: 'teen', scale: 0.9, skin: SKIN.fair, hair: 'ponytail', hairColor: HAIR.black, face: { blush: true },
    top: { p: 'uniform', c: '#f4f4f2', c2: '#2e5aa3' }, sleeve: 'long', sleeveColor: '#2e5aa3',
    bottom: 'pants', bottomColor: '#ffffff', bottomFabric: { k: 'stripes', c: '#2e5aa3', c2: '#f4f4f2' }, shoe: 'sneaker', shoeColor: '#f2f2f0', props: ['backpack'], tints: { backpack: '#c6505a' }, roles: { walk: 2.5 } },
  { id: 'studentBoy', name: '中学生（男）', sex: 'm', age: 'teen', scale: 0.96, skin: SKIN.light, hair: 'short', hairColor: HAIR.black,
    top: { p: 'uniform', c: '#f4f4f2', c2: '#2e5aa3' }, sleeve: 'long', sleeveColor: '#2e5aa3',
    bottom: 'pants', bottomColor: '#ffffff', bottomFabric: { k: 'stripes', c: '#2e5aa3', c2: '#f4f4f2' }, shoe: 'sneaker', shoeColor: '#2a2b2e', hold: 'phone', props: ['backpack'], tints: { backpack: '#2b2f38' }, roles: { walk: 2.5, rider: 1 } },
  { id: 'pupil', name: '小学生', sex: 'm', age: 'kid', scale: 0.68, skin: SKIN.light, hair: 'short', hairColor: HAIR.black, hat: 'cap', hatColor: '#f0c419', face: { blush: true },
    top: { p: 'pupil', c: '#f6f6f2', c2: '#d42a2a', tucked: true }, sleeve: 'short', sleeveColor: '#f6f6f2', bottom: 'shorts', bottomColor: '#2b3a5c', shoe: 'sneaker', shoeColor: '#f2f2f0', props: ['backpack'], tints: { backpack: '#3d7ac7' }, roles: { walk: 1.5 } },
  { id: 'girlKid', name: '小女孩', sex: 'f', age: 'kid', scale: 0.62, skin: SKIN.fair, hair: 'pigtails', hairColor: HAIR.black, face: { blush: true },
    top: { p: 'dress', c: '#f2a7b8', c2: '#ffffff', text: 'collar' }, sleeve: 'short', sleeveColor: '#f2a7b8', bottom: 'skirt', bottomColor: '#f2a7b8', shoe: 'sandal', shoeColor: '#e05a74', hold: 'tanghulu', roles: { walk: 1.2 } },
  { id: 'boyKid', name: '小男孩', sex: 'm', age: 'kid', scale: 0.64, skin: SKIN.mid, hair: 'buzz', hairColor: HAIR.black, face: { blush: true },
    top: { p: 'tee', c: '#f2c230', c2: '#2b5fa8', text: '★' }, sleeve: 'short', sleeveColor: '#f2c230', bottom: 'shorts', bottomColor: '#4f6488', bottomFabric: { k: 'denim' }, shoe: 'sneaker', shoeColor: '#3a6fc0', roles: { walk: 1.2 } },
  { id: 'courier', name: '快递员', sex: 'm', age: 'adult', scale: 1.0, skin: SKIN.warm, hair: 'short', hairColor: HAIR.black, hat: 'cap', hatColor: '#2f3236', face: { stubble: true },
    top: { p: 'workJacket', c: '#34373c', c2: '#c8352e' }, sleeve: 'long', sleeveColor: '#34373c', bottom: 'pants', bottomColor: '#2a2c30', shoe: 'sneaker', shoeColor: '#1f2023', hold: 'parcel', roles: { walk: 1.2, rider: 2 } },
  { id: 'sweeper', name: '环卫工', sex: 'f', age: 'old', scale: 0.92, skin: SKIN.tan, hair: 'short', hairColor: HAIR.dark, hat: 'sunhat', hatColor: '#d8c08a', face: { wrinkles: true },
    // (A yellow-green reflective vest over a dark green top, as on the cleaner riding her three-wheeler down 十全街: 全景 2022; ISSUES B62 P35.)
    top: { p: 'vest', c: '#bfcf3c', c2: '#3c5a42' }, sleeve: 'long', sleeveColor: '#3c5a42', bottom: 'pants', bottomColor: '#3f4a44', shoe: 'cloth', shoeColor: '#2a2a2a', hold: 'broom', roles: { walk: 1 } },
  { id: 'guard', name: '保安', sex: 'm', age: 'adult', scale: 1.0, skin: SKIN.mid, hair: 'short', hairColor: HAIR.black, hat: 'guard', hatColor: '#2b3346',
    top: { p: 'security', c: '#2b3346', c2: '#c9ccd2', tucked: true }, sleeve: 'long', sleeveColor: '#2b3346', bottom: 'pants', bottomColor: '#232a3a', shoe: 'leather', shoeColor: '#121214', hold: 'behind', roles: { walk: 1 } },
  { id: 'chef', name: '厨师', sex: 'm', age: 'adult', scale: 1.0, build: 'belly', skin: SKIN.mid, hair: 'short', hairColor: HAIR.black, hat: 'chef', hatColor: '#f6f5f0',
    top: { p: 'chef', c: '#f6f5f0', c2: '#2a2a2a' }, sleeve: 'long', sleeveColor: '#f6f5f0', bottom: 'pants', bottomColor: '#ffffff', bottomFabric: { k: 'houndstooth' }, shoe: 'leather', shoeColor: '#121214', roles: { walk: 0.6 } },
  { id: 'pingtan', name: '评弹艺人', sex: 'f', age: 'adult', scale: 0.95, skin: SKIN.fair, hair: 'bun', hairColor: HAIR.black, face: { lips: '#b23b3f', liner: true },
    top: { p: 'qipao', c: '#6d8fa6', c2: '#e9e4d8', c3: '#3b4f60' }, sleeve: 'short', sleeveColor: '#ffffff', sleeveFabric: { k: 'qipao', c: '#6d8fa6', c2: '#e9e4d8' },
    bottom: 'pencil', bottomColor: '#ffffff', bottomFabric: { k: 'qipao', c: '#6d8fa6', c2: '#e9e4d8' }, legColor: '#e6c3a7', shoe: 'heel', shoeColor: '#2a2a2e', hold: 'foldfan', roles: { walk: 0.5 } },
  { id: 'qipaoLady', name: '旗袍女士', sex: 'f', age: 'adult', scale: 0.96, skin: SKIN.light, hair: 'bun', hairColor: HAIR.dark, face: { lips: '#a8323a', liner: true },
    top: { p: 'qipao', c: '#8e2a33', c2: '#d9b25a', c3: '#5a1a20' }, sleeve: 'short', sleeveColor: '#ffffff', sleeveFabric: { k: 'qipao', c: '#8e2a33', c2: '#d9b25a' },
    bottom: 'pencil', bottomColor: '#ffffff', bottomFabric: { k: 'qipao', c: '#8e2a33', c2: '#d9b25a' }, legColor: '#dcb495', shoe: 'heel', shoeColor: '#1b1b1d', hold: 'handbag', tints: { handbag: '#f0ebe0' }, roles: { walk: 0.7 } },
  { id: 'taichi', name: '打太极的大爷', sex: 'm', age: 'old', scale: 0.96, skin: SKIN.warm, hair: 'short', hairColor: HAIR.white, face: { wrinkles: true },
    top: { p: 'mandarin', c: '#f2efe6', c2: '#c9c2b0' }, sleeve: 'long', sleeveColor: '#f2efe6', bottom: 'wide', bottomColor: '#f2efe6', shoe: 'cloth', shoeColor: '#1e1e1e', roles: { walk: 1 } },
  { id: 'granny', name: '拄拐的老奶奶', sex: 'f', age: 'old', scale: 0.88, build: 'thin', skin: SKIN.mid, hair: 'perm', hairColor: HAIR.white, face: { wrinkles: true },
    top: { p: 'cardigan', c: '#8a7262', c2: '#d9cfc0' }, sleeve: 'long', sleeveColor: '#8a7262', bottom: 'pants', bottomColor: '#3a3a3e', shoe: 'cloth', shoeColor: '#1e1e1e', hold: 'cane', props: ['glasses'], roles: { walk: 1.2 } },
  { id: 'danceAuntie', name: '跳广场舞的阿姨', sex: 'f', age: 'adult', scale: 0.93, skin: SKIN.mid, hair: 'perm', hairColor: HAIR.dyed, face: { lips: '#c23b4a', wrinkles: true },
    top: { p: 'tee', c: '#c23b3b', c2: '#e8c35a', text: '舞' }, sleeve: 'short', sleeveColor: '#c23b3b', bottom: 'pants', bottomColor: BLACK, shoe: 'sneaker', shoeColor: '#f2f2f0', hold: 'fan', tints: { fan: '#d9382f' }, roles: { walk: 1.5, rider: 0.5 } },
  { id: 'touristMan', name: '游客（男）', sex: 'm', age: 'adult', scale: 1.0, skin: SKIN.light, hair: 'short', hairColor: HAIR.black, hat: 'cap', hatColor: '#b8333a',
    top: { p: 'tee', c: '#f2f1ec', c2: '#3b6e9e', text: '苏州' }, sleeve: 'short', sleeveColor: '#f2f1ec', bottom: 'shorts', bottomColor: KHAKI, shoe: 'sneaker', shoeColor: '#8e9298', props: ['backpack', 'camera'], tints: { backpack: '#3a4250' }, roles: { walk: 2.5 } },
  { id: 'touristWoman', name: '游客（女）', sex: 'f', age: 'young', scale: 0.95, skin: SKIN.fair, hair: 'long', hairColor: HAIR.brown, hat: 'sunhat', hatColor: '#e3cf9c', face: { lips: '#c45a63' },
    top: { p: 'dress', c: '#f3efe3', c2: '#6c9bc7' }, sleeve: 'none', sleeveColor: SKIN.fair, bottom: 'skirt', bottomColor: '#ffffff', bottomFabric: { k: 'floral', c: '#f3efe3', c2: '#6c9bc7' },
    shoe: 'sandal', shoeColor: '#c9a27a', hold: 'phone', props: ['sunglasses'], roles: { walk: 2.5 } },
  { id: 'foreigner', name: '外国游客', sex: 'm', age: 'adult', scale: 1.07, skin: SKIN.pink, hair: 'short', hairColor: HAIR.blond, face: { stubble: true, eyes: '#4b6b8f' },
    top: { p: 'tee', c: '#8fb3cf', c2: '#ffffff' }, sleeve: 'short', sleeveColor: '#8fb3cf', bottom: 'shorts', bottomColor: '#8f8467', shoe: 'sandal', shoeColor: '#4a3a2c', hold: 'phone', props: ['backpack'], tints: { backpack: '#5e7a46' }, roles: { walk: 0.8 } },
  { id: 'foreignerW', name: '外国游客（女）', sex: 'f', age: 'young', scale: 1.0, skin: SKIN.dark, hair: 'ponytail', hairColor: HAIR.black, face: { lips: '#7a3a3a' },
    top: { p: 'tee', c: '#e8d9a8', c2: '#2b2b2b', text: 'SUZHOU' }, sleeve: 'short', sleeveColor: '#e8d9a8', bottom: 'pants', bottomColor: '#5a6a4a', shoe: 'sneaker', shoeColor: '#f2f2f0', props: ['sunglasses', 'tote'], tints: { tote: '#d8cdb5' }, roles: { walk: 0.5 } },
  { id: 'youngMan', name: '年轻男生', sex: 'm', age: 'young', scale: 1.01, skin: SKIN.light, hair: 'sidepart', hairColor: HAIR.dark,
    top: { p: 'tee', c: '#25272b', c2: '#d9d9d9', text: 'PLAY' }, sleeve: 'short', sleeveColor: '#25272b', bottom: 'pants', bottomColor: '#3d5577', bottomFabric: { k: 'denim' }, shoe: 'sneaker', shoeColor: '#f2f2f0', hold: 'coffee', roles: { walk: 2.5, rider: 1.5 } },
  { id: 'influencer', name: '网红女生', sex: 'f', age: 'young', scale: 0.96, skin: SKIN.fair, hair: 'long', hairColor: HAIR.black, face: { lips: '#c4404f', liner: true, blush: true },
    top: { p: 'tee', c: '#f6f5f1', tucked: true }, sleeve: 'short', sleeveColor: '#f6f5f1', bottom: 'wide', bottomColor: '#7d93b5', bottomFabric: { k: 'denim' }, shoe: 'sneaker', shoeColor: '#f2f2f0', hold: 'selfie', props: ['tote'], tints: { tote: '#e8dcc4' }, roles: { walk: 2 } },
  { id: 'collegeBoy', name: '大学生（男）', sex: 'm', age: 'young', scale: 1.02, skin: SKIN.light, hair: 'undercut', hairColor: HAIR.black,
    top: { p: 'hoodie', c: '#8a8f96', c2: '#f2f2f0', text: '1900' }, sleeve: 'long', sleeveColor: '#8a8f96', bottom: 'pants', bottomColor: '#202226', bottomFabric: { k: 'sideStripe', c: '#202226', c2: '#e6e6e6' }, shoe: 'sneaker', shoeColor: '#f2f2f0', props: ['backpack'], tints: { backpack: '#1f2228' }, roles: { walk: 2.5, rider: 1.5 } },
  { id: 'collegeGirl', name: '大学生（女）', sex: 'f', age: 'young', scale: 0.95, skin: SKIN.fair, hair: 'long', hairColor: HAIR.brown, face: { lips: '#b9555f', blush: true },
    top: { p: 'sweater', c: '#e9dfcc', c2: '#9b5a4a' }, sleeve: 'long', sleeveColor: '#e9dfcc', bottom: 'skirt', bottomColor: '#ffffff', bottomFabric: { k: 'plaid', c: '#5b3a36', c2: '#c9a27a' }, legColor: '#222222', shoe: 'boot', shoeColor: '#4a3226', props: ['tote'], tints: { tote: '#efe7d6' }, roles: { walk: 2.5 } },
  { id: 'coder', name: '程序员', sex: 'm', age: 'young', scale: 1.0, skin: SKIN.mid, hair: 'short', hairColor: HAIR.black,
    top: { p: 'plaidShirt', c: '#3d5f8a', c2: '#c8d3df' }, sleeve: 'long', sleeveColor: '#ffffff', sleeveFabric: { k: 'plaid', c: '#3d5f8a', c2: '#c8d3df' }, bottom: 'pants', bottomColor: KHAKI, shoe: 'sneaker', shoeColor: '#8e9298', props: ['glasses', 'backpack'], tints: { backpack: '#2a2d33' }, roles: { walk: 2, rider: 1.5 } },
  { id: 'gymGuy', name: '健身男', sex: 'm', age: 'young', scale: 1.04, skin: SKIN.warm, hair: 'buzz', hairColor: HAIR.black,
    top: { p: 'jersey', c: '#1f2124', c2: '#1f2124' }, sleeve: 'none', sleeveColor: SKIN.warm, bottom: 'pants', bottomColor: '#5d6168', bottomFabric: { k: 'sideStripe', c: '#5d6168', c2: '#1f2124' }, shoe: 'sneaker', shoeColor: '#d9372f', roles: { walk: 1 } },
  { id: 'runner', name: '跑步的女生', sex: 'f', age: 'young', scale: 0.95, skin: SKIN.light, hair: 'ponytail', hairColor: HAIR.dark, face: { blush: true },
    top: { p: 'sport', c: '#e7849a', c2: '#f4f4f2' }, sleeve: 'short', sleeveColor: '#f4f4f2', bottom: 'pants', bottomColor: '#1d1e22', shoe: 'sneaker', shoeColor: '#9fd0e6', roles: { walk: 1 } },
  { id: 'worker', name: '建筑工人', sex: 'm', age: 'adult', scale: 0.99, skin: SKIN.tan, hair: 'short', hairColor: HAIR.black, hat: 'hardhat', hatColor: '#e8b62a', face: { stubble: true },
    top: { p: 'workJacket', c: '#5e7085', c2: '#e2e2e2' }, sleeve: 'long', sleeveColor: '#5e7085', bottom: 'pants', bottomColor: '#4c5560', shoe: 'boot', shoeColor: '#5a4632', roles: { walk: 1.2, rider: 2 } },
  { id: 'boss', name: '戴金链的大哥', sex: 'm', age: 'adult', scale: 1.0, build: 'belly', skin: SKIN.warm, hair: 'buzz', hairColor: HAIR.black,
    top: { p: 'polo', c: '#1d1e21', c2: '#c9a24a' }, sleeve: 'short', sleeveColor: '#1d1e21', bottom: 'pants', bottomColor: '#1d1e21', shoe: 'leather', shoeColor: '#121214', hold: 'clutch', props: ['chain'], tints: { clutch: '#3a2a20' }, roles: { walk: 1 } },
  { id: 'fashionAuntie', name: '时髦阿姨', sex: 'f', age: 'adult', scale: 0.94, skin: SKIN.light, hair: 'bob', hairColor: HAIR.wine, face: { lips: '#a8323a', liner: true },
    top: { p: 'blouse', c: '#2b4a63', c2: '#d8b25a' }, sleeve: 'long', sleeveColor: '#2b4a63', bottom: 'wide', bottomColor: '#ece8df', shoe: 'heel', shoeColor: '#7a1f2a', hold: 'handbag', props: ['sunglasses'], tints: { handbag: '#7a1f2a' }, roles: { walk: 1.2 } },
  { id: 'cadre', name: '背着手的退休干部', sex: 'm', age: 'old', scale: 0.97, skin: SKIN.mid, hair: 'sidepart', hairColor: HAIR.grey, hat: 'flatcap', hatColor: '#6f6b63', face: { wrinkles: true },
    top: { p: 'workJacket', c: '#a39478', c2: '#a39478' }, sleeve: 'long', sleeveColor: '#a39478', bottom: 'pants', bottomColor: '#5a5c60', shoe: 'leather', shoeColor: '#2a2420', hold: 'behind', roles: { walk: 1.2 } },
  { id: 'fisher', name: '钓鱼的大爷', sex: 'm', age: 'old', scale: 0.96, skin: SKIN.tan, hair: 'short', hairColor: HAIR.grey, hat: 'bucket', hatColor: '#9a8f70', face: { wrinkles: true },
    top: { p: 'fishvest', c: '#8d8564', c2: '#eceae2' }, sleeve: 'short', sleeveColor: '#eceae2', bottom: 'pants', bottomColor: '#5a5c60', shoe: 'cloth', shoeColor: '#1e1e1e', hold: 'rod', roles: { walk: 0.8 } },
  { id: 'photographer', name: '摄影爱好者', sex: 'm', age: 'adult', scale: 1.0, skin: SKIN.mid, hair: 'short', hairColor: HAIR.dark, hat: 'cap', hatColor: '#8d8564',
    top: { p: 'fishvest', c: '#5b6446', c2: '#d8d4c8' }, sleeve: 'long', sleeveColor: '#d8d4c8', bottom: 'pants', bottomColor: KHAKI, shoe: 'boot', shoeColor: '#4a3a2c', props: ['camera'], roles: { walk: 1 } },
  { id: 'flowerGranny', name: '卖白兰花的阿婆', sex: 'f', age: 'old', scale: 0.88, build: 'thin', skin: SKIN.warm, hair: 'bun', hairColor: HAIR.grey, hat: 'headscarf', hatColor: '#2c4a78', face: { wrinkles: true },
    top: { p: 'bluePrint', c: '#2c4a78', c2: '#eef0f2' }, sleeve: 'long', sleeveColor: '#ffffff', sleeveFabric: { k: 'bluePrint', c: '#2c4a78', c2: '#eef0f2' }, bottom: 'pants', bottomColor: '#25272b', shoe: 'cloth', shoeColor: '#1e1e1e', hold: 'flowers', roles: { walk: 0.8 } },
  // (A straw 斗笠 over the blue-print kerchief's place: pj_commons_13 _37 平江河, B238.)
  { id: 'boatwoman', name: '船娘', sex: 'f', age: 'adult', scale: 0.93, skin: SKIN.mid, hair: 'bun', hairColor: HAIR.black, hat: 'douli', hatColor: '#d9c08a', face: { lips: '#b9555f' },
    top: { p: 'bluePrint', c: '#2c4a78', c2: '#eef0f2' }, sleeve: 'long', sleeveColor: '#ffffff', sleeveFabric: { k: 'bluePrint', c: '#2c4a78', c2: '#eef0f2' },
    bottom: 'pants', bottomColor: '#ffffff', bottomFabric: { k: 'bluePrint', c: '#2c4a78', c2: '#eef0f2' }, shoe: 'cloth', shoeColor: '#1e1e1e', roles: { walk: 0.3, rower: 3 } },
  { id: 'boatman', name: '船夫', sex: 'm', age: 'adult', scale: 0.98, skin: SKIN.tan, hair: 'short', hairColor: HAIR.black, hat: 'sunhat', hatColor: '#c9ad73', face: { stubble: true },
    top: { p: 'mandarin', c: '#4f5f6e', c2: '#d8d2c4' }, sleeve: 'long', sleeveColor: '#4f5f6e', bottom: 'wide', bottomColor: '#25272b', shoe: 'cloth', shoeColor: '#1e1e1e', roles: { walk: 0.2, rower: 2 } },
  { id: 'monk', name: '僧人', sex: 'm', age: 'adult', scale: 0.99, skin: SKIN.mid, hair: 'none', hairColor: HAIR.black,
    top: { p: 'monk', c: '#7a6a52', c2: '#4e4334' }, sleeve: 'wide', sleeveColor: '#ffffff', sleeveFabric: { k: 'cuff', c: '#7a6a52', c2: '#4e4334' },
    bottom: 'longskirt', bottomColor: '#ffffff', bottomFabric: { k: 'hem', c: '#7a6a52', c2: '#4e4334' }, shoe: 'cloth', shoeColor: '#c9a24a', roles: { walk: 0.4 } },
  { id: 'doctor', name: '医生', sex: 'f', age: 'adult', scale: 0.95, skin: SKIN.fair, hair: 'ponytail', hairColor: HAIR.dark,
    top: { p: 'whitecoat', c: '#f6f6f4', c2: '#a9c3dc' }, sleeve: 'long', sleeveColor: '#f6f6f4', bottom: 'pants', bottomColor: '#2e3138', shoe: 'leather', shoeColor: '#1b1b1d', props: ['glasses'], roles: { walk: 0.6 } },
  { id: 'warden', name: '交通协管员', sex: 'm', age: 'adult', scale: 1.02, skin: SKIN.warm, hair: 'short', hairColor: HAIR.black, hat: 'guard', hatColor: '#f2f2f0',
    top: { p: 'warden', c: '#b9cde3', c2: '#c6e04a', tucked: true }, sleeve: 'long', sleeveColor: '#b9cde3', bottom: 'pants', bottomColor: '#28324a', shoe: 'leather', shoeColor: '#121214', roles: { walk: 0.6 } },
  { id: 'barista', name: '咖啡店员', sex: 'f', age: 'young', scale: 0.94, skin: SKIN.fair, hair: 'bob', hairColor: HAIR.black, face: { lips: '#b9555f' },
    top: { p: 'apron', c: '#6b4a34', c2: '#f4f3ef' }, sleeve: 'short', sleeveColor: '#f4f3ef', bottom: 'pants', bottomColor: '#1d1e22', shoe: 'sneaker', shoeColor: '#1d1e22', hold: 'coffee', roles: { walk: 0.8 } },
  { id: 'suitMan', name: '西装男', sex: 'm', age: 'adult', scale: 1.03, skin: SKIN.light, hair: 'slick', hairColor: HAIR.black,
    top: { p: 'suit', c: '#33363c', c2: '#2b3a5c' }, sleeve: 'long', sleeveColor: '#33363c', bottom: 'pants', bottomColor: '#33363c', shoe: 'leather', shoeColor: '#121214', hold: 'phone', roles: { walk: 1.5 } },
  { id: 'careerWoman', name: '职业女性', sex: 'f', age: 'adult', scale: 0.96, skin: SKIN.fair, hair: 'ponytail', hairColor: HAIR.black, face: { lips: '#a8323a', liner: true },
    top: { p: 'blazer', c: '#2b3550', c2: '#f4f2ee' }, sleeve: 'long', sleeveColor: '#2b3550', bottom: 'skirt', bottomColor: '#2b3550', legColor: '#d6b195', shoe: 'heel', shoeColor: '#121214', hold: 'handbag', tints: { handbag: '#1f1f22' }, roles: { walk: 1.5 } },
  { id: 'pajamaUncle', name: '穿睡衣的大叔', sex: 'm', age: 'adult', scale: 0.98, build: 'belly', skin: SKIN.warm, hair: 'short', hairColor: HAIR.black, face: { stubble: true },
    top: { p: 'pajama', c: '#6f8fb6', c2: '#e8edf3' }, sleeve: 'long', sleeveColor: '#ffffff', sleeveFabric: { k: 'pajama', c: '#6f8fb6', c2: '#e8edf3' },
    bottom: 'pants', bottomColor: '#ffffff', bottomFabric: { k: 'pajama', c: '#6f8fb6', c2: '#e8edf3' }, shoe: 'sandal', shoeColor: '#2a3c5c', hold: 'shopping', tints: { shopping: '#eef0ec' }, roles: { walk: 1 } },
  { id: 'bellyUncle', name: '撩起衣服的大叔', sex: 'm', age: 'adult', scale: 0.97, build: 'belly', skin: SKIN.tan, hair: 'buzz', hairColor: HAIR.black,
    top: { p: 'tee', c: '#eae7de', rolled: true }, sleeve: 'short', sleeveColor: '#eae7de', bottom: 'shorts', bottomColor: '#30343a', shoe: 'sandal', shoeColor: '#1f1f1f', hold: 'fan', tints: { fan: '#cdb47c' }, roles: { walk: 1 } },
  { id: 'sunAuntie', name: '打遮阳伞的阿姨', sex: 'f', age: 'adult', scale: 0.93, skin: SKIN.light, hair: 'perm', hairColor: HAIR.dark, hat: 'visor', hatColor: '#3a3f4a', face: { lips: '#b9555f', wrinkles: true },
    top: { p: 'tee', c: '#d98fa0', c2: '#ffffff' }, sleeve: 'short', sleeveColor: '#d98fa0', forearm: { color: '#ffffff', fabric: { k: 'sunsleeve', c: '#f2f2f0', c2: '#9bb5d6' } },
    bottom: 'pants', bottomColor: BLACK, shoe: 'sneaker', shoeColor: '#f2f2f0', hold: 'umbrella', tints: { umbrella: '#2b2d33' }, roles: { walk: 1.5, rider: 0.8 } },
  { id: 'singer', name: '背吉他的青年', sex: 'm', age: 'young', scale: 1.02, skin: SKIN.light, hair: 'ponytail', hairColor: HAIR.dark, face: { stubble: true },
    top: { p: 'denimJacket', c: '#5a7193', c2: '#2a2a2a' }, sleeve: 'long', sleeveColor: '#5a7193', sleeveFabric: { k: 'denim' }, bottom: 'pants', bottomColor: '#1f2023', shoe: 'boot', shoeColor: '#2a1f18', props: ['guitar'], roles: { walk: 0.6 } },
  { id: 'teaUncle', name: '端茶杯的大爷', sex: 'm', age: 'old', scale: 0.95, skin: SKIN.warm, hair: 'buzz', hairColor: HAIR.white, face: { wrinkles: true },
    top: { p: 'mandarin', c: '#8c8f8b', c2: '#2e3034' }, sleeve: 'long', sleeveColor: '#8c8f8b', bottom: 'pants', bottomColor: '#25272b', shoe: 'cloth', shoeColor: '#1e1e1e', hold: 'tea', roles: { walk: 1.2 } },
  { id: 'nurse', name: '护士', sex: 'f', age: 'young', scale: 0.94, skin: SKIN.fair, hair: 'bun', hairColor: HAIR.black, face: { blush: true },
    top: { p: 'polo', c: '#f2c7d2', c2: '#f2c7d2' }, sleeve: 'short', sleeveColor: '#f2c7d2', bottom: 'pants', bottomColor: '#f2c7d2', shoe: 'sneaker', shoeColor: '#f2f2f0', roles: { walk: 0.6 } },
  { id: 'shopGirl', name: '商场店员', sex: 'f', age: 'young', scale: 0.95, skin: SKIN.light, hair: 'ponytail', hairColor: HAIR.black, face: { lips: '#b9555f' },
    top: { p: 'shopVest', c: '#a82e36', c2: '#f4f3ef', tucked: true }, sleeve: 'long', sleeveColor: '#f4f3ef', bottom: 'pants', bottomColor: BLACK, shoe: 'leather', shoeColor: '#121214', roles: { walk: 0.8, rider: 0.8 } },
  { id: 'baller', name: '打球的小伙', sex: 'm', age: 'young', scale: 1.02, skin: SKIN.warm, hair: 'buzz', hairColor: HAIR.black,
    top: { p: 'jersey', c: '#b8323a', c2: '#f2f2f0', text: '11' }, sleeve: 'none', sleeveColor: SKIN.warm, bottom: 'shorts', bottomColor: '#b8323a', legColor: SKIN.warm, shoe: 'sneaker', shoeColor: '#f2f2f0', hold: 'ball', roles: { walk: 1 } },
  { id: 'mom', name: '逛街的妈妈', sex: 'f', age: 'adult', scale: 0.95, skin: SKIN.light, hair: 'long', hairColor: HAIR.dyed, face: { lips: '#b9555f' },
    top: { p: 'cardigan', c: '#c9b3cf', c2: '#f4f2ee' }, sleeve: 'long', sleeveColor: '#c9b3cf', bottom: 'pants', bottomColor: '#4a5f82', bottomFabric: { k: 'denim' }, shoe: 'sneaker', shoeColor: '#f2f2f0', hold: 'shopping', props: ['satchel'], tints: { shopping: '#d9c7a4', satchel: '#5a3a2a' }, roles: { walk: 2, rider: 1 } },
  { id: 'birdUncle', name: '遛鸟的大爷', sex: 'm', age: 'old', scale: 0.95, skin: SKIN.mid, hair: 'short', hairColor: HAIR.grey, face: { wrinkles: true },
    top: { p: 'polo', c: '#9aa0a6', c2: '#9aa0a6' }, sleeve: 'short', sleeveColor: '#9aa0a6', bottom: 'pants', bottomColor: '#2e3034', shoe: 'cloth', shoeColor: '#1e1e1e', hold: 'birdcage', roles: { walk: 0.8 } },
  { id: 'guide', name: '导游', sex: 'f', age: 'adult', scale: 0.95, skin: SKIN.mid, hair: 'ponytail', hairColor: HAIR.black, hat: 'cap', hatColor: '#c8352e', face: { lips: '#b9555f' },
    top: { p: 'polo', c: '#c8352e', c2: '#f2f2f0' }, sleeve: 'short', sleeveColor: '#c8352e', bottom: 'pants', bottomColor: KHAKI, shoe: 'sneaker', shoeColor: '#f2f2f0', hold: 'flag', tints: { flag: '#e8c32e' }, roles: { walk: 0.8 } },
  { id: 'elderCouple', name: '散步的老太太', sex: 'f', age: 'old', scale: 0.9, skin: SKIN.light, hair: 'bob', hairColor: HAIR.grey, face: { wrinkles: true, lips: '#a5646a' },
    top: { p: 'floral', c: '#3f5872', c2: '#dfe6ee', c3: '#c9a24a' }, sleeve: 'short', sleeveColor: '#ffffff', sleeveFabric: { k: 'floral', c: '#3f5872', c2: '#dfe6ee' }, bottom: 'pants', bottomColor: '#3a3a3e', shoe: 'cloth', shoeColor: '#1e1e1e', hold: 'handbag', tints: { handbag: '#4a3a30' }, roles: { walk: 1.2 } },
  { id: 'deliveryWalker', name: '送餐小哥（步行）', sex: 'm', age: 'young', scale: 0.99, skin: SKIN.tan, hair: 'short', hairColor: HAIR.black,
    top: { p: 'rider', c: '#e2b224' }, sleeve: 'long', sleeveColor: '#ffffff', sleeveFabric: { k: 'band', c: '#e2b224' }, bottom: 'pants', bottomColor: '#2a2b2e', shoe: 'sneaker', shoeColor: '#2a2b2e', hold: 'takeout', tints: { takeout: '#f0c22e' }, gait: 'run', roles: { walk: 1 } },
  { id: 'teenGirl', name: '扎双马尾的女生', sex: 'f', age: 'teen', scale: 0.92, skin: SKIN.fair, hair: 'pigtails', hairColor: HAIR.black, face: { lips: '#d0606c', blush: true },
    top: { p: 'hoodie', c: '#f1d4dc', c2: '#9a5a6a', text: '♡' }, sleeve: 'long', sleeveColor: '#f1d4dc', bottom: 'skirt', bottomColor: '#ffffff', bottomFabric: { k: 'pleat' }, legColor: '#efe8e0', shoe: 'sneaker', shoeColor: '#f2f2f0', hold: 'tanghulu', props: ['satchel'], tints: { satchel: '#f2f2f0' }, roles: { walk: 1.2 } },
  { id: 'middleMan', name: '夹着手包的中年人', sex: 'm', age: 'adult', scale: 0.99, skin: SKIN.mid, hair: 'sidepart', hairColor: HAIR.dark, props: ['glasses'],
    top: { p: 'shirt', c: '#d7dde3', c2: '#d7dde3', tucked: true }, sleeve: 'short', sleeveColor: '#d7dde3', bottom: 'pants', bottomColor: '#2f3236', shoe: 'leather', shoeColor: '#2a2420', hold: 'clutch', tints: { clutch: '#2a1f18' }, roles: { walk: 1.5, rider: 1 } },
  { id: 'artStudent', name: '写生的美院学生', sex: 'f', age: 'young', scale: 0.94, skin: SKIN.light, hair: 'bob', hairColor: HAIR.brown, hat: 'bucket', hatColor: '#e9e2cf',
    top: { p: 'denimJacket', c: '#7b93b4', c2: '#f2efe6' }, sleeve: 'long', sleeveColor: '#7b93b4', sleeveFabric: { k: 'denim' }, bottom: 'longskirt', bottomColor: '#5a6b52', shoe: 'sneaker', shoeColor: '#f2f2f0', props: ['tote'], tints: { tote: '#d9cdb2' }, roles: { walk: 0.8 } },
  // Odd ones out.
  { id: 'crossdresser', name: '男扮女装的大哥', sex: 'm', age: 'adult', scale: 1.03, skin: SKIN.light, hair: 'long', hairColor: '#b8874f', face: { stubble: true, lips: '#d0304a', liner: true, blush: true },
    top: { p: 'dress', c: '#f2a7b8', c2: '#ffffff' }, sleeve: 'none', sleeveColor: SKIN.light, bottom: 'skirt', bottomColor: '#ffffff', bottomFabric: { k: 'floral', c: '#f2a7b8', c2: '#ffffff' },
    legFabric: { k: 'hairy' }, shoe: 'heel', shoeColor: '#d0304a', hold: 'handbag', tints: { handbag: '#e37b98' }, roles: { walk: 0.7 } },
  { id: 'shirtless', name: '光膀子抱西瓜的大哥', sex: 'm', age: 'adult', scale: 1.0, build: 'belly', skin: SKIN.tan, hair: 'buzz', hairColor: HAIR.black,
    top: { p: 'bare', c: SKIN.tan }, sleeve: 'none', sleeveColor: SKIN.tan, bottom: 'shorts', bottomColor: '#ffffff', bottomFabric: { k: 'floral', c: '#2e6fa8', c2: '#f2d23a' },
    legFabric: { k: 'hairy' }, shoe: 'sandal', shoeColor: '#2a3c5c', hold: 'melon', roles: { walk: 0.9 } },
  { id: 'drunk', name: '醉醺醺的上班族', sex: 'm', age: 'adult', scale: 1.0, skin: SKIN.warm, hair: 'sidepart', hairColor: HAIR.black, hat: 'headband', hatColor: '#8e2a33', face: { flush: true, stubble: true },
    top: { p: 'shirt', c: '#eef0f2' }, sleeve: 'long', sleeveColor: '#eef0f2', bottom: 'pants', bottomColor: '#3a3d44', shoe: 'leather', shoeColor: '#1b1b1d', hold: 'beer', gait: 'drunk', roles: { walk: 0.7 } },
  { id: 'dancer', name: '在电动车上跳舞的外卖小哥', sex: 'm', age: 'young', scale: 1.0, skin: SKIN.warm, hair: 'short', hairColor: HAIR.black, hat: 'helmet', hatColor: '#e2b224',
    top: { p: 'rider', c: '#e2b224' }, sleeve: 'long', sleeveColor: '#ffffff', sleeveFabric: { k: 'band', c: '#e2b224' }, bottom: 'pants', bottomColor: BLACK, shoe: 'sneaker', shoeColor: '#2a2b2e', props: ['sunglasses'], dance: true, box: '#f2c230', roles: { walk: 0, rider: 1.6 } },
  { id: 'suitShorts', name: '西装配大裤衩', sex: 'm', age: 'adult', scale: 1.01, skin: SKIN.light, hair: 'slick', hairColor: HAIR.black,
    top: { p: 'suit', c: '#33363c', c2: '#8e2a33' }, sleeve: 'long', sleeveColor: '#33363c', bottom: 'shorts', bottomColor: '#33363c', legFabric: { k: 'hairy' }, shoe: 'sandal', shoeColor: '#1f1f1f', hold: 'briefcase', props: ['sunglasses'], roles: { walk: 0.6 } },
  { id: 'longJohns', name: '穿秋衣秋裤出门的大爷', sex: 'm', age: 'old', scale: 0.95, build: 'thin', skin: SKIN.mid, hair: 'bald', hairColor: HAIR.grey, face: { wrinkles: true },
    top: { p: 'tee', c: '#b8323a' }, sleeve: 'long', sleeveColor: '#b8323a', bottom: 'pants', bottomColor: '#b8323a', shoe: 'sandal', shoeColor: '#2a3c5c', hold: 'tea', roles: { walk: 0.7 } },
  { id: 'backwards', name: '倒着走拍手的大爷', sex: 'm', age: 'old', scale: 0.96, skin: SKIN.warm, hair: 'short', hairColor: HAIR.white, face: { wrinkles: true },
    top: { p: 'sport', c: '#2b3a6a', c2: '#f2f2f0' }, sleeve: 'long', sleeveColor: '#2b3a6a', bottom: 'pants', bottomColor: '#ffffff', bottomFabric: { k: 'sideStripe', c: '#2b3a6a', c2: '#f2f2f0' },
    shoe: 'cloth', shoeColor: '#1e1e1e', hold: 'clap', gait: 'backward', roles: { walk: 0.7 } },
  // Out with the dog.
  { id: 'dogAuntie', name: '遛比熊的阿姨', sex: 'f', age: 'adult', scale: 0.94, skin: SKIN.light, hair: 'bob', hairColor: HAIR.dyed, face: { lips: '#b9555f' },
    top: { p: 'cardigan', c: '#8fa7c4', c2: '#f4f2ee' }, sleeve: 'long', sleeveColor: '#8fa7c4', bottom: 'pants', bottomColor: '#3a3a3e', shoe: 'sneaker', shoeColor: '#f2f2f0', hold: 'leash', dog: 'bichon', roles: { walk: 1.2 } },
  { id: 'dogGuy', name: '遛柴犬的小伙', sex: 'm', age: 'young', scale: 1.0, skin: SKIN.light, hair: 'short', hairColor: HAIR.dark,
    top: { p: 'hoodie', c: '#4f5b4a', c2: '#e8e2d0' }, sleeve: 'long', sleeveColor: '#4f5b4a', bottom: 'pants', bottomColor: '#2a2c30', shoe: 'sneaker', shoeColor: '#e8e6e0', hold: 'leash', dog: 'shiba', roles: { walk: 1 } },
  // On duty: the police in their cars (V23), the summer uniform (light blue shirt, navy trousers, the
  // peaked cap); not out walking (no weight), so the crowd's draws stay as they were.
  { id: 'police', name: '民警', sex: 'm', age: 'adult', scale: 1.0, skin: SKIN.mid, hair: 'short', hairColor: HAIR.black, hat: 'guard', hatColor: '#1b2233',
    top: { p: 'security', c: '#b3c8de', c2: '#1d2740', tucked: true }, sleeve: 'short', sleeveColor: '#b3c8de', bottom: 'pants', bottomColor: '#1c2436', shoe: 'leather', shoeColor: '#121214', roles: { walk: 0 } },
  // 瑞光塔's woman in red (ISSUES B197, world/ruiguangLegend.ts): seen only at one in the morning on the pagoda's third
  // storey; never in the streets, the shops or the vehicles (no weight anywhere, last in the list so nobody's draws move).
  // Her long red gown is the legend's own (the avatars' skirts are their own); the painted long hair is over the avatar's.
  { id: 'ruiguangLady', name: '瑞光塔红衣女', sex: 'f', age: 'adult', scale: 0.96, skin: '#e9d2c4', hair: 'loose', hairColor: '#120e0c', hairOver: true,
    face: { lips: '#7a1e24', expr: 'calm' }, top: { p: 'mandarin', c: '#9c1a1e', c2: '#9c1a1e' }, sleeve: 'long', sleeveColor: '#9c1a1e',
    bottom: 'longskirt', bottomColor: '#ffffff', bottomFabric: { k: 'hem', c: '#9c1a1e', c2: '#7a1418' }, shoe: 'cloth', shoeColor: '#5a1214', roles: { walk: 0, rider: 0, rower: 0 } },
];

// ---- Exact Rocketbox Reference Studio Subjects (S01..S04, roles walk:0 so they don't flood Suzhou streets) ----
const REF_SUBJECTS: Character[] = [
  { id: 'ref_r01_woman', name: '参考商务女', sex: 'f', age: 'adult', scale: 0.98, skin: SKIN.fair, hair: 'bob', hairColor: HAIR.blond,
    top: { p: 'blouse', c: '#5a5c60' }, sleeve: 'short', sleeveColor: '#5a5c60', bottom: 'pants', bottomColor: '#3a4252', shoe: 'heel', shoeColor: '#1a1a1c',
    avatarId: 'ref_r01_woman', nativeColors: true, roles: { walk: 0, rider: 0, rower: 0 } },
  { id: 'ref_r01_man', name: '参考商务男', sex: 'm', age: 'adult', scale: 1.02, skin: SKIN.light, hair: 'short', hairColor: HAIR.dark,
    top: { p: 'suit', c: '#1f2023' }, sleeve: 'long', sleeveColor: '#1f2023', bottom: 'pants', bottomColor: '#1f2023', shoe: 'leather', shoeColor: '#141416',
    avatarId: 'ref_r01_man', nativeColors: true, roles: { walk: 0, rider: 0, rower: 0 } },
  { id: 'ref_r02_fg', name: '参考安全帽男', sex: 'm', age: 'adult', scale: 1.0, skin: SKIN.warm, hair: 'short', hairColor: HAIR.black,
    top: { p: 'vest', c: '#d8c228' }, sleeve: 'long', sleeveColor: '#2a4a8a', bottom: 'pants', bottomColor: '#2a4a8a', shoe: 'boot', shoeColor: '#3a2e24',
    avatarId: 'ref_r02_fg', nativeColors: true, roles: { walk: 0, rider: 0, rower: 0 } },
  { id: 'ref_r02_bg', name: '参考安全背心女', sex: 'f', age: 'adult', scale: 0.97, skin: SKIN.fair, hair: 'short', hairColor: HAIR.blond,
    top: { p: 'vest', c: '#e86c2c' }, sleeve: 'long', sleeveColor: '#2560a8', bottom: 'pants', bottomColor: '#2560a8', shoe: 'boot', shoeColor: '#3a2e24',
    avatarId: 'ref_r02_bg', nativeColors: true, roles: { walk: 0, rider: 0, rower: 0 } },
  { id: 'ref_r03_fg', name: '参考机长', sex: 'm', age: 'adult', scale: 1.01, skin: SKIN.light, hair: 'short', hairColor: HAIR.grey,
    top: { p: 'suit', c: '#1b202b' }, sleeve: 'long', sleeveColor: '#1b202b', bottom: 'pants', bottomColor: '#1b202b', shoe: 'leather', shoeColor: '#141416',
    avatarId: 'ref_r03_fg', nativeColors: true, roles: { walk: 0, rider: 0, rower: 0 } },
  { id: 'ref_r03_bg', name: '参考急救员', sex: 'm', age: 'young', scale: 1.0, skin: SKIN.fair, hair: 'short', hairColor: HAIR.brown,
    top: { p: 'workJacket', c: '#c4201c' }, sleeve: 'long', sleeveColor: '#c4201c', bottom: 'pants', bottomColor: '#2a2c32', shoe: 'boot', shoeColor: '#1c1d20',
    avatarId: 'ref_r03_bg', nativeColors: true, roles: { walk: 0, rider: 0, rower: 0 } },
  { id: 'ref_r04_man', name: '参考西装休闲男', sex: 'm', age: 'adult', scale: 1.01, skin: SKIN.light, hair: 'short', hairColor: HAIR.brown,
    top: { p: 'blazer', c: '#55585c' }, sleeve: 'long', sleeveColor: '#55585c', bottom: 'pants', bottomColor: '#344052', shoe: 'leather', shoeColor: '#28221e',
    avatarId: 'ref_r04_man', nativeColors: true, roles: { walk: 0, rider: 0, rower: 0 } },
  { id: 'ref_r04_woman', name: '参考针织衫女', sex: 'f', age: 'young', scale: 0.96, skin: SKIN.light, hair: 'bun', hairColor: HAIR.black,
    top: { p: 'sweater', c: '#3a251c' }, sleeve: 'long', sleeveColor: '#3a251c', bottom: 'pants', bottomColor: '#26282c', shoe: 'boot', shoeColor: '#2a201b',
    avatarId: 'ref_r04_woman', nativeColors: true, roles: { walk: 0, rider: 0, rower: 0 } },
];

// ---- 220+ Curated Suzhou Street Crowd Variants (>= 12x baseline 20 avatars; zero minors) ----
// Distributed across all 64 Suzhou-ready Rocketbox base meshes with realistic Suzhou demographics:
// East Asian majority (~86%), realistic mix of ages, professions, tourists/expats, natural clothing palettes,
// heights, hair tones, glasses, bags, and everyday held items.
const SUZHOU_CROWD: Character[] = (() => {
  const out: Character[] = [];
  const TOP_PALETTES = [
    '#2b3340', '#3d4f63', '#4e6357', '#6c5a4b', '#8b3e3a', '#c8c3b8', '#dcdad3', '#36383e',
    '#4b5c49', '#7d6c5a', '#a65c4a', '#526882', '#314548', '#b89f78', '#5e454b', '#26282e',
    '#738276', '#c29b70', '#424756', '#8a6b52', '#d2c9bc', '#3b526b',
  ];
  const BOT_PALETTES = [
    '#25272c', '#2e3848', '#3c4d66', '#4a4e54', '#5c5346', '#7d7567', '#202226', '#333b4a', '#636870', '#8f8470',
  ];
  const SHOE_PALETTES = ['#1e1f22', '#2d2520', '#4a3a2e', '#d8d5ce', '#585c62', '#332924'];
  const HAIR_LOCAL = [HAIR.black, HAIR.dark, HAIR.brown, HAIR.black, HAIR.dark];
  const HAIR_OLD = [HAIR.grey, HAIR.white, HAIR.dark];
  const PROPS_POOL: (PropKind[] | undefined)[] = [
    undefined, undefined, undefined, ['glasses'], ['sunglasses'], ['backpack'], ['tote'], ['satchel'], ['camera'], ['glasses', 'backpack'],
  ];
  const HOLDS_POOL: (Hold | undefined)[] = [
    undefined, undefined, undefined, undefined, 'phone', 'coffee', 'handbag', 'shopping', 'tea', 'briefcase',
  ];

  interface PoolSpec { avatarId: string; sex: 'm' | 'f'; age: 'young' | 'adult' | 'old'; w: number; count: number; nativeFirst?: boolean; prof?: boolean; tourist?: boolean }
  const POOLS: PoolSpec[] = [
    // Men — Suzhou locals & everyday professions
    { avatarId: 'sz_m01', sex: 'm', age: 'young', w: 1.2, count: 5, nativeFirst: true },
    { avatarId: 'sz_m02', sex: 'm', age: 'young', w: 1.2, count: 5, nativeFirst: true },
    { avatarId: 'sz_m03', sex: 'm', age: 'adult', w: 1.3, count: 5, nativeFirst: true },
    { avatarId: 'sz_m04', sex: 'm', age: 'young', w: 1.2, count: 5, nativeFirst: true },
    { avatarId: 'sz_m05', sex: 'm', age: 'adult', w: 1.1, count: 5, nativeFirst: true },
    { avatarId: 'sz_m06', sex: 'm', age: 'adult', w: 1.1, count: 5, nativeFirst: true },
    { avatarId: 'sz_m07', sex: 'm', age: 'young', w: 1.1, count: 5, nativeFirst: true },
    { avatarId: 'sz_m08', sex: 'm', age: 'adult', w: 1.1, count: 5, nativeFirst: true },
    { avatarId: 'sz_m09', sex: 'm', age: 'adult', w: 1.0, count: 4, nativeFirst: true },
    { avatarId: 'sz_m10', sex: 'm', age: 'adult', w: 1.0, count: 4, nativeFirst: true },
    { avatarId: 'sz_m11', sex: 'm', age: 'adult', w: 0.9, count: 4, nativeFirst: true },
    { avatarId: 'sz_m12', sex: 'm', age: 'adult', w: 1.0, count: 4, nativeFirst: true },
    { avatarId: 'sz_m13', sex: 'm', age: 'adult', w: 0.5, count: 2, nativeFirst: true, prof: true },
    { avatarId: 'sz_m14', sex: 'm', age: 'adult', w: 0.4, count: 2, nativeFirst: true, prof: true },
    { avatarId: 'sz_m15', sex: 'm', age: 'young', w: 0.5, count: 2, nativeFirst: true, prof: true },
    { avatarId: 'sz_m16', sex: 'm', age: 'adult', w: 0.4, count: 2, nativeFirst: true, prof: true },
    { avatarId: 'sz_m17', sex: 'm', age: 'adult', w: 0.4, count: 2, nativeFirst: true, prof: true },
    { avatarId: 'sz_m18', sex: 'm', age: 'young', w: 0.8, count: 3, nativeFirst: true },
    { avatarId: 'sz_m19', sex: 'm', age: 'young', w: 0.8, count: 3, nativeFirst: true },
    { avatarId: 'sz_m20', sex: 'm', age: 'old', w: 1.0, count: 4, nativeFirst: true },
    { avatarId: 'sz_m21', sex: 'm', age: 'adult', w: 0.5, count: 3, nativeFirst: true, tourist: true },
    { avatarId: 'sz_m22', sex: 'm', age: 'adult', w: 0.4, count: 2, nativeFirst: true, tourist: true },
    { avatarId: 'm09', sex: 'm', age: 'young', w: 1.1, count: 4 },
    { avatarId: 'mbiz', sex: 'm', age: 'adult', w: 0.9, count: 4 },
    { avatarId: 'mshirt', sex: 'm', age: 'adult', w: 1.0, count: 4 },
    { avatarId: 'mshorts', sex: 'm', age: 'old', w: 0.9, count: 4 },
    { avatarId: 'mold', sex: 'm', age: 'old', w: 0.9, count: 4 },
    { avatarId: 'mhood', sex: 'm', age: 'young', w: 1.0, count: 4 },
    // Women — Suzhou locals & everyday professions
    { avatarId: 'sz_f01', sex: 'f', age: 'young', w: 1.3, count: 5, nativeFirst: true },
    { avatarId: 'sz_f02', sex: 'f', age: 'young', w: 1.3, count: 5, nativeFirst: true },
    { avatarId: 'sz_f03', sex: 'f', age: 'young', w: 1.3, count: 5, nativeFirst: true },
    { avatarId: 'sz_f04', sex: 'f', age: 'adult', w: 1.3, count: 5, nativeFirst: true },
    { avatarId: 'sz_f05', sex: 'f', age: 'adult', w: 1.2, count: 5, nativeFirst: true },
    { avatarId: 'sz_f06', sex: 'f', age: 'young', w: 1.3, count: 5, nativeFirst: true },
    { avatarId: 'sz_f07', sex: 'f', age: 'adult', w: 1.2, count: 5, nativeFirst: true },
    { avatarId: 'sz_f08', sex: 'f', age: 'young', w: 1.2, count: 5, nativeFirst: true },
    { avatarId: 'sz_f09', sex: 'f', age: 'young', w: 1.0, count: 4, nativeFirst: true },
    { avatarId: 'sz_f10', sex: 'f', age: 'young', w: 1.0, count: 4, nativeFirst: true },
    { avatarId: 'sz_f11', sex: 'f', age: 'adult', w: 1.1, count: 4, nativeFirst: true },
    { avatarId: 'sz_f12', sex: 'f', age: 'adult', w: 1.1, count: 4, nativeFirst: true },
    { avatarId: 'sz_f13', sex: 'f', age: 'adult', w: 1.1, count: 4, nativeFirst: true },
    { avatarId: 'sz_f14', sex: 'f', age: 'adult', w: 0.4, count: 2, nativeFirst: true, prof: true },
    { avatarId: 'sz_f15', sex: 'f', age: 'young', w: 0.4, count: 2, nativeFirst: true, prof: true },
    { avatarId: 'sz_f16', sex: 'f', age: 'adult', w: 0.4, count: 2, nativeFirst: true, prof: true },
    { avatarId: 'sz_f17', sex: 'f', age: 'young', w: 0.8, count: 3, nativeFirst: true },
    { avatarId: 'sz_f18', sex: 'f', age: 'adult', w: 0.4, count: 2, nativeFirst: true, prof: true },
    { avatarId: 'sz_f19', sex: 'f', age: 'adult', w: 0.3, count: 2, nativeFirst: true, prof: true },
    { avatarId: 'sz_f20', sex: 'f', age: 'adult', w: 0.5, count: 3, nativeFirst: true, tourist: true },
    { avatarId: 'sz_f21', sex: 'f', age: 'young', w: 0.5, count: 3, nativeFirst: true, tourist: true },
    { avatarId: 'sz_f22', sex: 'f', age: 'adult', w: 0.5, count: 3, nativeFirst: true, tourist: true },
    { avatarId: 'fbiz', sex: 'f', age: 'adult', w: 1.0, count: 4 },
    { avatarId: 'f03', sex: 'f', age: 'young', w: 1.1, count: 4 },
    { avatarId: 'f12', sex: 'f', age: 'young', w: 1.1, count: 4 },
    { avatarId: 'fcasual', sex: 'f', age: 'adult', w: 1.0, count: 4 },
    { avatarId: 'fskirt', sex: 'f', age: 'young', w: 1.0, count: 4 },
    { avatarId: 'fauntie', sex: 'f', age: 'old', w: 1.0, count: 4 },
    { avatarId: 'fblazer', sex: 'f', age: 'adult', w: 1.0, count: 4 },
  ];

  let seq = 0;
  for (const pool of POOLS) {
    for (let k = 0; k < pool.count; k++) {
      seq++;
      const nativeColors = !!(pool.nativeFirst && k === 0);
      const topC = TOP_PALETTES[(seq * 7 + k * 3) % TOP_PALETTES.length];
      const botC = BOT_PALETTES[(seq * 5 + k * 2) % BOT_PALETTES.length];
      const shoeC = SHOE_PALETTES[(seq * 3 + k) % SHOE_PALETTES.length];
      const hairList = pool.age === 'old' ? HAIR_OLD : HAIR_LOCAL;
      const hairC = hairList[(seq + k) % hairList.length];
      const scaleBase = pool.sex === 'f' ? 0.92 : 0.98;
      const scale = +(scaleBase + ((seq * 13 + k * 7) % 11) * 0.008).toFixed(3);
      const props = pool.prof ? (k === 1 ? ['glasses'] as PropKind[] : undefined) : PROPS_POOL[(seq * 3 + k * 5) % PROPS_POOL.length];
      const hold = pool.prof ? undefined : HOLDS_POOL[(seq * 5 + k * 3) % HOLDS_POOL.length];
      out.push({
        id: `sz_c${String(seq).padStart(3, '0')}`,
        name: pool.tourist ? '苏州游客' : pool.sex === 'f' ? '苏州市民（女）' : '苏州市民（男）',
        sex: pool.sex,
        age: pool.age,
        scale,
        skin: pool.tourist ? SKIN.pink : SKIN.light,
        hair: pool.sex === 'f' ? 'bob' : 'short',
        hairColor: hairC,
        top: { p: 'tee', c: topC },
        sleeve: 'long',
        sleeveColor: topC,
        bottom: 'pants',
        bottomColor: botC,
        shoe: 'sneaker',
        shoeColor: shoeC,
        props,
        hold,
        avatarId: pool.avatarId,
        nativeColors,
        roles: { walk: pool.w / pool.count, rider: pool.prof || pool.age === 'old' ? 0 : 0.15 },
      });
    }
  }
  return out;
})();

export const CHARACTERS: Character[] = [HERO, ...PEOPLE, ...REF_SUBJECTS, ...SUZHOU_CROWD];

/** Children and teenagers: kept in the cast (the art-style sheet) but never put in the town, on the streets or in the shops. */
export function isMinor(ch: Character): boolean {
  return ch.age === 'kid' || ch.age === 'teen';
}

// ---------- painting helpers ----------

const TAU = Math.PI * 2;
function rand(seed: number): () => number {
  let s = Math.imul(seed | 0, 2654435761) >>> 0 || 7;
  return () => (s = (Math.imul(s, 1664525) + 1013904223) >>> 0) / 4294967296;
}
const hash = (s: string) => [...s].reduce((h, c) => Math.imul(h ^ c.charCodeAt(0), 16777619) >>> 0, 2166136261);
const shade = (hex: string, k: number) => '#' + new THREE.Color(hex).lerp(new THREE.Color(k > 0 ? 0x000000 : 0xffffff), Math.abs(k)).getHexString();
const rgba = (hex: string, a: number) => {
  const c = new THREE.Color(hex);
  return `rgba(${Math.round(c.r * 255)},${Math.round(c.g * 255)},${Math.round(c.b * 255)},${a})`;
};
type G = CanvasRenderingContext2D;
function ell(g: G, x: number, y: number, rx: number, ry: number, fill: string, rot = 0): void {
  g.beginPath();
  g.ellipse(x, y, Math.max(rx, 0.01), Math.max(ry, 0.01), rot, 0, TAU);
  g.fillStyle = fill;
  g.fill();
}
function line(g: G, w: number, color: string, draw: () => void): void {
  g.beginPath();
  draw();
  g.lineWidth = w;
  g.strokeStyle = color;
  g.lineCap = 'round';
  g.lineJoin = 'round';
  g.stroke();
}
function poly(g: G, pts: number[][], fill: string): void {
  g.beginPath();
  pts.forEach(([x, y], i) => (i ? g.lineTo(x, y) : g.moveTo(x, y)));
  g.closePath();
  g.fillStyle = fill;
  g.fill();
}
function soft(g: G, x: number, y: number, rx: number, ry: number, color: string, a: number): void {
  g.save();
  g.globalAlpha = a;
  g.translate(x, y);
  g.scale(1, ry / rx);
  const gr = g.createRadialGradient(0, 0, 0, 0, 0, rx);
  gr.addColorStop(0, rgba(color, 1));
  gr.addColorStop(1, rgba(color, 0));
  g.fillStyle = gr;
  g.beginPath();
  g.arc(0, 0, rx, 0, TAU);
  g.fill();
  g.restore();
}
function rect(g: G, x: number, y: number, w: number, h: number, fill: string): void {
  g.fillStyle = fill;
  g.fillRect(x, y, w, h);
}
function flowers(g: G, R: () => number, n: number, size: number, colors: string[], w: number, h: number): void {
  for (let i = 0; i < n; i++) {
    const x = R() * w, y = R() * h, s = size * (0.7 + R() * 0.6), c = colors[i % colors.length];
    for (let k = 0; k < 5; k++) {
      const a = (k / 5) * TAU + i;
      ell(g, x + Math.cos(a) * s * 0.55, y + Math.sin(a) * s * 0.55, s * 0.42, s * 0.42, c);
    }
    ell(g, x, y, s * 0.25, s * 0.25, '#e8c35a');
  }
}
function plaid(g: G, base: string, c2: string, w: number, h: number, step = 32): void {
  rect(g, 0, 0, w, h, base);
  g.globalAlpha = 0.45;
  g.fillStyle = shade(base, 0.45);
  for (let x = 0; x < w; x += step) g.fillRect(x, 0, step * 0.38, h);
  for (let y = 0; y < h; y += step) g.fillRect(0, y, w, step * 0.38);
  g.globalAlpha = 0.55;
  g.fillStyle = c2;
  for (let x = step * 0.62; x < w; x += step) g.fillRect(x, 0, step * 0.09, h);
  for (let y = step * 0.62; y < h; y += step) g.fillRect(0, y, w, step * 0.09);
  g.globalAlpha = 1;
}
function knit(g: G, w: number, h: number): void {
  g.globalAlpha = 0.07;
  g.fillStyle = '#000';
  for (let x = 0; x < w; x += 6) g.fillRect(x, 0, 2, h);
  g.globalAlpha = 1;
}
function frogs(g: G, x: number, ys: number[], color: string): void {
  for (const y of ys) {
    line(g, 3, color, () => { g.ellipse(x - 10, y, 8, 3.4, 0, 0, TAU); g.moveTo(x + 18, y); g.ellipse(x + 10, y, 8, 3.4, 0, 0, TAU); });
    ell(g, x, y, 3.6, 3.6, color);
  }
}
function text(g: G, s: string, x: number, y: number, size: number, color: string): void {
  g.fillStyle = color;
  g.font = `900 ${size}px "PingFang SC","Hiragino Sans GB","Microsoft YaHei",sans-serif`;
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.fillText(s, x, y);
}
function pocket(g: G, x: number, y: number, w: number, h: number, color: string): void {
  g.strokeStyle = color;
  g.lineWidth = 2.5;
  g.strokeRect(x, y, w, h);
}

// ---------- painted light, shade and wear (the San Andreas look, docs/art-style.html) ----------

/** A shade to multiply by: neutral for cloth, warm for skin (a grey shadow on skin looks like dirt). */
const grey = (k: number, warm = false) => {
  const v = (x: number) => Math.round(Math.min(1, x) * 255);
  const d = 1 - Math.min(1, k);
  return warm ? `rgb(${v(1 - d * 0.8)},${v(1 - d * 1.05)},${v(1 - d * 1.2)})` : `rgb(${v(k)},${v(k)},${v(k)})`;
};

/** A horizontal multiply gradient over w x h: stops [u, brightness]. */
function wrapShade(g: G, w: number, h: number, stops: [number, number][], warm = false): void {
  const gr = g.createLinearGradient(0, 0, w, 0);
  for (const [u, k] of stops) gr.addColorStop(u, grey(k, warm));
  g.save();
  g.globalCompositeOperation = 'multiply';
  g.fillStyle = gr;
  g.fillRect(0, 0, w, h);
  g.restore();
}

/** A vertical multiply gradient between rows y0 (k0) and y1 (k1). */
function bandShade(g: G, w: number, y0: number, y1: number, k0: number, k1: number, warm = false): void {
  const gr = g.createLinearGradient(0, y0, 0, y1);
  gr.addColorStop(0, grey(k0, warm));
  gr.addColorStop(1, grey(k1, warm));
  g.save();
  g.globalCompositeOperation = 'multiply';
  g.fillStyle = gr;
  g.fillRect(0, Math.min(y0, y1), w, Math.abs(y1 - y0));
  g.restore();
}

/** A soft fold in cloth: a dark line with a lighter one just below it, copied across the wrap seam. */
function crease(g: G, x: number, y: number, len: number, bend: number, tilt: number, a: number, w: number): void {
  for (const ox of [-w, 0, w]) {
    for (const [col, dy, k] of [['0,0,0', 0, 1], ['255,255,255', 2.6, 0.45]] as const) {
      g.beginPath();
      g.moveTo(x + ox - len / 2, y + dy - tilt);
      g.quadraticCurveTo(x + ox, y + dy + bend, x + ox + len / 2, y + dy + tilt);
      g.strokeStyle = `rgba(${col},${a * k})`;
      g.lineWidth = 3;
      g.lineCap = 'round';
      g.stroke();
    }
  }
}

/** Fine grain of cloth and skin, at about one texel whatever the tile's resolution. */
function grain(g: G, w: number, h: number, R: () => number, amount = 0.05): void {
  const k = g.getTransform().a || 1, dot = 1.3 / k;
  const n = Math.round(w * h * k * k * 0.03);
  for (let i = 0; i < n; i++) {
    g.fillStyle = R() < 0.55 ? `rgba(0,0,0,${amount})` : `rgba(255,255,255,${amount * 0.8})`;
    g.fillRect(R() * w, R() * h, dot, dot);
  }
}

/**
 * 热带花衬衫的印花: big leaves, palm fronds, cream lotus flowers and white lilies on black, drawn
 * in metres on the cloth (ppmX, ppmY: design pixels per metre round and along) and wrapped across x.
 */
function tropical(g: G, w: number, h: number, ppmX: number, ppmY: number, R: () => number): void {
  rect(g, 0, 0, w, h, '#141517');
  const area = (w / ppmX) * (h / ppmY);
  const LEAF = ['#3d4f37', '#4b6044', '#5a6f51', '#6a7f60', '#7d9172', '#90a284'];
  const at = (x: number, y: number, rot: number, draw: () => void) => {
    for (const ox of [-w, 0, w]) {
      g.save();
      g.translate(x + ox, y);
      g.scale(ppmX, ppmY);
      g.rotate(rot);
      draw();
      g.restore();
    }
  };
  const stroke = (c: string, lw: number) => { g.strokeStyle = c; g.lineWidth = lw; g.stroke(); };
  const leaf = (L: number, W: number, c: string) => {
    g.beginPath();
    g.moveTo(0, 0);
    g.quadraticCurveTo(W, L * 0.45, 0, L);
    g.quadraticCurveTo(-W, L * 0.45, 0, 0);
    g.fillStyle = c;
    g.fill();
    stroke('rgba(205,218,196,0.5)', 0.0022);
    g.beginPath();
    g.moveTo(0, 0);
    g.lineTo(0, L * 0.94);
    for (let k = 1; k < 6; k++) { const y = (L * k) / 6.5; g.moveTo(0, y); g.lineTo(W * 0.62, y + L * 0.09); g.moveTo(0, y); g.lineTo(-W * 0.62, y + L * 0.09); }
    stroke('rgba(22,26,22,0.55)', 0.0017);
  };
  const frond = (L: number, c: string) => {
    g.beginPath();
    g.moveTo(0, 0);
    g.quadraticCurveTo(L * 0.08, L * 0.5, 0, L);
    stroke(c, 0.003);
    for (let i = 1; i < 15; i++) {
      const t = i / 15, l = L * 0.36 * (1 - t * 0.55);
      for (const s of [-1, 1]) {
        g.save();
        g.translate(L * 0.04 * Math.sin(t * Math.PI), t * L);
        g.rotate(s * 1.0);
        g.beginPath();
        g.ellipse(0, l / 2, l * 0.09, l / 2, 0, 0, TAU);
        g.fillStyle = c;
        g.fill();
        g.restore();
      }
    }
  };
  const lotus = (S: number) => {
    for (const [n, k, c] of [[7, 1, '#e3bf92'], [5, 0.8, '#efd4b0'], [3, 0.55, '#f6e6cc']] as const) {
      for (let i = 0; i < n; i++) {
        const a = -1.25 + (2.5 * i) / Math.max(1, n - 1);
        g.save();
        g.rotate(a);
        g.beginPath();
        g.moveTo(0, 0);
        g.quadraticCurveTo(S * 0.26 * k, -S * 0.5 * k, 0, -S * k);
        g.quadraticCurveTo(-S * 0.26 * k, -S * 0.5 * k, 0, 0);
        g.fillStyle = c;
        g.fill();
        stroke('rgba(150,108,70,0.6)', 0.0014);
        g.restore();
      }
    }
    g.beginPath();
    g.ellipse(0, -S * 0.08, S * 0.22, S * 0.08, 0, 0, TAU);
    g.fillStyle = '#c99a62';
    g.fill();
  };
  const lily = (S: number) => {
    for (let i = 0; i < 5; i++) {
      g.save();
      g.rotate((i / 5) * TAU);
      g.beginPath();
      g.ellipse(0, -S * 0.5, S * 0.16, S * 0.5, 0, 0, TAU);
      g.fillStyle = i % 2 ? '#ece8de' : '#f4f1ea';
      g.fill();
      stroke('rgba(150,140,125,0.6)', 0.0012);
      g.restore();
    }
    g.beginPath();
    g.arc(0, 0, S * 0.1, 0, TAU);
    g.fillStyle = '#d9c27a';
    g.fill();
  };
  const spot = () => [R() * w, R() * h] as const;
  for (let i = 0; i < area * 28; i++) { const [x, y] = spot(); at(x, y, R() * TAU, () => frond(0.14 + R() * 0.1, LEAF[1 + Math.floor(R() * 4)])); }
  // Broad banana-like leaves first, then the smaller ones over them.
  for (let i = 0; i < area * 30; i++) { const [x, y] = spot(); at(x, y, R() * TAU, () => leaf(0.14 + R() * 0.1, 0.045 + R() * 0.025, LEAF[Math.floor(R() * LEAF.length)])); }
  for (let i = 0; i < area * 120; i++) { const [x, y] = spot(); at(x, y, R() * TAU, () => leaf(0.07 + R() * 0.09, 0.025 + R() * 0.025, LEAF[Math.floor(R() * LEAF.length)])); }
  for (let i = 0; i < area * 13; i++) { const [x, y] = spot(); at(x, y, (R() - 0.5) * 1.2, () => lotus(0.06 + R() * 0.03)); }
  for (let i = 0; i < area * 9; i++) { const [x, y] = spot(); at(x, y, R() * TAU, () => lily(0.03 + R() * 0.02)); }
  for (let i = 0; i < area * 22; i++) { const [x, y] = spot(); at(x, y, R() * TAU, () => leaf(0.05 + R() * 0.05, 0.02 + R() * 0.015, LEAF[Math.floor(R() * LEAF.length)])); }
}

/** Light and shade, folds and grain over a painted torso (design space 512 x 256, x = 256 the chest). */
function shadeTorso(g: G, ch: Character): void {
  const t = ch.top, F = 256, R = rand(hash(ch.id) + 3), hem = t.tucked ? 196 : 222, one = ONE_PIECE.includes(t.p);
  // Lit from the front, the back in shade; darker under the arms and down the sides.
  wrapShade(g, 512, 256, [[0, 0.8], [0.25, 0.9], [0.5, 1], [0.75, 0.9], [1, 0.8]]);
  g.save();
  g.globalCompositeOperation = 'multiply';
  for (const x of [128, 384]) soft(g, x, 52, 30, 56, '#6a6a6a', 0.6);
  g.restore();
  // In the shadow of the chin and the collar.
  bandShade(g, 512, 0, 18, 0.72, 1);
  // A little light on the chest and the shoulder blades.
  soft(g, F, 70, 92, 38, '#ffffff', 0.08);
  // Pull folds from the armpits, creases round the waist, and the shirt's hem over the trousers.
  for (const s of [-1, 1]) for (let i = 0; i < 2; i++) {
    g.save();
    g.translate(F + s * (96 - i * 16), 52 + i * 18);
    g.rotate(s * 0.75);
    crease(g, 0, 0, 46, 4, 0, 0.07, 1e4);
    g.restore();
  }
  const waist = one ? 170 : hem - 34;
  for (let i = 0; i < 4; i++) crease(g, F + (R() - 0.5) * 160, waist + R() * 30, 40 + R() * 50, 3 + R() * 4, (R() - 0.5) * 6, 0.1, 512);
  for (let i = 0; i < 3; i++) crease(g, (R() - 0.5) * 140, waist + R() * 30, 40 + R() * 50, 3 + R() * 4, (R() - 0.5) * 6, 0.08, 512);
  // A thin shadow under the shirt's hem; below it the trousers match the thighs.
  if (!one) bandShade(g, 512, hem, hem + 6, 0.78, 1);
  grain(g, 512, 256, R);
}

/** The same over arm and leg cloth (design space 256 x 256, x = 0 the front, y = 0 the top end). */
function shadeFabric(g: G, f: Fabric): void {
  const R = rand(hash(f.k + (f.c ?? '') + (f.c2 ?? '')) + 5);
  if (f.k === 'skin') {
    wrapShade(g, 256, 256, [[0, 1], [0.25, 0.92], [0.5, 0.84], [0.75, 0.92], [1, 1]], true);
    // The muscles: the front of the arm and calf a little lit, a groove down each side.
    for (const x of [0, 256]) soft(g, x, 100, 46, 80, '#ffffff', 0.12);
    g.save();
    g.globalCompositeOperation = 'multiply';
    for (const x of [64, 192]) soft(g, x, 128, 14, 110, grey(0.75, true), 0.5);
    g.restore();
    grain(g, 256, 256, R, 0.035);
    return;
  }
  wrapShade(g, 256, 256, [[0, 1], [0.25, 0.9], [0.5, 0.8], [0.75, 0.9], [1, 1]]);
  // Folds bunch at the joints: the top and bottom of each limb.
  for (let i = 0; i < 3; i++) crease(g, R() * 256, 14 + R() * 40, 50 + R() * 50, 4 + R() * 4, (R() - 0.5) * 8, 0.08, 256);
  for (let i = 0; i < 3; i++) crease(g, R() * 256, 196 + R() * 46, 50 + R() * 50, 4 + R() * 4, (R() - 0.5) * 8, 0.12, 256);
  bandShade(g, 256, 244, 256, 1, 0.9);
  grain(g, 256, 256, R);
}

// ---------- torsos (design space 512 x 256: x = 256 the chest, x < 256 the wearer's right; y = 0 the neckline) ----------

const ONE_PIECE: TopPattern[] = ['dress', 'qipao', 'robe', 'monk', 'hanfu'];

function paintTorso(g: G, ch: Character): void {
  const t = ch.top, c = t.c, c2 = t.c2 ?? shade(c, 0.3), F = 256, R = rand(hash(ch.id));
  const hem = t.tucked ? 196 : 222;
  const skin = ch.skin;
  rect(g, 0, 0, 512, 256, c);
  switch (t.p) {
    case 'tee':
      line(g, 6, shade(c, 0.14), () => g.arc(F, -8, 40, 0.12 * Math.PI, 0.88 * Math.PI));
      if (t.text === '★') {
        g.beginPath();
        for (let i = 0; i < 10; i++) { const a = -Math.PI / 2 + (i * Math.PI) / 5, r = i % 2 ? 14 : 34; g.lineTo(F + Math.cos(a) * r, 100 + Math.sin(a) * r); }
        g.closePath(); g.fillStyle = c2; g.fill();
      } else if (t.text) text(g, t.text, F, 100, t.text.length > 3 ? 30 : 44, c2);
      if (t.rolled) { rect(g, 0, 128, 512, 14, shade(c, 0.12)); rect(g, 0, 142, 512, 114, skin); soft(g, F, 190, 40, 28, shade(skin, 0.18), 0.5); ell(g, F, 186, 3, 4, shade(skin, 0.4)); }
      break;
    case 'polo':
      poly(g, [[F - 34, 0], [F - 4, 0], [F - 8, 28], [F - 40, 18]], shade(c, 0.12));
      poly(g, [[F + 34, 0], [F + 4, 0], [F + 8, 28], [F + 40, 18]], shade(c, 0.12));
      rect(g, F - 6, 0, 12, 60, shade(c, 0.08));
      for (const y of [16, 34, 52]) ell(g, F, y, 2.6, 2.6, shade(c, -0.4));
      ell(g, 300, 66, 7, 5, t.c2 ?? shade(c, -0.4));
      break;
    case 'shirt':
      if (t.c2 && t.c2 !== c) { g.globalAlpha = 0.28; g.fillStyle = t.c2; for (let x = 0; x < 512; x += 9) g.fillRect(x, 0, 2.5, 256); g.globalAlpha = 1; }
      line(g, 3, shade(c, 0.12), () => { g.moveTo(F, 20); g.lineTo(F, hem); });
      for (let y = 40; y < hem; y += 34) ell(g, F + 3, y, 2.4, 2.4, shade(c, 0.25));
      pocket(g, 298, 64, 34, 30, shade(c, 0.16));
      line(g, 4, shade(c, 0.2), () => { g.moveTo(F - 34, 0); g.lineTo(F, 22); g.lineTo(F + 34, 0); });
      if (t.tie) {
        poly(g, [[F - 9, 4], [F + 9, 4], [F + 6, 22], [F - 6, 22]], shade(t.tie, 0.15));
        poly(g, [[F - 6, 22], [F + 6, 22], [F + 13, 148], [F, 164], [F - 13, 148]], t.tie);
      }
      if (t.lanyard) {
        line(g, 4, '#2e5aa3', () => { g.moveTo(F - 30, 0); g.lineTo(F + 36, 92); });
        line(g, 4, '#2e5aa3', () => { g.moveTo(F + 30, 0); g.lineTo(F + 42, 92); });
        rect(g, F + 26, 92, 28, 40, '#f4f4f2');
        rect(g, F + 30, 98, 20, 14, '#8fa8c8');
      }
      break;
    case 'plaidShirt':
      plaid(g, c, c2, 512, 256);
      line(g, 4, shade(c, 0.4), () => { g.moveTo(F, 20); g.lineTo(F, hem); });
      for (let y = 40; y < hem; y += 34) ell(g, F + 3, y, 2.6, 2.6, '#e8e8e4');
      line(g, 4, shade(c, 0.45), () => { g.moveTo(F - 34, 0); g.lineTo(F, 22); g.lineTo(F + 34, 0); });
      pocket(g, 298, 64, 34, 30, shade(c, 0.4));
      break;
    case 'floral':
      flowers(g, R, 170, 6, [c2, shade(c2, 0.15), t.c3 ?? '#e8c35a'], 512, 256);
      line(g, 7, shade(c, 0.3), () => g.arc(F, -8, 36, 0.12 * Math.PI, 0.88 * Math.PI));
      for (let y = 46; y < hem; y += 36) ell(g, F, y, 3.5, 3.5, c2);
      break;
    case 'tank':
      knit(g, 512, 256);
      ell(g, F, -6, 54, 50, skin);
      ell(g, 128, -14, 62, 86, skin);
      ell(g, 384, -14, 62, 86, skin);
      ell(g, 0, -6, 34, 26, skin);
      ell(g, 512, -6, 34, 26, skin);
      break;
    case 'jersey':
      ell(g, F, -6, 50, 46, skin);
      ell(g, 128, -14, 66, 90, skin);
      ell(g, 384, -14, 66, 90, skin);
      ell(g, 0, -6, 40, 30, skin);
      ell(g, 512, -6, 40, 30, skin);
      line(g, 5, c2, () => { g.ellipse(F, -6, 54, 50, 0, 0.1 * Math.PI, 0.9 * Math.PI); });
      if (t.text) { text(g, t.text, F, 110, 64, c2); text(g, t.text, 384 + 0, 110, 70, c2); }
      break;
    case 'sport':
      poly(g, [[F - 36, 0], [128 - 40, 0], [128 - 40, 60], [F - 70, 60]], c2);
      poly(g, [[F + 36, 0], [384 + 40, 0], [384 + 40, 60], [F + 70, 60]], c2);
      line(g, 5, shade(c, 0.25), () => { g.moveTo(F - 40, 150); g.quadraticCurveTo(F, 170, F + 44, 140); });
      break;
    case 'rider':
      rect(g, 0, hem - 24, 512, 24, shade(c, 0.22));
      rect(g, 0, 94, 512, 14, '#c9cdd3');
      rect(g, 0, 99, 512, 3, '#f1f3f5');
      rect(g, 0, 0, 512, 14, '#1e1f22');
      rect(g, F - 2, 12, 4, hem - 12, shade(c, 0.5));
      rect(g, 286, 40, 44, 26, shade(c, 0.3));
      break;
    case 'vest':
      rect(g, 150, 18, 212, hem - 18, c);
      rect(g, 0, 18, 106, hem - 18, c);
      rect(g, 406, 18, 106, hem - 18, c);
      rect(g, 106, 0, 44, 256, c2);
      rect(g, 362, 0, 44, 256, c2);
      rect(g, 0, 0, 512, 18, c2);
      poly(g, [[F - 40, 18], [F + 40, 18], [F, 70]], c2);
      for (const y of [118, 168]) { rect(g, 150, y, 212, 12, '#d7dade'); rect(g, 0, y, 106, 12, '#d7dade'); rect(g, 406, y, 106, 12, '#d7dade'); }
      break;
    case 'hanfu': {
      const edge = c2, lap = (a: number[], b: number[], w: number) => {
        line(g, w + 6, '#f4f1ea', () => { g.moveTo(a[0], a[1]); g.lineTo(b[0], b[1]); });
        line(g, w, edge, () => { g.moveTo(a[0], a[1]); g.lineTo(b[0], b[1]); });
      };
      g.globalAlpha = 0.18;
      for (let i = 0; i < 9; i++) { const x = R() * 512, y = 120 + R() * 110; line(g, 2, edge, () => { g.arc(x, y, 7, Math.PI, TAU); g.arc(x + 12, y, 5, Math.PI, TAU * 0.98); }); }
      g.globalAlpha = 1;
      lap([F - 16, -6], [F + 36, 74], 15);
      lap([F + 16, -6], [F - 92, 156], 18);
      rect(g, 0, 150, 512, 22, t.c3 ?? shade(c, 0.3));
      line(g, 6, t.c3 ?? shade(c, 0.3), () => { g.moveTo(F + 10, 170); g.lineTo(F + 4, 250); g.moveTo(F + 24, 170); g.lineTo(F + 30, 246); });
      break;
    }
    case 'monk':
      line(g, 22, c2, () => { g.moveTo(F - 16, -6); g.lineTo(F + 36, 74); });
      line(g, 26, c2, () => { g.moveTo(F + 16, -6); g.lineTo(F - 92, 156); });
      knit(g, 512, 256);
      break;
    case 'robe':
      line(g, 12, c2, () => g.ellipse(F, -2, 40, 34, 0, 0, Math.PI));
      line(g, 3, shade(c, 0.4), () => { g.moveTo(F - 26, 26); g.quadraticCurveTo(F - 70, 50, F - 128, 70); });
      rect(g, 0, 150, 512, 14, t.c3 ?? '#1e1f22');
      for (const x of [F - 30, F, F + 30, 128, 384]) rect(g, x - 5, 151, 10, 12, '#c9a24a');
      break;
    case 'uniform':
      rect(g, 0, 0, 512, 32, c2);
      rect(g, 104, 0, 44, 256, c2);
      rect(g, 364, 0, 44, 256, c2);
      rect(g, F - 2, 14, 4, hem - 14, shade(c, 0.25));
      ell(g, 300, 66, 11, 11, '#c0262c');
      ell(g, 300, 66, 6, 6, '#ffffff');
      rect(g, 0, hem - 14, 512, 14, shade(c, 0.12));
      break;
    case 'pupil':
      line(g, 3, shade(c, 0.12), () => { g.moveTo(F, 30); g.lineTo(F, hem); });
      pocket(g, 298, 66, 30, 26, shade(c, 0.16));
      poly(g, [[F - 34, 2], [F + 34, 2], [F, 44]], c2);
      poly(g, [[F - 8, 34], [F - 2, 36], [F - 14, 84], [F - 24, 80]], c2);
      poly(g, [[F + 8, 34], [F + 2, 36], [F + 16, 78], [F + 26, 74]], c2);
      ell(g, F, 36, 9, 8, shade(c2, 0.15));
      break;
    case 'dress':
      if (t.c2 && t.text !== 'collar') flowers(g, R, 90, 6, [t.c2], 512, 256);
      if (t.text === 'collar') {
        ell(g, F - 22, 6, 26, 16, t.c2 ?? '#ffffff', -0.3);
        ell(g, F + 22, 6, 26, 16, t.c2 ?? '#ffffff', 0.3);
        for (const y of [40, 70, 100]) ell(g, F, y, 3, 3, shade(c, 0.3));
      } else {
        // Sundress: bare shoulders, two straps.
        rect(g, 0, 0, 512, 40, skin);
        ell(g, F, 40, 70, 16, skin);
        for (const x of [F - 52, F + 52, 384 - 50, 384 + 50]) rect(g, x - 6, 0, 12, 44, c);
      }
      rect(g, 0, 138, 512, 6, shade(c, 0.12));
      break;
    case 'workJacket':
      rect(g, 0, 0, 512, 14, shade(c, 0.25));
      rect(g, F - 2, 12, 4, hem - 12, shade(c, 0.45));
      pocket(g, 196, 54, 40, 34, shade(c, 0.3));
      pocket(g, 276, 54, 40, 34, shade(c, 0.3));
      if (t.c2 && t.c2 !== c) rect(g, 0, 104, 512, 10, t.c2);
      rect(g, 0, hem - 18, 512, 18, shade(c, 0.18));
      g.globalAlpha = 0.08;
      for (let i = 0; i < 200; i++) { g.fillStyle = R() < 0.5 ? '#000' : '#fff'; g.fillRect(R() * 512, R() * 256, 3, 3); }
      g.globalAlpha = 1;
      break;
    case 'security':
      rect(g, 104, 0, 46, 18, shade(c, -0.2));
      rect(g, 362, 0, 46, 18, shade(c, -0.2));
      line(g, 3, shade(c, 0.3), () => { g.moveTo(F, 20); g.lineTo(F, hem); });
      for (let y = 40; y < hem; y += 34) ell(g, F + 3, y, 2.6, 2.6, '#c9a24a');
      pocket(g, 196, 60, 36, 32, shade(c, 0.3));
      pocket(g, 280, 60, 36, 32, shade(c, 0.3));
      poly(g, [[296, 44], [318, 44], [318, 58], [307, 64], [296, 58]], c2);
      line(g, 4, shade(c, 0.35), () => { g.moveTo(F - 34, 0); g.lineTo(F, 22); g.lineTo(F + 34, 0); });
      break;
    case 'chef':
      rect(g, 0, 0, 512, 16, shade(c, 0.06));
      line(g, 3, shade(c, 0.14), () => { g.moveTo(F - 50, 16); g.quadraticCurveTo(F + 40, 30, F + 46, hem); });
      for (let y = 40; y < hem; y += 32) { ell(g, F - 26, y, 4, 4, c2); ell(g, F + 30, y, 4, 4, c2); }
      break;
    case 'qipao': {
      const trim = t.c3 ?? shade(c, 0.35);
      const R2 = rand(hash(ch.id) + 1);
      for (let i = 0; i < 26; i++) {
        const x = R2() * 512, y = R2() * 256, s = 0.6 + R2() * 0.5;
        for (let k = 0; k < 5; k++) { const a = (k / 5) * TAU; ell(g, x + Math.cos(a) * 7 * s, y + Math.sin(a) * 7 * s, 5 * s, 5 * s, c2); }
        ell(g, x, y, 3 * s, 3 * s, shade(c2, 0.3));
      }
      rect(g, 0, 0, 512, 16, trim);
      line(g, 5, trim, () => { g.moveTo(F, 16); g.quadraticCurveTo(F - 30, 40, F - 96, 62); });
      frogs(g, F - 40, [36], c2);
      frogs(g, F - 80, [56], c2);
      break;
    }
    case 'mandarin':
      knit(g, 512, 256);
      rect(g, 0, 0, 512, 14, shade(c, 0.2));
      line(g, 2.5, shade(c, 0.4), () => { g.moveTo(F, 14); g.lineTo(F, hem); });
      frogs(g, F, [32, 70, 108, 146, 184], t.c2 ?? shade(c, -0.4));
      break;
    case 'cardigan':
      knit(g, 512, 256);
      poly(g, [[F - 30, 0], [F + 30, 0], [F + 12, 120], [F + 12, hem], [F - 12, hem], [F - 12, 120]], c2);
      line(g, 5, shade(c, 0.25), () => { g.moveTo(F - 30, 0); g.lineTo(F - 12, 120); g.lineTo(F - 12, hem); g.moveTo(F + 30, 0); g.lineTo(F + 12, 120); g.lineTo(F + 12, hem); });
      for (let y = 128; y < hem; y += 26) ell(g, F - 18, y, 3.4, 3.4, shade(c, 0.4));
      pocket(g, 176, 160, 44, 36, shade(c, 0.2));
      pocket(g, 292, 160, 44, 36, shade(c, 0.2));
      break;
    case 'hoodie':
      g.fillStyle = shade(c, 0.16);
      g.beginPath();
      g.roundRect(F - 58, 146, 116, 60, 14);
      g.fill();
      rect(g, 0, hem - 16, 512, 16, shade(c, 0.16));
      line(g, 4, '#f2f2f0', () => { g.moveTo(F - 14, 0); g.lineTo(F - 18, 72); g.moveTo(F + 14, 0); g.lineTo(F + 18, 72); });
      if (t.text) text(g, t.text, F, 104, t.text.length > 2 ? 34 : 48, c2);
      break;
    case 'sweater':
      knit(g, 512, 256);
      rect(g, 0, 78, 512, 30, c2);
      g.fillStyle = c;
      for (let x = 0; x < 512; x += 20) { g.beginPath(); g.moveTo(x, 78); g.lineTo(x + 10, 92); g.lineTo(x + 20, 78); g.fill(); g.beginPath(); g.moveTo(x, 108); g.lineTo(x + 10, 94); g.lineTo(x + 20, 108); g.fill(); }
      rect(g, 0, 0, 512, 12, shade(c, 0.12));
      rect(g, 0, hem - 18, 512, 18, shade(c, 0.12));
      break;
    case 'fishvest':
      rect(g, F - 30, 0, 60, 256, c2);
      rect(g, 104, 0, 46, 256, c2);
      rect(g, 362, 0, 46, 256, c2);
      for (const x of [160, 300]) for (const y of [50, 100, 150]) { rect(g, x, y, 46, 36, shade(c, 0.14)); rect(g, x, y, 46, 8, shade(c, 0.24)); }
      rect(g, F - 34, 0, 4, hem, shade(c, 0.3));
      rect(g, F + 30, 0, 4, hem, shade(c, 0.3));
      break;
    case 'bluePrint':
      for (let y = 0; y < 256; y += 22) for (let x = (y / 22) % 2 ? 11 : 0; x < 512; x += 22) { ell(g, x, y, 3, 3, c2); ell(g, x + 5, y, 1.5, 1.5, c2); }
      rect(g, 0, 0, 512, 12, shade(c, 0.25));
      line(g, 5, c2, () => { g.moveTo(F, 12); g.quadraticCurveTo(F - 30, 40, F - 100, 64); });
      for (const [x, y] of [[F - 26, 30], [F - 62, 50], [F - 100, 64]]) ell(g, x, y, 4, 4, c2);
      break;
    case 'whitecoat':
      poly(g, [[F - 34, 0], [F + 34, 0], [F + 10, 104], [F - 10, 104]], c2);
      line(g, 4, shade(c, 0.12), () => { g.moveTo(F - 36, 0); g.lineTo(F - 10, 104); g.lineTo(F - 6, hem); g.moveTo(F + 36, 0); g.lineTo(F + 10, 104); g.lineTo(F + 6, hem); });
      pocket(g, 170, 150, 48, 40, shade(c, 0.14));
      pocket(g, 296, 150, 48, 40, shade(c, 0.14));
      pocket(g, 290, 66, 36, 30, shade(c, 0.14));
      rect(g, 300, 58, 3, 18, '#2e5aa3');
      break;
    case 'warden':
      rect(g, 150, 30, 212, hem - 30, c2);
      rect(g, 0, 30, 106, hem - 30, c2);
      rect(g, 406, 30, 106, hem - 30, c2);
      poly(g, [[F - 44, 30], [F + 44, 30], [F, 90]], c);
      for (const y of [124, 170]) { rect(g, 150, y, 212, 11, '#dadde2'); rect(g, 0, y, 106, 11, '#dadde2'); rect(g, 406, y, 106, 11, '#dadde2'); }
      line(g, 4, shade(c, 0.3), () => { g.moveTo(F - 34, 0); g.lineTo(F, 22); g.lineTo(F + 34, 0); });
      break;
    case 'apron':
      line(g, 3, shade(c2, 0.1), () => { g.moveTo(F, 20); g.lineTo(F, hem); });
      rect(g, F - 84, 40, 168, 216, c);
      line(g, 6, c, () => { g.moveTo(F - 80, 44); g.lineTo(F - 30, 0); g.moveTo(F + 80, 44); g.lineTo(F + 30, 0); });
      rect(g, 0, 130, 512, 8, c);
      pocket(g, F - 40, 150, 80, 40, shade(c, 0.25));
      break;
    case 'suit':
    case 'blazer': {
      const shirt = t.p === 'suit' ? '#f2f2f0' : c2;
      poly(g, [[F - 36, 0], [F + 36, 0], [F + 4, 116], [F - 4, 116]], shirt);
      if (t.p === 'suit') {
        poly(g, [[F - 8, 4], [F + 8, 4], [F + 5, 20], [F - 5, 20]], shade(c2, 0.15));
        poly(g, [[F - 5, 20], [F + 5, 20], [F + 10, 110], [F, 122], [F - 10, 110]], c2);
      }
      line(g, 5, shade(c, 0.35), () => { g.moveTo(F - 38, 0); g.lineTo(F - 52, 40); g.lineTo(F - 4, 118); g.moveTo(F + 38, 0); g.lineTo(F + 52, 40); g.lineTo(F + 4, 118); });
      line(g, 3, shade(c, 0.3), () => { g.moveTo(F, 118); g.lineTo(F, hem); });
      ell(g, F + 6, 150, 4, 4, shade(c, 0.5));
      if (t.p === 'suit') ell(g, F + 6, 190, 4, 4, shade(c, 0.5));
      line(g, 3, shade(c, 0.3), () => { g.moveTo(290, 66); g.lineTo(324, 64); });
      break;
    }
    case 'pajama':
      for (let x = 0; x < 512; x += 24) rect(g, x, 0, 10, 256, c2);
      line(g, 4, shade(c, 0.3), () => { g.moveTo(F - 34, 0); g.lineTo(F, 30); g.lineTo(F + 34, 0); });
      for (let y = 50; y < hem; y += 36) ell(g, F + 3, y, 3.6, 3.6, '#f4f4f2');
      pocket(g, 298, 64, 34, 30, shade(c, 0.35));
      break;
    case 'denimJacket':
      g.globalAlpha = 0.12;
      for (let i = 0; i < 900; i++) { g.fillStyle = R() < 0.5 ? '#000' : '#fff'; g.fillRect(R() * 512, R() * 256, 4, 1.5); }
      g.globalAlpha = 1;
      rect(g, F - 26, 0, 52, 256, c2);
      for (const x of [186, 288]) { rect(g, x, 56, 40, 32, shade(c, 0.12)); rect(g, x, 56, 40, 10, shade(c, 0.22)); }
      line(g, 2.5, '#c98b3a', () => { g.moveTo(0, 110); g.lineTo(512, 110); });
      rect(g, 0, hem - 20, 512, 20, shade(c, 0.12));
      line(g, 4, shade(c, 0.3), () => { g.moveTo(F - 26, 0); g.lineTo(F - 26, hem); g.moveTo(F + 26, 0); g.lineTo(F + 26, hem); });
      break;
    case 'bomber':
      poly(g, [[F - 28, 0], [F + 28, 0], [F, 48]], '#1e1f22');
      rect(g, 0, hem - 26, 512, 26, shade(c, 0.32));
      rect(g, 0, 0, 512, 10, shade(c, 0.32));
      g.globalAlpha = 0.3;
      g.fillStyle = '#000';
      for (let x = 0; x < 512; x += 5) { g.fillRect(x, hem - 26, 1.5, 26); g.fillRect(x, 0, 1.5, 10); }
      g.globalAlpha = 1;
      rect(g, F - 1.5, 48, 3, hem - 74, '#b9b7ac');
      line(g, 3, shade(c, 0.4), () => { g.moveTo(206, 140); g.lineTo(216, 186); g.moveTo(306, 140); g.lineTo(296, 186); });
      rect(g, 140, 60, 20, 6, shade(c, -0.25));
      break;
    case 'blouse':
      g.globalAlpha = 0.1;
      for (let y = 0; y < 256; y += 16) { g.fillStyle = y % 32 ? '#fff' : '#000'; g.fillRect(0, y, 512, 8); }
      g.globalAlpha = 1;
      ell(g, F - 14, 16, 14, 8, c2, -0.4);
      ell(g, F + 14, 16, 14, 8, c2, 0.4);
      ell(g, F, 18, 6, 6, shade(c2, 0.2));
      line(g, 5, c2, () => { g.moveTo(F - 4, 22); g.lineTo(F - 12, 64); g.moveTo(F + 4, 22); g.lineTo(F + 14, 60); });
      break;
    case 'bare':
      // No shirt: chest, belly and the odd chest hair.
      for (const s of [-1, 1]) {
        soft(g, F + s * 40, 58, 40, 24, shade(skin, 0.14), 0.55);
        ell(g, F + s * 40, 66, 4, 3.4, shade(skin, 0.38));
        soft(g, 128 + (s > 0 ? 256 : 0), 80, 34, 70, shade(skin, 0.2), 0.45);
      }
      soft(g, F, 160, 70, 54, shade(skin, -0.12), 0.5);
      ell(g, F, 176, 3.5, 4.5, shade(skin, 0.45));
      g.globalAlpha = 0.5;
      for (let i = 0; i < 40; i++) { const x = F + (R() - 0.5) * 50, y = 44 + R() * 60; line(g, 1.2, '#2a1f18', () => { g.moveTo(x, y); g.lineTo(x + 2, y + 4); }); }
      g.globalAlpha = 1;
      break;
    case 'tropical':
      // About 580 design pixels to the metre round the chest, 390 up it.
      tropical(g, 512, 256, 580, 390, R);
      // A camp collar lying open in a narrow V, the placket and dark buttons down the front.
      poly(g, [[F - 24, 0], [F + 24, 0], [F, 40]], skin);
      soft(g, F, 8, 22, 12, shade(skin, 0.3), 0.5);
      rect(g, 0, 0, F - 60, 7, 'rgba(0,0,0,0.4)');
      rect(g, F + 60, 0, 512 - F - 60, 7, 'rgba(0,0,0,0.4)');
      for (const s of [-1, 1]) {
        const lapel = [[F + s * 24, 0], [F + s * 4, 42], [F + s * 40, 32], [F + s * 66, 6], [F + s * 60, 0]];
        poly(g, lapel, 'rgba(8,8,10,0.45)');
        line(g, 2, 'rgba(214,222,204,0.35)', () => lapel.forEach(([x, y], i) => (i ? g.lineTo(x, y) : g.moveTo(x, y))));
      }
      line(g, 2.5, 'rgba(0,0,0,0.65)', () => { g.moveTo(F, 42); g.lineTo(F, hem); });
      line(g, 1.5, 'rgba(220,226,214,0.18)', () => { g.moveTo(F + 9, 42); g.lineTo(F + 9, hem); });
      for (let y = 64; y < hem - 8; y += 34) { ell(g, F + 4, y, 3.4, 3.4, '#2b2c2f'); ell(g, F + 4, y, 1.4, 1.4, '#4a4b4f'); }
      break;
    case 'shopVest':
      rect(g, 104, 0, 46, 256, c2);
      rect(g, 362, 0, 46, 256, c2);
      poly(g, [[F - 38, 0], [F + 38, 0], [F, 90]], c2);
      for (let y = 100; y < hem; y += 28) ell(g, F, y, 3.4, 3.4, '#c9a24a');
      rect(g, 290, 60, 34, 12, '#f2f2f0');
      line(g, 4, shade(c2, 0.2), () => { g.moveTo(F - 30, 0); g.lineTo(F, 20); g.lineTo(F + 30, 0); });
      break;
  }
  if (!ONE_PIECE.includes(t.p)) {
    rect(g, 0, hem, 512, 256 - hem, ch.bottomFabric && !TINTED.includes(ch.bottomFabric.k) ? (ch.bottomFabric.c ?? ch.bottomColor) : ch.bottomColor);
    if (t.tucked) { rect(g, 0, hem - 6, 512, 12, '#3a2c22'); rect(g, F - 8, hem - 7, 16, 14, '#c8c8c4'); }
  }
  shadeTorso(g, ch);
}

// ---------- arm and leg cloth (design space 256 x 256: x = 0 the front, y = 0 the top) ----------

function paintFabric(g: G, f: Fabric): void {
  const c = f.c ?? '#ffffff', c2 = f.c2 ?? shade(c, 0.3), R = rand(hash(f.k + c));
  switch (f.k) {
    case 'plain': case 'skin': rect(g, 0, 0, 256, 256, '#ffffff'); break;
    // Short sleeves: about 720 design pixels to the metre round the arm, 1330 down the sleeve.
    case 'tropical': tropical(g, 256, 256, 720, 1330, R); rect(g, 0, 243, 256, 4, 'rgba(0,0,0,0.5)'); break;
    case 'denim':
      rect(g, 0, 0, 256, 256, '#e2e2e2');
      g.globalAlpha = 0.18;
      for (let i = 0; i < 1400; i++) { g.fillStyle = R() < 0.5 ? '#000' : '#fff'; g.fillRect(R() * 256, R() * 256, 5, 1.2); }
      g.globalAlpha = 0.22;
      g.fillStyle = '#fff';
      g.fillRect(0, 40, 256, 90);
      g.globalAlpha = 0.3;
      g.fillStyle = '#000';
      for (const y of [214, 232]) g.fillRect(0, y, 256, 4);
      g.globalAlpha = 1;
      line(g, 2, '#9c8a6a', () => { g.moveTo(64, 0); g.lineTo(64, 256); g.moveTo(192, 0); g.lineTo(192, 256); });
      break;
    case 'pleat':
      rect(g, 0, 0, 256, 256, '#e8e8e8');
      g.globalAlpha = 0.22;
      g.fillStyle = '#000';
      for (let x = 0; x < 256; x += 16) g.fillRect(x, 0, 4, 256);
      g.globalAlpha = 1;
      break;
    case 'floral': rect(g, 0, 0, 256, 256, c); flowers(g, R, 80, 6, [c2, shade(c2, 0.15)], 256, 256); break;
    case 'plaid': plaid(g, c, c2, 256, 256, 28); break;
    case 'stripes': rect(g, 0, 0, 256, 256, c); rect(g, 56, 0, 16, 256, c2); rect(g, 184, 0, 16, 256, c2); break;
    case 'sideStripe': rect(g, 0, 0, 256, 256, c); rect(g, 58, 0, 10, 256, c2); rect(g, 188, 0, 10, 256, c2); break;
    case 'hanfuSkirt':
      rect(g, 0, 0, 256, 256, c);
      g.globalAlpha = 0.16;
      g.fillStyle = '#000';
      for (let x = 0; x < 256; x += 12) g.fillRect(x, 0, 2.5, 256);
      g.globalAlpha = 1;
      rect(g, 0, 218, 256, 38, c2);
      rect(g, 0, 214, 256, 4, '#f4f1ea');
      for (const [x, y] of [[20, 200], [40, 190], [60, 204], [210, 196], [230, 188]]) for (let k = 0; k < 5; k++) { const a = (k / 5) * TAU; ell(g, x + Math.cos(a) * 3, y + Math.sin(a) * 3, 2.6, 2.6, '#f4f1ea'); }
      break;
    case 'cuff': rect(g, 0, 0, 256, 256, c); rect(g, 0, 206, 256, 50, c2); rect(g, 0, 200, 256, 6, '#f4f1ea'); break;
    case 'hem': rect(g, 0, 0, 256, 256, c); rect(g, 0, 224, 256, 32, c2); break;
    case 'qipao':
      rect(g, 0, 0, 256, 256, c);
      for (let i = 0; i < 16; i++) {
        const x = R() * 256, y = R() * 256, s = 0.6 + R() * 0.5;
        for (let k = 0; k < 5; k++) { const a = (k / 5) * TAU; ell(g, x + Math.cos(a) * 7 * s, y + Math.sin(a) * 7 * s, 5 * s, 5 * s, c2); }
      }
      break;
    case 'houndstooth':
      rect(g, 0, 0, 256, 256, '#f2f2ee');
      for (let y = 0; y < 256; y += 12) for (let x = (y / 12) % 2 ? 6 : 0; x < 256; x += 12) rect(g, x, y, 6, 6, '#2a2a2a');
      break;
    case 'pajama': rect(g, 0, 0, 256, 256, c); for (let x = 0; x < 256; x += 24) rect(g, x, 0, 10, 256, c2); break;
    case 'bluePrint':
      rect(g, 0, 0, 256, 256, c);
      for (let y = 0; y < 256; y += 22) for (let x = (y / 22) % 2 ? 11 : 0; x < 256; x += 22) ell(g, x, y, 3, 3, c2);
      break;
    case 'sunsleeve':
      rect(g, 0, 0, 256, 256, c);
      g.globalAlpha = 0.6;
      flowers(g, R, 40, 7, [c2], 256, 256);
      g.globalAlpha = 1;
      break;
    case 'band': rect(g, 0, 0, 256, 256, c); rect(g, 0, 120, 256, 26, '#c9cdd3'); rect(g, 0, 128, 256, 6, '#f1f3f5'); break;
    case 'hairy':
      rect(g, 0, 0, 256, 256, '#ffffff');
      g.globalAlpha = 0.45;
      for (let i = 0; i < 500; i++) { const x = R() * 256, y = 30 + R() * 226; line(g, 1.4, '#3a2a20', () => { g.moveTo(x, y); g.lineTo(x + 1.5, y + 5); }); }
      g.globalAlpha = 1;
      break;
  }
  shadeFabric(g, f);
}

// ---------- faces (design space 512 x 256: the face is centred on x = 128, the back of the head on x = 384) ----------

function paintFace(g: G, ch: Character): void {
  const skin = ch.skin, f = ch.face ?? {}, fem = ch.sex === 'f', kid = ch.age === 'kid', old = ch.age === 'old';
  const R = rand(hash(ch.id) + 7);
  rect(g, 0, 0, 512, 256, skin);
  // Hair on the scalp, under the hair mesh (also what shows of a buzz cut or a bald crown).
  const hairC = ch.hairColor;
  if (ch.hair === 'bald') {
    g.globalAlpha = 0.85;
    rect(g, 256, 96, 256, 54, hairC);
    rect(g, 0, 100, 10, 44, hairC);
    rect(g, 244, 100, 12, 44, hairC);
    g.globalAlpha = 1;
  } else if (ch.hair !== 'none') {
    // The player's hair is grown on the skull and covers it (heroHair.ts): only a shadow of stubble below its edge.
    g.globalAlpha = ch === HERO ? 0.3 : ch.hair === 'undercut' || ch.hair === 'buzz' ? 0.6 : ch.hair === 'crew' ? 0.8 : 1;
    const top = fem ? 66 : ch.hair === 'crew' ? 64 : 58, nape = fem ? 200 : 160;
    g.beginPath();
    g.moveTo(0, 0);
    g.lineTo(512, 0);
    g.lineTo(512, nape);
    g.lineTo(256, nape);
    g.lineTo(256, 132);
    g.lineTo(242, 132);
    g.quadraticCurveTo(214, top, 128, top);
    g.quadraticCurveTo(42, top, 14, 132);
    g.lineTo(0, 132);
    g.closePath();
    g.fillStyle = hairC;
    g.fill();
    g.globalAlpha = 1;
  } else {
    soft(g, 128, 40, 120, 40, shade(skin, 0.08), 0.5);
  }
  // Painted light and shade: the face lit from the front, the sides and back of the head darker,
  // shadow under the brow, the cheekbones, the jaw, the lower lip and the chin.
  wrapShade(g, 512, 256, [[0, 0.8], [0.13, 0.9], [0.25, 1], [0.37, 0.9], [0.5, 0.8], [0.75, 0.76], [1, 0.8]], true);
  bandShade(g, 512, 206, 256, 1, 0.84, true);
  g.save();
  g.globalCompositeOperation = 'multiply';
  for (const s of [-1, 1]) {
    soft(g, 128 + s * 70, 186, 30, 46, grey(0.8, true), 0.45);
    soft(g, 128 + s * 46, 166, 16, 10, grey(0.84, true), 0.35);
  }
  soft(g, 128, 112, 50, 8, grey(0.72, true), 0.5);
  soft(g, 128, 190, 13, 5, grey(0.72, true), 0.45);
  g.restore();
  soft(g, 128, 80, 46, 18, shade(skin, -0.25), 0.3);
  soft(g, 128, 134, 5, 18, shade(skin, -0.3), 0.35);
  for (const s of [-1, 1]) soft(g, 128 + s * 40, 146, 16, 9, shade(skin, -0.22), 0.35);
  soft(g, 128, 203, 14, 7, shade(skin, -0.2), 0.3);
  // The sides of the nose and the folds down to the corners of the mouth.
  if (!kid) {
    for (const s of [-1, 1]) {
      soft(g, 128 + s * 9, 146, 5, 10, shade(skin, 0.22), 0.4);
      g.globalAlpha = 0.18;
      line(g, 2.2, shade(skin, 0.4), () => { g.moveTo(128 + s * 13, 152); g.quadraticCurveTo(128 + s * 21, 168, 128 + s * 17, 184); });
      g.globalAlpha = 1;
    }
  }
  paintFeatures(g, ch, R);
  if (f.wrinkles || old) {
    g.globalAlpha = 0.3;
    line(g, 1.6, shade(skin, 0.4), () => { g.moveTo(114, 160); g.quadraticCurveTo(108, 172, 111, 184); g.moveTo(142, 160); g.quadraticCurveTo(148, 172, 145, 184); });
    if (old) for (const y of [84, 92, 100]) line(g, 1.5, shade(skin, 0.4), () => { g.moveTo(104, y); g.quadraticCurveTo(128, y - 3, 152, y); });
    g.globalAlpha = 1;
  }
  if (f.stubble) {
    g.fillStyle = shade(skin, 0.5);
    g.globalAlpha = 0.18;
    for (let i = 0; i < 900; i++) {
      const x = 86 + R() * 84, y = 158 + R() * 60;
      if (Math.abs(x - 128) < 16 && Math.abs(y - 177) < 6) continue;
      g.fillRect(x, y, 2, 2);
    }
    g.globalAlpha = 1;
  }
  if (f.flush) {
    soft(g, 96, 158, 26, 18, '#d8443c', 0.45);
    soft(g, 160, 158, 26, 18, '#d8443c', 0.45);
    soft(g, 128, 150, 10, 10, '#d8443c', 0.55);
  }
  soft(g, 128, 224, 34, 8, shade(skin, 0.14), 0.18);
  grain(g, 512, 256, R, 0.018);
}

/**
 * Expressions (docs/art-style.html EXPR, B24). brow: how far the inner and outer ends of the brows
 * come down (up if negative), browR only the brow on the picture's right; eye: how wide the eyes
 * open, lid: the upper lid lowered, lift: the lower lid pushed up; mouth: the corners down (left,
 * right), w: the mouth's half width, talk: how far open.
 */
const EXPR: Record<Expr, { brow: [number, number]; browR?: [number, number]; eye: number; lid: number; lift: number; mouth: [number, number]; w: number; talk?: number; cheeks?: boolean; crow?: boolean; crease?: boolean; bags?: boolean }> = {
  calm: { brow: [0, 0], eye: 1, lid: 0, lift: 0, mouth: [0, 0], w: 9 },
  smile: { brow: [-0.6, -0.4], eye: 0.9, lid: 0, lift: 1.6, mouth: [-2.6, -2.6], w: 10, cheeks: true, crow: true },
  talk: { brow: [-1.4, -0.8], eye: 1.08, lid: 0, lift: 0, mouth: [0.3, 0.3], w: 8, talk: 2.6 },
  frown: { brow: [2.4, -0.8], eye: 0.82, lid: 0.3, lift: 0.6, mouth: [2.0, 2.0], w: 8.4, crease: true },
  tired: { brow: [-1.6, 1.0], eye: 0.95, lid: 1.6, lift: 0, mouth: [1.0, 1.0], w: 8.6, bags: true },
  smirk: { brow: [0.4, 0], browR: [-1.6, -1.8], eye: 0.92, lid: 0.5, lift: 0.6, mouth: [0.6, -3.0], w: 9.4 },
};
/** Passers-by look calm or pleased mostly, some talking, a few tired or cross. */
const CROWD_EXPR: Expr[] = ['calm', 'calm', 'calm', 'smile', 'smile', 'talk', 'tired', 'frown'];
export const exprOf = (ch: Character): Expr => ch.face?.expr ?? CROWD_EXPR[hash(ch.id + ':expr') % CROWD_EXPR.length];

/** A colour lighter (k > 1) or darker (k < 1), as the design doc's tone(). */
function tone(hex: string, k: number): string {
  const c = new THREE.Color(hex);
  const f = (v: number) => (k <= 1 ? v * k : v + (1 - v) * (k - 1));
  return '#' + c.setRGB(f(c.r), f(c.g), f(c.b)).getHexString();
}
const mix = (a: string, b: string, t: number) => '#' + new THREE.Color(a).lerp(new THREE.Color(b), t).getHexString();

/**
 * The eyes, brows, nose and mouth (docs/art-style.html paintHead, B24): almond eyes with big dark
 * irises under a heavy upper lid, solid brows with hairs, the wings of the nose, the upper lip in
 * shadow and the lower one lit, all set by the expression. Drawn in the design doc's units round
 * the middle of the eyes, stretched to this head's layout (eyes on y = 124, the mouth on 178).
 */
function paintFeatures(g: G, ch: Character, R: () => number): void {
  const f = ch.face ?? {}, skin = ch.skin, fem = ch.sex === 'f';
  const E = EXPR[exprOf(ch)];
  const e = 15.9, yBrow = -16.4, yNose = 23.9, yMouth = 46.3;
  g.save();
  g.translate(128, 124);
  g.scale(1.8, 1.17);
  // Sockets, the bridge of the nose, the cheekbones, and the brow's shadow.
  for (const s of [-1, 1]) {
    soft(g, s * e, 1, 9, 5, tone(skin, 0.7), 0.3);
    soft(g, s * e * 1.3, 12, 9, 6, tone(skin, 1.12), 0.3);
  }
  soft(g, 0, 8, 3, 10, tone(skin, 1.25), 0.4);
  soft(g, 0, yBrow + 5, 21, 4, tone(skin, 0.62), 0.35);
  if (E.cheeks) for (const s of [-1, 1]) { soft(g, s * e * 1.2, 15, 10, 7, tone(skin, 1.16), 0.45); soft(g, s * e * 1.25, 24, 9, 3, tone(skin, 0.68), 0.3); }
  if (f.blush) for (const s of [-1, 1]) soft(g, s * e * 1.25, 30, 8, 5, '#e07a7a', 0.3);
  if (E.crease) for (const s of [-1, 1]) { g.globalAlpha = 0.55; line(g, 0.9, tone(skin, 0.58), () => { g.moveTo(s * 2.4, yBrow - 3); g.quadraticCurveTo(s * 1.6, yBrow, s * 2.0, yBrow + 3.5); }); g.globalAlpha = 1; }
  // Brows: solid, with hairs drawn over them.
  const browC = ch.age === 'old' && ch.hairColor !== HAIR.black ? shade(ch.hairColor, 0.15) : ch.hair === 'bald' || ch.hairColor === HAIR.grey ? '#5a5650' : ch.hairColor === HAIR.black ? '#1f1915' : shade(ch.hairColor, 0.25);
  const th = f.brows === 'thin' ? 2.2 : f.brows === 'thick' ? 5.0 : fem ? 2.8 : 4.0;
  for (const s of [-1, 1]) {
    const [bi, bo] = s > 0 && E.browR ? E.browR : E.brow;
    g.save();
    g.translate(s * e, yBrow);
    g.scale(s, 1);
    g.globalAlpha = 0.95;
    g.fillStyle = browC;
    g.beginPath();
    g.moveTo(-7.5, 1.5 + bi);
    g.quadraticCurveTo(1.5, -th * 0.6 - 1.5 + (bi + bo) / 2, 10.5, 0.8 + bo);
    g.quadraticCurveTo(2, 1.2 + (bi + bo) / 2 + th * 0.35, -7.5, 1.5 + bi + th);
    g.closePath();
    g.fill();
    g.globalAlpha = 0.7;
    for (let k = 0; k < 16; k++) {
      const t = k / 15, x = -7 + 16.5 * t, y = 1.5 + bi + th * 0.8 + (0.9 + bo - 1.5 - bi - th * 0.8) * t - th * 0.35 * Math.sin(t * Math.PI);
      line(g, 0.6, shade(browC, 0.3), () => { g.moveTo(x, y + 0.6); g.lineTo(x + 1.6, y - th * 0.45 * (1 - t * 0.5)); });
    }
    g.restore();
  }
  // Eyes: almond shaped, the inner corner low and the outer a little up; a big dark iris (drawn
  // tall: across, this texture's units are longer than down); a heavy line along the upper lid.
  const lidC = f.liner ? '#0c0806' : '#1c120c';
  for (const s of [-1, 1]) {
    const x = s * e, rx = 7.8;
    const top = 5.6 * E.eye - E.lid, bot = 4.2 * E.eye - E.lift;
    const xi = x - s * rx, xo = x + s * rx, yi = 0.6, yo = -0.5;
    const upper = () => { g.moveTo(xi, yi); g.bezierCurveTo(x - s * rx * 0.45, -top, x + s * rx * 0.5, -top, xo, yo); };
    const lower = () => g.bezierCurveTo(x + s * rx * 0.45, bot, x - s * rx * 0.5, bot, xi, yi);
    const almond = () => { g.beginPath(); upper(); lower(); g.closePath(); };
    if (f.wrinkles || ch.age === 'old' || E.bags) { soft(g, x + s, 5.5, 8, 3, '#5a3a3a', 0.22); g.globalAlpha = 0.35; line(g, 0.7, tone(skin, 0.62), () => { g.moveTo(x - s * 5, 5.5); g.quadraticCurveTo(x, 7.5, x + s * 6, 5); }); g.globalAlpha = 1; }
    soft(g, x, -top * 0.85, 9, 2.6, tone(skin, 0.6), 0.4);
    g.fillStyle = '#e6ded2';
    almond();
    g.fill();
    g.save();
    almond();
    g.clip();
    const ix = x + s * 0.3, iy = 0.3;
    ell(g, ix, iy, 3.1, 5.4, '#1e140d');
    ell(g, ix, iy + 0.5, 2.4, 4.2, f.eyes ?? '#3b2618');
    ell(g, ix, iy, 1.1, 2.0, '#0a0604');
    const shadow = g.createLinearGradient(0, -top, 0, -top * 0.1);
    shadow.addColorStop(0, 'rgba(25,15,10,0.6)');
    shadow.addColorStop(1, 'rgba(25,15,10,0)');
    g.fillStyle = shadow;
    g.fillRect(x - rx, -top, rx * 2, top * 0.9);
    ell(g, ix + 1.0, iy - 1.8, 0.7, 1.2, 'rgba(255,255,255,0.9)');
    g.restore();
    line(g, f.liner ? 2.0 : 1.6, lidC, upper);
    poly(g, [[xo, yo], [xo + s * (f.liner ? 2.2 : 1.0), yo - 1.1], [x + s * rx * 0.55, -top * 0.72]], lidC);
    g.globalAlpha = 0.65;
    line(g, 0.8, tone(skin, 0.5), () => { g.moveTo(xo, yo); g.bezierCurveTo(x + s * rx * 0.45, bot, x - s * rx * 0.5, bot, xi, yi); });
    g.globalAlpha = 0.6;
    if (E.lid > 0.6) line(g, 0.9, tone(skin, 0.6), () => { g.moveTo(xi + s, yi - 2); g.quadraticCurveTo(x, -top - 2.2, xo - s * 0.5, yo - 1.6); });
    if (E.crow || f.wrinkles || ch.age === 'old') for (let k = 0; k < 3; k++) line(g, 0.8, tone(skin, 0.64), () => { g.moveTo(xo + s * 1.2, yo + (k - 1) * 1.6); g.lineTo(xo + s * 4.4, yo + (k - 1) * 2.8); });
    g.globalAlpha = 1;
  }
  // Nose: the wings, a shadow under the tip, the nostrils.
  soft(g, 0, yNose + 3, 6, 2.2, tone(skin, 0.6), 0.45);
  g.globalAlpha = 0.3;
  for (const s of [-1, 1]) line(g, 0.8, tone(skin, 0.55), () => { g.moveTo(s * 3.6, yNose - 3.5); g.quadraticCurveTo(s * 6.2, yNose - 0.5, s * 3.4, yNose + 1.6); });
  g.globalAlpha = 0.7;
  ell(g, -2.4, yNose + 0.6, 1.4, 0.9, tone(skin, 0.42));
  ell(g, 2.4, yNose + 0.6, 1.4, 0.9, tone(skin, 0.42));
  g.globalAlpha = 1;
  // Mouth: the upper lip darker, the lower lit with a little shine; the corners set by the expression.
  const lip = f.lips ?? mix(skin, '#9a4f48', fem ? 0.62 : 0.45);
  const w = E.w, [cl, cr] = E.mouth, open = E.talk ?? 0;
  const xl = -w, xr = w, yl = yMouth + cl, yr = yMouth + cr, ctl = yMouth + 1.0 - (cl + cr) * 0.3;
  const seam = () => { g.moveTo(xl, yl); g.quadraticCurveTo(0, ctl, xr, yr); };
  g.fillStyle = shade(lip, 0.2);
  g.beginPath();
  g.moveTo(xl, yl);
  g.bezierCurveTo(-w * 0.6, yMouth - 2.2 + cl * 0.5, -3.4, yMouth - 4.4, -2.0, yMouth - 4.2);
  g.lineTo(0, yMouth - 3.4);
  g.lineTo(2.0, yMouth - 4.2);
  g.bezierCurveTo(3.4, yMouth - 4.4, w * 0.6, yMouth - 2.2 + cr * 0.5, xr, yr);
  g.quadraticCurveTo(0, ctl, xl, yl);
  g.fill();
  if (open) {
    const inside = () => { g.beginPath(); seam(); g.quadraticCurveTo(0, ctl + open * 2.4, xl, yl); };
    inside();
    g.fillStyle = '#331310';
    g.fill();
    g.save();
    inside();
    g.clip();
    rect(g, -w * 0.62, ctl - 3, w * 1.24, 3.6, '#e8e2d6');
    g.restore();
  }
  const lo = open * 1.6;
  g.fillStyle = lip;
  g.beginPath();
  g.moveTo(xl + 0.8, yl + 0.4 + lo * 0.5);
  g.quadraticCurveTo(0, ctl + 0.4 + lo, xr - 0.8, yr + 0.4 + lo * 0.5);
  g.bezierCurveTo(w * 0.55, yMouth + 6.2 + lo, -w * 0.55, yMouth + 6.2 + lo, xl + 0.8, yl + 0.4 + lo * 0.5);
  g.fill();
  soft(g, 0, yMouth + 3.2 + lo, 3.6, 1.2, '#ffffff', 0.28);
  soft(g, 0, yMouth + 8.5 + lo, 7, 2.2, tone(skin, 0.7), 0.25);
  line(g, 1.2, 'rgba(42,16,12,0.95)', seam);
  soft(g, xl - 0.6, yl, 1.8, 1.6, '#3a1a14', 0.45);
  soft(g, xr + 0.6, yr, 1.8, 1.6, '#3a1a14', 0.45);
  g.restore();
  void R;
}

// ---------- atlases ----------

/** A texture of equal tiles, each painted in its own design space. */
export class Atlas {
  readonly canvas = document.createElement('canvas');
  private readonly g: G;
  private readonly keys = new Map<string, number>();

  constructor(
    readonly tileW: number,
    readonly tileH: number,
    readonly cols: number,
    readonly rows: number,
    private readonly designW: number,
    private readonly designH: number,
  ) {
    this.canvas.width = tileW * cols;
    this.canvas.height = tileH * rows;
    this.g = this.canvas.getContext('2d')!;
  }

  add(key: string, paint: (g: G) => void): number {
    const known = this.keys.get(key);
    if (known !== undefined) return known;
    const i = this.keys.size;
    if (i >= this.cols * this.rows) return 0;
    const x = (i % this.cols) * this.tileW, y = Math.floor(i / this.cols) * this.tileH;
    const g = this.g;
    g.save();
    g.beginPath();
    g.rect(x, y, this.tileW, this.tileH);
    g.clip();
    g.translate(x, y);
    g.scale(this.tileW / this.designW, this.tileH / this.designH);
    paint(g);
    g.restore();
    this.keys.set(key, i);
    return i;
  }

  /** Texture offset of tile i (v up from the bottom). */
  offset(i: number): [number, number] {
    return [(i % this.cols) / this.cols, 1 - (Math.floor(i / this.cols) + 1) / this.rows];
  }

  private tex: THREE.CanvasTexture | null = null;

  /** Lets the canvas go, for an atlas that will never be drawn (figures.ts): what is painted after is lost. */
  release(): void {
    this.canvas.width = this.canvas.height = 1;
  }

  /** The atlas as a texture, one for all the materials that use it. */
  texture(): THREE.CanvasTexture {
    if (this.tex) return this.tex;
    const t = (this.tex = new THREE.CanvasTexture(this.canvas));
    t.colorSpace = THREE.SRGBColorSpace;
    t.anisotropy = 4;
    return t;
  }
}

export interface Atlases {
  torso: Atlas;
  face: Atlas;
  fabric: Atlas;
  /** Per character: its torso and face tiles. */
  torsoTile: number[];
  faceTile: number[];
  fabricTile: (f: Fabric | undefined) => number;
}

/**
 * The faces of these people in an atlas of their own (`res` as for paintAtlases), tiles in the
 * same places as paintAtlases puts them: people near the camera get them twice as sharp.
 */
export function paintFaces(list: Character[] = CHARACTERS, res = 1): Atlas {
  const n = list.length, cols = Math.min(8, n), rows = Math.ceil(n / cols);
  const face = new Atlas(256 * res, 128 * res, cols, rows, 512, 256);
  for (const ch of list) face.add(ch.id, (g) => paintFace(g, ch));
  return face;
}

/** Paints the atlases for these people (`res`: tile resolution, 1 for the crowd, more for the player up close). */
/**
 * The hero's shirt print for their avatar (figures.ts avatarMaterial `print`): `size` px square,
 * `ppm` pixels to the metre, wrapping left and right.
 */
export function tropicalPrint(size: number, ppm: number): HTMLCanvasElement {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = size;
  tropical(canvas.getContext('2d')!, size, size, ppm, ppm, rand(hash('tropical-print') + 5));
  return canvas;
}

export function paintAtlases(list: Character[] = CHARACTERS, res = 1): Atlases {
  const n = list.length, cols = Math.min(8, n), rows = Math.ceil(n / cols);
  const torso = new Atlas(256 * res, 128 * res, cols, rows, 512, 256);
  const face = paintFaces(list, res);
  const fabric = new Atlas(128 * res, 128 * res, n > 1 ? 8 : 2, n > 1 ? 8 : 2, 256, 256);
  fabric.add('plain', (g) => paintFabric(g, { k: 'plain' }));
  const fabricTile = (f: Fabric | undefined) => (f ? fabric.add(`${f.k}:${f.c ?? ''}:${f.c2 ?? ''}`, (g) => paintFabric(g, f)) : 0);
  fabricTile(SKIN_FABRIC);
  const torsoTile = list.map((ch) => torso.add(ch.id, (g) => paintTorso(g, ch)));
  const faceTile = list.map((ch) => face.add(ch.id, () => undefined));
  for (const ch of list) {
    fabricTile(ch.sleeveFabric);
    fabricTile(ch.bottomFabric);
    fabricTile(ch.forearm?.fabric);
    fabricTile(ch.legFabric);
  }
  return { torso, face, fabric, torsoTile, faceTile, fabricTile };
}
