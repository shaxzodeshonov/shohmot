// Where a position lives in the built-in move statistics (public/explorer/,
// written by scripts/build-explorer.mjs): positions are spread over small
// files, so the page only downloads the few it needs, and are named by a
// 53-bit hash of the position (pieces, side to move, castling, en passant).
export const SHARDS = 128;

export const epdOf = (fen) => fen.split(' ').slice(0, 4).join(' ');

// cyrb53 (public domain): two 32-bit mixes, joined.
function hash(s) {
  let a = 0xdeadbeef;
  let b = 0x41c6ce57;
  for (let i = 0; i < s.length; i++) {
    const c = s.charCodeAt(i);
    a = Math.imul(a ^ c, 2654435761);
    b = Math.imul(b ^ c, 1597334677);
  }
  a = Math.imul(a ^ (a >>> 16), 2246822507) ^ Math.imul(b ^ (b >>> 13), 3266489909);
  b = Math.imul(b ^ (b >>> 16), 2246822507) ^ Math.imul(a ^ (a >>> 13), 3266489909);
  return 4294967296 * (2097151 & b) + (a >>> 0);
}

export function placeOf(fen) {
  const h = hash(epdOf(fen));
  return { shard: (h % SHARDS).toString(16).padStart(2, '0'), key: h.toString(36) };
}
