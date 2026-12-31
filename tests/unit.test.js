import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { writeZip, readZip } from '../app/zip.js';
import { encodeWav, decodeWav, analyse, join } from '../app/sound.js';
import { reword, phraseList, roughBlocks, tidy } from '../app/text.js';
import { ROOT } from './help.js';

const demo = async () => JSON.parse(await (await (await readZip(new Blob([await readFile(ROOT + 'demo/demo.voicebooth')]))).get('project.json')()).text());
const ordered = b => b.words.every(([s, e], i) => e > s && (!i || s >= b.words[i - 1][1] - 1e-6));

test('zip round trip, names in UTF-8', async () => {
  const z = await readZip(await writeZip([['a/é.txt', 'hello'], ['b.bin', new Uint8Array([1, 2, 3])]]));
  assert.equal(await (await z.get('a/é.txt')()).text(), 'hello');
  assert.equal((await z.get('b.bin')()).size, 3);
  await assert.rejects(readZip(new Blob(['nothing here'])));
});
test('24-bit WAV keeps every sample to 1 part in 8 million', () => {
  const x = Float32Array.from({ length: 5000 }, (_, i) => Math.sin(i) * 0.999), y = decodeWav(encodeWav(x));
  assert.ok(x.every((v, i) => Math.abs(v - y[i]) < 1.3e-7));
  assert.deepEqual([...decodeWav(encodeWav(new Float32Array([1.5, -1.5])))].map(v => Math.round(v)), [1, -1]);
});
test('speech is found, a key press at the end is not speech', () => {
  const x = new Float32Array(48000 * 4);
  for (let i = 48000; i < 48000 * 3; i++) x[i] = 0.3 * Math.sin(i / 20);
  for (let i = 48000 * 3.7; i < 48000 * 3.72; i++) x[i] = 0.5 * Math.sin(i / 3);
  const { speech, problem } = analyse(x);
  assert.ok(Math.abs(speech[0] - 1) < 0.06 && Math.abs(speech[1] - 3) < 0.07, speech.join());
  assert.equal(problem, '');
  assert.match(analyse(new Float32Array(48000)).problem, /No voice/);
  assert.match(analyse(x.map(v => Math.max(-1, Math.min(1, v * 9)))).problem, /loud/);
  assert.match(analyse(x.map(v => v * 0.01)).problem, /quiet/);
});
test('a quiet last word is kept', () => {
  const x = new Float32Array(48000 * 3);
  for (let i = 24000; i < 96000; i++) x[i] = 0.3 * Math.sin(i / 20);
  for (let i = 100000; i < 115000; i++) x[i] = 0.025 * Math.sin(i / 20);
  assert.ok(analyse(x).speech[1] > 2.35);
});
test('changed words: same span, in order, phrases and marks move along', async () => {
  const b = (await demo()).blocks[0], old = b.words;
  for (const text of ['A small paper boat sets off across the bath. It has no captain, only a crease.', 'A paper boat leaves. It has no captain, only a very deep crease.', 'Nothing is the same here', 'Boat', b.text + ' And one more sentence that was not there before at all']) {
    const n = reword(b, text);
    assert.equal(n.words.map(w => w[2]).join(' '), text);
    assert.equal(phraseList(n).map(p => p.text).join(' '), text);
    assert.ok(ordered(n), text);
    assert.ok(Math.abs(n.words[0][0] - old[0][0]) < 1e-6 && Math.abs(n.words.at(-1)[1] - old.at(-1)[1]) < 1e-6);
    assert.ok(phraseList(n).every(p => p.to - p.from <= 9));
  }
  assert.equal(reword(b, b.text), b);
});
test('rough times fill the video', () => {
  const b = roughBlocks('One two three.\nStill one.\n\n\nFour five, six.', 10);
  assert.equal(b.length, 2);
  assert.equal(b[0].text, 'One two three. Still one.');
  assert.ok(b.every(ordered) && b[1].words[0][0] > b[0].words.at(-1)[1] && b[1].words.at(-1)[1] <= 9.5);
  assert.equal(roughBlocks('word', 1), null);
  assert.equal(tidy('  a \n b '), 'a b');
});
test('join keeps the planned gaps', () => {
  const tone = new Float32Array(48000 * 2).fill(0.5);
  const { samples, at } = join([{ samples: tone, speech: [0.5, 1.5], gap: 1, planned: 1 }, { speech: null, gap: 0.5, planned: 2 }, { samples: tone, speech: [0, 2], gap: 0.4, planned: 1 }], 0.9);
  assert.deepEqual(at, [[1, 2], [2.5, 4.5], [4.9, 6.9]]);
  assert.equal(samples.length, Math.round(7.8 * 48000));
  assert.equal(samples[48000 * 3], 0);
});
test('no em dashes in the interface', async () => {
  for (const f of ['.claude/skills/make-voicebooth-file/SKILL.md', '.claude/skills/make-voicebooth-file/format.md', 'index.html', 'app/app.js', 'app/mic.js', 'README.md']) assert.ok(!(await readFile(ROOT + f, 'utf8')).includes('\u2014'), f);
});

test('one version number everywhere', async () => {
  const { readFile, readdir } = await import('node:fs/promises'), root = new URL('..', import.meta.url), files = ['index.html', ...(await readdir(new URL('app', root))).map(f => 'app/' + f)];
  const found = new Set((await Promise.all(files.map(f => readFile(new URL(f, root), 'utf8')))).flatMap(x => [...x.matchAll(/\?v=(\d+)/g), ...x.matchAll(/const VERSION = '(\d+)'/g)].map(m => m[1])));
  assert.equal(found.size, 1, [...found].join());
});
