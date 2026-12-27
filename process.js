// Image processing only. No page code here.
const luma = (r, g, b) => 0.299 * r + 0.587 * g + 0.114 * b;

// Shrink so each block becomes one pixel.
function downscale(src, w, h, n, mode) {
  const sw = Math.ceil(w / n), sh = Math.ceil(h / n), out = new Uint8ClampedArray(sw * sh * 4);
  for (let y = 0; y < sh; y++) for (let x = 0; x < sw; x++) {
    const o = (y * sw + x) * 4, x1 = Math.min(w, (x + 1) * n), y1 = Math.min(h, (y + 1) * n);
    if (mode === 'center') {
      const i = (((y * n + y1 - 1) >> 1) * w + ((x * n + x1 - 1) >> 1)) * 4;
      out.set(src.subarray(i, i + 4), o);
      continue;
    }
    let r = 0, g = 0, b = 0, a = 0, count = 0;
    for (let yy = y * n; yy < y1; yy++) for (let xx = x * n; xx < x1; xx++) {
      const i = (yy * w + xx) * 4, al = src[i + 3];
      r += src[i] * al; g += src[i + 1] * al; b += src[i + 2] * al; a += al; count++;
    }
    if (a) { out[o] = r / a; out[o + 1] = g / a; out[o + 2] = b / a; out[o + 3] = a / count; }
  }
  return { data: out, w: sw, h: sh };
}

// Make see-through pixels all-or-nothing, then snap in-between edge colors
// to whichever neighbor (darkest or lightest) they are closer to.
function hardenEdges(data, w, h, sensitivity, radius, cutoff) {
  for (let i = 3; i < data.length; i += 4) data[i] = data[i] >= cutoff ? 255 : 0;
  const src = data.slice(), threshold = 8 + (100 - sensitivity) * 1.6;
  const L = new Float32Array(w * h);
  for (let p = 0; p < w * h; p++) L[p] = luma(src[p * 4], src[p * 4 + 1], src[p * 4 + 2]);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const p = y * w + x;
    if (!src[p * 4 + 3]) continue;
    let lo = p, hi = p;
    for (let yy = Math.max(0, y - radius); yy <= Math.min(h - 1, y + radius); yy++)
      for (let xx = Math.max(0, x - radius); xx <= Math.min(w - 1, x + radius); xx++) {
        const q = yy * w + xx;
        if (!src[q * 4 + 3]) continue;
        if (L[q] < L[lo]) lo = q;
        if (L[q] > L[hi]) hi = q;
      }
    if (L[hi] - L[lo] < threshold) continue;
    const dist = q => (src[p*4] - src[q*4]) ** 2 + (src[p*4+1] - src[q*4+1]) ** 2 + (src[p*4+2] - src[q*4+2]) ** 2;
    const pick = dist(lo) <= dist(hi) ? lo : hi;
    for (let c = 0; c < 3; c++) data[p * 4 + c] = src[pick * 4 + c];
  }
}

// Median cut: choose the best "count" colors for this image.
function medianCut(data, count) {
  const exact = new Set();
  for (let i = 0; i < data.length && exact.size <= count; i += 4)
    if (data[i + 3]) exact.add((data[i] << 16) | (data[i + 1] << 8) | data[i + 2]);
  if (exact.size <= count) return [...exact].map(v => [v >> 16, (v >> 8) & 255, v & 255]);
  const bins = new Map();
  for (let i = 0; i < data.length; i += 4) {
    if (!data[i + 3]) continue;
    const k = ((data[i] >> 3) << 10) | ((data[i + 1] >> 3) << 5) | (data[i + 2] >> 3);
    let e = bins.get(k);
    if (!e) bins.set(k, e = [0, 0, 0, 0]);
    e[0] += data[i]; e[1] += data[i + 1]; e[2] += data[i + 2]; e[3]++;
  }
  const describe = colors => {
    let channel = 0, range = -1, n = 0;
    for (let c = 0; c < 3; c++) {
      let min = 255, max = 0;
      for (const e of colors) { if (e[c] < min) min = e[c]; if (e[c] > max) max = e[c]; }
      if (max - min > range) { range = max - min; channel = c; }
    }
    for (const e of colors) n += e[3];
    return { colors, channel, n, score: colors.length > 1 ? range * Math.sqrt(n) : -1 };
  };
  const boxes = [describe([...bins.values()].map(e => [e[0]/e[3], e[1]/e[3], e[2]/e[3], e[3]]))];
  while (boxes.length < count) {
    let best = 0;
    for (let i = 1; i < boxes.length; i++) if (boxes[i].score > boxes[best].score) best = i;
    const box = boxes[best];
    if (box.score <= 0) break;
    const list = box.colors.sort((a, b) => a[box.channel] - b[box.channel]);
    let cut = 0, seen = 0;
    while (cut < list.length - 1 && seen < box.n / 2) seen += list[cut++][3];
    cut = Math.max(1, cut);
    boxes.splice(best, 1, describe(list.slice(0, cut)), describe(list.slice(cut)));
  }
  return boxes.map(box => [0, 1, 2].map(c => Math.round(box.colors.reduce((s, e) => s + e[c] * e[3], 0) / box.n)));
}

const level = (v, levels) => Math.round(Math.round(v * (levels - 1) / 255) * 255 / (levels - 1));
const clamp = v => v < 0 ? 0 : v > 255 ? 255 : v;

function bayer(n) {
  let m = [[0]];
  while (m.length < n) {
    const s = m.length;
    m = Array.from({ length: s * 2 }, (_, y) => Array.from({ length: s * 2 }, (_, x) =>
      4 * m[y % s][x % s] + [[0, 2], [3, 1]][Math.floor(y / s)][Math.floor(x / s)]));
  }
  return m;
}

