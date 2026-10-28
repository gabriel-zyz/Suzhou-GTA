import { paintBoards, type BoardJob } from './signPaint';

// The sign painter's worker (ISSUES F18): paints a cell's boards on an OffscreenCanvas off the main
// thread, where lettering them took some 40 ms a second of walking, and sends them back as a bitmap,
// upside down as WebGL takes it (a bitmap isn't flipped on upload).

self.onmessage = async (e: MessageEvent<BoardJob>) => {
  const canvas = new OffscreenCanvas(e.data.width, e.data.height);
  paintBoards(canvas.getContext('2d')!, e.data);
  const bitmap = await createImageBitmap(canvas, { imageOrientation: 'flipY' });
  postMessage({ id: e.data.id, bitmap }, { transfer: [bitmap] });
};
