import * as ort from '/vendor/onnx/ort.wasm.min.mjs';

ort.env.wasm.numThreads = 1;
ort.env.wasm.wasmPaths = new URL('/vendor/onnx/', self.location.href).href;

self.addEventListener('message', async ({ data: { image } }) => {
  let session;
  try {
    session = await ort.InferenceSession.create('/models/animeganv2.onnx', { executionProviders: ['wasm'] });
    const { width, height, data } = image;
    const rgb = new Float32Array(width * height * 3);
    for (let source = 0, target = 0; source < data.length; source += 4, target += 3) {
      rgb[target] = data[source] / 127.5 - 1;
      rgb[target + 1] = data[source + 1] / 127.5 - 1;
      rgb[target + 2] = data[source + 2] / 127.5 - 1;
    }
    const input = new ort.Tensor('float32', rgb, [1, height, width, 3]);
    const results = await session.run({ [session.inputNames[0]]: input });
    const tensor = results[session.outputNames[0]];
    const [, outHeight, outWidth, channels] = tensor.dims;
    if (channels !== 3 || outHeight !== height || outWidth !== width) throw new Error('Unexpected AnimeGANv2 output.');
    const pixels = new Uint8ClampedArray(outWidth * outHeight * 4);
    for (let target = 0, source = 0; target < pixels.length; target += 4, source += 3) {
      pixels[target] = (tensor.data[source] + 1) * 127.5;
      pixels[target + 1] = (tensor.data[source + 1] + 1) * 127.5;
      pixels[target + 2] = (tensor.data[source + 2] + 1) * 127.5;
      pixels[target + 3] = 255;
    }
    tensor.dispose();
    input.dispose();
    self.postMessage({ image: new ImageData(pixels, outWidth, outHeight) }, [pixels.buffer]);
  } catch {
    self.postMessage({ error: 'AnimeGANv2 could not process this photo. Check the local model setup and try again.' });
  } finally {
    await session?.release();
  }
});
