export const clamp = (value, min = 0, max = 255) => Math.max(min, Math.min(max, value));
export const mix = (a, b, amount) => a + (b - a) * amount;
export const lightness = (r, g, b) => r * 0.2126 + g * 0.7152 + b * 0.0722;
export const imageUnit = ({ width, height }) => Math.min(width, height) / 580;

export function noise(x, y) {
  let bits = Math.imul(x, 374761393) + Math.imul(y, 668265263);
  bits = Math.imul(bits ^ (bits >>> 13), 1274126177);
  return ((bits ^ (bits >>> 16)) >>> 0) / 4294967295 - 0.5;
}

export function rasterize(source, painter) {
  const { width, height } = source;
  const output = new Uint8ClampedArray(width * height * 4);
  // Use short-side-relative coordinates for consistent marks at different resolutions.
  const unit = imageUnit(source);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      painter(output, (y * width + x) * 4, x, y, x / unit, y / unit);
    }
  }
  return output;
}
