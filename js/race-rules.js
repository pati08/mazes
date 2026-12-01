// Shared rule validation and authoritative race state (no browser dependencies).
import { generateSquare, DIRS } from './maze.js';

export const RACE_COUNTDOWN_MS = 3000;
export const RACE_SIZES = { tiny: 6, mini: 10, small: 14, medium: 20, large: 28, huge: 40, giant: 56, mega: 80 };

export function validateRules(rules) {
  if (!rules || !Object.hasOwn(RACE_SIZES, rules.size) ||
      !['square', 'faultless'].includes(rules.mode) ||
      !Number.isInteger(rules.preview) || rules.preview < 0 || rules.preview > 60 ||
      !Number.isInteger(rules.limit) || rules.limit < 0 || rules.limit > 3600) {
    throw new Error('Choose a valid size, mode, preview (0–60s), and time limit (0–3600s).');
  }
  return { size: rules.size, mode: rules.mode, preview: rules.preview, limit: rules.limit };
}

export function makePlayer(id) {
  return { id, x: 0, y: 0, moves: 0, resets: 0, visited: new Set(['0,0']), lastMove: -Infinity, ready: false };
}

export function resetRace(room) {
  room.players = room.players.map(p => makePlayer(p.id));
  Object.assign(room, {
    phase: 'lobby', seed: undefined, model: undefined,
    revealAt: undefined, startAt: undefined, endAt: undefined,
    finishedAt: undefined, winner: undefined, reason: undefined,
  });
}

export function startRace(room, seed, now) {
  if (room.players.length !== 2) throw new Error('Two players are required.');
  const rematch = room.phase === 'finished' && room.players.every(p => p.ready);
  if (room.phase !== 'lobby' && !rematch) throw new Error('Wait until both players are ready for a rematch.');
  resetRace(room);
  room.seed = seed;
  const n = RACE_SIZES[room.rules.size];
  room.model = generateSquare(n, n, seed);
  room.revealAt = now + RACE_COUNTDOWN_MS;
  room.startAt = room.revealAt + room.rules.preview * 1000;
  room.endAt = room.rules.limit ? room.startAt + room.rules.limit * 1000 : null;
  room.phase = 'countdown';
}

export function advance(room, now) {
  if (['lobby', 'finished'].includes(room.phase)) return;
  if (room.endAt !== null && now >= room.endAt) {
    room.phase = 'finished';
    room.reason = 'Time limit reached — no winner.';
    room.finishedAt = room.endAt;
  } else if (now >= room.startAt) room.phase = 'racing';
  else if (now >= room.revealAt) room.phase = 'preview';
}

export function movePlayer(room, player, direction, now) {
  advance(room, now);
  const dir = Object.hasOwn(DIRS, direction) && DIRS[direction];
  if (room.phase !== 'racing' || !dir || now - player.lastMove < 35) return false;
  player.lastMove = now;
  const m = room.model;
  const x = player.x + dir.dx, y = player.y + dir.dy;
  const blocked = x < 0 || y < 0 || x >= m.cols || y >= m.rows ||
    (m.walls[player.y * m.cols + player.x] & dir.bit);
  const backtrack = player.visited.has(`${x},${y}`);
  if (room.rules.mode === 'faultless' && (blocked || backtrack)) {
    player.x = player.y = player.moves = 0;
    player.visited = new Set(['0,0']);
    player.resets++;
    return true;
  }
  if (blocked) return false;
  player.x = x;
  player.y = y;
  player.moves++;
  player.visited.add(`${x},${y}`);
  if (x === m.goal.x && y === m.goal.y) {
    room.phase = 'finished';
    room.winner = player.id;
    room.finishedAt = now;
    room.reason = 'Maze solved.';
  }
  return true;
}

export function snapshot(room, now) {
  return {
    code: room.code, host: room.host, rules: room.rules, phase: room.phase,
    seed: room.seed, revealAt: room.revealAt, startAt: room.startAt,
    endAt: room.endAt, finishedAt: room.finishedAt, winner: room.winner,
    reason: room.reason, serverNow: now,
    players: room.players.map(({ id, x, y, moves, resets, ready }) => ({ id, x, y, moves, resets, ready })),
  };
}
