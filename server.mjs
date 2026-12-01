import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { randomBytes, randomInt } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { WebSocketServer, WebSocket } from 'ws';
import { validateRules, makePlayer, resetRace, startRace, advance, movePlayer, snapshot } from './js/race-rules.js';

const root = new URL('./', import.meta.url);
const mime = { html: 'text/html', css: 'text/css', js: 'text/javascript' };

export function createRaceServer() {
  const rooms = new Map();
  const server = createServer(async (req, res) => {
    const path = new URL(req.url, 'http://localhost').pathname;
    if (req.method !== 'GET' || !/^(\/|\/index\.html|\/css\/[\w-]+\.css|\/js\/[\w-]+\.js)$/.test(path)) {
      res.writeHead(404).end('Not found');
      return;
    }
    try {
      const file = path === '/' ? 'index.html' : path.slice(1);
      const data = await readFile(new URL(file, root));
      res.writeHead(200, { 'Content-Type': `${mime[file.split('.').pop()]}; charset=utf-8`, 'Cache-Control': 'no-cache' });
      res.end(data);
    } catch { res.writeHead(404).end('Not found'); }
  });
  const wss = new WebSocketServer({ noServer: true, maxPayload: 2048 });
  server.on('upgrade', (req, socket, head) => {
    // Browsers must connect from the same origin, not a third-party page.
    let origin;
    try { origin = new URL(req.headers.origin); } catch { socket.destroy(); return; }
    if (req.url !== '/race' || origin.host !== req.headers.host || !['http:', 'https:'].includes(origin.protocol)) {
      socket.destroy(); return;
    }
    wss.handleUpgrade(req, socket, head, ws => wss.emit('connection', ws));
  });
  const send = (ws, data) => {
    if (ws.readyState === WebSocket.OPEN) ws.send(JSON.stringify(data));
  };
  const broadcast = room => {
    const state = snapshot(room, Date.now());
    for (const ws of room.sockets.values()) send(ws, { type: 'state', state });
  };
  function leave(ws) {
    const room = ws.room;
    if (!room) return;
    ws.room = null;
    room.sockets.delete(ws.id);
    if (ws.id === room.host) {
      for (const peer of room.sockets.values()) {
        peer.room = null;
        send(peer, { type: 'closed', message: 'The host left. Room closed.' });
      }
      rooms.delete(room.code);
    } else {
      room.players = room.players.filter(p => p.id !== ws.id);
      for (const player of room.players) player.ready = false;
      if (room.phase !== 'lobby' && room.phase !== 'finished') {
        room.phase = 'finished';
        room.reason = 'Opponent disconnected — race cancelled.';
        room.finishedAt = Date.now();
      }
      broadcast(room);
    }
  }
  wss.on('connection', ws => {
    ws.id = randomBytes(16).toString('hex');
    ws.alive = true;
    ws.windowAt = Date.now();
    ws.messages = 0;
    send(ws, { type: 'hello', id: ws.id });
    ws.on('pong', () => { ws.alive = true; });
    ws.on('error', () => {});
    ws.on('close', () => leave(ws));
    ws.on('message', data => {
      const now = Date.now();
      if (now - ws.windowAt >= 1000) { ws.windowAt = now; ws.messages = 0; }
      if (++ws.messages > 100) { ws.close(1008, 'Too many messages'); return; }
      try {
        const msg = JSON.parse(data.toString());
        if (msg.type === 'leave') { leave(ws); send(ws, { type: 'left' }); return; }
        if (msg.type === 'create' || msg.type === 'join') {
          if (ws.room) throw new Error('Leave your current room first.');
          let room;
          if (msg.type === 'create') {
            if (rooms.size >= 500) throw new Error('Server full. Try again later.');
            const rules = validateRules(msg.rules);
            const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
            let code;
            do { code = Array.from({ length: 6 }, () => alphabet[randomInt(alphabet.length)]).join(''); } while (rooms.has(code));
            room = { code, host: ws.id, rules, phase: 'lobby', players: [], sockets: new Map(), createdAt: now };
            rooms.set(code, room);
          } else {
            const code = typeof msg.code === 'string' ? msg.code.trim().toUpperCase() : '';
            room = rooms.get(code);
            if (!room) throw new Error('Room not found. Check the join code.');
            if (room.players.length >= 2 || !['lobby', 'finished'].includes(room.phase)) throw new Error('Room is full or the race has started.');
            if (room.phase === 'finished') resetRace(room);
          }
          ws.room = room;
          room.players.push(makePlayer(ws.id));
          room.sockets.set(ws.id, ws);
          broadcast(room);
          return;
        }
        const room = ws.room;
        if (!room) throw new Error('Create or join a room first.');
        if (msg.type === 'rules') {
          if (ws.id !== room.host || room.phase !== 'lobby') throw new Error('Only the host can change lobby rules.');
          room.rules = validateRules(msg.rules);
        } else if (msg.type === 'start') {
          if (ws.id !== room.host) throw new Error('Only the host can start.');
          if (room.phase !== 'lobby') throw new Error('The host can only start the first race.');
          startRace(room, randomBytes(8).toString('hex'), now);
        } else if (msg.type === 'ready') {
          // Ignore late clicks from an earlier round or after an opponent leaves.
          if (room.phase !== 'finished' || msg.seed !== room.seed || room.players.length !== 2) return;
          if (typeof msg.ready !== 'boolean') throw new Error('Choose whether you are ready.');
          room.players.find(p => p.id === ws.id).ready = msg.ready;
          if (room.players.every(p => p.ready)) startRace(room, randomBytes(8).toString('hex'), now);
        } else if (msg.type === 'move') {
          movePlayer(room, room.players.find(p => p.id === ws.id), msg.dir, now);
        } else throw new Error('Unknown request.');
        broadcast(room);
      } catch (error) { send(ws, { type: 'error', message: error.message }); }
    });
  });
  const ticker = setInterval(() => {
    const now = Date.now();
    for (const room of rooms.values()) {
      if (now - room.createdAt > 2 * 60 * 60 * 1000) {
        for (const ws of room.sockets.values()) {
          ws.room = null;
          send(ws, { type: 'closed', message: 'Room expired. Create a new race.' });
        }
        rooms.delete(room.code);
        continue;
      }
      const phase = room.phase;
      advance(room, now);
      if (phase !== room.phase) broadcast(room);
    }
  }, 100);
  const heartbeat = setInterval(() => {
    for (const ws of wss.clients) {
      if (!ws.alive) { ws.terminate(); continue; }
      ws.alive = false;
      ws.ping();
    }
  }, 10000);
  server.on('close', () => { clearInterval(ticker); clearInterval(heartbeat); wss.close(); });
  return { server, wss, rooms };
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const { server } = createRaceServer();
  const port = Number(process.env.PORT || 8931);
  server.listen(port, process.env.HOST || '0.0.0.0', () => console.log(`mazes: http://localhost:${port}`));
}
