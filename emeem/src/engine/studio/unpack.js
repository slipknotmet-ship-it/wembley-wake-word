/**
 * engine/studio/unpack.js  -  a picture file in, the plain bytes the graphics
 * chip wants out. In a worker, because one of these is eight million pixels and
 * the game is running meanwhile.
 *
 * A ground comes as a picture twice as tall as it is wide: the colours on top,
 * and under them, in grey, what belongs in their alpha. It is not stored as
 * alpha because a canvas mixes alpha into the colours and takes it out again,
 * and a slope that has been through that is no longer the same slope.
 */
self.onmessage = async ({ data: { id, blob, tall } }) => {
  try {
    const img = await createImageBitmap(blob, { premultiplyAlpha: 'none', colorSpaceConversion: 'none' });
    const { width, height } = img;
    const c = new OffscreenCanvas(width, height);
    const x = c.getContext('2d', { willReadFrequently: true });
    x.drawImage(img, 0, 0);
    img.close();
    const px = new Uint8Array(x.getImageData(0, 0, width, height).data.buffer);
    const h = tall ? height >> 1 : height;
    if (tall) {
      const under = h * width * 4;
      for (let i = 0; i < under; i += 4) px[i + 3] = px[under + i + 1];
    }
    self.postMessage({ id, width, height: h, px }, [px.buffer]);
  } catch (e) {
    self.postMessage({ id, error: String((e && e.message) || e) });
  }
};
