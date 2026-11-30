/**
 * Effects that turn a natural voice into a robot's. Each takes mono samples
 * between -1 and 1 and returns new ones; none changes the input.
 */

export type EffectId = 'metallic' | 'ring' | 'monotone' | 'heavy' | 'lofi';

export interface Effect {
  /**
   * How fast the voice should be generated before the effect, relative to the
   * pace asked for. An effect that slows the audio down asks for faster speech,
   * so the result still lasts about as long.
   */
  speed: number;
  apply(samples: Float32Array, rate: number): Float32Array;
}

/** Scales so the loudest sample sits just below full volume. Effects change loudness a lot. */
function normalize(samples: Float32Array, peak = 0.9): Float32Array {
  let max = 0;
  for (const s of samples) max = Math.max(max, Math.abs(s));
  if (max === 0) return samples;
  const gain = peak / max;
  return samples.map((s) => s * gain);
}

/** Short echoes fed back on themselves: the voice rings as if spoken inside a tin can. */
function metallic(samples: Float32Array, rate: number): Float32Array {
  const out = Float32Array.from(samples);
  // Two echoes of unrelated lengths, so the ringing has more than one note in it.
  for (const [ms, feedback] of [
    [5.3, 0.62],
    [8.1, 0.5],
  ]) {
    const delay = Math.round((ms / 1000) * rate);
    for (let i = delay; i < out.length; i++) out[i] += feedback * out[i - delay];
  }
  return normalize(out);
}

/** The voice multiplied by a steady low tone: the harsh, buzzing robot of old science fiction. */
function ring(samples: Float32Array, rate: number): Float32Array {
  const hz = 48;
  return normalize(samples.map((s, i) => s * Math.sin((2 * Math.PI * hz * i) / rate)));
}

/** In-place FFT of a power-of-two length. `inverse` undoes it. */
function fft(re: Float32Array, im: Float32Array, inverse: boolean): void {
  const n = re.length;
  for (let i = 1, j = 0; i < n; i++) {
    let bit = n >> 1;
    for (; j & bit; bit >>= 1) j ^= bit;
    j ^= bit;
    if (i < j) {
      [re[i], re[j]] = [re[j], re[i]];
      [im[i], im[j]] = [im[j], im[i]];
    }
  }
  for (let size = 2; size <= n; size <<= 1) {
    const angle = ((inverse ? 2 : -2) * Math.PI) / size;
    for (let start = 0; start < n; start += size) {
      for (let k = 0; k < size / 2; k++) {
        const cos = Math.cos(angle * k);
        const sin = Math.sin(angle * k);
        const a = start + k;
        const b = a + size / 2;
        const tr = re[b] * cos - im[b] * sin;
        const ti = re[b] * sin + im[b] * cos;
        re[b] = re[a] - tr;
        im[b] = im[a] - ti;
        re[a] += tr;
        im[a] += ti;
      }
    }
  }
  if (inverse) {
    for (let i = 0; i < n; i++) {
      re[i] /= n;
      im[i] /= n;
    }
  }
}

/**
 * Every word on one note. The sound is cut into overlapping slices; each keeps
 * how loud its frequencies are but loses their timing, which leaves an
 * identical pulse per slice. The slices are laid back down at a steady rate,
 * and that rate is the note heard.
 */
function monotone(samples: Float32Array, rate: number): Float32Array {
  const size = 1024;
  const hop = Math.round(rate / 105); // The note, in hertz.
  const window = Float32Array.from({ length: size }, (_, i) => 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / size));
  const out = new Float32Array(samples.length + size);
  const re = new Float32Array(size);
  const im = new Float32Array(size);
  for (let start = 0; start < samples.length; start += hop) {
    for (let i = 0; i < size; i++) {
      re[i] = (samples[start + i] ?? 0) * window[i];
      im[i] = 0;
    }
    fft(re, im, false);
    for (let i = 0; i < size; i++) {
      re[i] = Math.hypot(re[i], im[i]);
      im[i] = 0;
    }
    fft(re, im, true);
    // The pulse comes out centred on the slice's first sample; turn it to the middle.
    for (let i = 0; i < size; i++) out[start + i] += re[(i + size / 2) % size] * window[i];
  }
  return normalize(out.subarray(0, samples.length));
}

/** Played back slower, so it drops in pitch, then pushed until it distorts a little. */
function heavy(samples: Float32Array): Float32Array {
  const stretch = 1 / HEAVY_PITCH;
  const out = new Float32Array(Math.floor(samples.length * stretch));
  for (let i = 0; i < out.length; i++) {
    const at = i / stretch;
    const before = Math.floor(at);
    const next = samples[before + 1] ?? samples[before];
    const s = samples[before] + (next - samples[before]) * (at - before);
    out[i] = Math.tanh(s * 3.2);
  }
  return normalize(out);
}
const HEAVY_PITCH = 0.74;

/** Fewer samples a second and fewer levels of loudness: the crunch of an early speech chip. */
function lofi(samples: Float32Array): Float32Array {
  const hold = 4;
  const levels = 14;
  const out = new Float32Array(samples.length);
  let held = 0;
  for (let i = 0; i < samples.length; i++) {
    if (i % hold === 0) held = Math.round(samples[i] * levels) / levels;
    out[i] = held;
  }
  return normalize(out);
}

export const EFFECTS: Record<EffectId, Effect> = {
  metallic: { speed: 1, apply: metallic },
  ring: { speed: 1, apply: ring },
  monotone: { speed: 0.95, apply: monotone },
  // Slowed by the effect, so generated faster to keep roughly the same length.
  heavy: { speed: 1 / HEAVY_PITCH, apply: heavy },
  lofi: { speed: 1, apply: lofi },
};
