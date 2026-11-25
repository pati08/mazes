// Square-maze renderer.
//
// Walls are drawn once into an offscreen layer sized to the maze, then blitted
// with the pan/zoom transform. That keeps big mazes cheap to redraw and makes it
// impossible for a wall to leak outside the maze bounds.

import { N, E, S, W } from './maze.js';

const WALL_COLOR = '#111';
const FLOOR_A = '#fff';
const FLOOR_B = '#f4f4f4';
const TRAIL = 'rgba(232, 89, 12, 0.5)';
const PLAYER = '#d9480f';
const GOAL = '#8ce99a';
const GOAL_RING = '#2f9e44';

export class MazeRenderer {
  constructor(canvas) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d');
    this.model = null;
    this.cell = 1;          // maze units -> px at zoom 1
    this.zoom = 1;
    this.panX = 0;
    this.panY = 0;
    this.layer = null;
    this.trail = [];
    this.player = null;
    this.opponent = null;
    this.prevPlayer = null;
    this.animT = 1;
    this.size = { w: 0, h: 0 };
    this.drag = null;

    this.onResize = this.onResize.bind(this);
    window.addEventListener('resize', this.onResize);
    if (window.ResizeObserver) {
      this.ro = new ResizeObserver(this.onResize);
      this.ro.observe(canvas);
    }
  }

  setModel(model) {
    this.model = model;
    this.trail = [];
    this.player = null;
    this.prevPlayer = null;
    this.zoom = 1;
    this.panX = 0;
    this.panY = 0;
    this.buildLayer();
    this.fit();
  }

  setPlayer(cell, animate = true) {
    this.prevPlayer = animate ? this.player : cell;
    this.player = cell;
    this.animT = animate ? 0 : 1;
    this.trail.push({ ...cell });
    if (this.trail.length > 4000) this.trail.shift();
  }

  resetTrail(cell) {
    this.trail = cell ? [{ ...cell }] : [];
    this.player = cell;
    this.prevPlayer = null;
    this.animT = 1;
  }

  // ---- sizing ----------------------------------------------------------
  onResize() {
    const r = this.canvas.getBoundingClientRect();
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    const w = Math.max(1, Math.round(r.width));
    const h = Math.max(1, Math.round(r.height));
    this.size = { w, h };
    this.canvas.width = Math.round(w * dpr);
    this.canvas.height = Math.round(h * dpr);
    this.ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    this.dpr = dpr;

    // A resize changes the available space, so re-fit rather than keeping a
    // stale scale (that is what used to push walls to the canvas edge).
    if (this.model) {
      this.fit();
      this.draw();
    }
  }

  /** Scale the maze so it fills the viewport with a small margin. */
  fit() {
    const m = this.model;
    if (!m || this.size.w < 2 || this.size.h < 2) return;

    const pad = 16;
    const availW = Math.max(1, this.size.w - pad * 2);
    const availH = Math.max(1, this.size.h - pad * 2);
    // snap to whole device pixels so dense mazes don't get ragged 1px/2px walls
    const dpr = this.dpr || 1;
    const raw = Math.min(availW / m.cols, availH / m.rows);
    const cell = Math.max(1 / dpr, Math.floor(raw * dpr) / dpr);

    this.cell = cell;
    this.zoom = 1;
    this.panX = Math.round((this.size.w - cell * m.cols) / 2);
    this.panY = Math.round((this.size.h - cell * m.rows) / 2);
    this.buildLayer();
  }

  center() {
    const m = this.model;
    this.panX = (this.size.w - this.cell * m.cols * this.zoom) / 2;
    this.panY = (this.size.h - this.cell * m.rows * this.zoom) / 2;
  }

  // ---- static maze layer ----------------------------------------------
  buildLayer() {
    const m = this.model;
    if (!m) return;

    const s = this.cell;
    const totalW = s * m.cols;
    const totalH = s * m.rows;
    const lw = Math.max(1, s * 0.12);
    // Strokes are centred on the grid lines, so the outermost walls have half
    // their width outside the maze box. Pad the layer by that much (plus a
    // pixel) or the border renders thinner than the interior walls.
    const pad = Math.ceil(lw / 2) + 1;
    const px = Math.max(1, Math.round(totalW)) + pad * 2;
    const py = Math.max(1, Math.round(totalH)) + pad * 2;
    const dpr = this.dpr || 1;

    this.pad = pad;

    if (!this.layer) this.layer = document.createElement('canvas');
    this.layer.width = Math.round(px * dpr);
    this.layer.height = Math.round(py * dpr);

    const g = this.layer.getContext('2d');
    g.setTransform(dpr, 0, 0, dpr, pad * dpr, pad * dpr);
    g.clearRect(-pad, -pad, px, py);

    // floor
    g.fillStyle = FLOOR_A;
    g.fillRect(0, 0, totalW, totalH);
    if (s >= 4) {
      g.fillStyle = FLOOR_B;
      for (let y = 0; y < m.rows; y++) {
        for (let x = (y % 2); x < m.cols; x += 2) {
          g.fillRect(x * s, y * s, s, s);
        }
      }
    }

    // goal marker
    const gx = (m.goal.x + 0.5) * s;
    const gy = (m.goal.y + 0.5) * s;
    g.beginPath();
    g.arc(gx, gy, Math.max(2.5, s * 0.32), 0, Math.PI * 2);
    g.fillStyle = GOAL;
    g.fill();
    g.lineWidth = Math.max(1, s * 0.07);
    g.strokeStyle = GOAL_RING;
    g.stroke();

    // walls: draw N and W of every cell, plus the S/E edges of the last row/col.
    // Every segment is inside [0, totalW] x [0, totalH], so nothing escapes.
    g.strokeStyle = WALL_COLOR;
    g.lineWidth = lw; // layer is drawn in px, so this is px too
    g.lineCap = 'round';
    g.lineJoin = 'round';
    g.beginPath();

    for (let y = 0; y < m.rows; y++) {
      for (let x = 0; x < m.cols; x++) {
        const w = m.walls[y * m.cols + x];
        const x0 = x * s;
        const y0 = y * s;
        if (w & N) { g.moveTo(x0, y0); g.lineTo(x0 + s, y0); }
        if (w & W) { g.moveTo(x0, y0); g.lineTo(x0, y0 + s); }
        if (y === m.rows - 1 && w & S) { g.moveTo(x0, y0 + s); g.lineTo(x0 + s, y0 + s); }
        if (x === m.cols - 1 && w & E) { g.moveTo(x0 + s, y0); g.lineTo(x0 + s, y0 + s); }
      }
    }
    g.stroke();
  }

  // ---- frame ----------------------------------------------------------
  draw() {
    if (!this.model || this.size.w < 2) return;

    this.ctx.clearRect(0, 0, this.size.w, this.size.h);

    this.ctx.save();
    this.ctx.translate(this.panX, this.panY);
    this.ctx.scale(this.zoom, this.zoom);

    const totalW = this.cell * this.model.cols;
    const totalH = this.cell * this.model.rows;
    const pad = this.pad || 0;
    this.ctx.drawImage(
      this.layer,
      0, 0, this.layer.width, this.layer.height,
      -pad, -pad, totalW + pad * 2, totalH + pad * 2,
    );

    this.drawTrail();
    if (this.opponent) {
      const p = this.centerOf(this.opponent);
      this.ctx.beginPath();
      this.ctx.arc(p.x, p.y, Math.max(5, this.cell * 0.43), 0, Math.PI * 2);
      this.ctx.strokeStyle = '#1971c2';
      this.ctx.lineWidth = Math.max(2, this.cell * 0.12);
      this.ctx.stroke();
    }
    this.drawPlayer();
    this.ctx.restore();
  }

  centerOf(cell) {
    const s = this.cell;
    return { x: (cell.x + 0.5) * s, y: (cell.y + 0.5) * s };
  }

  drawTrail() {
    if (this.trail.length < 2) return;
    const { ctx } = this;
    ctx.strokeStyle = TRAIL;
    ctx.lineWidth = Math.max(2.2, this.cell * 0.22) / Math.max(1, this.zoom);
    ctx.lineCap = 'round';
    ctx.beginPath();
    this.trail.forEach((c, i) => {
      const p = this.centerOf(c);
      if (i === 0) ctx.moveTo(p.x, p.y);
      else ctx.lineTo(p.x, p.y);
    });
    ctx.stroke();
  }

  drawPlayer() {
    if (!this.player) return;
    const { ctx } = this;
    const to = this.centerOf(this.player);
    const from = this.prevPlayer ? this.centerOf(this.prevPlayer) : to;
    const t = this.animT >= 1 ? 1 : 1 - Math.pow(1 - this.animT, 3);
    const x = from.x + (to.x - from.x) * t;
    const y = from.y + (to.y - from.y) * t;

    const rad = Math.max(3, this.cell * 0.3);
    // white halo so the player reads clearly on top of the trail
    ctx.beginPath();
    ctx.arc(x, y, rad * 1.45, 0, Math.PI * 2);
    ctx.fillStyle = '#fff';
    ctx.fill();
    ctx.beginPath();
    ctx.arc(x, y, rad, 0, Math.PI * 2);
    ctx.fillStyle = PLAYER;
    ctx.fill();
  }

  // ---- interaction -----------------------------------------------------
  attach() {
    const c = this.canvas;

    c.addEventListener('pointerdown', (e) => {
      this.drag = { x: e.clientX, y: e.clientY, px: this.panX, py: this.panY };
      c.setPointerCapture(e.pointerId);
    });
    c.addEventListener('pointermove', (e) => {
      if (!this.drag) return;
      this.panX = this.drag.px + (e.clientX - this.drag.x);
      this.panY = this.drag.py + (e.clientY - this.drag.y);
      this.draw();
    });
    const end = (e) => {
      this.drag = null;
      if (c.hasPointerCapture?.(e.pointerId)) c.releasePointerCapture(e.pointerId);
    };
    c.addEventListener('pointerup', end);
    c.addEventListener('pointercancel', end);

    c.addEventListener('wheel', (e) => {
      e.preventDefault();
      const before = this.zoom;
      const next = Math.min(8, Math.max(0.5, before * (e.deltaY < 0 ? 1.12 : 0.89)));
      if (next === before) return;
      const r = c.getBoundingClientRect();
      const cx = e.clientX - r.left;
      const cy = e.clientY - r.top;
      // keep the point under the cursor fixed while scaling
      this.panX = cx - ((cx - this.panX) * next) / before;
      this.panY = cy - ((cy - this.panY) * next) / before;
      this.zoom = next;
      this.draw();
    }, { passive: false });
  }
}
