import * as THREE from 'three';
import { quality } from '../quality';
import { PBR, STREET, surface } from './shading';
import { TILE_ROWS, Tile, interiorAtlas } from './interiorAtlas';
import { NIGHT, SHOPS_OPEN } from './night';
import { Kit, UNLIT, furnish, nightShutter, shell, shutNow, shutter, type Block, type Occupant } from './shopLayouts';
import { toLocal, toMap, type Shop, type Shops } from './shops';
import { buildInfill, opening, type ShopFronts } from './shopfronts';
import { BODY } from '../people/body';
import { CHARACTERS } from '../people/characters';
import { STANDING, walkPose, type FigureBatch, type Pose } from '../people/figures';
import { ARMS_FOLDED, WALKING, gaitPose, newMocapPose, stepPhase, type Gait } from '../people/mocap';

/**
 * Shop windows as glass (ISSUES B270, 12-18): seen straight on nearly clear, the shop inside; at a slant more and more
 * the street mirrored in them (the street cube), as real glass is (Fresnel). Before, a pale film at 30% everywhere with
 * the reflection under the same 30%: a grey veil over the shop and no street in it. `?rshopglass=0` as before;
 * `?rshopglassa=<straight on>,<grazing>` the glass's own opacity.
 */
const glassParams = new URLSearchParams(typeof location === 'undefined' ? '' : location.search);
const SHOP_GLASS = glassParams.get('rshopglass') !== '0';
// (Each clamped to [0.02, 1]: 0 would divide the reflection by nothing; one value alone is both.)
const glassA = (glassParams.get('rshopglassa') ?? '0.07,0.6').split(',').map((v) => Math.min(1, Math.max(0.02, Number(v) || 0.02)));
const [GLASS_A0, GLASS_A1] = [glassA[0], glassA[1] ?? glassA[0]];
function shopGlass(m: THREE.Material): void {
  // (Premultiplied: the reflection added in full, the glass's own colour only as much as it hides the shop.)
  m.premultipliedAlpha = true;
  m.customProgramCacheKey = () => 'shop-glass';
  m.onBeforeCompile = (shader) => {
    if (!shader.fragmentShader.includes('#include <opaque_fragment>')) throw new Error('interiors: three.js opaque_fragment has changed');
    shader.fragmentShader = shader.fragmentShader.replace('#include <opaque_fragment>', `{
      float glassNV = saturate( dot( geometryNormal, geometryViewDir ) );
      float glassA = mix( ${GLASS_A0.toFixed(3)}, ${GLASS_A1.toFixed(3)}, pow( 1.0 - glassNV, 4.0 ) );
      gl_FragColor = vec4( totalDiffuse + totalEmissiveRadiance + totalSpecular / glassA, glassA );
    }`);
  };
}

// Draws the shops' insides. Every opening is closed far off by a flat
// glimpse of a lit room (a "plug"), and shut shops by their shutter. Nearer
// in, rooms are built cell by cell as the camera comes close (a few ms of
// work per frame), with their shopfronts (the doors and what stands outside,
// shopfronts.ts), then their fittings, and nearer still the people in them
// are posed and drawn each frame with everyone else. The walls closing part
// of an opening (round a takeaway's window) are static, with the plugs.

/** Rooms (shells) load within this distance of the camera, and go again beyond the second. */
const SHELL_CELL = 64;
const SHELL_LOAD = 150;
const SHELL_DROP = 210;
/** Fittings and people. */
const FURN_CELL = 32;
const FURN_LOAD = 60;
const FURN_DROP = 90;
/** People are drawn in shops this close to the camera. */
const PEOPLE_RANGE = 34;
const MAX_PEOPLE = 120;
/** On the low tier (quality.ts halfRate): the people in the shops posed only this near, and this many at most (ISSUES F21). */
const PEOPLE_RANGE_LOW = 22;
const MAX_PEOPLE_LOW = 48;
/** How fast people walk about a shop, and run on a treadmill (m/s). */
const WALK = 0.8, TREADMILL = 2.8;
/** Plugs give way to the rooms nearer than this (rooms load before then). */
const PLUG_NEAR = 138;
/** Milliseconds of building per frame. */
const BUDGET = 3;
/** How much darker the back of a room (4.5 m in) is than its door by day; the people in it the same (ISSUES B101). */
const DEPTH_DARK = 0.42;
/** Plugs and shutters are static, in large tiles: light, so large enough that there are only a few dozen to walk over each frame (ISSUES F18). */
const STATIC_CHUNK = 500;

