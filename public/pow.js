// When many wrong codes have been tried, the server asks for a little computing work before it opens one
// (guard.js checks it). SHA-256 is written out here because crypto.subtle is missing on plain http.
const POW_K = (() => {
  const k = [];
  for (let n = 2; k.length < 64; n++) {
    let prime = true;
    for (let d = 2; d * d <= n; d++) if (n % d === 0) { prime = false; break; }
    if (prime) k.push((Math.cbrt(n) % 1) * 2 ** 32 | 0);
  }
  return k;
})();

// Reused between calls, and the rotations are written out: a phone has to run this many thousands of times.
const POW_W = new Int32Array(64), POW_H = new Int32Array(8), POW_M = new Int32Array(64);
const POW_START = [0x6a09e667, 0xbb67ae85, 0x3c6ef372, 0xa54ff53a, 0x510e527f, 0x9b05688c, 0x1f83d9ab, 0x5be0cd19];

/** The first 32 bits of the SHA-256 of an ASCII string of up to 247 characters. */
function shaHead(text) {
  const length = text.length, end = ((length + 8 >> 6) + 1) * 16, w = POW_W, m = POW_M, H = POW_H;
  m.fill(0, 0, end);
  for (let i = 0; i < length; i++) m[i >> 2] |= text.charCodeAt(i) << (24 - (i & 3) * 8);
  m[length >> 2] |= 0x80 << (24 - (length & 3) * 8);
  m[end - 1] = length * 8;
  H.set(POW_START);
  for (let block = 0; block < end; block += 16) {
    let a = H[0], b = H[1], c = H[2], d = H[3], e = H[4], f = H[5], g = H[6], h = H[7];
    for (let i = 0; i < 64; i++) {
      if (i < 16) w[i] = m[block + i];
      else {
        const x = w[i - 15], y = w[i - 2];
        w[i] = (w[i - 16] + ((x >>> 7 | x << 25) ^ (x >>> 18 | x << 14) ^ (x >>> 3))
          + w[i - 7] + ((y >>> 17 | y << 15) ^ (y >>> 19 | y << 13) ^ (y >>> 10))) | 0;
      }
      const one = (h + ((e >>> 6 | e << 26) ^ (e >>> 11 | e << 21) ^ (e >>> 25 | e << 7)) + ((e & f) ^ (~e & g)) + POW_K[i] + w[i]) | 0;
      const two = (((a >>> 2 | a << 30) ^ (a >>> 13 | a << 19) ^ (a >>> 22 | a << 10)) + ((a & b) ^ (a & c) ^ (b & c))) | 0;
      h = g; g = f; f = e; e = (d + one) | 0; d = c; c = b; b = a; a = (one + two) | 0;
    }
    H[0] += a; H[1] += b; H[2] += c; H[3] += d; H[4] += e; H[5] += f; H[6] += g; H[7] += h;
  }
  return H[0] >>> 0;
}

/** Finds the text that gives `token:text` a hash with at least `bits` leading zeros, without freezing the page. */
async function solveProof(token, bits) {
  if (!(bits <= 24)) throw Error('Could not complete the extra check. Reload the page and try again.');
  for (let n = 0; ; n++) {
    if (Math.clz32(shaHead(token + ':' + n)) >= bits) return String(n);
    if (n % 20000 === 19999) await new Promise(next => setTimeout(next));
  }
}
