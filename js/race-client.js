import { generateSquare } from './maze.js';
import { RACE_COUNTDOWN_MS, RACE_SIZES } from './race-rules.js';

const $ = selector => document.querySelector(selector);

function rematchStatus(me, opponent) {
  if (!opponent) return 'Share the room code to invite a player.';
  if (me?.ready) return 'Waiting for your friend to ready up.';
  if (opponent.ready) return 'Your friend is ready for a rematch.';
  return 'Ready up to race again with the same rules.';
}

export class RaceClient {
  constructor(renderer, onLeave, onFinish = () => {}) {
    this.renderer = renderer;
    this.onLeave = onLeave;
    this.onFinish = onFinish;
    this.active = false;
    this.state = null;
    $('#open-race').onclick = () => $('#race-setup').showModal();
    $('#race-create').onclick = () => this.connect({ type: 'create', rules: this.rules() });
    $('#race-join').onsubmit = event => {
      event.preventDefault();
      this.connect({ type: 'join', code: $('#join-code').value });
    };
    $('#race-start').onclick = () => this.send({ type: 'start' });
    $('#race-ready').onclick = () => {
      const s = this.state;
      if (s?.phase !== 'finished' || s.players.length !== 2) return;
      const me = s.players.find(p => p.id === this.id);
      this.send({ type: 'ready', seed: s.seed, ready: !me.ready });
    };
    $('#race-leave').onclick = () => this.leave();
    $('#race-rules').onchange = () => {
      if (this.state?.host === this.id && this.state.phase === 'lobby') this.send({ type: 'rules', rules: this.rules() });
    };
  }

  rules() {
    return { size: $('#race-size').value, mode: $('#race-mode').value,
      preview: Number($('#race-preview').value), limit: Number($('#race-limit').value) };
  }

  error(message) {
    for (const id of ['race-error', 'race-inline-error']) {
      const el = $(`#${id}`);
      el.textContent = message;
      el.hidden = !message;
    }
  }

  connect(request) {
    if (this.active) return;
    if (request.type === 'create' && ![...$('#race-rules').querySelectorAll('input')].every(input => input.reportValidity())) return;
    this.error('');
    this.active = true;
    $('#run-record').textContent = '';
    $('#race-status').textContent = 'Connecting…';
    this.lockSolo(true);
    const ws = this.ws = new WebSocket(`${location.protocol === 'https:' ? 'wss:' : 'ws:'}//${location.host}/race`);
    const timeout = setTimeout(() => {
      if (!this.state && this.ws === ws) {
        this.leave();
        this.error('Connection timed out. Run the race server and try again.');
      }
    }, 8000);
    ws.onopen = () => this.send(request);
    ws.onmessage = event => {
      if (this.ws !== ws) return;
      let msg;
      try { msg = JSON.parse(event.data); }
      catch { this.leave(); this.error('Invalid response from race server.'); return; }
      if (msg.type === 'hello') this.id = msg.id;
      if (msg.type === 'state') {
        clearTimeout(timeout);
        this.receive(msg.state);
      }
      if (msg.type === 'error') {
        if (!this.state) this.leave();
        this.error(msg.message);
      }
      if (msg.type === 'closed') { this.leave(); this.error(msg.message); }
    };
    ws.onclose = () => {
      clearTimeout(timeout);
      if (this.ws !== ws) return;
      this.leave();
      this.error('Disconnected. The race ended; create or join a new room.');
    };
    ws.onerror = () => {
      if (this.ws === ws) this.error('Cannot connect. Races require the Node server (npm start).');
    };
  }

  send(message) {
    if (this.ws?.readyState === WebSocket.OPEN) this.ws.send(JSON.stringify(message));
  }

  lockSolo(locked) {
    document.body.classList.toggle('in-race', locked);
    for (const id of ['restart', 'new', 'race-create', 'join-code']) $(`#${id}`).disabled = locked;
    $('#race-join button').disabled = locked;
    $('#race-leave').disabled = false;
    $('#race-controls').hidden = !locked;
    $('#race-start').hidden = $('#race-ready').hidden = true;
    $('#race-panel').hidden = !locked;
    $('#open-race').textContent = locked ? 'Race rules' : 'Race a friend';
  }

  leave() {
    const ws = this.ws;
    this.ws = null;
    ws?.close();
    this.active = false;
    this.state = null;
    this.seed = null;
    this.previous = null;
    this.renderer.opponent = null;
    $('#race-entry').hidden = false;
    $('#race-room').hidden = true;
    $('#race-rules').disabled = false;
    $('#race-cover').hidden = true;
    $('#race-countdown').hidden = true;
    $('#canvas').style.visibility = '';
    $('#race-status').textContent = '';
    this.lockSolo(false);
    for (const button of document.querySelectorAll('#dpad button')) button.disabled = false;
    this.onLeave();
  }

