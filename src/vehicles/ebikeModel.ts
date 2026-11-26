import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { mergeVertices, toCreasedNormals } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { AMBER, BODY, CHROME, DRL, GLASS, KIND, LIGHT, RUBBER, TAIL, VNEAR, merge, part, plateFace } from './parts';
import { signCode } from './plates';

// The fine scooter, delivery box and helmet (ISSUES V49), modelled in Blender by script (scripts/blender/ebike.py ->
// public/models/ebike.glb, 250 KB) and drawn only for the one or two two-wheelers nearest the camera (fineTier.ts).
// The file holds positions and material names, nothing else: here each material becomes the vehicle shader's kind and
// colour (parts.ts: paint takes the scooter's own colour, the lamps light with it), the normals are worked out
// (smooth, creased at real edges), and each node comes out as one geometry with the attributes every vehicle has.
//
// It is read as soon as this module is (no hook in main.ts); until it is in, or if the file is missing, nothing is
// drawn fine and the scooters are as they were.

export interface EbikeModel {
  /** The scooter without its wheels or centre stand, nose along +z, on the step-through's numbers (models.ts ebikeGeometry). */
  body: THREE.BufferGeometry;
  /** The lower fork and the front mudguard, about the front wheel's centre: they steer with it. */
  steer: THREE.BufferGeometry;
  /** The wheels, axle along x through the origin. */
  wheelF: THREE.BufferGeometry;
  wheelR: THREE.BufferGeometry;
  /** The delivery box on its foot (the middle of its underside at the origin, its back towards -z), as loads.ts has them; 外卖 on its sides and back. */
  box: THREE.BufferGeometry;
  /** A tray and struts under the box, for a rack with no plate of its own. */
  boxMount: THREE.BufferGeometry;
  /** A rider's helmet about the head's centre, the face towards +z. */
  helmet: THREE.BufferGeometry;
}

let model: EbikeModel | null = null;

/** The model, once read (null: not yet, or not there). */
export function ebikeModel(): EbikeModel | null {
  return model;
}

/** What each material in the file is to the vehicle shader: its colour (none: the file's own) and kind. */
const MATERIALS: Record<string, { color?: string; kind: number }> = {
  paint: { color: BODY, kind: KIND.paint },
  rubber: { color: RUBBER, kind: KIND.rubber },
  // (An e-bike's lamps are all kind 4, lit together with its lights: parts.ts kindOf.)
  lamp: { color: LIGHT, kind: KIND.lamp },
  drl: { color: DRL, kind: KIND.lamp },
  tail: { color: TAIL, kind: KIND.lamp },
  amber: { color: AMBER, kind: KIND.lamp },
  chrome: { color: CHROME, kind: KIND.chrome },
  rim: { kind: KIND.rim },
  disc: { kind: KIND.rim },
  screen: { color: GLASS, kind: KIND.screen },
  visor: { kind: KIND.chrome },
};

async function load(): Promise<EbikeModel | null> {
  if (!VNEAR) return null;
  try {
    const gltf = await new GLTFLoader().loadAsync(`${import.meta.env.BASE_URL}models/ebike.glb`);
    const nodes = new Map<string, THREE.BufferGeometry[]>();
    gltf.scene.updateMatrixWorld(true);
    gltf.scene.traverse((o) => {
      const m = o as THREE.Mesh;
      if (!m.isMesh) return;
      const [node, name] = m.name.split('__');
      const material = m.material as THREE.MeshStandardMaterial;
      const as = MATERIALS[name ?? material.name] ?? { kind: KIND.trim };
      let g = new THREE.BufferGeometry();
      g.setAttribute('position', m.geometry.getAttribute('position').clone());
      g.setIndex(m.geometry.index ? m.geometry.index.clone() : null);
      g.applyMatrix4(m.matrixWorld);
      // Smooth across a shell, creased where two faces meet at more than some 40 degrees.
      g = toCreasedNormals(mergeVertices(g, 1e-5), 0.7);
      const list = nodes.get(node) ?? [];
      list.push(part(g, as.color ?? `#${material.color.getHexString()}`, 0, 0, 0, as.kind));
      nodes.set(node, list);
      m.geometry.dispose();
    });
    const of = (node: string, more: THREE.BufferGeometry[] = []) => {
      const list = nodes.get(node);
      if (!list) throw new Error(`ebike.glb has no ${node}`);
      return merge([...list, ...more]);
    };
    const low = (g: THREE.BufferGeometry) => { (g.getAttribute('aHy').array as Float32Array).fill(0.12); return g; };
    // 外卖 on a pale label on each side of the box and its back (no company's name or mark).
    const label = (w: number, h: number) => plateFace(w, h, 0.003, signCode('takeout'));
    const labels = [
      label(0.26, 0.13).rotateY(Math.PI).translate(0, 0.2, -0.227),
      label(0.24, 0.12).rotateY(Math.PI / 2).translate(0.2325, 0.2, 0),
      label(0.24, 0.12).rotateY(-Math.PI / 2).translate(-0.2325, 0.2, 0),
    ];
    return { body: of('body'), steer: low(of('steer')), wheelF: low(of('wheelf')), wheelR: low(of('wheelr')), box: of('box', labels), boxMount: of('boxmount'), helmet: of('helmet') };
  } catch (e) {
    console.warn('fine scooter not loaded, the scooters stay as they were', e);
    return null;
  }
}

/** Done once the model is read (or found missing). */
export const ebikeReady: Promise<void> = load().then((m) => { model = m; });
