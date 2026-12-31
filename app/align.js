// Rough times of the words inside a take: the pauses of the voice are matched with the commas, stops and phrases of the text.
// The same way as follow_voice in build_project.py.
import { weigh, pause } from './text.js?v=10';
const SKIP = [0.12, 0.25, 0, 0.6, 0, 0.9];                  // what it costs if there is no pause after: a phrase, a word with a comma (3), a stop (5)

/** runs: stretches of sound [from, to] in seconds. block: {words, phrases}. Returns [from, to] for each word. */
export function align(runs, block) {
  const words = block.words.map(w => w[2]), last = words.length - 1;
  const marks = words.map((_, i) => i).filter(i => i === last || pause(words[i]) || block.phrases.includes(i + 1));
  const load = [0]; for (const w of words) load.push(load.at(-1) + weigh(w));
  let spoken = 0;
  const gaps = runs.map((r, i) => { spoken += r[1] - r[0]; return { after: spoken, long: i + 1 < runs.length ? runs[i + 1][0] - r[1] : 9 }; });
  const unit = spoken / load.at(-1), G = gaps.length, M = marks.length;
  // best[g][m]: pause g belongs to mark m. Row and column 0 are the start.
  const best = Array.from({ length: G + 1 }, () => Array(M + 1).fill(null));
  best[0][0] = { cost: 0 };
  const longs = [0], skips = [0];
  gaps.forEach(g => longs.push(longs.at(-1) + Math.min(1.5, g.long * 2)));
  marks.forEach(i => skips.push(skips.at(-1) + SKIP[pause(words[i])]));
  for (let g = 1; g <= G; g++) for (let m = 1; m <= M; m++) {
    if ((g === G) !== (m === M)) continue;
    for (let g0 = 0; g0 < g; g0++) for (let m0 = 0; m0 < m; m0++) {
      const b = best[g0][m0];
      if (!b) continue;
      const want = (load[marks[m - 1] + 1] - load[m0 ? marks[m0 - 1] + 1 : 0]) * unit, have = gaps[g - 1].after - (g0 ? gaps[g0 - 1].after : 0);
      const cost = b.cost + ((have - want) / (0.2 + 0.2 * want)) ** 2 + longs[g - 1] - longs[g0] + skips[m - 1] - skips[m0];
      if (!best[g][m] || cost < best[g][m].cost) best[g][m] = { cost, from: [g0, m0] };
    }
  }
  const path = [];
  for (let at = [G, M]; at; at = best[at[0]][at[1]].from) path.unshift(at);
  /** Speech time to time in the take. In a pause: its end if late, else its start. */
  const clock = (x, late) => {
    for (const [a, z] of runs) { const d = z - a; if (x < d - 1e-6 || (x <= d + 1e-6 && !late)) return a + Math.max(0, x); x -= d; }
    return runs.at(-1)[1];
  };
  const times = [];
  for (let k = 1; k < path.length; k++) {
    const [g0, m0] = path[k - 1], [g, m] = path[k], i = m0 ? marks[m0 - 1] + 1 : 0, j = marks[m - 1] + 1;
    const a = g0 ? gaps[g0 - 1].after : 0, per = (gaps[g - 1].after - a) / (load[j] - load[i]);
    for (let n = i; n < j; n++) times.push([clock(a + (load[n] - load[i]) * per, true), clock(a + (load[n + 1] - load[i]) * per, false)]);
  }
  return times;
}
