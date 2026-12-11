const minimum = 0.025;
const clamp = (value, low, high) => Math.max(low, Math.min(value, high));

function bounded(x, y, width, height) {
  const w = clamp(width, minimum, 1);
  const h = clamp(height, minimum, 1);
  return { x: clamp(x, 0, 1 - w), y: clamp(y, 0, 1 - h), width: w, height: h };
}

export function initialFaceRegion(aspectRatio) {
  const height = 0.23;
  const width = clamp(height * 0.76 / aspectRatio, 0.04, 0.38);
  return bounded((1 - width) / 2, 0.37 - height / 2, width, height);
}

export function dragFaceRegion(from, to) {
  return bounded(Math.min(from.x, to.x), Math.min(from.y, to.y), Math.abs(from.x - to.x), Math.abs(from.y - to.y));
}

export function moveFaceRegion(region, dx, dy, resize) {
  if (!resize) return bounded(region.x + dx, region.y + dy, region.width, region.height);
  const width = clamp(region.width + dx * 2, minimum, 1);
  const height = clamp(region.height + dy * 2, minimum, 1);
  return bounded(region.x + (region.width - width) / 2, region.y + (region.height - height) / 2, width, height);
}

function faceBounds(region, width, height) {
  return [region.x * width, region.y * height, region.width * width, region.height * height];
}

export function makeFaceReference(photo, region) {
  const crop = faceBounds(region, photo.naturalWidth, photo.naturalHeight);
  const edge = Math.max(crop[2], crop[3]);
  const scale = clamp(edge, 256, 511) / edge;
  const width = Math.max(1, Math.round(crop[2] * scale));
  const height = Math.max(1, Math.round(crop[3] * scale));
  const canvas = Object.assign(document.createElement('canvas'), { width, height });
  const context = canvas.getContext('2d');
  context.imageSmoothingQuality = 'high';
  context.fillStyle = '#fff';
  context.fillRect(0, 0, width, height);
  context.drawImage(photo, ...crop, 0, 0, width, height);
  return canvas.toDataURL('image/jpeg', 0.92).split(',')[1];
}

export function restoreFace(photo, artwork, sourceRegion, targetRegion = sourceRegion) {
  if (!sourceRegion) return artwork;
  const sourceWidth = photo.naturalWidth ?? photo.width;
  const sourceHeight = photo.naturalHeight ?? photo.height;
  const source = faceBounds(sourceRegion, sourceWidth, sourceHeight);
  const [x, y, w, h] = faceBounds(targetRegion, artwork.width, artwork.height);
  const fit = Math.min(w / source[2], h / source[3]);
  const fittedWidth = source[2] * fit, fittedHeight = source[3] * fit;
  const target = [x + (w - fittedWidth) / 2, y + (h - fittedHeight) / 2, fittedWidth, fittedHeight];
  const width = Math.max(1, Math.round(target[2]));
  const height = Math.max(1, Math.round(target[3]));
  const patch = Object.assign(document.createElement('canvas'), { width, height });
  const detail = patch.getContext('2d');
  detail.imageSmoothingQuality = 'high';
  detail.drawImage(photo, ...source, 0, 0, width, height);
  detail.globalCompositeOperation = 'destination-in';
  detail.translate(width / 2, height / 2);
  detail.scale(width / 2, height / 2);
  const feather = detail.createRadialGradient(0, 0, 0.76, 0, 0, 1);
  feather.addColorStop(0, '#000');
  feather.addColorStop(0.4, 'rgba(0, 0, 0, 0.87)');
  feather.addColorStop(1, 'transparent');
  detail.fillStyle = feather;
  detail.fillRect(-1, -1, 2, 2);

  const result = Object.assign(document.createElement('canvas'), { width: artwork.width, height: artwork.height });
  const context = result.getContext('2d');
  context.imageSmoothingQuality = 'high';
  context.drawImage(artwork, 0, 0);
  context.globalCompositeOperation = 'source-atop';
  context.drawImage(patch, ...target);
  return result;
}
