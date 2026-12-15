// Top-10 word frequency, built for least CPU: one Buffer read, a single
// byte-level scan, and counting in a custom open-addressing hash table
// over (start, length) slices of the input buffer — no string is allocated
// per token, only for the ten answer words. Each slot caches the word's
// hash (cheap probe rejection and rehashing) and its first four bytes
// packed into one integer, so short words compare in a single check. The
// table starts small and doubles past 70% load, so few-distinct inputs
// never pay to scan a huge table during selection. Words are lowercase
// a-z runs; every other byte separates. Output '<word> <count>' lines to
// /output/<id>.out, count descending, then word ascending; fewer than
// ten distinct words outputs all of them.
import { readdirSync, readFileSync, writeFileSync } from 'node:fs';

const inDir = process.env.ENTRY_INPUT_DIR || '/input';
const outDir = process.env.ENTRY_OUTPUT_DIR || '/output';
const name = readdirSync(inDir).find((f) => f.endsWith('.in'));
const id = name.slice(0, -3);
const buf = readFileSync(inDir + '/' + name);
const n = buf.length;

let size = 1024;
while (size < n / 64 && size < 65536) size <<= 1;
let mask = size - 1;
let starts = new Int32Array(size).fill(-1);
let lens = new Int32Array(size);
let counts = new Int32Array(size);
let hashes = new Int32Array(size);
let packs = new Int32Array(size);
let used = 0;

function grow() {
  const oldStarts = starts, oldLens = lens, oldCounts = counts;
  const oldHashes = hashes, oldPacks = packs, oldSize = size;
  size <<= 1;
  mask = size - 1;
  starts = new Int32Array(size).fill(-1);
  lens = new Int32Array(size);
  counts = new Int32Array(size);
  hashes = new Int32Array(size);
  packs = new Int32Array(size);
  for (let i = 0; i < oldSize; i++) {
    if (oldStarts[i] < 0) continue;
    let slot = oldHashes[i] & mask;
    while (starts[slot] >= 0) slot = (slot + 1) & mask;
    starts[slot] = oldStarts[i];
    lens[slot] = oldLens[i];
    counts[slot] = oldCounts[i];
    hashes[slot] = oldHashes[i];
    packs[slot] = oldPacks[i];
  }
}

let start = -1;
let hash = 0;
let pack = 0;
for (let i = 0; i <= n; i++) {
  const c = i < n ? buf[i] : 32;
  if (c >= 97 && c <= 122) {
    if (start < 0) { start = i; hash = 2166136261; pack = 0; }
    hash = Math.imul(hash ^ c, 2654435761);
    if (i - start < 4) pack = (pack << 8) | c;
  } else if (start >= 0) {
    const len = i - start;
    const h = hash ^ len;
    let slot = h & mask;
    for (;;) {
      const s = starts[slot];
      if (s < 0) {
        starts[slot] = start;
        lens[slot] = len;
        counts[slot] = 1;
        hashes[slot] = h;
        packs[slot] = pack;
        if (++used * 10 > size * 7) grow();
        break;
      }
      if (hashes[slot] === h && lens[slot] === len && packs[slot] === pack) {
        let same = true;
        for (let j = 4; j < len; j++) {
          if (buf[s + j] !== buf[start + j]) { same = false; break; }
        }
        if (same) { counts[slot]++; break; }
      }
      slot = (slot + 1) & mask;
    }
    start = -1;
  }
}

// Byte-order compare of two table words: negative if a comes first.
function wordCmp(a, b) {
  const la = lens[a];
  const lb = lens[b];
  const sa = starts[a];
  const sb = starts[b];
  const m = la < lb ? la : lb;
  for (let j = 0; j < m; j++) {
    const d = buf[sa + j] - buf[sb + j];
    if (d !== 0) return d;
  }
  return la - lb;
}

// Partial selection: keep the best ten slots, best first.
const top = [];
for (let slot = 0; slot < size; slot++) {
  if (starts[slot] < 0) continue;
  const cnt = counts[slot];
  if (top.length === 10) {
    const worst = top[9];
    if (cnt < counts[worst]) continue;
    if (cnt === counts[worst] && wordCmp(slot, worst) > 0) continue;
  }
  let pos = top.length;
  while (pos > 0) {
    const other = top[pos - 1];
    if (counts[other] > cnt) break;
    if (counts[other] === cnt && wordCmp(other, slot) < 0) break;
    pos--;
  }
  top.splice(pos, 0, slot);
  if (top.length > 10) top.length = 10;
}

let out = '';
for (const slot of top) {
  out += buf.toString('latin1', starts[slot], starts[slot] + lens[slot])
    + ' ' + counts[slot] + '\n';
}
writeFileSync(outDir + '/' + id + '.out', out);
