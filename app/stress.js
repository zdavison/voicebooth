// Stressed words are written as _word_ where somebody types. Everywhere else they are numbers of words, and the text has no underscores.
import { split, tidy } from './text.js?v=13';
const MARK = /(^|[^\p{L}\p{N}_])_(?=[^\s_])([^_]*[^\s_])_(?![\p{L}\p{N}_])/gu, OUTSIDE = /^([^\p{L}\p{N}]*)(.*?)([^\p{L}\p{N}]*)$/u;

/** Typed text to {text, stress}. One underscore alone, or one inside a word, is only a character. */
export function parse(typed) {
  const raw = tidy(typed), spans = [];
  let text = '', at = 0;
  for (const m of raw.matchAll(MARK)) { text += raw.slice(at, m.index) + m[1]; spans.push([text.length, text.length + m[2].length]); text += m[2]; at = m.index + m[0].length; }
  text += raw.slice(at);
  const stress = [];
  [...text.matchAll(/\S+/g)].forEach((m, i) => { if (spans.some(([a, z]) => /[\p{L}\p{N}]/u.test(text.slice(Math.max(a, m.index), Math.max(a, Math.min(z, m.index + m[0].length)))))) stress.push(i); });
  return { text, stress };
}
/** The way back: neighbours share one pair, punctuation at the ends stays outside. */
export function write(text, stress) {
  const words = split(text), on = i => stress.includes(i) && /[\p{L}\p{N}]/u.test(words[i] || '');
  return words.map((w, i) => {
    if (!on(i)) return w;
    const [, a, mid, z] = w.match(OUTSIDE), first = !on(i - 1), last = !on(i + 1);
    return (first ? a + '_' : a) + mid + (last ? '_' + z : z);
  }).join(' ');
}
/** Marks the words that are selected in a box, or takes the marks away. Returns the new text and where the selection is then. */
export function toggle(typed, from, to) {
  const { text, stress } = parse(typed), hit = [...typed.matchAll(/\S+/g)].flatMap((m, i) => m.index <= to && m.index + m[0].length >= from && (from === to || (m.index < to && m.index + m[0].length > from)) ? [i] : []);
  if (!hit.length) return { text: typed, from, to };
  if (from === to) hit.length = 1;
  const all = hit.every(i => stress.includes(i)), next = write(text, all ? stress.filter(i => !hit.includes(i)) : [...new Set([...stress, ...hit])]), words = [...next.matchAll(/\S+/g)], end = words[hit.at(-1)];
  return { text: next, from: from === to ? end.index + end[0].length : words[hit[0]].index, to: end.index + end[0].length };
}
