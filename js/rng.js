// Deterministic RNG: seed a string -> reproducible maze.
// FNV-1a string hash + mulberry32 PRNG (both public-domain algorithms).

export function hashSeed(str) {
  let h = 0x811c9dc5 >>> 0;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return h >>> 0;
}

export function mulberry32(a) {
  let x = a >>> 0;
  return function next() {
    x = (x + 0x6d2b79f5) >>> 0;
    let t = x;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Returns a seeded random function () => [0,1) for any string/number seed. */
export function makeRng(seed) {
  return mulberry32(hashSeed(String(seed)));
}

const HEX = 'abcdefghijklmnopqrstuvwxyz0123456789';

/** Short human-shareable seed (like a maze id you can send someone). */
export function randomSeed(len = 6) {
  const bytes = new Uint8Array(len);
  crypto.getRandomValues(bytes);
  let out = '';
  for (let i = 0; i < len; i++) out += HEX[bytes[i] % HEX.length];
  return out;
}

/** Daily seed: same string for everyone on the same local date. */
export function dailySeed(date = new Date()) {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `daily-${y}-${m}-${d}`;
}
