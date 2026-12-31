// WAV files, speech detection and the joined voice track.
export const RATE = 48000;
const PAD_IN = 0.15, PAD_OUT = 0.25, FADE = 0.01;          // the same numbers as tools/import_takes.py

/** Float samples to a 48 kHz mono 24-bit WAV. */
export function encodeWav(x) {
  const v = new DataView(new ArrayBuffer(44 + x.length * 3));
  const put = (at, s) => [...s].forEach((c, i) => v.setUint8(at + i, c.charCodeAt(0)));
  put(0, 'RIFF'); v.setUint32(4, 36 + x.length * 3, true); put(8, 'WAVEfmt ');
  v.setUint32(16, 16, true); v.setUint16(20, 1, true); v.setUint16(22, 1, true);
  v.setUint32(24, RATE, true); v.setUint32(28, RATE * 3, true); v.setUint16(32, 3, true); v.setUint16(34, 24, true);
  put(36, 'data'); v.setUint32(40, x.length * 3, true);
  for (let i = 0, p = 44; i < x.length; i++, p += 3) {
    const s = Math.max(-8388608, Math.min(8388607, Math.round(x[i] * 8388608)));
    v.setUint8(p, s & 255); v.setInt16(p + 1, s >> 8, true);
  }
  return v.buffer;
}

export function decodeWav(buffer) {
  const v = new DataView(buffer), x = new Float32Array((buffer.byteLength - 44) / 3);
  for (let i = 0, p = 44; i < x.length; i++, p += 3) x[i] = (v.getInt16(p + 1, true) * 256 + v.getUint8(p)) / 8388608;
  return x;
}

export async function resample(x, from) {
  if (from === RATE) return x;
  const ctx = new OfflineAudioContext(1, Math.round(x.length * RATE / from), RATE);
  const buf = ctx.createBuffer(1, x.length, from), src = ctx.createBufferSource();
  buf.copyToChannel(x, 0); src.buffer = buf; src.connect(ctx.destination); src.start();
  return (await ctx.startRendering()).getChannelData(0);
}

/** From here a sample counts as too loud. */
export const LOUD = 0.96;
const dB = x => 20 * Math.log10(Math.max(x, 1e-6));

/** Where the speech is, how loud it is, and what is wrong with it. */
export function analyse(x) {
  const hop = RATE / 100, rms = [];
  let peak = 0, clipped = 0;
  for (let i = 0; i + hop <= x.length; i += hop) {
    let sum = 0;
    for (let k = i; k < i + hop; k++) {
      const a = Math.abs(x[k]);
      sum += a * a;
      if (a > peak) peak = a;
      if (a > LOUD) clipped++;
    }
    rms.push(Math.sqrt(sum / hop));
  }
  const sorted = [...rms].sort((a, b) => a - b);
  const pick = q => sorted[Math.floor(q * (sorted.length - 1))] || 0;
  const loud = pick(0.95), gate = Math.max(Math.min(pick(0.1) * 3, loud * 0.25), loud * 0.04, 1e-4);
  // Runs of sound. A short one far from the others (a key press, a chair) is not speech.
  const runs = [];
  rms.forEach((r, i) => {
    if (r < gate) return;
    const last = runs.at(-1);
    if (last && i - last[1] <= 12) last[1] = i + 1; else runs.push([i, i + 1]);
  });
  while (runs.length > 1 && runs[0][1] - runs[0][0] < 7) runs.shift();
  while (runs.length > 1 && runs.at(-1)[1] - runs.at(-1)[0] < 7) runs.pop();
  const length = x.length / RATE;
  const speech = runs.length ? [Math.max(0, runs[0][0] / 100 - 0.02), Math.min(length, runs.at(-1)[1] / 100 + 0.04)] : [0, length];
  const problem = peak < 0.004 || !runs.length ? 'No voice heard. Check the microphone.'
    : clipped > 3 ? 'Too loud, it may distort. Move back a little.'
    : dB(loud) < -42 ? 'Very quiet. Move closer.' : '';
  return { speech, peak: dB(peak), level: dB(loud), problem, runs: runs.length ? runs.map(([a, z]) => [a / 100, z / 100]) : [[0, length]] };
}

/**
 * The voice track of the film, made from one part for each block.
 * parts: {samples, speech:[from, to] or null, gap, planned}
 * Returns the samples and, for each part, where its speech starts and ends.
 */
export function join(parts, tail) {
  const n = s => Math.round(s * RATE), at = [];
  let end = 0;
  for (const p of parts) {
    const begin = end + n(p.gap);
    end = begin + (p.speech ? n(p.speech[1]) - n(p.speech[0]) : n(p.planned));
    at.push([begin, end]);
  }
  const out = new Float32Array(end + n(tail));
  let written = 0;
  parts.forEach((p, i) => {
    if (!p.speech) return;
    const [begin, stop] = at[i], s = n(p.speech[0]), e = n(p.speech[1]);
    const after = i + 1 < parts.length ? parts[i + 1].gap : tail;
    const lead = Math.min(s, begin - written, n(Math.min(PAD_IN, p.gap * 0.4)));
    const rest = Math.min(p.samples.length - e, n(Math.min(PAD_OUT, after * 0.6)));
    const cut = p.samples.slice(s - lead, e + rest), f = Math.min(n(FADE), cut.length >> 1);
    for (let k = 0; k < f; k++) { cut[k] *= k / f; cut[cut.length - 1 - k] *= k / f; }
    out.set(cut, begin - lead);
    written = stop + rest;
  });
  return { samples: out, at: at.map(([a, b]) => [a / RATE, b / RATE]) };
}