  receive(state) {
    const joined = !this.state;
    const justFinished = state.phase === 'finished' && this.state?.phase !== 'finished';
    this.state = state;
    if (justFinished) this.onFinish(state, this.id);
    // Anchor server time to a monotonic browser clock for shared countdowns.
    this.serverAt = state.serverNow;
    this.localAt = performance.now();
    $('#race-entry').hidden = true;
    $('#race-room').hidden = false;
    $('#room-code').textContent = state.code;
    $('#race-players').textContent = `${state.players.length}/2 players · ${state.host === this.id ? 'you host' : 'friend hosts'}`;
    $('#race-rules').disabled = state.host !== this.id || state.phase !== 'lobby';
    for (const key of ['size', 'mode', 'preview', 'limit']) $(`#race-${key}`).value = state.rules[key];
    const me = state.players.find(p => p.id === this.id);
    $('#race-start').hidden = state.host !== this.id || state.phase !== 'lobby';
    $('#race-start').disabled = state.players.length !== 2;
    const ready = $('#race-ready');
    ready.hidden = state.phase !== 'finished' || state.players.length !== 2;
    $('#race-ready-label').textContent = me?.ready ? 'Cancel ready' : 'Ready for rematch';
    ready.classList.toggle('primary', !me?.ready);
    if (joined && $('#race-setup').open) {
      $('#race-setup').close();
      // Don't leave Space focused on the button that would reopen the dialog.
      $('#maze-area').focus({ preventScroll: true });
    }
    this.error('');
    if (state.seed !== this.seed) {
      this.seed = state.seed;
      this.previous = null;
      this.renderer.opponent = null;
      if (state.seed) {
        const n = RACE_SIZES[state.rules.size];
        this.renderer.setModel(generateSquare(n, n, state.seed));
      }
    }
    if (state.seed && me) {
      if (!this.previous || me.resets !== this.previous.resets) this.renderer.resetTrail(me);
      else if (me.x !== this.previous.x || me.y !== this.previous.y) this.renderer.setPlayer(me, false);
      this.previous = me;
      this.renderer.opponent = state.players.find(p => p.id !== this.id) || null;
      this.renderer.draw();
    }
    this.tick();
  }

  move(dir) {
    if (this.state?.phase === 'racing') this.send({ type: 'move', dir });
  }

  primaryAction() {
    for (const id of ['race-start', 'race-ready']) {
      const button = $(`#${id}`);
      if (!button.hidden && !button.disabled) {
        button.click();
        return;
      }
    }
  }

  updateCountdown(state, now) {
    const card = $('#race-countdown');
    const phase = state?.phase;
    const preview = phase === 'preview';
    card.hidden = !preview && phase !== 'countdown';
    if (card.hidden) return '';
    const duration = preview ? state.startAt - state.revealAt : RACE_COUNTDOWN_MS;
    const remaining = Math.max(0, (preview ? state.startAt : state.revealAt) - now);
    const seconds = Math.ceil(remaining / 1000);
    if (card.dataset.phase !== phase) {
      card.dataset.phase = phase;
      $('#race-countdown-label').textContent = preview ? 'Maze preview' : 'Get ready';
      $('#race-countdown-detail').textContent = preview ? 'Plan your route' : 'Maze reveal in';
    }
    const number = $('#race-countdown-number');
    if (number.textContent !== String(seconds)) number.textContent = seconds;
    $('#race-countdown-progress').style.transform = `scaleX(${Math.min(1, remaining / duration)})`;
    return preview ? `Preview — movement locked · ${seconds}s` : `Get ready · ${seconds}`;
  }

  tick() {
    if (!this.active) return;
    const s = this.state;
    const now = this.serverAt + performance.now() - this.localAt;
    const countdown = this.updateCountdown(s, now);
    let text = 'Connecting…';
    let covered = true;
    if (s) {
      const me = s.players.find(p => p.id === this.id);
      const opponent = s.players.find(p => p.id !== this.id);
      if (s.phase === 'lobby') text = s.players.length === 2 ? 'Both players joined. Host can start.' : 'Share the code with a friend.';
      else if (countdown) {
        text = countdown;
        covered = s.phase === 'countdown';
      } else if (s.phase === 'racing') {
        text = s.endAt ? `Race! ${Math.max(0, (s.endAt - now) / 1000).toFixed(1)}s left` : 'Race! Reach the green exit.';
        covered = false;
      } else {
        let result = s.reason;
        if (s.winner) result = s.winner === this.id ? 'You win!' : 'Your friend wins!';
        text = `${result} ${rematchStatus(me, opponent)}`;
        covered = !s.seed;
      }
      const elapsed = s.startAt ? Math.max(0, ((s.finishedAt ?? now) - s.startAt) / 1000) : 0;
      $('#stats').textContent = `${me?.moves ?? 0} moves · ${elapsed.toFixed(1)}s`;
      $('#msg').hidden = false;
      $('#msg').textContent = `orange: you · blue: friend${opponent ? ` (${opponent.moves} moves)` : ''}${me?.resets ? ` · ${me.resets} resets` : ''}`;
    }
    if ($('#race-status').textContent !== text) $('#race-status').textContent = text;
    $('#race-cover-text').textContent = countdown ? '' : text;
    $('#race-cover').hidden = !covered;
    $('#canvas').style.visibility = covered ? 'hidden' : '';
    for (const button of document.querySelectorAll('#dpad button')) button.disabled = s?.phase !== 'racing';
  }
}
