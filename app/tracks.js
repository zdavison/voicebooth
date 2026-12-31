// The tracks: time runs down. A ruler, the script, and one lane for the result, each take and the guide voice.
// It draws what app.js gives it in `model` and reports what the user does. It keeps no decisions of its own.
import { toTake, toFilm, pieces, snap, gapsOf } from './comp.js?v=15';
import { homeOf } from './text.js?v=15';

const css = getComputedStyle(document.documentElement), colour = name => css.getPropertyValue('--' + name).trim();
export const tint = number => 't' + ((number - 1) % 5 + 1);
const clock = t => `${Math.floor(t / 60)}:${String(Math.floor(t % 60)).padStart(2, '0')}`;
const EDGE = 6;
const el = (tag, props = {}, ...kids) => { const e = Object.assign(document.createElement(tag), props); e.append(...kids); return e; };

export class Tracks {
  /** act: {seek(t, done), use(part, id), put(part, from, to, id), cut(part, k, t, done), select(part, from, to), guide(), phrase(part, k), rewrite(part, k), drop(part, id, by key)} */
  constructor(root, act) {
    Object.assign(this, { root, act, zoom: 1, pan: 0, head: 0, model: null, cols: [], knots: [[0, 0], [1, 1]], drag: null });
    this.roll = root.querySelector('#roll'); this.sheet = root.querySelector('#sheet'); this.canvas = root.querySelector('canvas');
    this.text = root.querySelector('#text'); this.now = root.querySelector('#now'); this.lanes = root.querySelector('#lanes'); this.g = this.canvas.getContext('2d');
    this.roll.addEventListener('scroll', () => this.paint(), { passive: true });
    this.canvas.addEventListener('pointerdown', e => this.down(e));
    // A finger up or down scrolls, as everywhere. The page keeps it only for a cut, a held stretch, the lanes sideways or two fingers.
    this.canvas.addEventListener('touchstart', e => { if (e.touches.length > 1 || this.drag?.kind === 'cut') e.preventDefault(); }, { passive: false });
    this.canvas.addEventListener('touchmove', e => { if (e.cancelable && ['stretch', 'cut', 'pan', 'pinch'].includes(this.drag?.kind)) e.preventDefault(); }, { passive: false });
    this.canvas.addEventListener('contextmenu', e => e.preventDefault());
    this.now.addEventListener('pointerdown', e => { if (this.drag || !this.act.free()) return; e.preventDefault(); this.hold(e, { kind: 'head' }); });
    this.roll.addEventListener('wheel', e => {
      if (e.ctrlKey) { e.preventDefault(); this.setZoom(this.zoom * (e.deltaY < 0 ? 1.15 : 1 / 1.15), this.timeAt(e.clientY)); }
      else if (Math.abs(e.deltaX) > Math.abs(e.deltaY) && this.most) { e.preventDefault(); this.panTo(this.pan - e.deltaX); }
    }, { passive: false });
  }

  /* ---------- Script ---------- */

  /** One row for each phrase. Returns the word elements of the current part. */
  write(model) {
    this.model = model;
    const rows = [], words = [];
    for (const p of model.parts) { const gaps = gapsOf(p.film); p.phrases.forEach((ph, k) => {
      ph.edge = k ? gaps[ph.from - 1] : ph.start;          // rows change where a cut can be
      const row = el(model.mode === 'edit' ? 'button' : 'div', { className: 'phrase' });
      row.home = homeOf(p, k);
      if (model.mode === 'edit') { row.type = 'button'; row.onclick = () => this.act.phrase(p.i, k); row.ondblclick = () => this.act.rewrite(p.i, k); }
      else if (model.mode === 'read') row.onclick = () => this.act.rewrite(p.i, k);
      else if (model.only !== undefined && row.home !== model.only) row.classList.add('aside');
      if (!k && model.parts.length > 1) row.append(el('b', { className: 'nr', textContent: p.i + 1 }));
      p.film.slice(ph.from, ph.to).forEach(([, , w], n) => {
        const i = ph.from + n, s = el('span', { textContent: w, className: p.stress.includes(i) ? 'stress' : '' });
        if (p.breaths.includes(i + 1)) s.classList.add('pause');
        if (p.i === model.current) words[i] = s;
        row.append(s, ' ');
      });
      row.block = p.i; row.k = k; row.start = ph.edge;
      // The pencil: beside the words in the tracks, after the last word in the large text. There it keeps its room while a take runs.
      if (model.mode === 'edit' || !model.wide) {
        const pen = row.pen = el('button', { type: 'button', className: 'pen', title: 'Rewrite' + (model.wide ? ' (E)' : ''), onclick: e => { e.stopPropagation(); this.act.rewrite(p.i, k); } });
        pen.innerHTML = '<svg aria-hidden="true"><use href="#i-edit"/></svg>';
        pen.setAttribute('aria-label', 'Rewrite: ' + ph.text);
        if (model.mode !== 'edit') row.append(pen);
      }
      rows.push(row);
    }); }
    this.rows = rows;
    this.text.replaceChildren(...rows.flatMap(r => model.mode === 'edit' ? [r, r.pen] : [r]));
    return words;
  }

