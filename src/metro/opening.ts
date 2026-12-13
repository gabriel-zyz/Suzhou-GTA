import * as T from 'three';
import { headstart } from './porch';
import type { Entrance } from './entrance';
import { type Threshold } from './path';

// Follow the city's adaptive resolution by changing the viewport only.
// Reallocating a multisampled texture on every scale change stalls the GPU.
export function matchViewport(target: T.WebGLRenderTarget, output: T.WebGLRenderTarget | null, drawn: T.Vector2) {
  const w = output ? Math.round((target.width * output.viewport.z) / output.width) : target.width;
  const h = output ? Math.round((target.height * output.viewport.w) / output.height) : target.height;
  target.viewport.set(0, 0, w, h);
  target.scissor.copy(target.viewport);
  target.scissorTest = w < target.width || h < target.height;
  drawn.set(w / target.width, h / target.height);
}

export interface Opening {
  e: Entrance;
  portal: Threshold;
}

// Cut off the back wall when looking out of the entrance. Keep the in-plane
// projection rows unchanged: every pixel still represents the same sight ray.
function clipOutside(cam: T.PerspectiveCamera, normal: T.Vector3, origin: T.Vector3) {
  const plane = new T.Plane().setFromNormalAndCoplanarPoint(normal, origin).applyMatrix4(cam.matrixWorldInverse);
  if (plane.constant >= -0.01) return;
  const p = new T.Vector4(...plane.normal.toArray(), plane.constant);
  const far = new T.Vector4(Math.sign(p.x), Math.sign(p.y), 1, 1).applyMatrix4(cam.projectionMatrixInverse);
  const dot = p.dot(far);
  if (dot < 0.001) return;
  p.multiplyScalar(2 / dot);
  const a = cam.projectionMatrix.elements;
  a[2] = p.x;
  a[6] = p.y;
  a[10] = p.z + 1;
  a[14] = p.w;
  cam.projectionMatrixInverse.copy(cam.projectionMatrix).invert();
}