function reduceColors(data, w, h, depth, dither, strength) {
  if (depth === '24') return;
  const gray = depth === '1' || depth === '2';
  let quantize, spread;
  if (gray) {
    const levels = depth === '1' ? 2 : 4;
    spread = [255, 255, 255].map(v => v / (levels - 1));
    quantize = r => { const v = level(r, levels); return [v, v, v]; };
    for (let i = 0; i < data.length; i += 4) data[i] = data[i+1] = data[i+2] = luma(data[i], data[i+1], data[i+2]);
  } else if (depth === '16' || depth === '8f') {
    const steps = depth === '16' ? [32, 64, 32] : [8, 8, 4];
    spread = steps.map(s => 255 / (s - 1));
    quantize = (r, g, b) => [level(r, steps[0]), level(g, steps[1]), level(b, steps[2])];
  } else {
    const palette = medianCut(data, depth === '8' ? 256 : 16), cache = new Map();
    spread = depth === '8' ? [32, 32, 32] : [72, 72, 72];
    quantize = (r, g, b) => {
      r = Math.round(r); g = Math.round(g); b = Math.round(b);
      const key = (r << 16) | (g << 8) | b;
      let found = cache.get(key);
      if (found) return found;
      let best = Infinity;
      for (const p of palette) {
        const d = 2 * (r - p[0]) ** 2 + 4 * (g - p[1]) ** 2 + 3 * (b - p[2]) ** 2;
        if (d < best) { best = d; found = p; }
      }
      cache.set(key, found);
      return found;
    };
  }
  const matrix = dither[0] === 'b' ? bayer(+dither.slice(1)) : null;
  const kernel = dither === 'fs' ? [[1,0,7/16], [-1,1,3/16], [0,1,5/16], [1,1,1/16]]
    : dither === 'atkinson' ? [[1,0,1/8], [2,0,1/8], [-1,1,1/8], [0,1,1/8], [1,1,1/8], [0,2,1/8]] : null;
  const work = Float32Array.from(data);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const i = (y * w + x) * 4;
    if (!data[i + 3]) continue;
    let r = work[i], g = work[i + 1], b = work[i + 2];
    if (matrix) {
      const n = matrix.length, t = ((matrix[y % n][x % n] + 0.5) / (n * n) - 0.5) * strength;
      r = clamp(r + t * spread[0]); g = clamp(g + t * spread[1]); b = clamp(b + t * spread[2]);
    }
    const q = quantize(clamp(r), clamp(g), clamp(b));
    data[i] = q[0]; data[i + 1] = q[1]; data[i + 2] = q[2];
    if (!kernel) continue;
    const err = [clamp(r) - q[0], clamp(g) - q[1], clamp(b) - q[2]];
    for (const [dx, dy, weight] of kernel) {
      const xx = x + dx, yy = y + dy;
      if (xx < 0 || xx >= w || yy >= h) continue;
      const j = (yy * w + xx) * 4;
      for (let c = 0; c < 3; c++) work[j + c] += err[c] * weight * strength;
    }
  }
}

// Writes a true 1/2/4/8-bit PNG when there are 256 colors or fewer.
// Returns null otherwise, so the page can save a normal PNG.
async function indexedPng(data, w, h) {
  if (typeof CompressionStream === 'undefined') return null;
  const lookup = new Map(), palette = [], index = new Uint8Array(w * h);
  for (let p = 0; p < w * h; p++) {
    const [r, g, b, a] = data.subarray(p * 4, p * 4 + 4);
    const key = a ? `${r},${g},${b},${a}` : 'clear';
    let n = lookup.get(key);
    if (n === undefined) {
      if (palette.length === 256) return null;
      n = palette.push(a ? [r, g, b, a] : [0, 0, 0, 0]) - 1;
      lookup.set(key, n);
    }
    index[p] = n;
  }
  const bits = palette.length <= 2 ? 1 : palette.length <= 4 ? 2 : palette.length <= 16 ? 4 : 8;
  const stride = Math.ceil(w * bits / 8) + 1, raw = new Uint8Array(stride * h);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++)
    raw[y * stride + 1 + ((x * bits) >> 3)] |= index[y * w + x] << (8 - bits - (x * bits) % 8);
  const zipped = new Uint8Array(await new Response(new Blob([raw]).stream().pipeThrough(new CompressionStream('deflate'))).arrayBuffer());
  const chunk = (type, body) => {
    const out = new Uint8Array(body.length + 12), view = new DataView(out.buffer);
    view.setUint32(0, body.length);
    for (let i = 0; i < 4; i++) out[4 + i] = type.charCodeAt(i);
    out.set(body, 8);
    let crc = -1;
    for (let i = 4; i < body.length + 8; i++) {
      crc ^= out[i];
      for (let k = 0; k < 8; k++) crc = (crc >>> 1) ^ (0xedb88320 & -(crc & 1));
    }
    view.setUint32(body.length + 8, ~crc >>> 0);
    return out;
  };
  const head = new Uint8Array(13), view = new DataView(head.buffer);
  view.setUint32(0, w); view.setUint32(4, h); head[8] = bits; head[9] = 3;
  return new Blob([new Uint8Array([137,80,78,71,13,10,26,10]), chunk('IHDR', head),
    chunk('PLTE', Uint8Array.from(palette.flatMap(c => c.slice(0, 3)))),
    chunk('tRNS', Uint8Array.from(palette.map(c => c[3]))),
    chunk('IDAT', zipped), chunk('IEND', new Uint8Array(0))], { type: 'image/png' });
}