  /* ---------- Layout ---------- */

  /** Sets columns, type size and the time axis for the room there is. */
  layout() {
    const m = this.model;
    if (!m || !this.root.clientHeight) return;
    this.flow = this.root.classList.contains('flow');
    if (this.flow) { this.sheet.style.height = ''; this.text.style.cssText = ''; this.rows.forEach(r => { r.style.top = ''; r.style.minHeight = ''; }); return; }
    const W = this.roll.clientWidth, wide = m.wide, edit = m.mode === 'edit', film = m.parts.length > 1;
    const many = Math.max(0, ...m.parts.map(p => p.takes.length)), guide = m.guide ? 1 : 0;
    const ruler = edit && !wide ? 0 : wide ? 52 : 40, cols = [];
    let script;
    if (edit) {
      script = wide ? Math.round(Math.min(330, Math.max(190, W * 0.31))) : Math.round(Math.min(260, W * 0.35));
      let x = ruler + script + (wide ? 16 : 8);
      const gap = wide ? 6 : 4, room = W - x, g = guide ? (wide ? 48 : 36) : 0, least = wide ? 74 : 62;
      const result = Math.round(wide ? Math.min(190, room * 0.28) : Math.min(120, Math.max(62, room * 0.25)));
      cols.push({ kind: 'result', x, w: result }); x += result + gap;
      const inside = wide ? 0 : g && g + gap, free = W - x - (wide && g ? g + gap : 0), even = (free - inside + gap) / Math.max(1, many) - gap;
      // When not all lanes fit, half a lane at the edge shows that there are more.
      const w = Math.floor(even >= least ? Math.min(wide ? 170 : 150, even) : (free + gap) / (Math.max(1, Math.floor((free + gap) / (least + gap) - 0.45)) + 0.45) - gap);
      this.takesX = x; this.takesW = free; this.most = Math.max(0, many * (w + gap) - gap + inside - free);
      this.pan = Math.max(-this.most, Math.min(0, this.pan));
      for (let k = 0; k < many; k++) cols.push({ kind: 'take', k, x: x + k * (w + gap) + this.pan, w });
      if (g) cols.push({ kind: 'guide', x: wide ? Math.min(W - g, x + many * (w + gap)) : x + many * (w + gap) + this.pan, w: g, moves: !wide });       // on a phone the guide is the last lane and moves with the others
    } else {
      const live = m.mode === 'rec', w = wide ? 150 : W > 600 ? 100 : 60, second = wide && live && many;
      script = W - ruler - w - (second ? 76 : 0) - (wide ? 40 : 16);
      cols.push({ kind: live ? 'live' : many ? 'last' : 'guide', x: W - w - (second ? 76 : 0), w });
      if (second) cols.push({ kind: 'result', x: W - 70, w: 70 });
      this.most = 0;
    }
    Object.assign(this, { cols, ruler, script });
    this.text.style.left = ruler + (ruler ? (wide ? 16 : 8) : 0) + 'px';
    this.text.style.width = script + 'px';
    this.size(film, edit, wide);
    this.heads();
    this.now.style.left = (ruler ? 0 : cols[0].x - 14) + 'px';
    this.now.style.right = '0';
    this.now.classList.toggle('bare', !ruler);
    this.now.querySelector('i').style.left = (ruler ? cols[0].x - 6 : 0) + 'px';
    this.moveHead(this.head);
    this.paint();
  }

