// Minimal ZIP writer (stored, no compression). Enough for a 10 MB share.
const CRC = Array.from({ length: 256 }, (_, n) => {
  for (let k = 0; k < 8; k++) n = n & 1 ? 0xedb88320 ^ (n >>> 1) : n >>> 1;
  return n >>> 0;
});
function crc32(bytes) {
  let c = 0xffffffff;
  for (const b of bytes) c = CRC[(c ^ b) & 255] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}
/** Keeps every name usable and unique, ignoring case. */
function uniqueNames(names) {
  const seen = new Set();
  return names.map(given => {
    // Windows cannot create these characters, or a name ending in a dot or space.
    const name = given.replace(/[<>:"|?*]/g, '_').replace(/[. ]+$/, '') || 'file';
    const dot = name.lastIndexOf('.');
    const stem = dot > 0 ? name.slice(0, dot) : name, ext = dot > 0 ? name.slice(dot) : '';
    let next = name;
    for (let n = 2; seen.has(next.toLowerCase()); n++) next = `${stem} (${n})${ext}`;
    seen.add(next.toLowerCase());
    return next;
  });
}
/** @param {{name:string,bytes:Uint8Array}[]} entries */
function makeZip(entries) {
  const enc = new TextEncoder(), parts = [], central = [];
  const names = uniqueNames(entries.map(e => e.name));
  const record = (size, fields) => {
    const view = new DataView(new ArrayBuffer(size));
    for (const [at, width, value] of fields) width === 4 ? view.setUint32(at, value, true) : view.setUint16(at, value, true);
    return new Uint8Array(view.buffer);
  };
  const now = new Date();
  const time = (now.getHours() << 11) | (now.getMinutes() << 5) | (now.getSeconds() >> 1);
  const date = ((now.getFullYear() - 1980) << 9) | ((now.getMonth() + 1) << 5) | now.getDate();
  let offset = 0;
  entries.forEach((entry, i) => {
    const name = enc.encode(names[i]), crc = crc32(entry.bytes), size = entry.bytes.length;
    const local = record(30, [[0, 4, 0x04034b50], [4, 2, 20], [6, 2, 0x800], [10, 2, time], [12, 2, date], [14, 4, crc], [18, 4, size], [22, 4, size], [26, 2, name.length]]);
    parts.push(local, name, entry.bytes);
    central.push(record(46, [[0, 4, 0x02014b50], [4, 2, 20], [6, 2, 20], [8, 2, 0x800], [12, 2, time], [14, 2, date], [16, 4, crc], [20, 4, size], [24, 4, size], [28, 2, name.length], [42, 4, offset]]), name);
    offset += local.length + name.length + size;
  });
  const dirSize = central.reduce((n, p) => n + p.length, 0);
  const end = record(22, [[0, 4, 0x06054b50], [8, 2, entries.length], [10, 2, entries.length], [12, 4, dirSize], [16, 4, offset]]);
  return new Blob(/** @type {BlobPart[]} */ ([...parts, ...central, end]), { type: 'application/zip' });
}
