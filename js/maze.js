// Maze generation. Pure functions: (dimensions, rng) -> model.
//
// Square mazes use an iterative randomized depth-first search (recursive
// backtracker), the classic "perfect maze" algorithm: exactly one path between
// any two cells, no loops.
//
// Walls are a bitmask per cell: N=1, E=2, S=4, W=8.

import { makeRng } from './rng.js';

export const N = 1;
export const E = 2;
export const S = 4;
export const W = 8;

// direction order matches the bit values: 0=N 1=E 2=S 3=W
export const DIRS = {
  N: { bit: N, dx: 0, dy: -1, opposite: S },
  E: { bit: E, dx: 1, dy: 0, opposite: W },
  S: { bit: S, dx: 0, dy: 1, opposite: N },
  W: { bit: W, dx: -1, dy: 0, opposite: E },
};
export const DIR_LIST = [DIRS.N, DIRS.E, DIRS.S, DIRS.W];

/**
 * Square maze.
 * Entrance: gap in the north wall of the top-left cell.
 * Exit: gap in the south wall of the bottom-right cell.
 */
export function generateSquare(cols, rows, seed) {
  const rng = makeRng(seed);
  const walls = new Uint8Array(cols * rows).fill(N | E | S | W);
  const seen = new Uint8Array(cols * rows);
  const at = (x, y) => y * cols + x;

  // Root the carve at a random cell (as the original does). The player still
  // enters at the top-left; the root only shapes how the tree grows.
  const rootY = (rng() * rows) | 0;
  const rootX = (rng() * cols) | 0;
  const stack = [[rootX, rootY]];
  const root = stack[0];
  seen[at(root[0], root[1])] = 1;

  while (stack.length) {
    const [x, y] = stack[stack.length - 1];
    const options = [];
    for (const dir of DIR_LIST) {
      const nx = x + dir.dx;
      const ny = y + dir.dy;
      if (nx < 0 || ny < 0 || nx >= cols || ny >= rows) continue;
      if (seen[at(nx, ny)]) continue;
      options.push([dir, nx, ny]);
    }
    if (options.length === 0) {
      stack.pop();
      continue;
    }
    const [dir, nx, ny] = options[(rng() * options.length) | 0];
    walls[at(x, y)] &= ~dir.bit;
    walls[at(nx, ny)] &= ~dir.opposite;
    seen[at(nx, ny)] = 1;
    stack.push([nx, ny]);
  }

  walls[at(0, 0)] &= ~N;               // entrance
  walls[at(cols - 1, rows - 1)] &= ~S; // exit

  return {
    kind: 'square',
    cols,
    rows,
    walls,
    start: { x: 0, y: 0 },
    goal: { x: cols - 1, y: rows - 1 },
    seed,
  };
}
