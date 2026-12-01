import { DIR_LIST } from './maze.js';

export const HISTORY_KEY = 'mazes.history.v1';

// Breadth-first distance inside the maze, ignoring the border's entry/exit gaps.
export function shortestRoute(model) {
  const { cols, rows, walls, start, goal } = model;
  const distance = new Int32Array(cols * rows).fill(-1);
  const entry = start.y * cols + start.x;
  const exit = goal.y * cols + goal.x;
  const queue = [entry];
  distance[entry] = 0;
  for (let i = 0; i < queue.length; i++) {
    const cell = queue[i];
    if (cell === exit) return distance[cell];
    for (const { dx, dy, bit } of DIR_LIST) {
      const x = cell % cols + dx, y = Math.floor(cell / cols) + dy;
      if (x < 0 || x >= cols || y < 0 || y >= rows || (walls[cell] & bit)) continue;
      const next = y * cols + x;
      if (distance[next] !== -1) continue;
      distance[next] = distance[cell] + 1;
      queue.push(next);
    }
  }
  return null;
}

export const efficiency = run => 100 * run.shortest / run.moves;

// Moves per second × (shortest / moves) simplifies to shortest moves per second.
export const speed = run => run.ms > 0 ? run.shortest / (run.ms / 1000) : null;

function rankEntries(entries) {
  const records = new Map();
  // Recompute historical badges, including runs saved with the old per-seed rules.
  return entries.sort((a, b) => a.at - b.at).map(run => {
    if (run.kind !== 'solo') return run;
    const category = JSON.stringify([run.size, run.mode]);
    const previous = records.get(category);
    const pace = speed(run);
    records.set(category, {
      speed: Math.max(previous?.speed ?? 0, pace ?? 0),
      ms: Math.min(previous?.ms ?? Infinity, run.ms),
      moves: Math.min(previous?.moves ?? Infinity, run.moves),
    });
    return { ...run, best: {
      baseline: !previous,
      speed: previous?.speed > 0 && pace !== null && pace > previous.speed,
      time: !!previous && run.ms < previous.ms,
      moves: !!previous && run.moves < previous.moves,
    } };
  });
}

export function raceResult(state, playerId) {
  if (state.phase !== 'finished' || !state.seed || !Number.isFinite(state.startAt) ||
      !Number.isFinite(state.finishedAt) || state.finishedAt < state.startAt) return null;
  const player = state.players.find(p => p.id === playerId);
  if (!player) return null;
  // A disconnect removes a player; only a timeout or a declared winner counts.
  if (!state.winner && (state.endAt !== state.finishedAt || state.players.length !== 2)) return null;
  return {
    kind: 'race', id: `race:${state.seed}:${state.startAt}:${playerId}`, at: state.finishedAt,
    size: state.rules.size, mode: state.rules.mode, seed: state.seed,
    ms: state.finishedAt - state.startAt, outcome: !state.winner ? 'timeout' : state.winner === playerId ? 'win' : 'loss',
  };
}

function validEntry(entry) {
  if (!entry || !['id', 'size', 'mode', 'seed'].every(key => typeof entry[key] === 'string') ||
      !Number.isFinite(entry.at) || Math.abs(entry.at) > 8.64e15 ||
      !Number.isFinite(entry.ms) || entry.ms < 0) return false;
  if (entry.kind === 'race') return ['win', 'loss', 'timeout'].includes(entry.outcome);
  return entry.kind === 'solo' && ['moves', 'shortest', 'resets', 'wallHits'].every(key =>
    Number.isSafeInteger(entry[key]) && entry[key] >= 0) && entry.shortest > 0 && entry.moves >= entry.shortest;
}

export class RunHistory {
  // Take a getter because accessing localStorage itself can throw in some browsers.
  constructor(getStorage) {
    this.getStorage = getStorage;
    this.pending = new Map();
    this.entries = [];
    this.unavailable = false;
    this.refresh();
  }

  refresh() {
    try {
      const raw = this.getStorage().getItem(HISTORY_KEY);
      const data = raw ? JSON.parse(raw) : [];
      if (!Array.isArray(data)) throw new Error('Invalid history');
      const merged = new Map(data.filter(validEntry).map(entry => [entry.id, entry]));
      for (const [id, entry] of this.pending) merged.set(id, entry);
      this.entries = rankEntries([...merged.values()]);
      this.unavailable = this.pending.size > 0;
    } catch {
      this.unavailable = true;
    }
  }

  add(entry) {
    this.refresh();
    const existing = this.entries.find(other => other.id === entry.id);
    if (existing) return existing;
    this.entries = rankEntries([...this.entries, entry]);
    const saved = this.entries.find(other => other.id === entry.id);
    this.pending.set(entry.id, entry);
    try {
      this.getStorage().setItem(HISTORY_KEY, JSON.stringify(this.entries.map(({ best: _best, ...run }) => run)));
      this.pending.clear();
      this.unavailable = false;
    } catch {
      this.unavailable = true;
    }
    return saved;
  }
}