  /** The largest type at which the script fits; then the time axis. */
  size(film, edit, wide) {
    const H = this.roll.clientHeight, set = s => { this.text.style.fontSize = s + 'px'; return this.need().reduce((a, b) => a + b.need, 0); };
    if (edit) set(film ? 15 : wide ? Math.round(Math.min(26, Math.max(20, this.script / 11.5))) : 19);
    else {
      let lo = 26, hi = wide ? 60 : 44;
      while (lo < hi) { const mid = Math.ceil((lo + hi) / 2); if (set(mid) <= H - 4 && this.text.scrollWidth <= this.text.clientWidth + 1) lo = mid; else hi = mid - 1; }
      set(lo);
    }
    const list = this.need(), total = s => list.reduce((n, x) => n + Math.max(x.need, (x.to - x.from) * s), 0), least = total(0), time = list.reduce((n, x) => n + x.to - x.from, 0);
    let a = 0, z = H / time * 2;
    for (let i = 0; i < 24; i++) { const mid = (a + z) / 2; if (total(mid) <= Math.max(H, least + 1)) a = mid; else z = mid; }
    const scale = Math.max(a, edit && !wide ? 64 : least > H ? 26 : 0) * this.zoom;           // the takes on a phone may be longer than the screen
    const knots = [[list[0].from, 0]];
    let y = 0;
    for (const x of list) { y += Math.max(x.need, (x.to - x.from) * scale); knots.push([x.to, y]); }
    if (y < H) knots.at(-1)[1] = H;                        // the last stretch fills the screen
    this.knots = knots;
    this.sheet.style.height = Math.round(knots.at(-1)[1]) + 'px';
    const dpr = devicePixelRatio || 1, w = this.roll.clientWidth;
    if (this.canvas.width !== Math.round(w * dpr) || this.canvas.height !== Math.round(H * dpr)) { this.canvas.width = Math.round(w * dpr); this.canvas.height = Math.round(H * dpr); }
    Object.assign(this.canvas.style, { width: w + 'px', height: H + 'px' });
    this.rows.forEach(r => { const s = list.find(x => x.row === r); r.style.top = this.y(s.from) + 'px'; r.style.minHeight = this.y(s.to) - this.y(s.from) + 'px'; if (edit) r.pen.style.top = this.y(s.from) + (wide ? 2 : s.need - 44) + 'px'; });
  }
  /** Stretches of time from phrase to phrase, and how much height the words of each need. */
  need() {
    const out = [];
    for (const p of this.model.parts) {
      const rows = this.rows.filter(r => r.block === p.i);
      rows.forEach((row, k) => {
        row.style.minHeight = '';
        const from = k ? row.start : Math.max(p.from, row.start - 0.12), to = rows[k + 1] ? rows[k + 1].start : p.to;
        if (!k && from > p.from) out.push({ from: p.from, to: from, need: 2 });
        out.push({ from, to, need: Math.max(this.model.mode === 'edit' && !this.model.wide ? 52 : 0, row.offsetHeight), row });
      });
    }
    return out;
  }
  at(x, a, b) {
    const k = this.knots; let lo = 0, hi = k.length - 1;
    if (x <= k[0][a]) return k[0][b]; if (x >= k[hi][a]) return k[hi][b];
    while (hi - lo > 1) { const mid = (lo + hi) >> 1; if (k[mid][a] <= x) lo = mid; else hi = mid; }
    return k[lo][b] + (x - k[lo][a]) * (k[hi][b] - k[lo][b]) / (k[hi][a] - k[lo][a] || 1);
  }
  y(t) { return this.at(t, 0, 1); }
  t(y) { return this.at(y, 1, 0); }
  timeAt(clientY) { return this.t(clientY - this.roll.getBoundingClientRect().top + this.roll.scrollTop); }

  setZoom(z, keep = this.head) {
    const at = this.y(keep) - this.roll.scrollTop;
    this.zoom = Math.max(this.model.wide ? 1 : 0.4, Math.min(12, z));
    this.layout();
    this.roll.scrollTop = this.y(keep) - at;
    this.paint();
  }
  panTo(x) { this.pan = x; this.layout(); }
  /** Brings the lane of a take into sight. */
  reveal(k) {
    const c = this.cols.find(c => c.kind === 'take' && c.k === k);
    if (!c || !this.most) return;
    if (c.x < this.takesX) this.panTo(this.pan + this.takesX - c.x); else if (c.x + c.w > this.takesX + this.takesW) this.panTo(this.pan - (c.x + c.w - this.takesX - this.takesW));
  }