/** One fitted-out shop. */
interface Fitted {
  shop: Shop;
  people: Occupant[];
  blocks: Block[];
}

interface Task {
  furn: boolean;
  key: number;
  shops: Shop[];
  next: number;
  kit: Kit;
  /** Shell tasks: the shopfronts outside (unlit) and their glass. */
  ext: Kit;
  glass: Kit;
  fitted: Fitted[];
}

function cellKey(cx: number, cy: number): number {
  return (cx + 32768) * 65536 + (cy + 32768);
}

/** Tiles that light themselves at full strength: the tube lights, lit fridges, screens, neon (atlas column, row). */
const LIT_TILES: [number, number][] = [[Tile.Tube % 8, Math.floor(Tile.Tube / 8)], [Tile.Fridge % 8, Math.floor(Tile.Fridge / 8)], [Tile.Screen % 8, Math.floor(Tile.Screen / 8)], [Tile.Neon % 8, Math.floor(Tile.Neon / 8)]];

/**
 * The interior material: the atlas tile per vertex (`aTile`) repeated over
 * the face's uv, lit a little from within (shops have their lights on), but
 * not the shopfronts outside (an unlit kit's, marked in the tile row). Lambert,
 * as everything but car paint (art-style 定稿规则); by day a room glows less than
 * the street is lit, so it reads darker from outside (art-style「店里面」灯), while
 * its tube lights, fridges and screens shine full. The far variant drops the plugs
 * near the camera, where the rooms are.
 */
/** How brightly a room's own lights show it after dark (its surfaces' colour times this, before the night's exposure). */
const ROOM_NIGHT = 0.38;

