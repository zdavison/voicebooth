// What a waveform is drawn from: the lowest and highest sample of every 128. It grows while a take is recorded.
import { RATE, LOUD } from './sound.js?v=12';
const BIN = 128;

export class Wave {
  constructor(size = 4096) { this.lo = new Int8Array(size); this.hi = new Int8Array(size); this.samples = 0; this.faults = []; }
  static of(x) { const w = new Wave(Math.ceil(x.length / BIN) + 1); w.add(x); return w; }

  add(x) {
    for (let i = 0; i < x.length;) {
      const bin = Math.floor(this.samples / BIN), n = Math.min(x.length - i, (bin + 1) * BIN - this.samples);
      if (bin >= this.lo.length) for (const k of ['lo', 'hi']) { const more = new Int8Array(this.lo.length * 2 + 1); more.set(this[k]); this[k] = more; }
      let lo = this.lo[bin] / 127, hi = this.hi[bin] / 127, loud = 0;
      for (const end = i + n; i < end; i++) { const v = x[i]; if (v < lo) lo = v; else if (v > hi) hi = v; if (v > LOUD || v < -LOUD) loud++; }
      this.lo[bin] = Math.max(-127, Math.round(lo * 127)); this.hi[bin] = Math.min(127, Math.round(hi * 127));
      if (loud) {                                          // places near each other are one place
        const a = bin * BIN / RATE, z = (bin + 1) * BIN / RATE, last = this.faults.at(-1);
        if (last && a - last.to < 0.05) { last.to = z; last.count += loud; } else this.faults.push({ from: a, to: z, count: loud });
      }
      this.samples += n;
    }
  }
  get length() { return this.samples / RATE; }
  /** Stretches in seconds where the microphone was too loud. One or two samples are not heard. */
  get tooLoud() { return this.faults.filter(f => f.count > 3).map(f => [f.from, f.to]); }

  /** The lowest and highest value (-1 to 1) between two moments. Nothing outside the sound. */
  range(from, to) {
    const end = Math.ceil(this.samples / BIN), a = Math.max(0, Math.floor(from * RATE / BIN)), z = Math.min(end, Math.max(a + 1, Math.ceil(to * RATE / BIN)));
    if (to <= 0 || a >= end) return null;
    let lo = 0, hi = 0;
    for (let i = a; i < z; i++) { if (this.lo[i] < lo) lo = this.lo[i]; if (this.hi[i] > hi) hi = this.hi[i]; }
    return [lo / 127, hi / 127];
  }
}
