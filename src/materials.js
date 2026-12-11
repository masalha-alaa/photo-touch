import { clamp, imageUnit, lightness, mix, noise, rasterize } from './pixels.js';

const sampleOffsets = [[0, 0], [-1, 0], [1, 0], [0, -1], [0, 1]];

function sampleColor({ data, width, height }, x, y, radius) {
  // Sample around the surface center so isolated bright pixels do not color a whole tile.
  const color = [0, 0, 0];
  let weight = 0;
  for (const [dx, dy] of sampleOffsets) {
    const px = clamp(Math.round(x + dx * radius), 0, width - 1);
    const py = clamp(Math.round(y + dy * radius), 0, height - 1);
    const i = (py * width + px) * 4;
    const alpha = data[i + 3] / 255;
    color[0] += data[i] * alpha;
    color[1] += data[i + 1] * alpha;
    color[2] += data[i + 2] * alpha;
    weight += alpha;
  }
  return weight ? color.map((value) => value / weight) : color;
}

function buildGrid(source, size, spread, center) {
  const columns = Math.ceil(source.width / size) + 3;
  const rows = Math.ceil(source.height / size) + 3;
  return Array.from({ length: rows }, (_, row) => Array.from({ length: columns }, (_, column) => ({
    x: (column - 1 + center + noise(column, row) * spread) * size,
    y: (row - 1 + center + noise(column - 171, row + 35) * spread) * size,
  })));
}

function glass(source) {
  const unit = imageUnit(source);
  const size = Math.max(4, unit * 24);
  const grid = buildGrid(source, size, 0.84, 0.5);
  for (const row of grid) {
    for (const tile of row) {
      tile.color = sampleColor(source, tile.x, tile.y, size * 0.18);
    }
  }
  const lead = Math.max(0.62, unit * 1.1);
  const leadingColor = [31, 28, 39];

  return rasterize(source, (out, i, x, y, u, v) => {
    const column = Math.floor(x / size) + 1;
    const row = Math.floor(y / size) + 1;
    let front;
    let back;
    let closest = Infinity;
    let second = Infinity;
    for (let dy = -1; dy <= 1; dy++) {
      const sites = grid[row + dy];
      for (let dx = -1; dx <= 1; dx++) {
        const tile = sites[column + dx];
        const distance = (x - tile.x) ** 2 + (y - tile.y) ** 2;
        if (distance < closest) {
          second = closest;
          back = front;
          closest = distance;
          front = tile;
        } else if (distance < second) {
          second = distance;
          back = tile;
        }
      }
    }

    const distanceToSeam = (second - closest) / (2 * Math.hypot(front.x - back.x, front.y - back.y));
    const seam = clamp(lead + 0.55 - distanceToSeam, 0, 1);
    const inset = clamp((distanceToSeam - lead) / (lead * 2), 0, 1);
    const light = lightness(...front.color);
    const ripple = Math.sin(u * 0.19 + Math.sin(v * 0.075) * 2) * 5 + Math.sin(v * 0.41 + u * 0.12) * 2;
    const shine = (1 - inset) * (x + y < front.x + front.y ? 24 : -30);
    for (let c = 0; c < 3; c++) {
      const enamel = mix(light, front.color[c], 1.34) + shine + ripple + 8;
      out[i + c] = mix(enamel, leadingColor[c], seam);
    }
  });
}

const crossProduct = (a, b, x, y) => (b.x - a.x) * (y - a.y) - (b.y - a.y) * (x - a.x);

function fillTriangle(source, out, a, b, c, sampleRadius) {
  const { width, height } = source;
  const left = Math.max(0, Math.floor(Math.min(a.x, b.x, c.x)));
  const right = Math.min(width - 1, Math.ceil(Math.max(a.x, b.x, c.x)));
  const top = Math.max(0, Math.floor(Math.min(a.y, b.y, c.y)));
  const bottom = Math.min(height - 1, Math.ceil(Math.max(a.y, b.y, c.y)));
  if (left > right || top > bottom) return;

  const cx = (a.x + b.x + c.x) / 3;
  const cy = (a.y + b.y + c.y) / 3;
  const color = sampleColor(source, cx, cy, sampleRadius);
  const light = lightness(...color);
  const shade = noise(Math.floor(cx / 3), Math.floor(cy / 3)) * 14;
  const pigment = color.map((value) => mix(light, value, 1.26) + shade);
  const winding = Math.sign(crossProduct(a, b, c.x, c.y));

  for (let y = top; y <= bottom; y++) {
    for (let x = left; x <= right; x++) {
      const sx = x + 0.5, sy = y + 0.5;
      if (winding * crossProduct(a, b, sx, sy) < 0 || winding * crossProduct(b, c, sx, sy) < 0 || winding * crossProduct(c, a, sx, sy) < 0) continue;
      const i = (y * width + x) * 4;
      out[i] = pigment[0];
      out[i + 1] = pigment[1];
      out[i + 2] = pigment[2];
    }
  }
}

function triangles(source) {
  const size = Math.max(3, imageUnit(source) * 37);
  const grid = buildGrid(source, size, 0.67, 0);
  const out = new Uint8ClampedArray(source.data);
  for (let row = 0; row < grid.length - 1; row++) {
    for (let column = 0; column < grid[row].length - 1; column++) {
      const a = grid[row][column];
      const b = grid[row][column + 1];
      const c = grid[row + 1][column];
      const d = grid[row + 1][column + 1];
      if ((a.x - d.x) ** 2 + (a.y - d.y) ** 2 < (b.x - c.x) ** 2 + (b.y - c.y) ** 2) {
        fillTriangle(source, out, a, b, d, size * 0.14);
        fillTriangle(source, out, a, d, c, size * 0.14);
      } else {
        fillTriangle(source, out, a, b, c, size * 0.14);
        fillTriangle(source, out, b, d, c, size * 0.14);
      }
    }
  }
  return out;
}

function stitch(source) {
  const { width, height } = source;
  const size = Math.max(2, imageUnit(source) * 9.8);
  const columns = Math.ceil(width / size);
  const rows = Math.ceil(height / size);
  const threadColors = Array.from({ length: rows }, (_, y) => Array.from({ length: columns }, (_, x) => {
    const color = sampleColor(source, (x + 0.5) * size, (y + 0.5) * size, size * 0.23);
    const tone = lightness(...color);
    return color.map((value) => clamp(Math.round(mix(tone, value, 1.25) / 25) * 25));
  }));

  return rasterize(source, (out, i, x, y, u, v) => {
    const column = Math.floor(x / size), row = Math.floor(y / size);
    const horizontal = x / size - column - 0.5;
    const vertical = y / size - row - 0.5;
    const diagonal = Math.min(Math.abs(horizontal - vertical), Math.abs(horizontal + vertical));
    const stitchShape = Math.min(0.31 - diagonal, 0.45 - Math.max(Math.abs(horizontal), Math.abs(vertical)));
    const coverage = clamp(stitchShape * size + 0.5, 0, 1);
    const weave = Math.sin(u * 1.75) * Math.sin(v * 1.75) * 7;
    const glint = Math.sin((horizontal - vertical) * 32) * 8 + Math.max(0, 0.19 - diagonal) * 105;
    const color = threadColors[row][column];
    out[i] = mix(225 + weave, color[0] + glint + 3, coverage);
    out[i + 1] = mix(213 + weave, color[1] + glint, coverage);
    out[i + 2] = mix(192 + weave, color[2] + glint - 4, coverage);
  });
}

export const materialEngines = { glass, triangles, stitch };
