// Plays samples together with a silent video. The sound is the clock, the video follows it.
import { RATE } from './sound.js?v=3';
import { soundFor } from './mic.js?v=3';

export class Player {
  constructor(video) { this.video = video; }

  /** Call inside a click or key press, so that the browser allows sound. */
  unlock() {
    soundFor('playback');
    // After a call or a change of headphones an old context can stay silent, so a stopped one is replaced.
    if (this.ctx && this.ctx.state !== 'running' && !this.run) { this.ctx.close(); this.ctx = null; }
    this.ctx ??= new AudioContext();
    if (this.ctx.state !== 'running') this.ctx.resume();
  }

  /** map(t) returns {at, rate}: the video time and speed for a moment of the sound. rate 0 holds the picture. */
  async play(samples, map, ontime, onend) {
    this.stop();
    if (!this.ctx || this.ctx.state === 'closed') this.unlock();
    const run = this.run = {}, v = this.video;
    v.muted = true;
    v.pause();
    const first = map(0);
    await seek(v, first.at);
    if (this.run !== run) return;
    const buf = this.ctx.createBuffer(1, samples.length, RATE);
    buf.copyToChannel(samples, 0);
    const src = run.src = this.ctx.createBufferSource();
    src.buffer = buf; src.connect(this.ctx.destination);
    const start = this.ctx.currentTime + 0.08;
    src.start(start);
    const length = samples.length / RATE;
    const step = () => {
      if (this.run !== run) return;
      const t = this.ctx.currentTime - start - (this.ctx.outputLatency || this.ctx.baseLatency || 0);
      if (t >= length) { this.stop(); ontime(length); onend?.(); return; }
      if (t >= 0 && this.ctx.state === 'running') {
        const { at, rate } = map(t), off = v.currentTime - at;
        if (!rate) { v.pause(); if (Math.abs(off) > 0.08 && !v.seeking) v.currentTime = at; }
        else {
          if (Math.abs(off) > 0.3 && !v.seeking) v.currentTime = at + 0.03;
          v.playbackRate = Math.max(0.25, Math.min(3, rate * (1 - Math.max(-0.4, Math.min(0.4, off * 2)))));
          if (v.paused) v.play().catch(() => {});
        }
        this.drift = rate ? off : 0;
        ontime(t);
      }
      requestAnimationFrame(step);
    };
    step();
  }
  get playing() { return !!this.run; }
  get paused() { return !!this.ctx && this.ctx.state !== 'running'; }
  async pause() { this.video.pause(); await this.ctx.suspend(); }
  async resume() { await this.ctx.resume(); }
  stop() {
    if (!this.run) return;
    try { this.run.src?.stop(); } catch {}
    this.run = null;
    this.video.pause();
    if (this.ctx.state !== 'running') this.ctx.resume().catch(() => {});
  }
}

export function seek(v, to) {
  return new Promise(ok => {
    if (Math.abs(v.currentTime - to) < 0.001 && !v.seeking) return ok();
    const done = () => { clearTimeout(late); v.removeEventListener('seeked', done); ok(); };
    const late = setTimeout(done, 1500);
    v.addEventListener('seeked', done);
    v.currentTime = to;
  });
}
