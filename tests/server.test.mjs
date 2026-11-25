import test from 'node:test';
import assert from 'node:assert/strict';
import { once } from 'node:events';
import WebSocket from 'ws';
import { createRaceServer } from '../server.mjs';

async function client(url, origin) {
  const ws = new WebSocket(url, { origin });
  const inbox = [];
  ws.on('message', data => inbox.push(JSON.parse(data.toString())));
  await once(ws, 'open');
  const take = async predicate => {
    const deadline = Date.now() + 3000;
    while (Date.now() < deadline) {
      const i = inbox.findIndex(predicate);
      if (i >= 0) return inbox.splice(i, 1)[0];
      await new Promise(resolve => setTimeout(resolve, 5));
    }
    throw new Error(`Timed out waiting for message: ${JSON.stringify(inbox)}`);
  };
  return { ws, take, send: msg => ws.send(JSON.stringify(msg)) };
}

test('HTTP + real sockets: rooms, permissions, shared rules, disconnect cleanup', async t => {
  const { server, wss } = createRaceServer();
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(async () => {
    for (const ws of wss.clients) ws.terminate();
    await new Promise(resolve => server.close(resolve));
  });
  const origin = `http://127.0.0.1:${server.address().port}`;
  const url = origin.replace('http:', 'ws:') + '/race';
  assert.equal((await fetch(origin)).status, 200);
  assert.equal((await fetch(origin + '/server.mjs')).status, 404);
  assert.equal((await fetch(origin + '/package-lock.json')).status, 404);
  const host = await client(url, origin);
  const guest = await client(url, origin);
  const third = await client(url, origin);
  third.send({ type: 'join', code: 'ZZZZZZ' });
  assert.match((await third.take(m => m.type === 'error')).message, /not found/);
  const hostId = (await host.take(m => m.type === 'hello')).id;
  const rules = { size: 'mini', mode: 'faultless', preview: 10, limit: 120 };
  host.send({ type: 'create', rules });
  const lobby = (await host.take(m => m.type === 'state')).state;
  assert.match(lobby.code, /^[A-HJ-NP-Z2-9]{6}$/);
  host.send({ type: 'start' });
  assert.match((await host.take(m => m.type === 'error')).message, /Two players/);
  guest.send({ type: 'join', code: lobby.code.toLowerCase() });
  assert.deepEqual((await guest.take(m => m.type === 'state')).state.rules, rules);
  await host.take(m => m.type === 'state' && m.state.players.length === 2);
  third.send({ type: 'join', code: lobby.code });
  assert.match((await third.take(m => m.type === 'error')).message, /full/);
  guest.send({ type: 'start' });
  assert.match((await guest.take(m => m.type === 'error')).message, /host/);
  guest.send({ type: 'rules', rules: { ...rules, preview: 0 } });
  assert.match((await guest.take(m => m.type === 'error')).message, /host/);
  host.send({ type: 'rules', rules: { ...rules, preview: 0 } });
  await host.take(m => m.type === 'state' && m.state.rules.preview === 0);
  host.send({ type: 'start' });
  const started = (await host.take(m => m.type === 'state' && m.state.phase === 'countdown')).state;
  assert.equal(started.host, hostId);
  assert.equal(started.startAt, started.revealAt);
  guest.send({ type: 'move', dir: 'E' });
  const locked = (await guest.take(m => m.type === 'state' && m.state.phase === 'countdown')).state;
  assert.ok(locked.players.every(p => p.moves === 0));
  guest.ws.close();
  const cancelled = (await host.take(m => m.type === 'state' && m.state.phase === 'finished')).state;
  assert.match(cancelled.reason, /disconnected/);
  host.ws.close();
  third.ws.close();
});

test('host leaving closes room for guest; foreign origins are rejected', async t => {
  const { server, wss, rooms } = createRaceServer();
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(async () => {
    for (const ws of wss.clients) ws.terminate();
    await new Promise(resolve => server.close(resolve));
  });
  const origin = `http://127.0.0.1:${server.address().port}`;
  const url = origin.replace('http:', 'ws:') + '/race';
  const foreign = new WebSocket(url, { origin: 'https://unrelated.example' });
  await once(foreign, 'error');
  const host = await client(url, origin);
  const guest = await client(url, origin);
  host.send({ type: 'create', rules: { size: 'tiny', mode: 'square', preview: 0, limit: 0 } });
  const lobby = (await host.take(m => m.type === 'state')).state;
  guest.send({ type: 'join', code: lobby.code });
  await guest.take(m => m.type === 'state');
  host.send({ type: 'leave' });
  assert.match((await guest.take(m => m.type === 'closed')).message, /host left/);
  assert.equal(rooms.size, 0);
  guest.send({ type: 'create', rules: lobby.rules });
  assert.equal((await guest.take(m => m.type === 'state')).state.phase, 'lobby');
  host.ws.close();
  guest.ws.close();
});
