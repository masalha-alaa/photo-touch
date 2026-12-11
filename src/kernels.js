const clamp = (value, min = 0, max = 255) => Math.max(min, Math.min(max, value));
const mix = (a, b, amount) => a + (b - a) * amount;
const lightness = (r, g, b) => r * 0.2126 + g * 0.7152 + b * 0.0722;
const step = (value, levels) => Math.round(clamp(value) * (levels - 1) / 255) * 255 / (levels - 1);

function noise(x, y) {
  let bits = Math.imul(x, 374761393) + Math.imul(y, 668265263);
  bits = Math.imul(bits ^ (bits >>> 13), 1274126177);
  return ((bits ^ (bits >>> 16)) >>> 0) / 4294967295 - 0.5;
}

function blur({ data, width, height }, radius) {
  const horizontal = new Uint8ClampedArray(data.length);
  const result = new Uint8ClampedArray(data.length);
  const span = radius * 2 + 1;
  // Sliding windows keep the cost independent of the brush diameter.
  for (let pass = 0; pass < 2; pass++) {
    const input = pass ? horizontal : data;
    const output = pass ? result : horizontal;
    const length = pass ? height : width;
    const lines = pass ? width : height;
    const stride = pass ? width * 4 : 4;
    const lineStride = pass ? 4 : width * 4;
    for (let line = 0; line < lines; line++) {
      const start = line * lineStride;
      let r = 0, g = 0, b = 0;
      for (let offset = -radius; offset <= radius; offset++) {
        const index = start + clamp(offset, 0, length - 1) * stride;
        r += input[index];
        g += input[index + 1];
        b += input[index + 2];
      }
      for (let column = 0; column < length; column++) {
        const index = start + column * stride;
        output[index] = r / span;
        output[index + 1] = g / span;
        output[index + 2] = b / span;
        const outgoing = start + Math.max(0, column - radius) * stride;
        const incoming = start + Math.min(length - 1, column + radius + 1) * stride;
        r += input[incoming] - input[outgoing];
        g += input[incoming + 1] - input[outgoing + 1];
        b += input[incoming + 2] - input[outgoing + 2];
      }
    }
  }
  return result;
}

function rasterize({ width, height }, painter) {
  const output = new Uint8ClampedArray(width * height * 4);
  // Scale marks with the short side so thumbnails, previews and exports use the same proportions.
  const unit = Math.min(width, height) / 580;
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      painter(output, (y * width + x) * 4, x, y, x / unit, y / unit);
    }
  }
  return output;
}

function paint(source, options) {
  const { width, height, data } = source;
  const { radius, levels, saturation, contrast, stroke, texture, edge = 0, wash = 0, warmth = 0 } = options;
  const unit = Math.min(width, height) / 580;
  const smooth = blur(source, Math.max(1, Math.round(radius * unit)));
  return rasterize(source, (out, i, x, y, u, v) => {
    const row = Math.floor((v + 0.26 * u) / (stroke * 0.58));
    const column = Math.floor((u + (row % 2) * stroke * 0.5) / stroke);
    const variation = noise(column, row);
    const brushX = clamp(Math.round(x + variation * unit * stroke), 0, width - 1);
    const brushY = clamp(Math.round(y + noise(column + 9, row) * unit * stroke * 0.58), 0, height - 1);
    const brush = (brushY * width + brushX) * 4;
    const r = mix(smooth[i], smooth[brush], 0.69);
    const g = mix(smooth[i + 1], smooth[brush + 1], 0.69);
    const b = mix(smooth[i + 2], smooth[brush + 2], 0.69);
    const light = lightness(r, g, b);
    const detail = Math.max(0, lightness(smooth[i], smooth[i + 1], smooth[i + 2]) - lightness(data[i], data[i + 1], data[i + 2]));
    const bristles = Math.sin((v + u * 0.26) * 2.5) * 0.12 + variation * 0.66 + noise(x, y) * 0.36;
    const flecks = texture * bristles - edge * detail;
    out[i] = mix(step((mix(light, r, saturation) - 128) * contrast + 128, levels), 249, wash) + flecks + warmth;
    out[i + 1] = mix(step((mix(light, g, saturation) - 128) * contrast + 128, levels), 243, wash) + flecks;
    out[i + 2] = mix(step((mix(light, b, saturation) - 128) * contrast + 128, levels), 229, wash) + flecks - warmth;
  });
}

