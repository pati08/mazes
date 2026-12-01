import test from 'node:test';
import assert from 'node:assert/strict';
import { validateRules, makePlayer, startRace, advance, movePlayer, snapshot } from '../js/race-rules.js';
import { DIRS } from '../js/maze.js';

const rules = { size: 'tiny', mode: 'square', preview: 5, limit: 0 };
function room(overrides = {}) {
  return { code: 'ABC234', host: 'a', players: [makePlayer('a'), makePlayer('b')], phase: 'lobby', rules: { ...rules, ...overrides } };
}
function solution(model) {
  const stack = [[0, 0, []]], seen = new Set();
  while (stack.length) {
    const [x, y, path] = stack.pop();
    const key = `${x},${y}`;
    if (seen.has(key)) continue;
    seen.add(key);
    if (x === model.goal.x && y === model.goal.y) return path;
    for (const [name, d] of Object.entries(DIRS)) {
      const nx = x + d.dx, ny = y + d.dy;
      if (nx >= 0 && ny >= 0 && nx < model.cols && ny < model.rows && !(model.walls[y * model.cols + x] & d.bit)) stack.push([nx, ny, [...path, name]]);
    }
  }
}

test('rules validated and bounded', () => {
  assert.deepEqual(validateRules(rules), rules);
  for (const bad of [{ size: 'constructor' }, { preview: -1 }, { preview: 61 }, { preview: 1.5 }, { limit: 3601 }, { mode: 'oops' }]) {
    assert.throws(() => validateRules({ ...rules, ...bad }));
  }
});

test('shared countdown, locked preview, optional no-preview', () => {
  const r = room();
  startRace(r, 'race', 1000);
  assert.equal(r.revealAt, 4000);
  assert.equal(r.startAt, 9000);
  assert.equal(movePlayer(r, r.players[0], 'E', 3000), false);
  advance(r, 4000);
  assert.equal(r.phase, 'preview');
  assert.equal(movePlayer(r, r.players[0], 'E', 8999), false);
  assert.equal(r.players[0].moves, 0);
  advance(r, 9000);
  assert.equal(r.phase, 'racing');
  const noPreview = room({ preview: 0 });
  startRace(noPreview, 'race', 0);
  advance(noPreview, 3000);
  assert.equal(noPreview.phase, 'racing');
  assert.throws(() => startRace(noPreview, 'other', 0));
});

test('server validates path, picks first finisher and freezes result', () => {
  const r = room({ preview: 0 });
  startRace(r, 'race', 0);
  const p = r.players[0];
  assert.equal(movePlayer(r, p, 'N', 3000), false);
  assert.equal(movePlayer(r, p, 'constructor', 3100), false);
  let now = 3200;
  for (const direction of solution(r.model)) {
    assert.equal(movePlayer(r, p, direction, now), true);
    now += 40;
  }
  assert.equal(r.winner, 'a');
  assert.equal(r.phase, 'finished');
  assert.equal(movePlayer(r, r.players[1], 'S', now), false);
  assert.equal(snapshot(r, now).players[0].visited, undefined);
});

test('rematch resets a won race without changing the room or rules', () => {
  const r = room({ mode: 'faultless', preview: 0 });
  startRace(r, 'first', 0);
  movePlayer(r, r.players[0], 'N', 3000);
  let now = 3040;
  for (const direction of solution(r.model)) {
    assert.equal(movePlayer(r, r.players[0], direction, now), true);
    now += 40;
  }
  assert.equal(r.winner, 'a');
  r.players[0].ready = true;
  assert.throws(() => startRace(r, 'second', now), /both players/);
  r.players[1].ready = true;
  const originalRules = r.rules;
  const originalModel = r.model;
  startRace(r, 'second', now);
  assert.equal(r.code, 'ABC234');
  assert.equal(r.host, 'a');
  assert.equal(r.rules, originalRules);
  assert.notDeepEqual(r.model.walls, originalModel.walls);
  assert.equal(r.phase, 'countdown');
  assert.equal(r.startAt, now + 3000);
  assert.equal(r.endAt, null);
  for (const key of ['winner', 'reason', 'finishedAt']) assert.equal(r[key], undefined);
  assert.deepEqual(r.players, [makePlayer('a'), makePlayer('b')]);
});

test('faultless resets on walls and backtracking without restarting clock', () => {
  const r = room({ mode: 'faultless', preview: 0 });
  startRace(r, 'race', 0);
  const p = r.players[0];
  movePlayer(r, p, 'N', 3000);
  assert.equal(p.resets, 1);
  const first = solution(r.model)[0];
  movePlayer(r, p, first, 3040);
  const opposite = { N: 'S', S: 'N', E: 'W', W: 'E' }[first];
  movePlayer(r, p, opposite, 3080);
  assert.equal(p.resets, 2);
  assert.equal(p.moves, 0);
  assert.equal(r.startAt, 3000);
});

test('time limit cannot be bypassed by a move arriving at deadline', () => {
  const r = room({ preview: 0, limit: 1 });
  startRace(r, 'race', 0);
  assert.equal(movePlayer(r, r.players[0], 'E', 4000), false);
  assert.equal(r.phase, 'finished');
  assert.equal(r.winner, undefined);
  assert.equal(r.finishedAt, 4000);
});

test('requires two players and throttles movement', () => {
  const r = room({ preview: 0 });
  r.players.pop();
  assert.throws(() => startRace(r, 'race', 0));
  r.players.push(makePlayer('b'));
  startRace(r, 'race', 0);
  const path = solution(r.model);
  assert.equal(movePlayer(r, r.players[0], path[0], 3000), true);
  assert.equal(movePlayer(r, r.players[0], path[1], 3001), false);
});
