// Collects raw microphone samples and hands them over in blocks, each with its frame number.
class Capture extends AudioWorkletProcessor {
  constructor() { super(); this.block = new Float32Array(1024); this.n = 0; this.first = 0; }
  process([input]) {
    const x = input[0];
    if (!x) return true;                                   // no signal: the gap shows in the frame numbers
    if (this.n && currentFrame !== this.first + this.n) this.send();
    if (!this.n) this.first = currentFrame;
    this.block.set(x, this.n);
    this.n += x.length;
    if (this.n >= 1024) this.send();
    return true;
  }
  send() {
    const data = this.block.slice(0, this.n);
    this.port.postMessage({ frame: this.first, data }, [data.buffer]);
    this.n = 0;
  }
}
registerProcessor('capture', Capture);