function draw(source, { type, paper, ink }) {
  const { data, width, height } = source;
  const unit = Math.min(width, height) / 580;
  const washed = type === 'wash';
  const smooth = blur(source, Math.max(1, Math.round(unit * (washed ? 6 : 3))));
  return rasterize(source, (out, i, x, y, u, v) => {
    const tone = lightness(data[i], data[i + 1], data[i + 2]);
    const soft = lightness(smooth[i], smooth[i + 1], smooth[i + 2]);
    const darkness = 1 - tone / 255;
    const edge = Math.max(0, soft - tone);
    const grain = noise(x, y);
    const diagonal = Math.abs(Math.sin((u + 1.2 * v + grain) * 0.83));
    const cross = Math.abs(Math.sin((u - 1.4 * v + grain) * 0.69));
    let mark;
    switch (type) {
      case 'wash': mark = step(255 - soft, 10) / 255 * 0.85 + edge / 115 + grain * 0.12; break;
      case 'charcoal': mark = darkness ** 1.6 * 0.64 + edge / 49 + diagonal * darkness * 0.15 + grain * 0.24; break;
      case 'pen': mark = edge / 31 + (darkness > 0.57 && diagonal > 0.86 ? darkness * 0.6 : 0); break;
      case 'color': mark = darkness * (0.7 + diagonal * 0.25) + edge / 85 + grain * 0.13; break;
      case 'chalk': mark = (1 - darkness) ** 1.5 * (0.66 + 0.24 * diagonal) + Math.abs(tone - soft) / 95 + grain * 0.29; break;
      case 'hatch': mark = edge / 65 + (diagonal > 1.09 - darkness * 0.47 ? 0.63 : 0) + (cross > 1.3 - darkness * 0.54 ? 0.54 : 0); break;
      case 'blueprint': {
        const grid = Math.min(u % 24, v % 24) < 0.65 ? 0.14 : 0;
        mark = Math.abs(tone - soft) / 25 + grid + (1 - darkness) * 0.13;
        break;
      }
      default: mark = edge / 53 + darkness ** 1.55 * (0.39 + diagonal * 0.29) + grain * 0.12;
    }
    const amount = clamp(mark, 0, 1);
    for (let channel = 0; channel < 3; channel++) {
      const pigment = type === 'color' ? mix(ink[channel], data[i + channel], 0.65) : ink[channel];
      out[i + channel] = mix(paper[channel], pigment, amount) + grain * (type === 'chalk' ? 9 : 5);
    }
  });
}

const bayer = [
  0, 8, 2, 10,
  12, 4, 14, 6,
  3, 11, 1, 9,
  15, 7, 13, 5,
];

function dot(u, v, size, angle, amount, unit) {
  const s = Math.sin(angle);
  const c = Math.cos(angle);
  const column = (u * c - v * s) / size;
  const row = (u * s + v * c) / size;
  const x = column - Math.floor(column) - 0.5;
  const y = row - Math.floor(row) - 0.5;
  const antialias = 1 / Math.max(2, size * unit);
  return clamp((Math.sqrt(clamp(amount, 0, 1)) * 0.68 - Math.hypot(x, y)) / antialias + 0.5, 0, 1);
}

