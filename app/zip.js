// Small zip reader and writer. Writes stored entries only; reads stored and deflated ones.
const TABLE = Uint32Array.from({ length: 256 }, (_, n) => {
  for (let k = 0; k < 8; k++) n = n & 1 ? 0xedb88320 ^ (n >>> 1) : n >>> 1;
  return n >>> 0;
});
const crc32 = bytes => {
  let c = 0xffffffff;
  for (let i = 0; i < bytes.length; i++) c = TABLE[(c ^ bytes[i]) & 255] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
};

/** entries: [name, string | Uint8Array | ArrayBuffer | Blob, or a function that gets one][]. One entry is in memory at a time. */
export async function writeZip(entries) {
  const body = [], central = [];
  let at = 0;
  const d = new Date();
  const time = d.getHours() << 11 | d.getMinutes() << 5 | d.getSeconds() >> 1;
  const date = Math.max(0, d.getFullYear() - 1980) << 9 | d.getMonth() + 1 << 5 | d.getDate();
  for (const [name, source] of entries) {
    const content = typeof source === 'function' ? await source() : source;
    const data = typeof content === 'string' ? new TextEncoder().encode(content)
      : content instanceof Blob ? new Uint8Array(await content.arrayBuffer()) : new Uint8Array(content);
    const path = new TextEncoder().encode(name);
    const head = new DataView(new ArrayBuffer(26));        // the part both headers share
    head.setUint16(0, 20, true); head.setUint16(2, 0x0800, true);
    head.setUint16(6, time, true); head.setUint16(8, date, true);
    head.setUint32(10, crc32(data), true);
    head.setUint32(14, data.length, true); head.setUint32(18, data.length, true);
    head.setUint16(22, path.length, true);
    body.push(new Uint8Array([80, 75, 3, 4]), head.buffer, path, new Blob([data]));
    const tail = new DataView(new ArrayBuffer(14));
    tail.setUint32(10, at, true);
    central.push(new Uint8Array([80, 75, 1, 2, 20, 0]), head.buffer, tail.buffer, path);
    at += 30 + path.length + data.length;
  }
  const size = central.reduce((n, x) => n + x.byteLength, 0);
  const end = new DataView(new ArrayBuffer(22));
  end.setUint32(0, 0x06054b50, true);
  end.setUint16(8, entries.length, true); end.setUint16(10, entries.length, true);
  end.setUint32(12, size, true); end.setUint32(16, at, true);
  return new Blob([...body, ...central, end.buffer], { type: 'application/zip' });
}

/** Returns Map(name -> () => Promise<Blob>) */
export async function readZip(blob) {
  const from = Math.max(0, blob.size - 65558);
  const tail = new DataView(await blob.slice(from).arrayBuffer());
  let e = tail.byteLength - 22;
  while (e >= 0 && tail.getUint32(e, true) !== 0x06054b50) e--;
  if (e < 0) throw new Error('not a zip');
  const count = tail.getUint16(e + 10, true), size = tail.getUint32(e + 12, true), start = tail.getUint32(e + 16, true);
  const dir = new DataView(await blob.slice(start, start + size).arrayBuffer());
  const files = new Map();
  for (let i = 0, p = 0; i < count; i++) {
    if (dir.getUint32(p, true) !== 0x02014b50) throw new Error('damaged zip');
    const method = dir.getUint16(p + 10, true), packed = dir.getUint32(p + 20, true);
    const n = dir.getUint16(p + 28, true), skip = dir.getUint16(p + 30, true) + dir.getUint16(p + 32, true);
    const at = dir.getUint32(p + 42, true);
    const name = new TextDecoder().decode(new Uint8Array(dir.buffer, p + 46, n));
    files.set(name, async () => {
      const h = new DataView(await blob.slice(at, at + 30).arrayBuffer());
      const data = at + 30 + h.getUint16(26, true) + h.getUint16(28, true);
      const raw = blob.slice(data, data + packed);
      if (method === 0) return raw;
      if (method !== 8) throw new Error('unknown compression');
      return new Response(raw.stream().pipeThrough(new DecompressionStream('deflate-raw'))).blob();
    });
    p += 46 + n + skip;
  }
  return files;
}
