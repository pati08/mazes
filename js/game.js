// Square mazes: solo router, game loop, sidebar, and shared race input.

import { generateSquare, N, E, S, W } from './maze.js';
import { dailySeed, randomSeed } from './rng.js';
import { MazeRenderer } from './render.js';
import { RaceClient } from './race-client.js';
import { RunHistory, shortestRoute, efficiency, speed, raceResult } from './history.js';
import { attachHistory, bestLabel, formatEffectiveMoves } from './history-view.js';

// Ordered smallest -> biggest; drives the bigger/smaller links.
const SIZES = [
  { id: 'tiny', n: 6 },
  { id: 'mini', n: 10 },
  { id: 'small', n: 14 },
  { id: 'medium', n: 20 },
  { id: 'large', n: 28 },
  { id: 'huge', n: 40 },
  { id: 'giant', n: 56 },
  { id: 'mega', n: 80 },
];

const MODES = [
  { id: 'square', label: 'square' },
  { id: 'faultless', label: 'faultless' },
];

const DIRS = {
  N: { dx: 0, dy: -1, bit: N },
  E: { dx: 1, dy: 0, bit: E },
  S: { dx: 0, dy: 1, bit: S },
  W: { dx: -1, dy: 0, bit: W },
};

const KEYMAP = {
  ArrowUp: 'N', KeyW: 'N',
  ArrowRight: 'E', KeyD: 'E',
  ArrowDown: 'S', KeyS: 'S',
  ArrowLeft: 'W', KeyA: 'W',
};

const $ = (sel) => document.querySelector(sel);
const canvas = $('#canvas');
const renderer = new MazeRenderer(canvas);
renderer.attach();

const sizeIndex = (id) => SIZES.findIndex((s) => s.id === id);

class Game {
  constructor(mode, size, seed) {
    this.mode = MODES.some((m) => m.id === mode) ? mode : 'square';
    this.size = sizeIndex(size) >= 0 ? size : 'mini';
    this.seed = seed;
    this.build();
  }

  build() {
    const n = SIZES[sizeIndex(this.size)].n;
    this.model = generateSquare(n, n, this.seed);
    this.player = { x: 0, y: 0 };
    this.moves = 0;
    this.wallHits = 0;
    this.resets = 0;
    this.visited = new Set(['0,0']);
    this.start = null; // clock starts on first movement input, not on load
    this.finishedMs = null;
    $('#run-record').textContent = '';
    this.done = false;
    this.msg = '';

    renderer.setModel(this.model);
    renderer.setPlayer(this.player, false);
    renderer.draw();
    this.update();
  }

  elapsed() {
    if (this.finishedMs !== null) return this.finishedMs / 1000;
    return this.start === null ? 0 : (performance.now() - this.start) / 1000;
  }

  update() {
    const moves = `${this.moves} move${this.moves === 1 ? '' : 's'}`;
    $('#stats').textContent = `${moves} · ${this.elapsed().toFixed(1)}s`;
    $('#msg').textContent = this.msg;
    $('#msg').hidden = !this.msg;
  }

  blocked(dir) {
    const m = this.model;
    const nx = this.player.x + DIRS[dir].dx;
    const ny = this.player.y + DIRS[dir].dy;
    if (nx < 0 || ny < 0 || nx >= m.cols || ny >= m.rows) return true;
    return (m.walls[this.player.y * m.cols + this.player.x] & DIRS[dir].bit) !== 0;
  }

  move(dir) {
    if (this.done) return;

    if (this.start === null) this.start = performance.now();
    if (this.blocked(dir)) {
      this.wallHits++;
      if (this.mode === 'faultless') this.slip('wall hit — back to the start');
      return;
    }

    this.player = { x: this.player.x + DIRS[dir].dx, y: this.player.y + DIRS[dir].dy };
    this.moves++;

    const key = `${this.player.x},${this.player.y}`;
    if (this.mode === 'faultless' && this.visited.has(key)) {
      this.slip('backtracking — back to the start');
      return;
    }
    this.visited.add(key);

    renderer.setPlayer(this.player, true);
    animate();
    if (this.player.x === this.model.goal.x && this.player.y === this.model.goal.y) this.finish();
    this.update();
  }

