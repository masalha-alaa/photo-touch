import { makeFaceReference } from './face-region.js';

export async function getAiAvailability() {
  const response = await fetch('/api/ai/status', { signal: AbortSignal.timeout(5000) });
  if (!response.ok) throw new Error('AI setup is unavailable.');
  return response.json();
}

function dimensions(photo, maxEdge, alignment, minSide) {
  const fit = maxEdge / Math.max(photo.naturalWidth, photo.naturalHeight);
  const align = (value) => Math.max(minSide, Math.round(value * fit / alignment) * alignment);
  return [align(photo.naturalWidth), align(photo.naturalHeight)];
}

function makeCanvas(width, height) {
  return Object.assign(document.createElement('canvas'), { width, height });
}

function framePhoto(photo, width, height) {
  const canvas = makeCanvas(width, height);
  const context = canvas.getContext('2d');
  const scale = Math.min(width / photo.naturalWidth, height / photo.naturalHeight);
  const frame = { width: photo.naturalWidth * scale, height: photo.naturalHeight * scale };
  frame.x = (width - frame.width) / 2;
  frame.y = (height - frame.height) / 2;
  context.imageSmoothingQuality = 'high';
  context.fillStyle = '#fff';
  context.fillRect(0, 0, width, height);
  context.drawImage(photo, frame.x, frame.y, frame.width, frame.height);
  return { canvas, frame };
}

function extractArtwork(photo, generated, frame, frameWidth, frameHeight) {
  const sx = generated.width / frameWidth;
  const sy = generated.height / frameHeight;
  const cropWidth = frame.width * sx;
  const cropHeight = frame.height * sy;
  const output = makeCanvas(Math.max(1, Math.round(cropWidth)), Math.max(1, Math.round(cropHeight)));
  const context = output.getContext('2d');
  context.imageSmoothingQuality = 'high';
  context.drawImage(generated, frame.x * sx, frame.y * sy, cropWidth, cropHeight, 0, 0, output.width, output.height);
  context.globalCompositeOperation = 'destination-in';
  context.drawImage(photo, 0, 0, output.width, output.height);
  return output;
}

function runAnime(image, signal) {
  signal.throwIfAborted();
  const worker = new Worker(new URL('./anime-worker.js', import.meta.url), { type: 'module' });
  let onAbort;
  return new Promise((resolve, reject) => {
    onAbort = () => reject(signal.reason);
    signal.addEventListener('abort', onAbort, { once: true });
    worker.addEventListener('message', ({ data }) => {
      if (data.error) reject(new Error(data.error));
      else resolve(data.image);
    }, { once: true });
    worker.addEventListener('error', () => {
      reject(new Error('Could not start AnimeGANv2. Run npm install and npm run setup:anime.'));
    }, { once: true });
    worker.postMessage({ image }, [image.data.buffer]);
  }).finally(() => {
    signal.removeEventListener('abort', onAbort);
    worker.terminate();
  });
}

export async function renderAnime(photo, signal) {
  const [width, height] = dimensions(photo, 512, 32, 128);
  const { canvas, frame } = framePhoto(photo, width, height);
  const limit = AbortSignal.any([signal, AbortSignal.timeout(120_000)]);
  const pixels = await runAnime(canvas.getContext('2d').getImageData(0, 0, width, height), limit);
  canvas.getContext('2d').putImageData(pixels, 0, 0);
  return extractArtwork(photo, canvas, frame, width, height);
}

export async function renderCloudflare(photo, style, { signal, face }) {
  const [width, height] = dimensions(photo, 1024, 16, 256);
  // Send a padded reference in the output aspect ratio within the provider's input limit.
  const scale = 511 / Math.max(width, height);
  const referenceWidth = Math.round(width * scale);
  const referenceHeight = Math.round(height * scale);
  const { canvas, frame } = framePhoto(photo, referenceWidth, referenceHeight);
  const instruction = face
    ? 'Restyle the first reference. Use the second reference only to match the selected person’s face. Preserve their facial proportions, eye shape, nose, smile, facial hair, and glasses. Keep the head in the same place, at the same angle and size as in the full photo.'
    : 'Repaint the reference photo. Keep the subjects recognizable, including facial proportions, expression, hairstyle, and eyewear. Preserve the pose and camera framing.';
  const response = await fetch('/api/ai/cloudflare', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      image: canvas.toDataURL('image/jpeg', 0.92).split(',')[1],
      face: face ? makeFaceReference(photo, face) : undefined,
      prompt: instruction + ' Style: ' + style,
      width,
      height,
    }),
    signal,
  });
  if (!response.ok) {
    const result = await response.json().catch(() => null);
    throw new Error(result?.error ?? 'Cloudflare generation failed. Try again.');
  }

  const artwork = await createImageBitmap(await response.blob());
  try {
    signal.throwIfAborted();
    return extractArtwork(photo, artwork, frame, referenceWidth, referenceHeight);
  } finally {
    artwork.close();
  }
}
