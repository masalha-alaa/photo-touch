import { clamp, imageUnit, lightness, mix, noise, rasterize } from './pixels.js';

function smoothShapes(source, radius) {
  const { width, height, data } = source;
  const pixels = new Uint8ClampedArray(data);
  const scale = Math.max(0.7, radius * imageUnit(source));
  const influence = Float32Array.from({ length: 1021 }, (_, difference) =>
    Math.exp(-1.4 / scale - difference / 69));

  // Weighted passes flatten texture within a shape while reducing mixing across its edges.
  for (const vertical of [false, true]) {
    const length = vertical ? height : width;
    const lines = vertical ? width : height;
    const stride = vertical ? width * 4 : 4;
    const lineStride = vertical ? 4 : width * 4;
    for (let line = 0; line < lines; line++) {
      const start = line * lineStride;
      for (const direction of [1, -1]) {
        const step = direction * stride;
        let previous = start + (direction === -1 ? (length - 1) * stride : 0);
        let r = pixels[previous], g = pixels[previous + 1], b = pixels[previous + 2];
        for (let column = 1; column < length; column++) {
          const i = previous + step;
          const difference = Math.abs(data[previous] - data[i])
            + Math.abs(data[previous + 1] - data[i + 1])
            + Math.abs(data[previous + 2] - data[i + 2])
            + Math.abs(data[previous + 3] - data[i + 3]);
          const weight = influence[difference];
          pixels[i] = r = mix(pixels[i], r, weight);
          pixels[i + 1] = g = mix(pixels[i + 1], g, weight);
          pixels[i + 2] = b = mix(pixels[i + 2], b, weight);
          previous = i;
        }
      }
    }
  }
  return pixels;
}

function widen(mask, width, height, radius) {
  if (radius < 1) return mask;
  const widened = new Uint8Array(mask.length);
  const spread = Math.sqrt(radius);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const i = y * width + x;
      const center = mask[i];
      let coverage = center;
      for (let offset = 1; offset <= radius; offset++) {
        const falloff = 1 - (offset - 0.55) / (radius + spread);
        const neighbor = Math.max(
          mask[y * width + Math.max(0, x - offset)],
          mask[y * width + Math.min(width - 1, x + offset)],
          mask[Math.max(0, y - offset) * width + x],
          mask[Math.min(height - 1, y + offset) * width + x],
        );
        coverage = Math.max(coverage, neighbor * falloff);
      }
      widened[i] = coverage;
    }
  }
  return widened;
}

function channelStep(pixels, a, b) {
  const r = pixels[b] - pixels[a];
  const g = pixels[b + 1] - pixels[a + 1];
  const blue = pixels[b + 2] - pixels[a + 2];
  return Math.max(Math.abs(lightness(r, g, blue)), Math.abs(r) * 0.55, Math.abs(g) * 0.55, Math.abs(blue) * 0.55);
}

function traceEdges(source, pixels, threshold) {
  const { width, height } = source;
  const unit = imageUnit(source);
  const span = Math.max(1, Math.round(unit * 1.4));
  const strengths = new Uint8Array(width * height);
  const alongX = new Uint8Array(width * height);

  for (let y = 0; y < height; y++) {
    const top = Math.max(y - span, 0) * width;
    const bottom = Math.min(y + span, height - 1) * width;
    for (let x = 0; x < width; x++) {
      const i = y * width + x;
      const left = y * width + Math.max(x - span, 0);
      const right = y * width + Math.min(x + span, width - 1);
      const dx = channelStep(pixels, left * 4, right * 4);
      const dy = channelStep(pixels, (top + x) * 4, (bottom + x) * 4);
      strengths[i] = Math.hypot(dx, dy) * 0.7;
      alongX[i] = dx >= dy;
    }
  }

  const lines = new Uint8Array(width * height);
  for (let y = 1; y < height - 1; y++) {
    for (let x = 1; x < width - 1; x++) {
      const i = y * width + x;
      const strength = strengths[i];
      const stride = alongX[i] ? 1 : width;
      if (strength > threshold && strength >= strengths[i - stride] && strength > strengths[i + stride]) {
        lines[i] = clamp((strength - threshold) * 13 + 66);
      }
    }
  }
  return lines;
}