  /** Names above the lanes. They are real buttons, so the keyboard and screen readers can use the takes too. */
  heads() {
    const m = this.model, p = m.parts.find(p => p.i === m.current), out = [];
    const used = new Set(p?.comp?.takes);
    for (const c of this.cols) {
      let e;
      const name = (a, b, bad) => [el('span', { textContent: a }), el('small', { textContent: b, className: bad ? 'bad' : '' })];
      if (c.kind === 'result') { e = el('div', { className: 'lane result' }, ...name('Result', p?.comp ? p.comp.takes.length > 1 && c.w > 66 ? p.comp.takes.length + ' pieces' : p.length : '')); }
      else if (c.kind === 'live') e = el('div', { className: 'lane live' }, ...name('Take ' + m.next, ''));
      else if (c.kind === 'last') { if (!p?.takes[0]) continue; e = el('div', { className: 'lane slim ' + tint(p.takes[0].number) }, ...name('Take ' + p.takes[0].number, '')); }
      else if (c.kind === 'guide') { e = el(m.mode === 'edit' ? 'button' : 'div', { className: 'lane guide' }, ...name('Guide', '')); if (m.mode === 'edit') { e.onclick = () => this.act.guide(); e.setAttribute('aria-pressed', m.hearing); e.title = m.hearing ? 'Hear the result again' : 'Hear the guide voice'; e.setAttribute('aria-label', 'Guide voice'); e.lastChild.innerHTML = `<svg aria-hidden="true"><use href="#i-${m.hearing ? 'sound' : 'mute'}"/></svg>`; } }
      else {
        const t = p?.takes[c.k];
        if (!t) continue;
        e = el('button', { className: 'lane take ' + tint(t.number) + (c.w < (m.wide ? 90 : 66) ? ' slim' : ''), onclick: () => this.act.use(p.i, t.id) }, ...name('Take ' + t.number, t.note || t.length, t.note && t.note !== 'old words'));
        const right = c.x + c.w > this.takesX + this.takesW + 2, left = c.x < this.takesX - 2;
        if (right || left) {                               // half in sight: how many more there are
          const n = this.cols.filter(k => k.kind === 'take' && (right ? k.x + k.w > this.takesX + this.takesW + 2 : k.x < this.takesX - 2)).length;
          e = el('button', { className: 'lane further', title: n + ' more', onclick: () => this.panTo(this.pan + (right ? -1 : 1) * (this.takesW * 0.6)) }, el('span', { textContent: '+' + n }), el('small', { textContent: right ? '\u203a' : '\u2039' }));
          e.setAttribute('aria-label', n + ' more takes');
        } else {
          e.dataset.take = t.number; e.setAttribute('aria-pressed', used.has(t.id)); e.title = t.note ? `${t.note}, ${t.length}` : t.length;
          const drop = el('button', { className: 'drop', title: 'Delete', onclick: e => this.act.drop(p.i, t.id, e.detail === 0) }); drop.setAttribute('aria-label', 'Delete take ' + t.number); drop.innerHTML = '<svg aria-hidden="true"><use href="#i-close"/></svg>'; drop.style.left = c.x + 'px'; out.push(drop);
          if (m.wide && c.w > 60) { const b = el('button', { className: 'hear', title: 'Play only this take', onclick: () => this.act.play(p.i, t.id) }); b.setAttribute('aria-label', 'Play take ' + t.number); b.innerHTML = '<svg aria-hidden="true"><use href="#i-play"/></svg>'; b.style.left = c.x + c.w - 24 + 'px'; out.push(b); }
        }
      }
      const moves = c.kind === 'take' || c.moves, a = moves ? Math.max(c.x, this.takesX) : c.x, z = moves ? Math.min(c.x + c.w, this.takesX + this.takesW) : c.x + c.w;
      if (z - a < 8) e.style.visibility = 'hidden';
      e.style.left = a + 'px'; e.style.width = Math.max(0, z - a) + 'px'; if (!e.classList.contains('further')) e.style.textIndent = c.x - a + 'px';
      out.push(e);
    }
    this.lanes.replaceChildren(...out);
  }

  /* ---------- Drawing ---------- */

