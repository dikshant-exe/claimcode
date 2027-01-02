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

/** The first 32 bits of the SHA-256 of an ASCII string. */
function shaHead(text) {
  const words = new Int32Array(((text.length + 8 >> 6) + 1) * 16), w = new Int32Array(64);
  for (let i = 0; i < text.length; i++) words[i >> 2] |= text.charCodeAt(i) << (24 - (i % 4) * 8);
  words[text.length >> 2] |= 0x80 << (24 - (text.length % 4) * 8);
  words[words.length - 1] = text.length * 8;
  const H = [0x6a09e667, 0xbb67ae85 | 0, 0x3c6ef372, 0xa54ff53a | 0, 0x510e527f, 0x9b05688c | 0, 0x1f83d9ab, 0x5be0cd19];
  const rot = (x, n) => (x >>> n) | (x << (32 - n));
  for (let block = 0; block < words.length; block += 16) {
    let [a, b, c, d, e, f, g, h] = H;
    for (let i = 0; i < 64; i++) {
      if (i < 16) w[i] = words[block + i];
      else w[i] = (w[i - 16] + (rot(w[i - 15], 7) ^ rot(w[i - 15], 18) ^ (w[i - 15] >>> 3))
        + w[i - 7] + (rot(w[i - 2], 17) ^ rot(w[i - 2], 19) ^ (w[i - 2] >>> 10))) | 0;
      const one = (h + (rot(e, 6) ^ rot(e, 11) ^ rot(e, 25)) + ((e & f) ^ (~e & g)) + POW_K[i] + w[i]) | 0;
      const two = ((rot(a, 2) ^ rot(a, 13) ^ rot(a, 22)) + ((a & b) ^ (a & c) ^ (b & c))) | 0;
      h = g; g = f; f = e; e = (d + one) | 0; d = c; c = b; b = a; a = (one + two) | 0;
    }
    [a, b, c, d, e, f, g, h].forEach((v, i) => { H[i] = (H[i] + v) | 0; });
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
