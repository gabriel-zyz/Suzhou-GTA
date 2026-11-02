// Where Chrome is and how to start it for the scripts that drive the game headless (shot.mjs,
// fps-compare.mjs, check.mjs, ...): on the Mac the real GPU through Metal; on Linux (a cloud session
// with no GPU, ISSUES T24) ANGLE on SwiftShader, which renders in software but draws exactly the same
// picture, so screenshots and draw-call counts are good while frame times only compare with each other.

import { existsSync } from 'node:fs';
import { platform } from 'node:os';

const MAC = '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
const LINUX = ['/usr/bin/google-chrome', '/usr/bin/google-chrome-stable', '/usr/bin/chromium', '/usr/bin/chromium-browser'];

export const CHROME = process.env.CHROME ?? (platform() === 'darwin' ? MAC : LINUX.find((p) => existsSync(p)) ?? LINUX[0]);

/** The GPU flags for this platform (append the window size and the rest after). */
export function gpuFlags() {
  if (platform() === 'darwin') return ['--use-angle=metal', '--enable-gpu', '--ignore-gpu-blocklist'];
  // Software WebGL2 through ANGLE's Vulkan backend on SwiftShader; --no-sandbox because containers
  // usually run as root without user namespaces.
  return ['--no-sandbox', '--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist', '--disable-dev-shm-usage'];
}