  /** While recording only the new rows of the wave are drawn: a slow phone has better things to do. */
  grow() {
    const m = this.model, c = this.cols[0], g = this.g, dpr = devicePixelRatio || 1, top = this.roll.scrollTop, y = this.y(this.head) - top;
    if (this.wait || !m.live || !this.C || this.grown === undefined || y < this.grown) return this.paint();
    const from = Math.floor(this.grown * dpr) / dpr - 2;
    if (y - from < 3) return;
    g.save(); g.beginPath(); g.rect(c.x + 2, Math.max(2, from), c.w - 4, y - from); g.clip();
    this.drawLane(g, this.C, c, m.parts[0], Math.max(0, this.y(m.parts[0].from) - top), Math.min(this.roll.clientHeight, this.y(m.parts[0].to) - top), top, dpr, from);
    g.restore();
    this.grown = y;
  }
  paint() { if (!this.wait) this.wait = requestAnimationFrame(() => { this.wait = 0; this.draw(); }); }
  draw() {
    const m = this.model, g = this.g, dpr = devicePixelRatio || 1, H = this.roll.clientHeight, W = this.roll.clientWidth, top = this.roll.scrollTop;
    if (!m || this.flow || !H) return;
    g.setTransform(dpr, 0, 0, dpr, 0, 0);
    g.clearRect(0, 0, W, H);
    const C = this.C ??= Object.fromEntries(['bg', 'lane', 'line', 'mark', 'text', 'soft', 'rest', 'rec', 'bad', 't1', 't2', 't3', 't4', 't5'].map(n => [n, colour(n)]));
    if (this.ruler) this.drawRuler(g, C, top, H);
    for (const c of this.cols) {
      g.save();
      if (c.kind === 'take' || c.moves) { g.beginPath(); g.rect(this.takesX, 0, this.takesW, H); g.clip(); }
      for (const p of m.parts) {
        const a = Math.max(0, this.y(p.from) - top), z = Math.min(H, this.y(p.to) - top - (m.parts.length > 1 ? 5 : 0));
        if (z > a) this.drawLane(g, C, c, p, a, z, top, dpr);
      }
      g.restore();
    }
    this.grown = this.y(this.head) - top;
    if (m.mode === 'edit') this.drawMarks(g, C, top, H);
  }
  drawRuler(g, C, top, H) {
    g.font = `12px ${colour('font')}`; g.textBaseline = 'middle';
    const from = this.t(top), to = this.t(top + H), per = (H / Math.max(0.1, to - from)), fine = per > 45 ? 0.1 : per > 14 ? 0.5 : 1, name = per > 22 ? 1 : 5;
    let last = -99;
    for (let n = Math.ceil(from / fine); n * fine <= to; n++) {
      const t = n * fine, y = Math.round(this.y(t) - top) + 0.5, full = Math.abs(t - Math.round(t)) < 1e-6, half = Math.abs(t * 2 - Math.round(t * 2)) < 1e-6;
      g.fillStyle = full ? C.soft : C.mark;
      const w = full ? 11 : half ? 8 : 4;
      g.fillRect(this.ruler - w, y - 0.5, w, 1);
      if (full && Math.round(t) % name === 0 && y - last > 16 && y > 7 && y < H - 6) { g.fillText(clock(t), 0, y); last = y; }
    }
  }
  /** Film time to the time inside a sound. */
  points(t) { return t.points?.length > 1 ? t.points : [[t.film[0][0], t.speech[0]], [t.film.at(-1)[1], t.speech[1]]]; }
  way(t) { const points = this.points(t); return x => toTake(points, x); }
  drawLane(g, C, c, p, a, z, top, dpr, since = 0) {
    const lone = c.kind === 'take' ? p.takes[c.k]?.only : c.kind === 'last' ? p.takes[0]?.only : null;
    if (lone) { a = Math.max(a, this.y(Math.max(p.from, lone[0])) - top); z = Math.min(z, this.y(Math.min(p.to, lone[1])) - top); if (z <= a) return; }      // a take of one phrase
    const m = this.model, x = c.x, w = c.w, own = c.kind === 'result' && m.mode === 'edit' ? (w > 100 ? 46 : 13) : 0;       // the names of the takes have their own strip
    const mid = x + own + (w - own) / 2, half = (w - own) / 2 - (w > 60 ? 5 : 3);
    g.fillStyle = C.lane; g.fillRect(x, a, w, z - a);
    const list = p.comp ? pieces(p.comp).map(q => ({ ...q, t: p.takes.find(t => t.id === q.take) })).filter(q => q.t) : [];
    const span = (from, to) => [Math.max(a, from === -Infinity ? this.y(p.from) - top : this.y(from) - top), Math.min(z, to === Infinity ? this.y(p.to) - top : this.y(to) - top)];
    const lane = c.kind === 'take' ? p.takes[c.k] : c.kind === 'last' ? p.takes[0] : null;
    if (c.kind === 'take' && !lane) return;
    const mine = c.kind === 'result' ? list : c.kind === 'last' ? [{ from: -Infinity, to: Infinity, t: lane }] : lane ? list.filter(q => q.take === lane.id) : [];
    for (const q of mine) {
      const [s, e] = span(q.from, q.to);
      if (e <= s) continue;
      g.globalAlpha = 0.17; g.fillStyle = C[tint(q.t.number)]; g.fillRect(x, s, w, e - s); g.globalAlpha = 1;
      if (lane) { g.fillRect(x, s, 2, e - s); g.fillRect(x + w - 2, s, 2, e - s); }
    }
    g.fillStyle = C.line; g.fillRect(mid - 0.5, a, 1, z - a);
    for (const ph of p.phrases.slice(1)) { const y = Math.round(this.y(ph.edge) - top); if (y > a && y < z) for (let d = 1; d < w; d += 5) g.fillRect(x + d, y, 2, 1); }
    // The wave: one thin bar for each row of the screen.
    const wave = (sound, colourAt, from, to, way) => {
      const step = 1 / dpr, s = Math.round(Math.max(a, from) * dpr) / dpr, e = Math.min(z, to);
      let was = way(this.t(s + top));
      for (let y = s; y < e; y += step) {
        const next = way(this.t(y + step + top)), r = sound.range(was, next);
        was = next;
        if (!r) continue;
        g.fillStyle = colourAt(next);
        const l = r[0] * half, h = r[1] * half;
        g.fillRect(mid + l - 0.25, y, Math.max(0.5, h - l + 0.5), step);
      }
    };
    const faults = (t, way, from, to) => {                 // marks at both edges
      g.fillStyle = C.bad;
      for (const [f, e] of t.wave.tooLoud) { const s = this.y(toFilm(this.points(t), f)) - top, n = this.y(toFilm(this.points(t), e)) - top; if (s < from - 1 || n > to + 1 || n < a || s > z) continue; g.fillRect(x, s - 2, 3, Math.max(4, n - s + 4)); g.fillRect(x + w - 3, s - 2, 3, Math.max(4, n - s + 4)); }
      if (t.cut) { const y = this.y(toFilm(this.points(t), t.wave.length)) - top; if (y > from && y < to) g.fillRect(x + 2, Math.min(z - 2, y), w - 4, 2); }
    };
    if (c.kind === 'live') {
      const l = m.live;
      if (l) wave(l.wave, () => C.rec, since, this.y(this.head) - top, l.at);
      g.strokeStyle = C.rec; g.lineWidth = 2; g.strokeRect(x + 1, a + 1, w - 2, z - a - 2);
    } else if (c.kind === 'guide') { if (m.guide) wave(m.guide, () => C.rest, a, z, t => t); }
    else if (lane) {
      if (!lane.wave) return;
      const way = this.way(lane), loud = lane.wave.tooLoud;
      const hot = t => loud.some(([f, e]) => t >= f && t <= e + 0.004);
      let y = a;
      for (const q of [...mine.map(q => span(q.from, q.to)), [z, z]]) {
        wave(lane.wave, t => hot(t) ? C.bad : C.rest, y, q[0], way);
        wave(lane.wave, t => hot(t) ? C.bad : C[tint(lane.number)], q[0], q[1], way);
        y = Math.max(y, q[1]);
      }
      faults(lane, way, a, z);
    } else for (const q of list) {
      if (!q.t.wave) continue;
      const way = this.way(q.t), [s, e] = span(q.from, q.to), loud = q.t.wave.tooLoud;
      wave(q.t.wave, t => loud.some(([f, n]) => t >= f && t <= n + 0.004) ? C.bad : C[tint(q.t.number)], s, e, way);
      faults(q.t, way, s, e);
    }
    // Old words: thin slanted lines, and the words where there is room.
    if (m.mode === 'edit' && c.kind !== 'guide') for (const q of lane ? [{ from: -Infinity, to: Infinity, t: lane }] : list) for (const [f, e] of q.t.stale) {
      const [s, n] = span(Math.max(f, q.from), Math.min(e, q.to));
      if (n - s < 2) continue;
      g.save(); g.beginPath(); g.rect(x + own, s, w - own, n - s); g.clip();
      g.globalAlpha = 0.6; g.strokeStyle = C.soft; g.lineWidth = 1; g.beginPath();
      const y0 = this.y(f === -Infinity ? p.from : f) - top; for (let y = y0 - w; y < n + w; y += 9) if (y + w > s && y - w < n) { g.moveTo(x, y + w); g.lineTo(x + w, y); }
      g.stroke(); g.globalAlpha = 1;
      if (n - s > 24 && w - own > 56) { g.font = `500 12px ${colour('font')}`; g.textBaseline = 'bottom'; g.fillStyle = C.bg; g.fillRect(x + own + 4, n - 19, 58, 15); g.fillStyle = C.text; g.fillText('old words', x + own + 7, n - 5); }
      g.restore();
    }
    if (c.kind === 'result' && m.mode !== 'rec') {
      g.strokeStyle = C.text; g.lineWidth = m.mode === 'edit' ? 2 : 1; g.strokeRect(x + 1, a + 1, w - 2, z - a - 2);
      g.font = `500 13px ${colour('font')}`; g.textBaseline = 'top';
      if (m.mode === 'edit' && list.length) for (const q of list) { const [s, e] = span(q.from, q.to); if (e - s < 20) continue; g.fillStyle = C[tint(q.t.number)]; g.fillText(own > 20 ? 'Take ' + q.t.number : q.t.number, x + (own > 20 ? 7 : 5), s + 6); }
    }
  }
  drawMarks(g, C, top, H) {
    const m = this.model, r = this.cols[0], end = this.cols.at(-1), p = m.parts.find(p => p.i === m.current);
    if (!p) return;
    const s = this.drag?.kind === 'stretch' ? this.drag : m.selection;
    if (s) {
      const a = (s.from === -Infinity ? this.y(p.from) : this.y(s.from)) - top, z = (s.to === Infinity ? this.y(p.to) : this.y(s.to)) - top;
      const c = this.drag?.kind === 'stretch' ? this.drag.col : null, x = c ? c.x : r.x - 3, w = c ? c.w : end.x + end.w - r.x + 3 - (end.kind === 'guide' ? end.w + 3 : 0);
      if (c) { g.globalAlpha = 0.3; g.fillStyle = C[tint(this.drag.take.number)]; g.fillRect(x, a, w, z - a); g.globalAlpha = 1; }
      g.strokeStyle = C.text; g.lineWidth = 2; g.strokeRect(x + 1, a + 1, Math.min(w, this.roll.clientWidth - x) - 2, Math.max(2, z - a - 2));
    }
    p.comp?.cuts.forEach((t, k) => {                       // grips
      const y = Math.round(this.y(t) - top), h = (m.wide ? 7 : 10) + (this.drag?.kind === 'cut' && this.drag.k === k ? 4 : 0), w = m.wide ? 8 : 10;
      g.fillStyle = C.bg; g.fillRect(r.x - 5, y - h - 1, w + 2, h * 2 + 2); g.fillRect(r.x + r.w - w + 3, y - h - 1, w + 2, h * 2 + 2);
      g.fillStyle = C.text; g.fillRect(r.x - 3, y - 1, r.w + 6, 2); g.fillRect(r.x - 4, y - h, w, h * 2); g.fillRect(r.x + r.w - w + 4, y - h, w, h * 2);
      g.fillStyle = C.bg; for (const x of [r.x - 4, r.x + r.w - w + 4]) for (const d of [-3, 0, 3]) g.fillRect(x + 2, y + d, w - 4, 1);
    });
  }