  finish() {
    this.finishedMs = Math.round(performance.now() - this.start);
    this.done = true;
    const at = Date.now();
    const entry = history.add({
      kind: 'solo', id: `solo:${at}:${Math.random().toString(36).slice(2)}`, at,
      mode: this.mode, size: this.size, seed: this.seed, ms: this.finishedMs,
      moves: this.moves, shortest: shortestRoute(this.model), wallHits: this.wallHits, resets: this.resets,
    });
    this.msg = `Solved · ${formatEffectiveMoves(speed(entry))} · ${efficiency(entry).toFixed(1)}% efficient`;
    $('#run-record').textContent = bestLabel(entry);
    refreshHistoryView();
  }

  slip(text) {
    this.player = { x: 0, y: 0 };
    this.visited = new Set(['0,0']);
    this.resets++;
    renderer.resetTrail(this.player);
    renderer.draw();
    this.msg = text;
    this.update();
  }
}

let game = null;
const history = new RunHistory(() => window.localStorage);
const race = new RaceClient(renderer, () => navigate(), (state, id) => {
  const result = raceResult(state, id);
  if (result) {
    history.add(result);
    refreshHistoryView();
  }
});
const refreshHistoryView = attachHistory(history, SIZES.map(size => size.id), () => ({
  kind: race.active ? 'race' : 'solo',
  category: race.active ? race.state?.rules : game,
}));

function animate() {
  if (!game) return;
  renderer.animT = Math.min(1, renderer.animT + 0.2);
  renderer.draw();
  if (renderer.animT < 1) requestAnimationFrame(animate);
}

function tick() {
  if (race.active) race.tick();
  else if (game && !game.done) game.update();
  requestAnimationFrame(tick);
}
requestAnimationFrame(tick);

// ---------------------------------------------------------------- sidebar
const modeSelect = $('#solo-mode');
const sizeSelect = $('#solo-size');
for (const mode of MODES) modeSelect.add(new Option(mode.label, mode.id));
for (const size of SIZES) sizeSelect.add(new Option(size.id, size.id));
for (const select of [modeSelect, sizeSelect]) {
  select.addEventListener('change', () => {
    if (game && !race.active) go(modeSelect.value, sizeSelect.value, game.seed);
  });
}

function renderSidebar() {
  modeSelect.value = game.mode;
  sizeSelect.value = game.size;
  const n = SIZES[sizeIndex(game.size)].n;
  $('#dims').textContent = `${n} × ${n}`;
  $('#seed').textContent = `seed ${game.seed}`;
  $('#seed').title = game.seed;
}

// ---------------------------------------------------------------- routing
function parseHash() {
  return location.hash.replace(/^#\/?/, '').split('/').filter(Boolean);
}

function go(mode, size, seed) {
  location.hash = `#/${mode}/${size}/${seed}`;
}

function navigate() {
  if (race.active) return;
  const [mode, size, seed] = parseHash();

  if (!mode || !SIZES[sizeIndex(size)]) {
    go('square', 'mini', randomSeed());
    return;
  }

  const resolved = seed === 'daily' ? dailySeed() : seed || randomSeed();
  game = new Game(mode, size, resolved);
  renderSidebar();
  document.title = `${mode} ${size}`;
}

window.addEventListener('hashchange', navigate);

// ---------------------------------------------------------------- input
document.addEventListener('keydown', (e) => {
  if (document.querySelector('dialog[open]') || e.target.closest('input, select, textarea, [contenteditable]')) return;
  if (e.code === 'Space' && e.target.closest('button, a')) return;
  if (race.active) {
    const dir = KEYMAP[e.code];
    if (dir || e.code === 'Space') e.preventDefault();
    if (dir) race.move(dir);
    else if (e.code === 'Space' && !e.repeat) race.primaryAction();
    return;
  }
  if (!game) return;

  if (e.code === 'Space') {
    e.preventDefault(); // also stops space from activating a focused button
    go(game.mode, game.size, randomSeed());
    return;
  }

  const dir = KEYMAP[e.code];
  if (!dir) return;
  e.preventDefault();
  game.move(dir);
});

for (const btn of document.querySelectorAll('#dpad button')) {
  btn.addEventListener('click', () => race.active ? race.move(btn.dataset.dir) : game?.move(btn.dataset.dir));
}

$('#restart').addEventListener('click', () => !race.active && game?.build());
$('#new').addEventListener('click', () => !race.active && game && go(game.mode, game.size, randomSeed()));
$('#fit').addEventListener('click', () => {
  renderer.fit();
  renderer.draw();
});

navigate();