function interiorMaterial(atlas: THREE.Texture, far: boolean): THREE.MeshLambertMaterial {
  const m = new THREE.MeshLambertMaterial({ vertexColors: true, map: atlas });
  // By day the room gets half the street's sky light and a little of its own (ISSUES B95: it used to be
  // brighter than the sunlit pavement outside); at night 0.85 as before (B55).
  const uniforms = { uGlow: { value: 0.12 }, uRoomSky: { value: 0.38 }, uNear: { value: PLUG_NEAR }, uNight: NIGHT, uShops: SHOPS_OPEN };
  const lit = LIT_TILES.map(([x, y]) => `(abs(tile.x - ${x.toFixed(1)}) < 0.5 && abs(tile.y - ${y.toFixed(1)}) < 0.5)`).join(' || ');
  m.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, uniforms);
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nattribute vec2 aTile;\nattribute float aLate;\nattribute float aDepth;\nvarying vec2 vTile;\nvarying vec2 vTUv;\nvarying vec3 vIntWorld;\nvarying float vLate;\nvarying float vDepth;')
      .replace('#include <uv_vertex>', '#include <uv_vertex>\nvTile = aTile;\nvTUv = uv;\nvLate = aLate;\nvDepth = aDepth;')
      .replace('#include <worldpos_vertex>', '#include <worldpos_vertex>\nvIntWorld = (modelMatrix * vec4(transformed, 1.0)).xyz;');
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nuniform float uGlow;\nuniform float uRoomSky;\nuniform float uNight;\nuniform float uShops;\nuniform float uNear;\nvarying vec2 vTile;\nvarying vec2 vTUv;\nvarying vec3 vIntWorld;\nvarying float vLate;\nvarying float vDepth;')
      .replace('#include <clipping_planes_fragment>', `#include <clipping_planes_fragment>
        float unlit = vTile.y > ${(UNLIT - 0.5).toFixed(1)} ? 1.0 : 0.0;
        vec2 tile = vec2(vTile.x, vTile.y - unlit * ${UNLIT.toFixed(1)});
        ${far ? 'if (abs(tile.x - 7.0) < 0.5 && abs(tile.y - 7.0) < 0.5 && distance(vIntWorld, cameraPosition) < uNear) discard;' : ''}
        // A night shutter (shopLayouts.ts nightShutter, ISSUES B124): down only once its shop has shut.
        if (vLate < -0.5 && (uNight < 0.5 || uShops > -vLate - 1.0)) discard;`)
      .replace('#include <map_fragment>', `
        vec2 tileF = 0.006 + fract(vTUv) * 0.988;
        vec2 atlasUv = vec2((tile.x + tileF.x) / 8.0, 1.0 - (tile.y + 1.0 - tileF.y) / ${TILE_ROWS.toFixed(1)});
        vec4 texel = textureGrad(map, atlasUv, dFdx(vTUv) * vec2(0.1235, 0.1235 * 8.0 / ${TILE_ROWS.toFixed(1)}), dFdy(vTUv) * vec2(0.1235, 0.1235 * 8.0 / ${TILE_ROWS.toFixed(1)}));
        diffuseColor *= texel;
        // By day the daylight from the door falls off into the room and leaves the ceiling dim (the depth baked per
        // vertex, shopLayouts.ts Kit; ISSUES B101); at night the room's own lights reach everywhere.
        diffuseColor.rgb *= 1.0 - min(1.0, vDepth) * ${DEPTH_DARK.toFixed(2)} * (1.0 - uNight) * (1.0 - unlit);`)
      // By day a room gets less of the sky's light than the street outside (art-style「店里面」灯); the sun
      // through the door (direct light) is left alone, so the floor by the door is as bright as the pavement.
      .replace('#include <lights_fragment_end>', `#include <lights_fragment_end>
        reflectedLight.indirectDiffuse *= mix(mix(uRoomSky, 1.0, uNight), 1.0, unlit);`)
      .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
        // At night the room is lit brighter than the street (ISSUES B55).
        // (0.85 by night till B182: with the night's exposure on top, 1.8, a room's white walls and floor went to a
        // flat white box with nothing to see in it; 0.5 keeps it the brightest thing on the street and shows the room.)
        float glow = (${lit}) ? mix(0.95, 0.62, uNight) : mix(uGlow, ${ROOM_NIGHT.toFixed(2)}, uNight);
        // Shut for the night (after ten, by the clock; shopLayouts.ts lateness): its lights off.
        glow = mix(glow, 0.03, step(uShops, vLate) * uNight);
        totalEmissiveRadiance += texel.rgb * vColor.rgb * glow * (1.0 - unlit);`);
  };
  m.customProgramCacheKey = () => (far ? 'interior-far' : 'interior');
  return m;
}

export class Interiors {
  /** Plugs and shutters, in static tiles (for distance culling). */
  readonly far = new THREE.Group();
  /** Rooms and fittings near the camera, built and dropped as it moves. */
  readonly near = new THREE.Group();
  private readonly material: THREE.MeshLambertMaterial;
  /** The shopfronts' glass. */
  private readonly glass: THREE.MeshLambertMaterial;
  private readonly shellCells = new Map<number, Shop[]>();
  private readonly furnCells = new Map<number, Shop[]>();
  private readonly shells = new Map<number, THREE.Mesh[]>();
  private readonly furn = new Map<number, { mesh: THREE.Mesh; fitted: Fitted[] }>();
  private readonly byShop = new Map<number, Fitted>();
  private readonly queue: Task[] = [];
  private timer = 0;
  private inside: Shop | null = null;
  private readonly pose: Pose = { ...STANDING };
  /** Everyone's pose from the clips in turn (FigureBatch.add takes it straight away). */
  private readonly mocap = newMocapPose();
  private readonly m = new THREE.Matrix4();
  private readonly dir = new THREE.Vector3();
  private readonly candidates: { d: number; f: Fitted }[] = [];
  private readonly scaleOf = CHARACTERS.map((c) => c.scale);

  /** A shop shell can first stream in while walking onto a station
   * landing. Prefilter its street reflection during the loading pass. */
  glassSample() {
    if (!this.glass.envMap) return null;
    const pane = new THREE.Mesh(new THREE.PlaneGeometry(0.1, 0.1), this.glass);
    pane.receiveShadow = true;
    return pane;
  }

  constructor(private readonly shops: Shops, anisotropy: number, private readonly fronts: ShopFronts | null = null) {
    this.far.name = 'shop-plugs';
    this.near.name = 'shop-interiors';
    const atlas = interiorAtlas(anisotropy);
    this.material = interiorMaterial(atlas, false);
    // (Lambert too: no highlight on the glass; the sky's sheen on it is the facade's business. Flat panes,
    // drawn once rather than back then front: ISSUES F16.)
    // (On the PBR tiers the window glass reflects the sky a little, like the facades' (B94); Lambert on the low tier. ISSUES B96.)
    this.glass = surface({ color: 0xcfe3ea, transparent: true, opacity: 0.3, side: THREE.DoubleSide, depthWrite: false, forceSinglePass: true }, { roughness: 0.08, metalness: 0, env: 0.7 });
    // (The street itself in the shop windows, from the street cube, B102.)
    if (PBR && STREET.map.value) (this.glass as unknown as THREE.MeshStandardMaterial).envMap = STREET.map.value;
    if (PBR && SHOP_GLASS) shopGlass(this.glass);
    const farMaterial = interiorMaterial(atlas, true);
    const chunks = new Map<number, Kit>();
    const wall = new Kit(true);
    for (const s of shops.list) {
      const key = cellKey(Math.floor(s.cx / STATIC_CHUNK), Math.floor(s.cy / STATIC_CHUNK));
      let kit = chunks.get(key);
      if (!kit) chunks.set(key, (kit = new Kit()));
      shutter(kit, s, s.floor, !s.closed);
      if (s.closed) continue;
      nightShutter(wall, s, s.floor);
      buildInfill(wall, s, s.floor);
      kit.append(wall);
      wall.clear();
      for (const [cells, size] of [[this.shellCells, SHELL_CELL], [this.furnCells, FURN_CELL]] as const) {
        const k = cellKey(Math.floor(s.cx / size), Math.floor(s.cy / size));
        let list = cells.get(k);
        if (!list) cells.set(k, (list = []));
        list.push(s);
      }
    }
    for (const kit of chunks.values()) {
      const mesh = new THREE.Mesh(kit.build(), farMaterial);
      mesh.receiveShadow = true;
      mesh.matrixAutoUpdate = false;
      this.far.add(mesh);
    }
  }

  /** The open shop whose room contains a map point. */
  shopAt(x: number, y: number): Shop | null {
    return this.shops.roomAt(x, y);
  }

  /**
   * Loads and drops rooms around the camera, spends a few ms building, and
   * poses the people in the shops nearby. `player`: where the player is (map).
   */
  update(dt: number, camera: THREE.Camera, figures: FigureBatch, time: number, player: { x: number; y: number }): void {
    const eye = camera.position, ex = eye.x, ey = -eye.z;
    camera.getWorldDirection(this.dir);
    this.inside = this.shops.roomAt(player.x, player.y);
    this.timer -= dt;
    if (this.timer <= 0) {
      this.timer = 0.3;
      this.plan(ex, ey);
    }
    this.work();
    this.drawPeople(ex, ey, figures, time);
  }

  private plan(ex: number, ey: number): void {
    const want = (furn: boolean) => {
      const size = furn ? FURN_CELL : SHELL_CELL, load = furn ? FURN_LOAD : SHELL_LOAD, drop = furn ? FURN_DROP : SHELL_DROP;
      const cells = furn ? this.furnCells : this.shellCells;
      const loaded = furn ? this.furn : this.shells;
      const dist = (key: number) => {
        const cx = Math.floor(key / 65536) - 32768, cy = (key % 65536) - 32768;
        return Math.hypot((cx + 0.5) * size - ex, (cy + 0.5) * size - ey) - size * 0.7;
      };
      // Drop what is now far.
      for (const key of [...loaded.keys()]) {
        if (dist(key) <= drop) continue;
        const entry = loaded.get(key)!;
        for (const mesh of 'mesh' in entry ? [entry.mesh] : entry) {
          mesh.geometry.dispose();
          this.near.remove(mesh);
        }
        loaded.delete(key);
        if (furn) for (const f of (entry as { fitted: Fitted[] }).fitted) this.byShop.delete(f.shop.id);
      }
      // Forget queued work that has gone out of range.
      for (let i = this.queue.length - 1; i >= 0; i--) if (this.queue[i].furn === furn && dist(this.queue[i].key) > drop) this.queue.splice(i, 1);
      const r = Math.ceil(load / size) + 1;
      const fx = Math.floor(ex / size), fy = Math.floor(ey / size);
      const add: { key: number; d: number }[] = [];
      for (let cx = fx - r; cx <= fx + r; cx++) {
        for (let cy = fy - r; cy <= fy + r; cy++) {
          const key = cellKey(cx, cy);
          if (!cells.has(key) || loaded.has(key) || this.queue.some((t) => t.furn === furn && t.key === key)) continue;
          const d = dist(key);
          if (d <= load) add.push({ key, d });
        }
      }
      add.sort((a, b) => a.d - b.d);
      for (const { key } of add) this.queue.push({ furn, key, shops: cells.get(key)!, next: 0, kit: new Kit(), ext: new Kit(true), glass: new Kit(), fitted: [] });
    };
    want(true);
    want(false);
    // Fittings first (they are nearest), then nearest rooms first.
    this.queue.sort((a, b) => Number(b.furn) - Number(a.furn));
  }

  private work(): void {
    const t0 = performance.now();
    while (this.queue.length && performance.now() - t0 < BUDGET) {
      const task = this.queue[0];
      const s = task.shops[task.next++];
      if (s) {
        if (task.furn) task.fitted.push({ shop: s, ...furnish(task.kit, s, s.floor, opening(s).gaps) });
        else {
          shell(task.kit, s, s.floor);
          this.fronts?.build(task.kit, task.ext, task.glass, s, s.floor);
        }
        continue;
      }
      this.queue.shift();
      const make = (kit: Kit, material: THREE.Material) => {
        const mesh = new THREE.Mesh(kit.build(), material);
        mesh.receiveShadow = true;
        mesh.matrixAutoUpdate = false;
        this.near.add(mesh);
        return mesh;
      };
      if (!task.furn) task.kit.append(task.ext);
      const mesh = make(task.kit, this.material);
      if (task.furn) {
        this.furn.set(task.key, { mesh, fitted: task.fitted });
        for (const f of task.fitted) this.byShop.set(f.shop.id, f);
      } else {
        const meshes = [mesh];
        if (task.glass.triangles) meshes.push(make(task.glass, this.glass));
        this.shells.set(task.key, meshes);
      }
    }
  }

  private drawPeople(ex: number, ey: number, figures: FigureBatch, time: number): void {
    const near = this.candidates;
    near.length = 0;
    const low = quality.settings.halfRate, range = low ? PEOPLE_RANGE_LOW : PEOPLE_RANGE, most = low ? MAX_PEOPLE_LOW : MAX_PEOPLE;
    const fx = this.dir.x, fy = -this.dir.z, fl = Math.hypot(fx, fy) || 1;
    for (const { fitted } of this.furn.values()) {
      for (const f of fitted) {
        if (!f.people.length) continue;
        const s = f.shop;
        const dx = s.cx - ex, dy = s.cy - ey, d = Math.hypot(dx, dy);
        if (d > range) continue;
        // (Gone home once it has shut for the night, ISSUES B124.)
        if (shutNow(s, SHOPS_OPEN.value, NIGHT.value)) continue;
        if (this.inside !== s) {
          // Only seen through the opening, from in front of the shop; and not behind the camera.
          if (-(dx * s.nx + dy * s.ny) < -0.2) continue;
          if ((dx * fx + dy * fy) / fl < -s.half - 2) continue;
        }
        near.push({ d: this.inside === s ? -1 : d, f });
      }
    }
    near.sort((a, b) => a.d - b.d);
    let n = 0;
    for (const { f } of near) {
      const night = NIGHT.value;
      for (const o of f.people) {
        if (n++ >= most) return;
        this.posePerson(o, f.shop, time);
        figures.add(this.m, o.look, this.pose, undefined, 1 - DEPTH_DARK * Math.min(1, Math.max(0, (o.z - 0.3) / 4.5)) * (1 - night));
      }
    }
  }

  /** Sets this.pose and this.m for someone in a shop at this moment. */
  private posePerson(o: Occupant, s: Shop, time: number): void {
    const p = Object.assign(this.pose, STANDING);
    p.mocap = p.arms = p.bend = undefined;
    const T = time + o.phase;
    // On their feet by the clips: shifting their weight, breathing, looking about. `atWork`: the
    // arms keep the angles set below (at the counter, the stove, the board); `bend` over the work.
    const stand = (gait: Gait, atWork: boolean, bend = 0): void => {
      if (!gaitPose(this.mocap, 0, 0, T, gait)) return;
      p.mocap = this.mocap;
      if (atWork) p.arms = 'angles';
      p.bend = bend;
    };
    const move = (speed: number): void => {
      if (gaitPose(this.mocap, speed, stepPhase(0, speed, T), T)) p.mocap = this.mocap;
    };
    const sin = (f: number) => Math.sin(T * f);
    const pulse = (f: number, k = 2) => Math.max(0, Math.sin(T * f)) ** k;
    let x = o.x, z = o.z, rot = o.rot, y = 0;
    const scale = o.look.scale * (this.scaleOf[o.look.type] ?? 1);
    const sit = (): void => {
      p.legL = p.legR = -1.5;
      p.kneeL = p.kneeR = 1.5;
      p.armL = p.armR = -0.35;
      p.elbowL = p.elbowR = -0.9;
      y = o.seat + 0.03 - BODY.hipY * scale;
    };
    switch (o.act) {
      case 'stand':
        p.armL = p.armR = 0.03 + 0.03 * sin(1.1);
        rot += 0.2 * Math.sin(T * 0.3);
        // Some stand with their arms folded.
        stand((o.phase * 7.13) % 1 < 0.3 ? ARMS_FOLDED : WALKING, false);
        break;
      case 'counter':
        p.armL = p.armR = -0.5; p.elbowL = p.elbowR = -0.75; p.tilt = 0.06;
        p.head = 0.1 + 0.15 * pulse(0.5);
        rot += 0.15 * Math.sin(T * 0.4);
        stand(WALKING, true, p.tilt);
        break;
      case 'browse': {
        const reach = pulse(0.8, 4);
        p.head = 0.2 + 0.1 * sin(0.6);
        p.armR = -0.3 - 0.9 * reach; p.elbowR = -0.5;
        rot += 0.35 * Math.sin(T * 0.25);
        stand(WALKING, true);
        break;
      }
      case 'cook':
        p.armL = -0.8; p.elbowL = -0.7;
        p.armR = -0.85 + 0.3 * sin(7); p.elbowR = -0.6 + 0.2 * sin(7);
        p.tilt = 0.12; p.head = 0.3; p.bob = 0.01 * sin(14);
        stand(WALKING, true, p.tilt);
        break;
      case 'cut':
        p.armR = -1.45 + 0.08 * sin(9); p.elbowR = -1.3;
        p.armL = -1.0; p.elbowL = -1.2; p.tilt = 0.1; p.head = 0.25;
        stand(WALKING, true, p.tilt);
        break;
      case 'knead':
        // Bent over the couch, working on someone's back.
        p.tilt = 0.55; p.head = 0.3; p.armL = -1.1 + 0.15 * sin(4); p.armR = -1.1 - 0.15 * sin(4); p.elbowL = p.elbowR = -0.25;
        p.legL = p.legR = -0.1; p.kneeL = p.kneeR = 0.15;
        break;
      case 'sleep':
        p.tilt = 0.85; p.head = 0.4; p.armL = p.armR = -1.4; p.elbowL = p.elbowR = -1.6;
        break;
      case 'teach':
        // Turns to write on the board now and then.
        if (Math.sin(T * 0.45) > 0.3) { rot += Math.PI; p.armR = -1.9; p.elbowR = -0.3 + 0.1 * sin(6); }
        else { p.armR = -0.6 + 0.3 * sin(1.3); p.elbowR = -0.8; }
        stand(WALKING, true);
        break;
      case 'walk': {
        const [bx, bz] = o.to ?? [o.x, o.z];
        const len = Math.hypot(bx - o.x, bz - o.z), go = len / WALK, wait = 2.5, cycle = 2 * (go + wait);
        const tau = ((T % cycle) + cycle) % cycle;
        let f: number, moving = false, back = false;
        if (tau < wait) f = 0;
        else if (tau < wait + go) { f = (tau - wait) / go; moving = true; }
        else if (tau < 2 * wait + go) { f = 1; back = true; }
        else { f = 1 - (tau - 2 * wait - go) / go; moving = true; back = true; }
        x = o.x + (bx - o.x) * f;
        z = o.z + (bz - o.z) * f;
        rot = Math.atan2(bx - o.x, bz - o.z) + (back ? Math.PI : 0);
        if (moving) { walkPose(p, T * 5.2, 1, 0); p.hold = false; move(WALK); }
        else stand(WALKING, false);
        break;
      }
      case 'run':
        // On a treadmill.
        walkPose(p, T * 9.5, 1, 1);
        p.hold = false;
        y = o.seat;
        move(TREADMILL);
        break;
      case 'lift': {
        const c = 0.5 + 0.5 * Math.sin(T * 2.2);
        p.armL = p.armR = 0.1; p.elbowL = p.elbowR = -0.25 - 1.7 * c;
        stand(WALKING, true);
        break;
      }
      case 'pose':
        if (Math.sin(T * 0.8) > 0) { p.armR = -2.3; p.elbowR = -1.4; }
        else { p.armL = p.armR = -2.8; p.elbowL = p.elbowR = -1.2; }
        stand(WALKING, true);
        break;
      case 'photo':
        p.armL = p.armR = -1.25; p.elbowL = p.elbowR = -1.65; p.tilt = 0.1;
        stand(WALKING, true, p.tilt);
        break;
      case 'watch':
        p.head = -0.3; p.armL = p.armR = 0.12;
        rot += 0.1 * Math.sin(T * 0.3);
        stand(WALKING, false);
        break;
      case 'lie':
        p.down = 1; p.armL = p.armR = 0.05; p.elbowL = p.elbowR = -0.1; p.legL = p.legR = 0; p.kneeL = p.kneeR = 0.05;
        y = o.seat;
        break;
      default: {
        sit();
        switch (o.act) {
          case 'eat': {
            const c = pulse(1.7);
            p.armL = -0.75; p.elbowL = -0.85;
            p.armR = -0.7 - 0.35 * c; p.elbowR = -0.9 - 1.2 * c;
            p.head = 0.2 - 0.1 * c; p.tilt = 0.12;
            break;
          }
          case 'drink': {
            const c = pulse(0.9, 3);
            p.armL = -0.5; p.elbowL = -1.1;
            p.armR = -0.5 - 0.5 * c; p.elbowR = -1.0 - 1.1 * c;
            p.head = 0.05 - 0.15 * c;
            break;
          }
          case 'type':
            p.armL = p.armR = -0.8; p.elbowL = -0.75 + 0.03 * sin(18); p.elbowR = -0.75 - 0.03 * sin(17); p.head = 0.2;
            break;
          case 'game':
            p.armL = p.armR = -0.85; p.elbowL = -0.7 + 0.06 * sin(25); p.elbowR = -0.7 + 0.05 * sin(21); p.tilt = 0.18; p.head = 0.12;
            break;
          case 'recline':
            p.tilt = -0.5; p.legL = p.legR = -1.2; p.kneeL = p.kneeR = 0.35; p.armL = p.armR = -0.1; p.elbowL = p.elbowR = -0.3;
            break;
          case 'massage':
            p.tilt = 0.3; p.armL = -1.0 + 0.12 * sin(3); p.armR = -1.0 - 0.12 * sin(3); p.elbowL = p.elbowR = -0.5; p.head = 0.35;
            break;
          case 'perform':
            p.armL = -0.95; p.elbowL = -1.45; p.armR = -0.55; p.elbowR = -1.15 + 0.25 * sin(8); p.head = 0.1 * sin(1.4);
            break;
          case 'mahjong':
            p.armL = p.armR = -0.95; p.elbowL = p.elbowR = -0.55; p.armR -= 0.25 * pulse(1.1); p.head = 0.3;
            break;
          case 'study':
            p.head = 0.5; p.tilt = 0.2; p.armR = -0.75; p.elbowR = -1.0 + 0.08 * sin(7); p.armL = -0.7; p.elbowL = -1.2;
            break;
          case 'sew': {
            const c = pulse(2.5, 1);
            p.head = 0.5; p.tilt = 0.18; p.armL = -0.85; p.elbowL = -0.6; p.armR = -0.85 + 0.25 * Math.sin(T * 2.5); p.elbowR = -0.6 - 0.4 * c;
            break;
          }
          case 'paint':
            p.head = 0.45; p.tilt = 0.2; p.armR = -0.85 + 0.12 * sin(1.7); p.elbowR = -0.7; p.armL = -0.6; p.elbowL = -1.0;
            break;
        }
      }
    }
    p.hold = false;
    p.phase = T;
    // Local facing (sin rot, cos rot) to a map heading.
    const fx = Math.sin(rot), fz = Math.cos(rot);
    const mdx = s.ux * fx - s.nx * fz, mdy = s.uy * fx - s.ny * fz;
    const [mx, my] = toMap(s, x, z);
    this.m.makeRotationY(Math.atan2(mdx, -mdy)).setPosition(mx, s.floor + y, -my);
  }

  /** Pushes a circle (map space) out of the fittings and people of the shop it is in. Mutates pos. */
  resolveCircle(pos: { x: number; y: number }, radius: number): void {
    const s = this.shops.roomAt(pos.x, pos.y);
    // Shut for the night, its shutter down (ISSUES B124): kept out at the opening (one who was in there
    // walks out, the push at the front being the way out).
    if (s && shutNow(s, SHOPS_OPEN.value, NIGHT.value)) {
      const [lx, lz] = toLocal(s, pos.x, pos.y);
      if (lz < 1.2) {
        [pos.x, pos.y] = toMap(s, lx, -radius - 0.01);
        return;
      }
    }
    const f = s && this.byShop.get(s.id);
    if (!s || !f) return;
    let [lx, lz] = toLocal(s, pos.x, pos.y);
    let moved = false;
    for (const b of f.blocks) {
      const c = Math.cos(b.ry), sn = Math.sin(b.ry);
      const dx = lx - b.x, dz = lz - b.z;
      const a = dx * c - dz * sn, bb = dx * sn + dz * c;
      const hw = b.w / 2, hd = b.d / 2;
      const ca = Math.max(-hw, Math.min(hw, a)), cb = Math.max(-hd, Math.min(hd, bb));
      let pa = a - ca, pb = bb - cb;
      let dist = Math.hypot(pa, pb);
      if (dist >= radius) continue;
      if (dist < 1e-6) {
        // Inside the box: out by the nearest side.
        const ex = hw - Math.abs(a), ez = hd - Math.abs(bb);
        if (ex < ez) { pa = Math.sign(a) || 1; pb = 0; dist = -ex; }
        else { pa = 0; pb = Math.sign(bb) || 1; dist = -ez; }
        const len = Math.hypot(pa, pb);
        pa /= len; pb /= len;
      } else { pa /= dist; pb /= dist; }
      const push = radius - dist;
      const na = a + pa * push, nb = bb + pb * push;
      lx = b.x + na * c + nb * sn;
      lz = b.z - na * sn + nb * c;
      moved = true;
    }
    for (const o of f.people) {
      if (o.act === 'walk') continue;
      const dx = lx - o.x, dz = lz - o.z, d = Math.hypot(dx, dz), r = radius + 0.22;
      if (d >= r || d < 1e-6) continue;
      lx = o.x + (dx / d) * r;
      lz = o.z + (dz / d) * r;
      moved = true;
    }
    if (!moved) return;
    const [mx, my] = toMap(s, lx, lz);
    pos.x = mx;
    pos.y = my;
  }
}