  /** The playhead. It does not touch the words. */
  moveHead(t, follow) {
    this.head = t;
    if (this.flow || !this.model) return;
    const y = this.y(t), box = this.roll;
    this.now.style.transform = `translateY(${y}px)`;
    const b = this.now.querySelector('b'), full = this.knots.at(-1)[1];
    b.textContent = this.ruler ? `${clock(t)}.${Math.floor(t * 10 % 10)}` : '';
    b.style.marginTop = Math.max(0, (this.ruler ? 10 : 12) - y) - Math.max(0, (this.ruler ? 10 : 12) + y - full) + 'px';      // whole at both ends
    if (follow && !this.drag && box.scrollHeight > box.clientHeight + 2) {
      const want = Math.max(0, Math.min(box.scrollHeight - box.clientHeight, y - box.clientHeight * 0.38));
      if (Math.abs(want - box.scrollTop) > 1) box.scrollTop += (want - box.scrollTop) * 0.12;
    }
    if (this.model.mode === 'rec') this.grow();
  }
  show(t) { const y = this.y(t), b = this.roll; if (y < b.scrollTop || y > b.scrollTop + b.clientHeight - 40) b.scrollTop = Math.max(0, y - 40); }

  /* ---------- Hands ---------- */

  hold(e, drag) {
    this.drag = { ...drag, id: e.pointerId, x0: e.clientX, y0: e.clientY, x: e.clientX, y: e.clientY };
    const el = e.currentTarget, move = e => this.moved(e), up = e => { if (e.pointerId !== this.drag?.id) return; stop(); this.up(e, e.type === 'pointercancel'); };
    const stop = this.stop = () => { for (const [n, f] of [['pointermove', move], ['pointerup', up], ['pointercancel', up]]) removeEventListener(n, f); clearInterval(this.auto); this.stop = null; };
    for (const [n, f] of [['pointermove', move], ['pointerup', up], ['pointercancel', up]]) addEventListener(n, f);
    try { el.setPointerCapture(e.pointerId); } catch {}
    // Near the upper or lower edge the sheet moves on.
    this.auto = setInterval(() => {
      const d = this.drag, b = this.roll.getBoundingClientRect();
      if (!d || !d.on && d.kind !== 'head' || !['stretch', 'cut', 'head'].includes(d.kind)) return;
      const by = d.y < b.top + 24 ? -9 : d.y > b.bottom - 24 ? 9 : 0, was = this.roll.scrollTop;
      if (by) { this.roll.scrollTop += by; if (this.roll.scrollTop !== was) this.moved({ pointerId: d.id, pointerType: '', clientX: d.x, clientY: d.y }); }
    }, 16);
  }
  down(e) {
    if (e.button > 0) return;
    if (this.drag) {                                       // a second finger: zoom
      if (e.pointerType === 'touch' && this.drag.kind !== 'pinch') {
        clearTimeout(this.timer); this.drag = { ...this.drag, kind: 'pinch', on: true, id2: e.pointerId, x2: e.clientX, y2: e.clientY, z: this.zoom, gap: Math.max(20, Math.abs(e.clientY - this.drag.y)), keep: this.timeAt((e.clientY + this.drag.y) / 2) }; this.paint(); }
      return;
    }
    const m = this.model, box = this.canvas.getBoundingClientRect(), x = e.clientX - box.left, t = this.timeAt(e.clientY), touch = e.pointerType === 'touch', near = touch ? 20 : 7;
    const p = m.parts.find(p => t >= p.from && t < p.to) || m.parts.at(-1), y = e.clientY - box.top + this.roll.scrollTop;
    if (this.ruler && x < this.ruler) { if (this.act.free()) { this.hold(e, { kind: 'head' }); this.moved(e); } return; }
    if (m.mode !== 'edit' || !this.act.free()) return;
    const c = this.cols.find(c => x >= c.x - 2 && x < c.x + c.w + 2);
    if (!c) return;
    if (c.kind === 'result') {
      let k = -1, d = near;
      p.comp?.cuts.forEach((c, i) => { const q = Math.abs(this.y(c) - y); if (q < d) { d = q; k = i; } });
      return this.hold(e, k >= 0 ? { kind: 'cut', p, k } : { kind: 'piece', p, t });
    }
    if (c.kind === 'guide') return this.hold(e, { kind: 'guide', pan0: this.pan });
    if (x < this.takesX || x > this.takesX + this.takesW) return;
    const take = p.takes[c.k];
    if (!take) return;
    this.hold(e, { kind: 'take', p, take, col: c, t0: t, pan0: this.pan });
    if (touch) this.timer = setTimeout(() => {             // hold, then move: a stretch
      const d = this.drag;
      if (d?.kind !== 'take') return;
      Object.assign(d, { kind: 'stretch', on: true, held: true });
      this.reach(d, d.t0, d.t0);
      this.paint();
    }, 350);
  }
  /** Whole words from one moment to another. */
  reach(d, a, b) {
    const gaps = gapsOf(d.p.film);
    d.from = gaps.findLast(g => g <= Math.min(a, b)) ?? -Infinity;
    d.to = gaps.find(g => g > Math.max(a, b)) ?? Infinity;
  }
  moved(e) {
    const d = this.drag;
    if (!d) return;
    if (d.kind === 'pinch') {
      if (e.pointerId === d.id) d.y = e.clientY; else if (e.pointerId === d.id2) d.y2 = e.clientY; else return;
      return this.setZoom(d.z * Math.max(20, Math.abs(d.y - d.y2)) / d.gap, d.keep);
    }
    if (e.pointerId !== d.id) return;
    d.x = e.clientX; d.y = e.clientY;
    const t = this.timeAt(e.clientY), dx = d.x - d.x0, dy = d.y - d.y0;
    if (d.kind === 'head') { this.head = t; this.moveHead(t); return this.act.seek(t, false); }
    if (e.pointerType === 'touch' && ['take', 'piece', 'guide'].includes(d.kind)) {
      if (Math.max(Math.abs(dx), Math.abs(dy)) < 10) return;
      clearTimeout(this.timer);
      d.kind = Math.abs(dy) >= Math.abs(dx) ? 'scroll' : d.kind !== 'piece' && this.most && !(dx > 0 && d.pan0 >= 0) ? 'pan' : 'swipe';
    }
    if (d.kind === 'take' && Math.max(Math.abs(dx), Math.abs(dy)) > EDGE) { if (Math.abs(dx) > Math.abs(dy) && this.most) d.kind = 'pan'; else if (Math.abs(dy) > Math.abs(dx)) { d.kind = 'stretch'; d.on = true; } }
    if (d.kind === 'pan') return this.panTo(d.pan0 + dx);
    if (d.kind === 'stretch' && d.held) { this.reach(d, d.t0, t); return this.paint(); }
    if (d.kind === 'stretch') {
      const at = x => this.model.snap && !e.altKey ? snap(d.p.film, x) : x <= d.p.film[0][0] ? -Infinity : x >= d.p.film.at(-1)[1] ? Infinity : x;
      [d.from, d.to] = [at(Math.min(d.t0, t)), at(Math.max(d.t0, t))];
      return this.paint();
    }
    if (d.kind === 'cut' && (d.on || Math.abs(dy) > 3)) { d.on = true; this.act.cut(d.p.i, d.k, this.model.snap && !e.altKey ? snap(d.p.film, t) : t, false); }
  }
  up(e, lost) {
    const d = this.drag;
    clearTimeout(this.timer);
    this.drag = null;
    if (d.kind === 'head') this.act.seek(this.head, true);
    else if (d.kind === 'cut') { if (d.on) this.act.cut(d.p.i, d.k, null, true); }
    else if (lost) {}
    else if (d.kind === 'stretch') { if (d.to > d.from) this.act.put(d.p.i, d.from, d.to, d.take.id); }
    else if (d.kind === 'take') this.act.use(d.p.i, d.take.id);
    else if (d.kind === 'guide') this.act.guide();
    else if (d.kind === 'piece' && d.p.comp) { const q = pieces(d.p.comp).find(q => d.t >= q.from && d.t < q.to); this.act.select(d.p.i, q.from, q.to); }
    this.paint();
  }
}
