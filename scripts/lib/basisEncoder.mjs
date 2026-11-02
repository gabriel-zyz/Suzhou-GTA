// The Basis Universal encoder (BinomialLLC/basis_universal, webgl/encoder/build, Apache-2.0) run in node, for baking
// textures to KTX2 (ISSUES F20). The .js and .wasm live in data/cache/basis (not in the repo): fetch them with
//   curl -L -o data/cache/basis/basis_encoder.js   https://github.com/BinomialLLC/basis_universal/raw/master/webgl/encoder/build/basis_encoder.js
//   curl -L -o data/cache/basis/basis_encoder.wasm https://github.com/BinomialLLC/basis_universal/raw/master/webgl/encoder/build/basis_encoder.wasm
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { resolve } from 'node:path';

const DIR = resolve(new URL('../../data/cache/basis', import.meta.url).pathname);
let modulePromise = null;

async function load() {
  const src = readFileSync(`${DIR}/basis_encoder.js`, 'utf8');
  // (Emscripten's node branch wants `require` and `__filename`; given here, as an ES module has neither.)
  const factory = new Function('globalThis', 'require', '__filename', '__dirname', `${src}\nreturn BASIS;`)(globalThis, createRequire(import.meta.url), `${DIR}/basis_encoder.js`, DIR);
  const m = await factory({ locateFile: (f) => `${DIR}/${f}` });
  m.initializeBasis();
  return m;
}

/**
 * Encodes an RGBA image (w × h, bytes bottom row first, as WebGL wants with flipY off) to a KTX2 file
 * with mipmaps, Zstandard supercompressed: UASTC (a byte a pixel on the card, near the original), or
 * ETC1S (`etc1s`: half a byte, smaller files, a little softer). `srgb` for colour, false for data like
 * masks. Returns the file's bytes.
 */
export async function encodeKTX2(rgba, w, h, { srgb = true, etc1s = false, quality = 1 } = {}) {
  modulePromise ??= load();
  const { BasisEncoder } = await modulePromise;
  const enc = new BasisEncoder();
  try {
    enc.setStatusOutput(!!process.env.BASIS_DEBUG);
    enc.setCreateKTX2File(true);
    enc.setKTX2AndBasisSRGBTransferFunc(srgb);
    enc.setSliceSourceImage(0, rgba, w, h, false);
    if (etc1s) {
      enc.setUASTC(false);
      enc.setQualityLevel(200);
      enc.setETC1SCompressionLevel(2);
    } else {
      enc.setUASTC(true);
      enc.setKTX2UASTCSupercompression(true);
      enc.setPackUASTCFlags(quality);
      enc.setRDOUASTC(true);
      enc.setRDOUASTCQualityScalar(1.0);
    }
    enc.setMipGen(true);
    enc.setMipSRGB(srgb);
    enc.setPerceptual(srgb);
    const out = new Uint8Array(w * h * 4 + (1 << 20));
    const n = enc.encode(out);
    if (!n) throw new Error('Basis 编码失败');
    return out.slice(0, n);
  } finally {
    enc.delete();
  }
}
