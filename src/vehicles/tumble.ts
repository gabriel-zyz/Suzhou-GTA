import * as THREE from 'three';

// A car rolling over (ISSUES V15): sliding sideways into a kerb, or hit hard in the side, it goes
// over as a solid box would. The body is a box from the tyres to the roof (the roof narrower), with
// its mass and turning inertia; gravity pulls it down, its corners land on the ground and bounce and
// scrape there, the walls stop it. It comes to rest on its wheels (and drives on), on its side or on
// its roof (and that's the end of it). Scene coordinates throughout (x east, y up, z south).

const GRAVITY = 9.81;
/** Bounce and scrape of a corner on the road. */
const BOUNCE = 0.2;
const SCRAPE = 0.6;
/** Height of the centre of mass above the tyres (m). */
const CENTRE = 0.5;

const tmp = new THREE.Vector3(), r = new THREE.Vector3(), vc = new THREE.Vector3(), rn = new THREE.Vector3(), dw = new THREE.Vector3(), dw2 = new THREE.Vector3();
const qd = new THREE.Quaternion(), inv = new THREE.Quaternion();
const up = new THREE.Vector3(0, 1, 0);
const pos = { x: 0, y: 0 };

export class Tumble {
  /** The body's turn, how fast it turns (rad/s about each axis), its centre of mass and its velocity. */
  readonly q = new THREE.Quaternion();
  readonly w = new THREE.Vector3();
  readonly p = new THREE.Vector3();
  readonly v = new THREE.Vector3();
  /** Seconds it has lain still. */
  still = 0;
  /** The hardest a corner has hit the ground (m/s). */
  hardest = 0;
  /** The box's corners about its centre of mass, in its own frame. */
  private readonly corners: THREE.Vector3[];
  /** Turning inertia about its own axes (a uniform box). */
  private readonly inertia: THREE.Vector3;

  /** Height of the centre of mass above the bottom. */
  private readonly centre: number;

  /**
   * A body hw × hl in plan, `height` tall, of `mass` (a car = 1). A car's centre of mass is half a
   * metre up and its roof narrower and shorter than its body (the defaults); a panel knocked off one
   * (wreck.ts) is a plain box, its centre in its middle (`centre`, `roof` [1, 1]).
   */
  constructor(hw: number, hl: number, height: number, private readonly mass: number, { centre = CENTRE, roof = [0.78, 0.55] }: { centre?: number; roof?: [number, number] } = {}) {
    this.centre = centre;
    const top = height - centre, bottom = -centre;
    this.corners = [];
    for (const sx of [-1, 1]) {
      for (const sz of [-1, 1]) {
        this.corners.push(new THREE.Vector3(sx * hw, bottom, sz * hl));
        this.corners.push(new THREE.Vector3(sx * hw * roof[0], top, sz * hl * roof[1]));
      }
    }
    const W = 2 * hw, L = 2 * hl, H = height;
    this.inertia = new THREE.Vector3((mass * (H * H + L * L)) / 12, (mass * (W * W + L * L)) / 12, (mass * (W * W + H * H)) / 12);
  }

  /**
   * Sets it going from a car standing at map point (x, y) on the ground at height z, facing scene
   * `heading`, moving at (vx, vy) map m/s and up at vz, turning at `w` (scene axis × rad/s).
   */
  start(x: number, y: number, z: number, heading: number, vx: number, vy: number, vz: number, w: THREE.Vector3): void {
    this.q.setFromAxisAngle(up, heading);
    this.p.set(x, z + this.centre + 0.02, -y);
    this.v.set(vx, vz, -vy);
    this.w.copy(w);
    this.still = 0;
    this.hardest = 0;
  }

  /** World inverse inertia applied to a vector (in place). */
  private invInertia(out: THREE.Vector3): THREE.Vector3 {
    inv.copy(this.q).invert();
    out.applyQuaternion(inv);
    out.set(out.x / this.inertia.x, out.y / this.inertia.y, out.z / this.inertia.z);
    return out.applyQuaternion(this.q);
  }

  /** An impulse j at world offset rr from the centre of mass. */
  private push(j: THREE.Vector3, rr: THREE.Vector3): void {
    this.v.addScaledVector(j, 1 / this.mass);
    this.w.add(this.invInertia(dw.crossVectors(rr, j)));
  }