function toon(source, { style, smoothing, levels, ink, threshold, stroke }) {
  const smooth = smoothShapes(source, smoothing);
  const unit = imageUnit(source);
  const lines = traceEdges(source, smooth, threshold);
  const outlines = widen(lines, source.width, source.height, Math.round(unit * stroke));
  const band = 255 / (levels - 1);
  const comic = style === 'comic';
  const cel = style === 'cel';

  return rasterize(source, (out, i, x, y, u, v) => {
    const tone = lightness(smooth[i], smooth[i + 1], smooth[i + 2]);
    const shading = Math.round(tone / band) * band;
    const shadow = (shading - tone) * (cel ? 0.92 : 0.6);
    const boost = comic ? 1.28 : cel ? 1.13 : 1.15;
    let pigment = outlines[i / 4] / 255;
    if (comic) {
      const patternX = (u + 0.35 * v) / 6.5;
      const patternY = (v - 0.35 * u) / 6.5;
      const distance = Math.hypot(patternX - Math.floor(patternX) - 0.5, patternY - Math.floor(patternY) - 0.5);
      const size = (1 - tone / 255) * 0.55;
      const dots = clamp((size - distance) * Math.max(2, unit * 6.5) + 0.35, 0, 1);
      pigment = Math.max(pigment, dots * 0.68);
    }
    for (let channel = 0; channel < 3; channel++) {
      const tint = cel && shading < 128 ? (channel === 2 ? 17 : channel === 0 ? 2 : -5) : 0;
      const fill = clamp(mix(tone, smooth[i + channel], boost) + shadow + tint);
      out[i + channel] = mix(fill, ink[channel], pigment);
    }
  });
}

function makePalette(pixels, count) {
  const samples = [];
  const stride = Math.max(1, Math.floor(pixels.length / (4 * 12000))) * 4;
  for (let i = 0; i < pixels.length; i += stride) {
    if (pixels[i + 3] > 0) samples.push([pixels[i], pixels[i + 1], pixels[i + 2]]);
  }
  if (!samples.length) {
    for (let i = 0; i < pixels.length; i += 4) {
      if (pixels[i + 3] > 0) return [[pixels[i], pixels[i + 1], pixels[i + 2]]];
    }
    return [[0, 0, 0]];
  }

  function measure(colors) {
    const min = [255, 255, 255];
    const max = [0, 0, 0];
    for (const color of colors) {
      for (let c = 0; c < 3; c++) {
        min[c] = Math.min(min[c], color[c]);
        max[c] = Math.max(max[c], color[c]);
      }
    }
    const ranges = max.map((value, c) => value - min[c]);
    const axis = ranges.indexOf(Math.max(...ranges));
    return { colors, axis, score: ranges[axis] * Math.sqrt(colors.length) };
  }

  const boxes = [measure(samples)];
  while (boxes.length < count) {
    boxes.sort((a, b) => b.score - a.score);
    const { colors, axis, score } = boxes[0];
    if (colors.length < 2 || score === 0) break;
    colors.sort((a, b) => a[axis] - b[axis]);
    const midpoint = Math.floor(colors.length / 2);
    boxes.splice(0, 1, measure(colors.slice(0, midpoint)), measure(colors.slice(midpoint)));
  }

  const palette = boxes.map(({ colors }) => {
    const sum = [0, 0, 0];
    for (const color of colors) {
      sum[0] += color[0];
      sum[1] += color[1];
      sum[2] += color[2];
    }
    return sum.map((value) => value / colors.length);
  });
  return palette.sort((a, b) => lightness(...a) - lightness(...b));
}