export class StreetOpening {
  private camera = new T.PerspectiveCamera();
  private frustum = new T.Frustum();
  private projection = new T.Matrix4();
  private bounds = new T.Sphere();
  private corner = new T.Vector4();
  // A player on the opposite pavement, or behind the solid back of a
  // kiosk, must still see the ordinary city even if a stair is close.
  inView(camera: T.PerspectiveCamera, e: Entrance, u: number, d: number) {
    if (!headstart(e)) {
      if (d > 3.96) return false;
      if (e.architecture === 'lift' && d > 0.27 && Math.abs(u) > 0.85) return false;
    }
    const center = this.bounds.center;
    center.set(e.x - 2 * Math.sin(e.angle), e.z + 1.25, -e.y - 2 * Math.cos(e.angle));
    this.bounds.radius = Math.hypot(1.52 * (e.widthScale ?? 1), 2.5, 1.58);
    this.frustum.setFromProjectionMatrix(
      this.projection.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse),
    );
    return this.frustum.intersectsSphere(this.bounds);
  }
  private target = new T.WebGLRenderTarget(1, 1, {
    type: T.HalfFloatType,
    stencilBuffer: true,
    depthTexture: new T.DepthTexture(1, 1, T.UnsignedInt248Type),
  });
  readonly uniforms = {
    city: { value: this.target.texture },
    cityDepth: { value: this.target.depthTexture },
    cityInverse: { value: new T.Matrix4() },
    cityUV: { value: new T.Vector2(1, 1) },
    portal: { value: new T.Vector4() },
    opening: { value: new T.Vector4() },
    finalDepth: { value: new T.Vector2() },
  };
  constructor() {
    this.target.depthTexture!.format = T.DepthStencilFormat;
  }
  get active() {
    return this.uniforms.opening.value.x > 0;
  }
  clear() {
    this.uniforms.opening.value.x = 0;
  }
  prepare(renderer: T.WebGLRenderer, samples: number) {
    const target = this.target;
    if (target.samples !== samples) {
      target.dispose();
      target.samples = samples;
    }
    target.setSize(renderer.domElement.width, renderer.domElement.height);
    renderer.initRenderTarget(target);
  }
  // While the walker is in an exit corridor, keep the buffers for this
  // particular street current. Otherwise signs, traffic and the geometry
  // streamed in during the walk all reach the GPU on the first frame the
  // street becomes visible. Use a narrow slice, no shadow pass, at most
  // twice per second. The result is never used for the visible opening.
  private nextPrime = 0;
  private shadowAt = -Infinity;
  private shadowEye = new T.Vector3();
  private shadowView = new T.Quaternion();
  prime(renderer: T.WebGLRenderer, scene: T.Scene, lens: T.PerspectiveCamera, e: Entrance, clock: number) {
    if (clock < this.nextPrime) return;
    this.nextPrime = clock + 0.52;
    const c = this.camera.copy(lens);
    c.position.set(e.x, e.z + 1.5, -e.y);
    c.rotation.set(-0.04, e.angle + Math.PI, 0, 'YXZ');
    c.fov = 5;
    c.updateProjectionMatrix();
    c.updateMatrixWorld();
    const out = renderer.getRenderTarget();
    const shadows = renderer.shadowMap.needsUpdate;
    const target = this.target;
    target.viewport.set(0, 0, Math.min(48, target.width), Math.min(30, target.height));
    target.scissor.copy(target.viewport);
    target.scissorTest = true;
    try {
      renderer.setRenderTarget(target);
      renderer.shadowMap.needsUpdate = false;
      renderer.render(scene, c);
    } finally {
      renderer.shadowMap.needsUpdate = shadows;
      renderer.setRenderTarget(out);
    }
  }
  // Below the lintel only rays through the aperture can ever see the street.
  // Bound the outside draw by its projected corners, preserving the original
  // rays and pixel positions. For a corner crossing the eye use the full view.
  private restrict(e: Entrance, cut: boolean) {
    const c = this.camera,
      t = this.target,
      p = this.corner;
    const sin = Math.sin(e.angle),
      cos = Math.cos(e.angle);
    const { x: half, z: sill } = this.uniforms.opening.value;
    let behind = false;
    let left = Infinity,
      bottom = Infinity,
      right = -Infinity,
      top = -Infinity;
    this.projection.multiplyMatrices(c.projectionMatrix, c.matrixWorldInverse);
    for (const u of [-half, half]) {
      // Extra high corner under the rear parapet of an open cut, as in joinStreet.
      const edge = cut
        ? [
            [0.51, 0.057],
            [3.98, 0.04],
            [3.98, 0.78],
          ]
        : [
            [sill, -0.02],
            [sill, 2.83],
          ];
      for (const [d, h] of edge) {
        p.set(e.x + u * cos - d * sin, e.z + h, -e.y - u * sin - d * cos, 1).applyMatrix4(this.projection);
        if (p.w <= 0.01) {
          behind = true;
          continue;
        }
        const x = p.x / p.w,
          y = p.y / p.w;
        left = Math.min(left, x);
        right = Math.max(right, x);
        bottom = Math.min(bottom, y);
        top = Math.max(top, y);
      }
    }
    // The whole opening behind the eye cannot reveal the street.
    // For an edge crossing the eye retain the conservative full viewport.
    if (behind) return left !== Infinity;
    const w = t.viewport.z,
      h = t.viewport.w;
    const x = Math.max(0, Math.floor((1 + left) * 0.5 * w) - 2);
    const y = Math.max(0, Math.floor((1 + bottom) * 0.5 * h) - 2);
    const width = Math.min(w, Math.ceil((1 + right) * 0.5 * w) + 2) - x;
    const height = Math.min(h, Math.ceil((1 + top) * 0.5 * h) + 2) - y;
    if (width <= 0 || height <= 0) return false;
    t.viewport.set(x, y, width, height);
    t.scissor.copy(t.viewport);
    t.scissorTest = true;
    // Crop only x and y. The inverse used for the depth comparison must
    // still be that of the full frame, including its oblique near plane.
    this.projection.makeScale(w / width, h / height, 1);
    this.projection.setPosition((w - 2 * x - width) / width, (h - 2 * y - height) / height, 0);
    c.projectionMatrix.premultiply(this.projection);
    c.projectionMatrixInverse.copy(c.projectionMatrix).invert();
    return true;
  }
  // Is every ray headed deeper into the covered vestibule? The floor,
  // lintel and end wall close it off. For glazed sides all four corners
  // must also stay between the windows as far as the back wall.
  private enclosed(e: Entrance, d: number) {
    const c = this.camera;
    if (e.hub || d < 0.1 || d > 3.96 || c.position.y < e.z || c.position.y > e.z + 2.8) return false;
    const sin = Math.sin(e.angle),
      cos = Math.cos(e.angle);
    const u = (c.position.x - e.x) * cos - (c.position.z + e.y) * sin;
    const half = 1.48 * (e.widthScale ?? 1);
    if (Math.abs(u) >= half) return false;
    for (const x of [-1, 1])
      for (const y of [-1, 1]) {
        const ray = this.corner.set(x, y, 1, 1).applyMatrix4(c.projectionMatrixInverse);
        ray.w = 0;
        ray.applyMatrix4(c.matrixWorld);
        const forward = -ray.x * sin - ray.z * cos;
        if (forward <= 0) return false;
        const side = ray.x * cos - ray.z * sin;
        if (
          (e.architecture === 'wave' || e.architecture === 'skylight') &&
          Math.abs(u + ((4.05 - d) * side) / forward) >= half
        )
          return false;
      }
    return true;
  }
  capture(renderer: T.WebGLRenderer, scene: T.Scene, lens: T.PerspectiveCamera, through: Opening, samples: number) {
    const { e, portal } = through,
      shift = headstart(e),
      lift = e.architecture === 'lift';
    const sill = lift ? 0.27 : 3.96;
    const c = this.camera.copy(lens);
    c.updateMatrixWorld(true);
    const d = -(c.position.x - e.x) * Math.sin(e.angle) - (c.position.z + e.y) * Math.cos(e.angle);
    const street = new T.Vector3(e.x, e.z, -e.y);
    if (!shift && !lift && this.enclosed(e, d)) {
      // Cull the hidden city, retaining the whole pavilion and foreground.
      // Only the depth rows change. cityInverse below decodes this projection.
      c.far = 10;
      c.updateProjectionMatrix();
    }
    if (shift && d > 3.88 && c.position.y < e.z + 0.057) {
      // Slope from the comb to the inside face of the rear parapet.
      // A horizontal plane also slices every distant pavement and road.
      const out = new T.Vector3(Math.sin(e.angle), 0, Math.cos(e.angle));
      street.addScaledVector(out, -0.51);
      street.y += 0.057;
      clipOutside(c, out.multiplyScalar(0.19).setY(1).normalize(), street);
    } else if (!shift && d > sill) {
      const normal = new T.Vector3(Math.sin(e.angle), 0, Math.cos(e.angle));
      clipOutside(c, normal, street.addScaledVector(normal, -sill));
    }
    this.uniforms.portal.value.set(portal.x, portal.z, portal.dx, portal.dz);
    this.uniforms.opening.value.set((lift ? 0.8 : 1.48) * (e.widthScale ?? 1), e.hub ? 18 : 12, sill, shift);
    const target = this.target;
    this.prepare(renderer, samples);
    const out = renderer.getRenderTarget();
    matchViewport(target, out, this.uniforms.cityUV.value);
    this.uniforms.cityInverse.value.copy(c.projectionMatrixInverse);
    const inside = shift ? c.position.y < e.z + 0.057 : d > sill;
    if (inside && !this.restrict(e, !!shift)) {
      this.clear();
      return;
    }
    try {
      renderer.setRenderTarget(target);
      // The city has two sun cascades. Reuse them briefly at the sill,
      // where both the city and the room are drawn. The street colour and
      // depth still follow the lens every frame, including moving traffic.
      const now = performance.now();
      const update =
        now - this.shadowAt >= 80 ||
        this.shadowEye.distanceToSquared(c.position) > 0.36 ||
        Math.abs(this.shadowView.dot(c.quaternion)) < 0.995;
      if (update) {
        this.shadowEye.copy(c.position);
        this.shadowView.copy(c.quaternion);
        this.shadowAt = now;
      }
      renderer.shadowMap.needsUpdate = update;
      renderer.render(scene, c);
    } finally {
      renderer.setRenderTarget(out);
    }
  }
}

