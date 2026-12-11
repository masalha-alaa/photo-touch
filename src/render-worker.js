import { applyEffect } from './kernels.js';

self.addEventListener('message', ({ data: { id, source, effect, strength } }) => {
  try {
    const pixels = applyEffect(source, effect, strength);
    const image = new ImageData(pixels, source.width, source.height);
    self.postMessage({ id, image }, [pixels.buffer]);
  } catch (error) {
    self.postMessage({ id, error: error.message });
  }
});
