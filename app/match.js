// Matches two recordings of the same words: which moment in one belongs to which moment in the other.
// Both are described every 10 ms by the shape of their spectrum (as speech recognisers do), then the cheapest path
// through both is found (dynamic time warping). Works between two voices too, a little less exactly.
import { RATE } from './sound.js?v=14';
const N = 512, SLOW = RATE / 3, HOP = SLOW / 100, BANDS = 26, KEEP = 13;

const mel = f => 2595 * Math.log10(1 + f / 700), hertz = m => 700 * (10 ** (m / 2595) - 1);
const edges = Array.from({ length: BANDS + 2 }, (_, i) => hertz(mel(80) + (mel(7000) - mel(80)) * i / (BANDS + 1)) * N / SLOW);
const hann = Float32Array.from({ length: 400 }, (_, i) => 0.5 - 0.5 * Math.cos(2 * Math.PI * i / 399));
const turn = Array.from({ length: N / 2 }, (_, i) => [Math.cos(2 * Math.PI * i / N), -Math.sin(2 * Math.PI * i / N)]);
const cosines = Array.from({ length: KEEP }, (_, k) => Float32Array.from({ length: BANDS }, (_, b) => Math.cos(Math.PI * k * (b + 0.5) / BANDS)));

function fft(re, im) {
  for (let i = 1, j = 0; i < N; i++) {
    let bit = N >> 1;
    for (; j & bit; bit >>= 1) j ^= bit;
    j ^= bit;
    if (i < j) { let t = re[i]; re[i] = re[j]; re[j] = t; t = im[i]; im[i] = im[j]; im[j] = t; }
  }
  for (let size = 2; size <= N; size *= 2) for (let s = 0; s < N; s += size) for (let k = 0, h = size / 2; k < h; k++) {
    const [c, d] = turn[k * N / size], a = s + k, b = a + h, x = re[b] * c - im[b] * d, y = re[b] * d + im[b] * c;
    re[b] = re[a] - x; im[b] = im[a] - y; re[a] += x; im[a] += y;
  }
}
/** Rows of KEEP numbers, one for each 10 ms between two moments of the sound. */
function shape(x, [from, to]) {
  const first = Math.round(from * RATE), count = Math.max(2, Math.floor((to - from) * 100)), out = new Float32Array(count * KEEP), re = new Float32Array(N), im = new Float32Array(N), e = new Float32Array(BANDS);
  for (let n = 0; n < count; n++) {
    re.fill(0); im.fill(0);
    for (let i = 0, before = 0; i < 400; i++) {
      const p = first + (n * HOP + i - 200) * 3, v = ((x[p] || 0) + (x[p + 1] || 0) + (x[p + 2] || 0)) / 3;
      re[i] = (v - 0.95 * before) * hann[i]; before = v;
    }
    fft(re, im);
    for (let b = 0; b < BANDS; b++) {
      const [l, m, r] = [edges[b], edges[b + 1], edges[b + 2]];
      let sum = 0;
      for (let k = Math.ceil(l); k < r; k++) sum += (re[k] ** 2 + im[k] ** 2) * (k < m ? (k - l) / (m - l) : (r - k) / (r - m));
      e[b] = Math.log(sum + 1e-5);
    }
    for (let k = 0; k < KEEP; k++) { let sum = 0; for (let b = 0; b < BANDS; b++) sum += e[b] * cosines[k][b]; out[n * KEEP + k] = sum; }
  }
  // Another voice, another microphone, another loudness: each number is measured against its own average and spread.
  for (let k = 0; k < KEEP; k++) {
    let m = 0, s = 0;
    for (let n = 0; n < count; n++) m += out[n * KEEP + k] / count;
    for (let n = 0; n < count; n++) s += (out[n * KEEP + k] - m) ** 2 / count;
    s = Math.sqrt(s) || 1;
    for (let n = 0; n < count; n++) out[n * KEEP + k] = (out[n * KEEP + k] - m) / s * (k ? 1 : 1.6);
  }
  return { out, count };
}

/** Points [moment in a, moment in b], every 10 ms of a. from/to: where the speech is in each. */
export function match(a, spanA, b, spanB) {
  const A = shape(a, spanA), B = shape(b, spanB), n = A.count, m = B.count, wide = Math.max(60, Math.round(m * 0.25));
  let row = new Float32Array(m).fill(Infinity), last;
  const way = new Uint8Array(n * m);                       // 0 both go on, 1 only a, 2 only b
  for (let i = 0; i < n; i++) {
    last = row; row = new Float32Array(m).fill(Infinity);
    const mid = i * (m - 1) / (n - 1);
    for (let j = Math.max(0, Math.floor(mid - wide)), z = Math.min(m - 1, Math.ceil(mid + wide)); j <= z; j++) {
      let d = 0;
      for (let k = 0, p = i * KEEP, q = j * KEEP; k < KEEP; k++) d += (A.out[p + k] - B.out[q + k]) ** 2;
      d = Math.sqrt(d);
      if (!i && !j) { row[j] = d; continue; }
      const both = i && j ? last[j - 1] + d : Infinity, onlyA = i ? last[j] + d + STAY : Infinity, onlyB = j ? row[j - 1] + d + STAY : Infinity;
      if (both <= onlyA && both <= onlyB) row[j] = both; else if (onlyA <= onlyB) { row[j] = onlyA; way[i * m + j] = 1; } else { row[j] = onlyB; way[i * m + j] = 2; }
    }
  }
  const low = new Float32Array(n).fill(Infinity), high = new Float32Array(n);
  for (let i = n - 1, j = m - 1; ;) {
    low[i] = Math.min(low[i], j); high[i] = Math.max(high[i], j);
    if (!i && !j) break;
    const w = way[i * m + j];
    if (w !== 2) i--;
    if (w !== 1) j--;
  }
  return Array.from(low, (l, i) => [spanA[0] + i / 100, spanB[0] + (l + high[i]) / 200]);
}
const STAY = 0.5;