function print(source, { type, paper, ink, second, size, angle = 0 }) {
  const { data, width, height } = source;
  const unit = Math.min(width, height) / 580;
  return rasterize(source, (out, i, x, y, u, v) => {
    const light = lightness(data[i], data[i + 1], data[i + 2]) / 255;
    const grain = noise(x, y) * 7;
    if (type === 'pixel' || type === 'mosaic' || type === 'pointillism') {
      const row = Math.floor(v / size);
      const stagger = type === 'pointillism' && row % 2 ? size / 2 : 0;
      const column = Math.floor((u + stagger) / size);
      const jitter = noise(column, row);
      const centerX = (column + 0.5) * size - stagger;
      const centerY = (row + 0.5) * size;
      const sampleX = clamp(Math.floor((centerX + jitter * size * 0.55) * unit), 0, width - 1);
      const sampleY = clamp(Math.floor((centerY + jitter * size * 0.35) * unit), 0, height - 1);
      const sample = (sampleY * width + sampleX) * 4;
      const distance = Math.hypot(u - centerX - jitter * size * 0.3, v - centerY);
      let inkAmount = 1;
      if (type === 'pointillism') {
        inkAmount = clamp((size * (0.54 + jitter * 0.31) - distance) * unit + 0.5, 0, 1);
      }
      if (type === 'mosaic') {
        const seam = Math.min(size / 2 - Math.abs(u - centerX), size / 2 - Math.abs(v - centerY));
        inkAmount = clamp((seam - 0.8) * unit + 0.5, 0, 1);
      }
      for (let channel = 0; channel < 3; channel++) {
        const pigment = step((data[sample + channel] - 128) * 1.1 + 128, type === 'pixel' ? 9 : 17);
        out[i + channel] = inkAmount === 1 ? pigment : mix(paper[channel], pigment, inkAmount) + grain;
      }
      return;
    }

    let primary;
    let secondary = 0;
    switch (type) {
      case 'offset':
        primary = dot(u, v, size, angle, (1 - light) ** 1.33, unit);
        secondary = dot(u + 2, v - 3, size, -angle - 0.23, (1 - data[i + 2] / 255) * 0.76, unit);
        break;
      case 'cut': {
        const grooves = Math.sin((v + u * 0.36) * 1.12 + Math.sin(u * 0.12)) * 0.12;
        primary = clamp((0.54 - light + grooves) * 18 + 0.5, 0, 1);
        break;
      }
      case 'pop':
        primary = light < 0.27 ? 1 : dot(u, v, size, angle, (1 - light) ** 3, unit);
        secondary = light < 0.52 ? 1 : dot(u - 3, v + 4, size, angle, (1 - light) * 0.78, unit);
        break;
      case 'dither': {
        const threshold = (bayer[(Math.floor(v / size) % 4) * 4 + Math.floor(u / size) % 4] + 0.5) / 16;
        primary = 1 - light > threshold ? 1 : 0;
        break;
      }
      case 'screen':
        primary = light < 0.31 ? 1 : dot(u, v, size, angle, 1 - light * 1.4, unit);
        secondary = light < 0.55 ? 1 : dot(u + 2, v, size + 1, -angle, 1 - light, unit);
        break;
      case 'cmyk': {
        const cyan = dot(u, v, size, 0.26, 1 - data[i] / 255, unit);
        const magenta = dot(u, v, size, 1.31, 1 - data[i + 1] / 255, unit);
        const yellow = dot(u, v, size, 0.04, 1 - data[i + 2] / 255, unit);
        const black = dot(u, v, size, 0.78, (1 - light) ** 3 * 0.8, unit);
        const shadow = 1 - black * 0.75;
        out[i] = paper[0] * (1 - cyan * 0.81) * shadow + grain;
        out[i + 1] = paper[1] * (1 - magenta * 0.77) * shadow + grain;
        out[i + 2] = paper[2] * (1 - yellow * 0.82) * shadow + grain;
        return;
      }
      default: primary = dot(u, v, size, angle, 1 - light, unit);
    }
    for (let channel = 0; channel < 3; channel++) {
      const base = secondary ? mix(paper[channel], second[channel], secondary * 0.9) : paper[channel];
      out[i + channel] = mix(base, ink[channel], primary) + grain;
    }
  });
}

function color(source, options) {
  const { width, height, data } = source;
  const { saturation = 1, contrast = 1, shadows = [0, 0, 0], lights = [0, 0, 0], palette, grain = 0, vignette = 0, type } = options;
  return rasterize(source, (out, i, x, y) => {
    const light = lightness(data[i], data[i + 1], data[i + 2]);
    const tone = light / 255;
    const position = ((x + 0.5) / width - 0.5) ** 2 + ((y + 0.5) / height - 0.5) ** 2;
    const variation = noise(x, y) * grain - position * 400 * vignette;
    const palettePosition = clamp((tone - 0.5) * contrast + 0.5, 0, 1) * 2;
    for (let channel = 0; channel < 3; channel++) {
      let value = data[i + channel];
      if (type === 'negative') value = 255 - value;
      if (type === 'solarize' && value >= 128) value = 255 - value;
      if (type === 'infrared') {
        const foliage = Math.max(0, data[i + 1] - data[i] * 0.72 - data[i + 2] * 0.16);
        value = channel === 0 ? value + foliage * 1.8 : value * (channel === 1 ? 0.72 : 0.88) + foliage * 0.63;
      }
      if (palette) {
        const band = Math.min(1, Math.floor(palettePosition));
        out[i + channel] = mix(palette[band][channel], palette[band + 1][channel], palettePosition - band) + variation;
      } else {
        out[i + channel] = (mix(light, value, saturation) - 128) * contrast + 128 + mix(shadows[channel], lights[channel], tone) + variation;
      }
    }
  });
}

const engines = { paint, draw, print, color };

export function applyEffect(source, effect, strength = 1) {
  if (!effect.engine || strength === 0) return source.data;
  const output = engines[effect.engine](source, effect.options);
  const input = source.data;
  for (let i = 0; i < output.length; i += 4) {
    if (strength !== 1) {
      output[i] = mix(input[i], output[i], strength);
      output[i + 1] = mix(input[i + 1], output[i + 1], strength);
      output[i + 2] = mix(input[i + 2], output[i + 2], strength);
    }
    output[i + 3] = input[i + 3];
  }
  return output;
}
