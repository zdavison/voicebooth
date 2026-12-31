// The parts behind the take tracks: waveforms, word times, the result made from pieces, undo.
import test from 'node:test';
import assert from 'node:assert/strict';
import { Wave } from '../app/wave.js';
import { align } from '../app/align.js';
import { analyse, RATE } from '../app/sound.js';
import { match } from '../app/match.js';
import * as comp from '../app/comp.js';

const film = 'one two three. four five, six seven eight nine.'.split(' ').map((w, i) => [10 + i * 0.5 + (i > 2 ? 0.4 : 0), 10.4 + i * 0.5 + (i > 2 ? 0.4 : 0), w]);
const block = { words: film, phrases: [0, 3, 5] };
/** A take: each word is a tone of its own pitch, `pace` times as fast as the film. */
function speak(pace, level = 0.3, lead = 0.6) {
  const x = new Float32Array(Math.round((lead + 5.4 / pace + 0.6) * RATE)), words = film.map(([a, z]) => [lead + (a - 10) / pace, lead + (z - 10) / pace]);
  words.forEach(([a, z], i) => { for (let k = Math.round(a * RATE); k < z * RATE; k++) { const soft = Math.min(1, (k / RATE - a) * 200, (z - k / RATE) * 200); x[k] = level * Math.max(0, soft) * Math.sin(2 * Math.PI * (200 + 40 * i) * k / RATE); } });
  return { samples: x, speech: analyse(x).speech, words, film, points: comp.ties(film, words) };
}
const pitch = (x, t) => { let n = 0; for (let k = Math.round((t - 0.05) * RATE); k < (t + 0.05) * RATE; k++) if (x[k - 1] < 0 && x[k] >= 0) n++; return n / 0.1; };