  /**
   * Moves it on `dt` s: `ground(x, y, ref)` the ground's height at a map point, `solid(pos, r, z)`
   * pushes a circle (map) out of the walls. Returns true once it has come to rest.
   */
  step(dt: number, ground: (x: number, y: number, ref: number) => number, solid: (pos: { x: number; y: number }, radius: number, z: number) => void, radius: number): boolean {
    const steps = Math.max(1, Math.ceil(dt / (1 / 120)));
    const h = dt / steps;
    for (let s = 0; s < steps; s++) {
      this.v.y -= GRAVITY * h;
      this.p.addScaledVector(this.v, h);
      // The turn on by w h.
      const wl = this.w.length();
      if (wl > 1e-6) this.q.premultiply(qd.setFromAxisAngle(tmp.copy(this.w).divideScalar(wl), wl * h)).normalize();
      this.w.multiplyScalar(Math.exp(-h * 0.15));
      // Corners in the ground: pushed out, bounced and scraped.
      let lift = 0;
      const g0 = ground(this.p.x, -this.p.z, this.p.y - this.centre);
      for (const c of this.corners) {
        r.copy(c).applyQuaternion(this.q);
        const cx = this.p.x + r.x, cy = this.p.y + r.y, cz = this.p.z + r.z;
        const g = Math.abs(cy - g0) < 1.5 ? ground(cx, -cz, cy) : g0;
        if (cy >= g) continue;
        lift = Math.max(lift, g - cy);
        vc.crossVectors(this.w, r).add(this.v);
        const vn = vc.y;
        if (vn < 0) {
          this.hardest = Math.max(this.hardest, -vn);
          // Along the normal (up), with the turning the corner's offset gives.
          rn.crossVectors(r, up);
          const k = 1 / this.mass + this.invInertia(tmp.copy(rn)).cross(r).dot(up);
          const jn = (-(1 + BOUNCE) * vn) / k;
          this.push(tmp.set(0, jn, 0), r);
          // Scraping along the ground: friction against the corner's sliding, no more than stops it.
          vc.crossVectors(this.w, r).add(this.v);
          const tx = vc.x, tz = vc.z, tl = Math.hypot(tx, tz);
          if (tl > 1e-4) {
            const jt = Math.min(SCRAPE * jn, (tl * this.mass) / 4);
            this.push(tmp.set((-tx / tl) * jt, 0, (-tz / tl) * jt), r);
          }
        }
      }
      if (lift > 0) this.p.y += lift;
      // Walls: they stop it where it slides into them.
      pos.x = this.p.x;
      pos.y = -this.p.z;
      solid(pos, radius, g0);
      const dx = pos.x - this.p.x, dz = -pos.y - this.p.z, d = Math.hypot(dx, dz);
      if (d > 1e-4) {
        this.p.x = pos.x;
        this.p.z = -pos.y;
        const into = (this.v.x * dx + this.v.z * dz) / d;
        if (into < 0) {
          this.v.x -= (dx / d) * into * 1.3;
          this.v.z -= (dz / d) * into * 1.3;
          this.w.multiplyScalar(0.7);
        }
      }
    }
    const resting = this.v.length() < 0.3 && this.w.length() < 0.4;
    this.still = resting ? this.still + dt : 0;
    return this.still > 0.6;
  }

  /**
   * Turned dw rad/s faster about `axis` (world, unit) through the edge it rests on that way, not its
   * middle: that edge stays put and the body swings up about it, as weight thrown to one side of a
   * car lying on the road tips it (rocking it back, ISSUES P45).
   */
  swing(axis: THREE.Vector3, dw: number): void {
    let low = Infinity;
    for (const c of this.corners) low = Math.min(low, r.copy(c).applyQuaternion(this.q).y);
    // Its top goes (axis × up) for a turn that way; the edge it swings about is the lowest one furthest that way.
    const way = rn.crossVectors(axis, up).multiplyScalar(Math.sign(dw));
    let best = -Infinity;
    const pivot = vc.set(0, low, 0);
    for (const c of this.corners) {
      r.copy(c).applyQuaternion(this.q);
      if (r.y > low + 0.15) continue;
      if (r.dot(way) > best) { best = r.dot(way); pivot.copy(r); }
    }
    const turn = tmp.copy(axis).multiplyScalar(dw);
    this.w.add(turn);
    // The middle swings about the edge: v = ω × (middle − edge).
    this.v.add(dw2.crossVectors(turn, pivot.negate()));
    this.still = 0;
  }

  /** Takes the place and turn an object is drawn at (its frame at its bottom, as place puts it). */
  fromObject(object: THREE.Object3D): void {
    this.q.copy(object.quaternion);
    this.p.copy(tmp.set(0, this.centre, 0).applyQuaternion(this.q).add(object.position));
  }

  /** Whether it is the right way up (wheels down). */
  upright(): boolean {
    return tmp.set(0, 1, 0).applyQuaternion(this.q).y > 0.75;
  }

  /** The way it faces (scene heading), from its turn. */
  heading(): number {
    tmp.set(0, 0, 1).applyQuaternion(this.q);
    return Math.atan2(tmp.x, tmp.z);
  }

  /** Where the car's own frame is (at its tyres, under its centre): position and turn for its object. */
  place(object: THREE.Object3D): void {
    object.quaternion.copy(this.q);
    object.position.copy(tmp.set(0, -this.centre, 0).applyQuaternion(this.q).add(this.p));
  }

  /** The map position of its centre, and the ground height under it. */
  get x(): number { return this.p.x; }
  get y(): number { return -this.p.z; }
  get base(): number { return this.p.y - this.centre; }
}