function assignPalette(pixels, palette) {
  const lookup = new Int8Array(32 ** 3).fill(-1);
  const indices = new Uint8Array(pixels.length / 4);
  for (let p = 0; p < indices.length; p++) {
    const i = p * 4;
    const r = pixels[i] >> 3, g = pixels[i + 1] >> 3, b = pixels[i + 2] >> 3;
    const key = (r << 10) + (g << 5) + b;
    if (lookup[key] < 0) {
      let best = Infinity;
      for (const [index, color] of palette.entries()) {
        const distance = 2 * (r * 8 + 4 - color[0]) ** 2 + 3 * (g * 8 + 4 - color[1]) ** 2 + (b * 8 + 4 - color[2]) ** 2;
        if (distance < best) {
          best = distance;
          lookup[key] = index;
        }
      }
    }
    indices[p] = lookup[key];
  }
  return indices;
}

function paper(source, { count, smoothing, layered }) {
  const smooth = smoothShapes(source, smoothing);
  const palette = makePalette(smooth, count);
  const regions = assignPalette(smooth, palette);
  const { width, height } = source;
  const offset = Math.max(1, Math.round(imageUnit(source) * 4));

  return rasterize(source, (out, i, x, y) => {
    const index = regions[i / 4];
    const color = palette[index];
    const tone = lightness(...color);
    let relief = 0;
    if (layered) {
      const upper = regions[Math.max(0, y - offset) * width + Math.max(0, x - offset)];
      const lower = regions[Math.min(height - 1, y + offset) * width + Math.min(width - 1, x + offset)];
      if (upper > index) relief -= Math.min(40, (upper - index) * 18);
      if (lower < index) relief += Math.min(18, (index - lower) * 8);
      relief += noise(x, y) * 7;
    }
    out[i] = mix(tone, color[0], 1.24) + relief + 10;
    out[i + 1] = mix(tone, color[1], 1.24) + relief + 5;
    out[i + 2] = mix(tone, color[2], 1.24) + relief + 2;
  });
}

function outline(source, { style }) {
  const { width, height } = source;
  const unit = imageUnit(source);
  const smooth = smoothShapes(source, style === 'scratch' ? 7 : 11);
  const lines = traceEdges(source, smooth, style === 'ink' ? 12 : 15);
  const heavy = widen(lines, width, height, Math.round(unit * 0.85));
  const glow = style === 'neon' ? widen(lines, width, height, Math.min(21, Math.round(unit * 4))) : heavy;

  return rasterize(source, (out, i, x, y, u, v) => {
    const edge = heavy[i / 4] / 255;
    const tone = lightness(smooth[i], smooth[i + 1], smooth[i + 2]);
    if (style === 'ink') {
      out[i] = mix(250, 26, edge);
      out[i + 1] = mix(247, 30, edge);
      out[i + 2] = mix(239, 40, edge);
      return;
    }
    if (style === 'neon') {
      const aura = glow[i / 4] / 255;
      const pink = clamp((smooth[i] - smooth[i + 2] * 0.8) / 125 + 0.43, 0, 1);
      out[i] = 9 + aura * (36 + pink * 177) + edge * 92;
      out[i + 1] = 8 + aura * (200 - pink * 155) + edge * 95;
      out[i + 2] = 27 + aura * 183 + edge * 74;
      return;
    }

    const row = Math.floor((v + u * 0.58) / 4.8);
    const ridge = ((v + u * 0.58) / 4.8) % 1;
    const cut = 0.12 + (tone / 255) ** 1.7 * 0.65;
    const dash = Math.abs(Math.sin(u * 0.083 + noise(row, 14) * 4));
    const scratch = clamp((cut - ridge) * Math.max(2, unit * 5) + 0.2, 0, 1) * dash;
    const mark = Math.max(edge * 0.83, scratch * (tone / 255) ** 0.68);
    out[i] = mix(22, 247, mark);
    out[i + 1] = mix(18, 234, mark);
    out[i + 2] = mix(24, 206, mark);
  });
}

export const illustrationEngines = { toon, paper, outline };
