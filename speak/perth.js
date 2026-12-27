// The Perth watermark (Resemble AI, MIT) in the browser: the same steps as perth_watermarker.py, in a worker.
// Only the band under 2 kHz changes, so we compute that difference alone and add it to the untouched sound.
// tests/parcours_speak.py reads the mark back with the original detector.
"use strict";

const RATE = 32000, N = 2048, HOP = 320, BAND = 128, HIDDEN = 256, SPAN = 7;
const hann = Float64Array.from({ length: N }, (_, i) => 0.5 - 0.5 * Math.cos(2 * Math.PI * i / N));

/** In place, radix 2. `sign` is -1 forward, 1 backward (not scaled). */
function fft(re, im, sign) {
  for (let i = 1, j = 0; i < N; i++) {
    let bit = N >> 1;
    for (; j & bit; bit >>= 1) j ^= bit;
    j ^= bit;
    if (i < j) { [re[i], re[j]] = [re[j], re[i]]; [im[i], im[j]] = [im[j], im[i]]; }
  }
  for (let size = 2; size <= N; size <<= 1) {
    const half = size >> 1, step = sign * 2 * Math.PI / size;
    for (let k = 0; k < half; k++) {
      const c = Math.cos(step * k), s = Math.sin(step * k);
      for (let a = k; a < N; a += size) {
        const b = a + half, x = re[b] * c - im[b] * s, y = re[b] * s + im[b] * c;
        re[b] = re[a] - x; im[b] = im[a] - y; re[a] += x; im[a] += y;
      }
    }
  }
}

/** Changes the rate by up/down with a windowed sinc. */
function resample(x, up, down) {
  const cut = Math.min(1, up / down) * 0.95, half = Math.ceil(32 / cut), out = new Float32Array(Math.ceil(x.length * up / down));
  const taps = Array.from({ length: up }, (_, phase) => Float64Array.from({ length: 2 * half }, (_, i) => {
    const t = i - half + 1 - phase / up, a = Math.PI * cut * t;
    return Math.abs(t) >= half ? 0 : cut * (a ? Math.sin(a) / a : 1) * (0.5 + 0.5 * Math.cos(Math.PI * t / half));
  }));
  for (let n = 0; n < out.length; n++) {
    const at = Math.floor(n * down / up), h = taps[(n * down) % up];
    let sum = 0;
    for (let i = Math.max(0, half - 1 - at), end = Math.min(2 * half, x.length - at + half - 1); i < end; i++) sum += x[at + i - half + 1] * h[i];
    out[n] = sum;
  }
  return out;
}

/** One layer over `frames` rows. Weights are stored output first, then time, then input: one straight run per output. */
function layer(x, frames, inputs, outputs, span, weight, bias, active) {
  const pad = (span - 1) / 2, run = span * inputs, padded = new Float32Array((frames + 2 * pad) * inputs), out = new Float32Array(frames * outputs);
  padded.set(x, pad * inputs);
  for (let t = 0; t < frames; t++) {
    for (let o = 0; o < outputs; o++) {
      let a = 0, b = 0, c = 0, d = 0;
      for (let i = 0, p = t * inputs, w = o * run; i < run; i += 4, p += 4, w += 4) {
        a += padded[p] * weight[w]; b += padded[p + 1] * weight[w + 1]; c += padded[p + 2] * weight[w + 2]; d += padded[p + 3] * weight[w + 3];
      }
      const v = a + b + c + d + bias[o];
      out[t * outputs + o] = active && v < 0 ? v * 0.01 : v;
    }
  }
  return out;
}

/** The layers of perth.bin, in order: weight then bias, 32-bit floats. */
function read(buffer) {
  let at = 0;
  const take = (n) => new Float32Array(buffer, (at += 4 * n) - 4 * n, n);
  return [[BAND, HIDDEN, 1], ...Array(5).fill([HIDDEN, HIDDEN, SPAN]), [HIDDEN, BAND, 1]]
    .map(([i, o, k], n) => ({ i, o, k, active: n < 6, weight: take(i * o * k), bias: take(o) }));
}

/** Brings speech to one loudness and drops the blank around it. The mark needs both: on quiet speech the detector read 0.45, and
 * 0.57 on a short sound that began with half a second of near silence. */
function level(sound, rate) {
  const peak = sound.reduce((a, v) => Math.max(a, Math.abs(v)), 1e-6);
  let sum = 0, count = 0;
  for (const v of sound) if (Math.abs(v) > peak * 0.02) { sum += v * v; count++; }
  const gain = Math.min(0.12 / Math.sqrt(sum / count), 0.95 / peak), heard = (v) => Math.abs(v * gain) > 0.01;
  const from = sound.findIndex(heard) - 0.08 * rate, to = sound.findLastIndex(heard) + 0.12 * rate;
  return sound.slice(Math.max(0, from), to).map((v) => v * gain);
}

function mark(sound, rate, layers) {
  sound = level(sound, rate);
  const x = resample(sound, RATE / 8000, rate / 8000), frames = 1 + Math.floor(x.length / HOP), bins = N / 2 + 1;
  const re = new Float64Array(N), im = new Float64Array(N), real = new Float64Array(frames * BAND), imag = new Float64Array(frames * BAND);
  let band = new Float32Array(frames * BAND);
  const total = new Float64Array(frames);
  for (let t = 0; t < frames; t++) {
    for (let i = 0; i < N; i++) {
      let at = t * HOP + i - N / 2; // the edges are mirrored
      if (at < 0) at = -at;
      if (at >= x.length) at = 2 * x.length - 2 - at;
      re[i] = (x[at] ?? 0) * hann[i];
    }
    im.fill(0);
    fft(re, im, -1);
    for (let f = 0; f < bins; f++) {
      const value = (20 * Math.log10(Math.max(Math.hypot(re[f], im[f]), 1e-9)) + 180) / 195;
      total[t] += value;
      if (f < BAND) { band[t * BAND + f] = value; real[t * BAND + f] = re[f]; imag[t * BAND + f] = im[f]; }
    }
  }
  for (const l of layers) band = layer(band, frames, l.i, l.o, l.k, l.weight, l.bias, l.active);

  const floor = total.reduce((a, b) => Math.max(a, b)) * 0.05, length = x.length + N, change = new Float64Array(length), weight = new Float64Array(length);
  for (let t = 0; t < frames; t++) {
    re.fill(0); im.fill(0);
    if (total[t] > floor) for (let f = 0; f < BAND; f++) {
      const gain = 10 ** (band[t * BAND + f] * 195 / 20) - 1;
      re[f] = real[t * BAND + f] * gain; im[f] = f ? imag[t * BAND + f] * gain : 0;
      if (f) { re[N - f] = re[f]; im[N - f] = -im[f]; }
    }
    fft(re, im, 1);
    for (let i = 0; i < N; i++) { change[t * HOP + i] += re[i] / N * hann[i]; weight[t * HOP + i] += hann[i] ** 2; }
  }
  const difference = resample(Float32Array.from(x, (_, i) => weight[i + N / 2] > 1e-6 ? change[i + N / 2] / weight[i + N / 2] : 0), rate / 8000, RATE / 8000);
  return sound.map((v, i) => v + (difference[i] ?? 0));
}

if (typeof WorkerGlobalScope !== "undefined") {
  let layers;
  onmessage = ({ data }) => {
    if (data.weights) layers = read(data.weights);
    else { const sound = mark(data.sound, data.rate, layers); postMessage(sound, [sound.buffer]); }
  };
}
