import test from 'node:test';
import assert from 'node:assert/strict';
import { generateSquare, N, E, S, W } from '../js/maze.js';
import { shortestRoute, efficiency, speed, raceResult, HISTORY_KEY, RunHistory } from '../js/history.js';
import { bestLabel, formatEffectiveMoves } from '../js/history-view.js';

const run = { id: 'a', kind: 'solo', mode: 'square', size: 'tiny', seed: 'abc', at: 1000,
  ms: 4500, moves: 20, shortest: 14, resets: 0, wallHits: 2 };
const memory = () => {
  const data = new Map();
  return { getItem: key => data.get(key), setItem: (key, value) => data.set(key, value) };
};

test('shortest route follows open in-bounds edges and efficiency accounts for extra moves', () => {
  const model = { cols: 2, rows: 2, start: { x: 0, y: 0 }, goal: { x: 1, y: 1 },
    walls: [S | W, N | E, N | E | S | W, E | W] };
  assert.equal(shortestRoute(model), 2);
  model.walls[1] |= S;
  assert.equal(shortestRoute(model), null);
  const generated = shortestRoute(generateSquare(80, 80, 'history'));
  assert.ok(generated >= 158 && generated < 6400);
  assert.equal(efficiency({ shortest: 3, moves: 4 }), 75);
});

test('effective moves per second weights movement rate by route efficiency', () => {
  assert.equal(speed({ ...run, ms: 2000 }), (20 / 2) * 0.7);
  assert.equal(speed({ ...run, ms: 2000, moves: 30 }), 7);
  assert.equal(speed({ ...run, ms: 0 }), null);
});

test('effective moves per second is named consistently in results and badges', () => {
  assert.equal(formatEffectiveMoves(speed({ ...run, ms: 2000 })), '7.00 effective moves per second');
  assert.equal(formatEffectiveMoves(null), '—');
  assert.match(bestLabel({ ...run, best: { speed: true } }), /effective moves per second/);
});

test('personal bests compare different seeds but not different sizes or modes', () => {
  const storage = memory();
  const history = new RunHistory(() => storage);
  assert.deepEqual(history.add(run).best, { baseline: true, speed: false, time: false, moves: false });
  const next = (id, fields) => history.add({ ...run, id, at: 2000, seed: 'other', ...fields }).best;
  assert.deepEqual(next('b', {}), { baseline: false, speed: false, time: false, moves: false });
  assert.deepEqual(next('c', { ms: 4000, moves: 22 }), { baseline: false, speed: true, time: true, moves: false });
  assert.deepEqual(next('d', { moves: 18 }), { baseline: false, speed: false, time: false, moves: true });
  assert.deepEqual(next('g', { ms: 5000, shortest: 20, moves: 24 }), { baseline: false, speed: true, time: false, moves: false });
  assert.equal(next('h', { ms: 0 }).speed, false);
  assert.equal(next('e', { mode: 'faultless' }).baseline, true);
  assert.equal(next('f', { size: 'mini' }).baseline, true);
});

test('old per-seed badges are recalculated without discarding runs', () => {
  const storage = memory();
  const later = { ...run, id: 'b', seed: 'other', at: 2000, ms: 4000, best: { baseline: true } };
  storage.setItem(HISTORY_KEY, JSON.stringify([later, run]));
  const history = new RunHistory(() => storage);
  assert.deepEqual(history.entries.map(entry => entry.id), ['a', 'b']);
  assert.deepEqual(history.entries[1].best, { baseline: false, speed: true, time: true, moves: false });
});

test('history persists, merges newer writes and deduplicates by id', () => {
  const storage = memory();
  const first = new RunHistory(() => storage);
  const second = new RunHistory(() => storage);
  first.add(run);
  const improvement = { ...run, id: 'b', at: 2100, moves: 18 };
  assert.equal(second.add(improvement).best.moves, true);
  assert.equal(second.add(improvement).best.moves, true);
  assert.deepEqual(new RunHistory(() => storage).entries.map(entry => entry.id), ['a', 'b']);
});

test('blocked or invalid storage does not prevent collecting results', () => {
  const blocked = new RunHistory(() => { throw new Error('Blocked'); });
  blocked.add(run);
  assert.equal(blocked.unavailable, true);
  assert.equal(blocked.entries.length, 1);
  const storage = memory();
  storage.setItem(HISTORY_KEY, '{');
  const corrupt = new RunHistory(() => storage);
  assert.equal(corrupt.unavailable, true);
  assert.equal(corrupt.add(run).best.baseline, true);
  assert.equal(new RunHistory(() => storage).entries.length, 1);
});

test('race history records wins, losses and timeouts, but not disconnects', () => {
  const state = { phase: 'finished', seed: 'seed', startAt: 30, finishedAt: 100,
    rules: { size: 'tiny', mode: 'square' }, players: [{ id: 'a' }, { id: 'b' }] };
  const won = raceResult({ ...state, winner: 'a' }, 'a');
  assert.equal(won.outcome, 'win');
  assert.equal(won.ms, 70);
  assert.equal(raceResult({ ...state, winner: 'b' }, 'a').outcome, 'loss');
  assert.equal(raceResult({ ...state, endAt: 100 }, 'a').outcome, 'timeout');
  assert.equal(raceResult({ ...state, endAt: 100, players: [{ id: 'a' }] }, 'a'), null);
  assert.equal(raceResult({ ...state, phase: 'racing' }, 'a'), null);
});
