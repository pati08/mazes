import { generateSquare, N, E, S, W } from '../js/maze.js';

function reachable(m) {
  const seen = new Set([0]);
  const q = [[0, 0]];
  while (q.length) {
    const [x, y] = q.shift();
    const w = m.walls[y * m.cols + x];
    for (const [nx, ny, bit] of [[x, y - 1, N], [x + 1, y, E], [x, y + 1, S], [x - 1, y, W]]) {
      if (nx < 0 || ny < 0 || nx >= m.cols || ny >= m.rows) continue;
      if (w & bit) continue;
      const k = ny * m.cols + nx;
      if (!seen.has(k)) { seen.add(k); q.push([nx, ny]); }
    }
  }
  return seen.size;
}

for (const n of [6, 10, 14, 20, 28, 40, 56, 80]) {
  const m = generateSquare(n, n, 'seed' + n);
  const got = reachable(m);
  console.log(`square ${n}x${n}: reachable ${got}/${n * n}`, got === n * n ? 'OK' : 'BROKEN');
}

const a = generateSquare(20, 20, 'abc').walls.join(',');
const b = generateSquare(20, 20, 'abc').walls.join(',');
const c = generateSquare(20, 20, 'abd').walls.join(',');
console.log('deterministic:', a === b ? 'OK' : 'BROKEN', '| distinct seeds differ:', a !== c ? 'OK' : 'BROKEN');