// Resolve the two depths before the regular city grade. No image fades:
// at every pixel the visible surface is selected by the actual opening,
// including foreground railings, the walker and people coming up the flight.
export const openingShader = `
  uniform sampler2D city,cityDepth;
  uniform mat4 cityInverse;
  uniform vec4 portal,opening;
  uniform vec2 finalDepth;
  uniform vec2 cityUV;
  vec3 localPoint(vec3 p) {
    vec2 v=p.xz-portal.xy;
    return vec3(dot(v,vec2(portal.w,-portal.z)),p.y-opening.y,-dot(v,portal.zw)-opening.w);
  }
  void joinStreet(inout vec3 c, inout float distance, vec3 wp) {
    vec3 eye=localPoint(world[3].xyz), point=localPoint(wp);
    vec4 cityView=cityInverse*vec4(vUv*2.-1.,texture2D(cityDepth,vUv*cityUV).x*2.-1.,1.);
    float streetZ=cityView.w>0.?-cityView.z/cityView.w:16000.;
    bool cut=opening.w>0.;
    float plane=cut ? eye.y-.057 : opening.z-eye.z;
    vec3 ray=(point-eye)/max(.0001,distance);
    float rate=cut ? -ray.y : ray.z;
    float t=abs(rate)>.00001 ? plane/rate : -1.;
    vec3 hit=eye+ray*t;
    bool through=t>=0. && abs(hit.x)<opening.x &&
      (cut ? (hit.z>.51 && hit.z<3.98) : (hit.y>-.02 && hit.y<2.83));
    // Rising past the rear header, a ray can cross finished ground under
    // its overhang before leaving through the vertical end of the opening.
    if(cut && plane<0. && ray.z<-.001 && eye.z>3.98) {
      float end=(3.98-eye.z)/ray.z;
      vec3 edge=eye+ray*end;
      if(edge.y>.04 && abs(edge.x)<opening.x && edge.y<.78) {
        through=true;
        t=end;
      }
    }
    bool outside=plane>=0.;
    bool room=outside ? (through && streetZ+.009>=t) : !(through && distance>t-.008);
    // People, handrails and the comb can protrude above a horizontal
    // opening, or stand on the street side of the last covered landing.
    bool foreground=abs(point.x)<opening.x*.96 && point.y>.042 &&
      point.y<2.26 && point.z>-.48 && point.z<4.03;
    if(foreground && distance<=streetZ+.012) room=true;
    if(!room){
      c=texture2D(city,vUv*cityUV).rgb;
      distance=streetZ;
    }
  }
`;