test('waveform: same picture whether added at once or in small blocks, loud places, nothing outside', () => {
  const x = Float32Array.from({ length: 60000 }, (_, i) => Math.sin(i / 9) * (i > 30000 && i < 30400 ? 1 : 0.4)), a = Wave.of(x), b = new Wave(4);
  for (let i = 0; i < x.length;) { const n = 1 + (i * 7919) % 1500; b.add(x.subarray(i, i + n)); i += n; }
  assert.deepEqual([...a.hi.subarray(0, 468)], [...b.hi.subarray(0, 468)]);
  assert.deepEqual([...a.lo.subarray(0, 468)], [...b.lo.subarray(0, 468)]);
  assert.equal(b.length, 1.25);
  assert.equal(a.tooLoud.length, 1);
  assert.ok(Math.abs(a.tooLoud[0][0] - 0.625) < 0.01 && Math.abs(a.tooLoud[0][1] - 0.633) < 0.01, a.tooLoud.join());
  assert.ok(Math.abs(a.range(0.1, 0.2)[1] - 0.4) < 0.01 && a.range(0.62, 0.64)[1] > 0.99);
  assert.equal(a.range(2, 3), null); assert.equal(a.range(-1, -0.5), null);
});
test('words are found in a take by its pauses', () => {
  for (const pace of [0.8, 1, 1.25]) {
    const lead = 0.6, runs = [[10, 11.4], [11.9, 12.8], [12.9 + 0.12, 14.8]].map(([a, z]) => [lead + (a - 10) / pace, lead + (z - 10) / pace]), got = align(runs, block);
    assert.equal(got.length, film.length);
    got.forEach(([a, z], i) => { assert.ok(z > a && (!i || a >= got[i - 1][1] - 1e-6)); const want = lead + (film[i][0] - 10) / pace; assert.ok(Math.abs(a - want) < 0.25, `${film[i][2]} ${a} for ${want}`); });
    assert.ok(Math.abs(got[3][0] - runs[1][0]) < 0.01, 'the second sentence starts after the pause');
  }
  for (const runs of [[[0, 5]], [[1, 1.2], [3, 3.1]], Array.from({ length: 30 }, (_, i) => [i, i + 0.5])]) assert.equal(align(runs, block).length, film.length);
  assert.equal(align([[0, 1]], { words: [[0, 1, 'one']], phrases: [0] }).length, 1);
});
test('two takes are matched by their sound', () => {
  const a = speak(1), b = speak(0.8, 0.12, 0.9), points = match(a.samples, a.speech, b.samples, b.speech);
  a.words.forEach(([s, e], i) => { const mid = comp.toTake(points, (s + e) / 2), want = (b.words[i][0] + b.words[i][1]) / 2; assert.ok(Math.abs(mid - want) < 0.12, `${film[i][2]} ${mid} for ${want}`); });
  assert.ok(points.every((p, i) => !i || p[1] >= points[i - 1][1]));
});
test('pieces: put, grow together, split, move, heal, deleted takes', () => {
  let c = comp.whole('a');
  c = comp.put(c, 11, 13, 'b'); assert.deepEqual(c, { cuts: [11, 13], takes: ['a', 'b', 'a'] });
  c = comp.put(c, 13, Infinity, 'b'); assert.deepEqual(c, { cuts: [11], takes: ['a', 'b'] });
  c = comp.put(c, 12, 12.5, 'c'); assert.deepEqual(c, { cuts: [11, 12, 12.5], takes: ['a', 'b', 'c', 'b'] });
  assert.equal(comp.takeAt(c, 12.2), 'c'); assert.equal(comp.takeAt(c, 5), 'a'); assert.equal(comp.takeAt(c, 12.5), 'b');
  assert.deepEqual(comp.move(c, 0, 12.3), { cuts: [12.3, 12.5], takes: ['a', 'c', 'b'] }); assert.equal(comp.move(c, 0, NaN), c); assert.deepEqual(comp.move(c, 0, 11.5).cuts, [11.5, 12, 12.5]);
  assert.deepEqual(comp.heal(c, 1), { cuts: [11, 12.5], takes: ['a', 'b', 'b'] });
  assert.deepEqual(comp.split(comp.whole('a'), 12), { cuts: [12], takes: ['a', 'a'] });
  assert.deepEqual(comp.put(c, -Infinity, Infinity, 'a'), comp.whole('a'));
  assert.deepEqual(comp.without(c, id => id !== 'c', 'a').takes, ['a', 'b', 'a', 'b']);
  assert.deepEqual(comp.without(c, id => id !== 'c', 'b'), { cuts: [11], takes: ['a', 'b'] });
  assert.equal(comp.without({ cuts: [3, 2], takes: [1, 2, 3] }, () => true, 1), null);
  assert.equal(comp.snap(film, 11.72), (11.4 + 11.9) / 2); assert.equal(comp.snap(film, 9), -Infinity); assert.equal(comp.snap(film, 15), Infinity);
});
test('undo and redo', () => {
  const h = new comp.History(3); let s = 0;
  for (let i = 1; i < 6; i++) { h.add(s); s = i; }
  s = h.undo(s); s = h.undo(s); assert.equal(s, 3); s = h.redo(s); assert.equal(s, 4);
  h.add(s); s = 9; assert.equal(h.redo(s), 9); s = h.undo(s); s = h.undo(s); s = h.undo(s); assert.equal(h.undo(s), s);
});
test('the result: right words from right takes, no jump at the cuts, one take unchanged', () => {
  const takes = new Map([['a', speak(1)], ['b', speak(0.8, 0.25, 0.9)], ['c', speak(1.25)]]);
  const c = comp.put(comp.put(comp.whole('a'), comp.snap(film, 11.7), comp.snap(film, 12.85), 'b'), comp.snap(film, 12.85), Infinity, 'c');
  const r = comp.render(c, takes);
  assert.equal(r.words.map(w => w[2]).join(' '), film.map(w => w[2]).join(' '));
  assert.deepEqual(r.pieces.map(p => [p.take, p.count]), [['a', 3], ['b', 2], ['c', 4]]);
  r.words.forEach(([a, z], i) => { assert.ok(z > a && (!i || a >= r.words[i - 1][1] - 0.02)); assert.ok(Math.abs(pitch(r.samples, (a + z) / 2) - (200 + 40 * i)) <= 11, `${r.words[i][2]} ${pitch(r.samples, (a + z) / 2)}`); });
  let jump = 0; for (let i = 1; i < r.samples.length; i++) jump = Math.max(jump, Math.abs(r.samples[i] - r.samples[i - 1]));
  assert.ok(jump < 0.031, 'jump ' + jump);                 // the steepest tone alone has 0.0204 between two samples
  assert.ok(Math.abs(r.speech[1] - r.words.at(-1)[1]) < 0.08, r.speech + ' ' + r.words.at(-1));
  const one = comp.render(comp.whole('b'), takes);
  assert.ok(one.samples.length === takes.get('b').samples.length && one.samples.every((v, i) => v === takes.get('b').samples[i])); assert.deepEqual(one.speech, takes.get('b').speech);
  // A cut inside sounding words keeps the level: both sides cross.
  const d = comp.render({ cuts: [12.1], takes: ['a', 'c'] }, takes), at = Math.round(d.pieces[1].at * RATE);
  let e = 0; for (let k = at - 200; k < at + 200; k++) e += d.samples[k] ** 2; assert.ok(Math.sqrt(e / 400) > 0.1);
  assert.ok(comp.render({ cuts: [9, 16], takes: ['a', 'b', 'c'] }, takes).samples.every(Number.isFinite));
});
test('quietest place near a moment', () => {
  const x = new Float32Array(RATE).fill(0.4); x.fill(0, 24000, 25000);
  const q = comp.quiet(x, 0.49); assert.ok(q > 0.499 && q < 0.522, q);
});
