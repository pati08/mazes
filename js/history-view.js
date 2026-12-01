import { efficiency, speed, HISTORY_KEY } from './history.js';

const $ = selector => document.querySelector(selector);
const date = new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeStyle: 'short' });
const shortDate = new Intl.DateTimeFormat(undefined, { month: 'short', day: 'numeric', year: 'numeric' });
const seconds = ms => `${(ms / 1000).toFixed(2)}s`;
const percent = value => `${value.toFixed(1)}%`;
const effectiveMovesLabel = 'Effective moves per second';
export const formatEffectiveMoves = value => value === null ? '—' : `${value.toFixed(2)} ${effectiveMovesLabel.toLowerCase()}`;
const metrics = {
  speed: { label: effectiveMovesLabel, value: speed, format: value => `${value.toFixed(2)} moves/s` },
  time: { label: 'Solve time', value: run => run.ms, format: seconds },
  moves: { label: 'Moves', value: run => run.moves, format: value => value.toLocaleString() },
  efficiency: { label: 'Route efficiency', value: efficiency, format: percent },
};

export function bestLabel(run) {
  const { best, size, mode } = run;
  const category = `${size} ${mode}`;
  const improved = ['speed', 'time', 'moves'].filter(metric => best?.[metric])
    .map(metric => metric === 'speed' ? effectiveMovesLabel.toLowerCase() : metric);
  if (improved.length) return `New personal best (${category}): ${improved.join(', ')}!`;
  return best?.baseline ? `First ${category} solve — baseline set.` : '';
}

function svg(parent, tag, attrs, text) {
  const el = document.createElementNS('http://www.w3.org/2000/svg', tag);
  for (const [name, value] of Object.entries(attrs)) el.setAttribute(name, value);
  if (text !== undefined) el.textContent = text;
  parent.append(el);
  return el;
}

function drawChart(runs, metric) {
  const chart = $('#history-chart');
  const points = runs.map(metric.value);
  const max = points.reduce((a, b) => Math.max(a, b), 0) || 1;
  const from = runs[0].at, to = runs.at(-1).at;
  const y = value => 142 - 124 * value / max;
  chart.replaceChildren();
  chart.setAttribute('aria-label', `${metric.label} over time, ${runs.length} solves. Latest: ${metric.format(points.at(-1))}.`);
  const ticks = [max, 0].map(value => svg(chart, 'text', {
    y: y(value) + 4, 'text-anchor': 'end',
  }, metric.format(value)));
  // Size the left gutter for the rendered labels, including localized numbers and units.
  const left = Math.max(72, Math.ceil(Math.max(...ticks.map(tick => tick.getComputedTextLength()))) + 20);
  const right = chart.viewBox.baseVal.width - 16;
  const x = run => from === to ? (left + right) / 2 : left + (right - left) * (run.at - from) / (to - from);
  for (const [i, value] of [max, 0].entries()) {
    ticks[i].setAttribute('x', left - 8);
    svg(chart, 'line', { x1: left, x2: right, y1: y(value), y2: y(value), class: 'chart-grid' });
  }
  if (from === to) svg(chart, 'text', { x: x(runs[0]), y: 168, 'text-anchor': 'middle' }, shortDate.format(from));
  else {
    svg(chart, 'text', { x: left, y: 168 }, shortDate.format(from));
    svg(chart, 'text', { x: right, y: 168, 'text-anchor': 'end' }, shortDate.format(to));
  }
  svg(chart, 'polyline', { points: runs.map((run, i) => `${x(run)},${y(points[i])}`).join(' '), class: 'chart-line' });
  for (const [i, run] of runs.entries()) {
    const point = svg(chart, 'circle', { cx: x(run), cy: y(points[i]), r: 3.5, class: 'chart-point' });
    svg(point, 'title', {}, `${date.format(run.at)} · ${metric.format(points[i])} · ${run.size} ${run.mode}`);
  }
  $('#history-caption').textContent = `Latest: ${metric.format(points.at(-1))}.${runs.length === 1 ? ' Solve again to see a trend.' : ''}`;
}

function runRow(run) {
  const item = document.createElement('li');
  const title = document.createElement('strong');
  const detail = document.createElement('p');
  const meta = document.createElement('p');
  meta.className = 'dim';
  meta.textContent = `${date.format(run.at)} · ${run.size} ${run.mode} · seed ${run.seed}`;
  if (run.kind === 'solo') {
    title.textContent = `${formatEffectiveMoves(speed(run))} · ${seconds(run.ms)} · ${run.moves} moves`;
    detail.textContent = `${percent(efficiency(run))} efficient · Shortest route: ${run.shortest} moves · ${run.wallHits} wall hits · ${run.resets} resets`;
    const record = bestLabel(run);
    if (record && !run.best.baseline) {
      const badge = document.createElement('span');
      badge.className = 'history-badge';
      badge.textContent = record;
      detail.append(' · ', badge);
    }
  } else {
    title.textContent = `${{ win: 'Win', loss: 'Loss', timeout: 'Time limit reached' }[run.outcome]} · ${seconds(run.ms)} race duration`;
  }
  item.append(title, meta);
  if (detail.textContent) item.append(detail);
  return item;
}

export function attachHistory(history, sizes, currentRun) {
  const dialog = $('#history');
  const kind = $('#history-kind'), mode = $('#history-mode'), size = $('#history-size');
  const metric = $('#history-metric');
  const more = $('#history-more');
  let limit = 15;
  for (const id of sizes) size.add(new Option(id, id));

  function render() {
    const isSolo = kind.value === 'solo';
    const runs = history.entries.filter(run => run.kind === kind.value && (!mode.value || run.mode === mode.value) &&
      (!size.value || run.size === size.value));
    $('#history-storage').hidden = !history.unavailable;
    const count = runs.length;
    const wins = isSolo ? 0 : runs.filter(run => run.outcome === 'win').length;
    $('#history-summary').textContent = !count ? 'No results match these filters yet.' : isSolo
      ? `${count} completed ${count === 1 ? 'solve' : 'solves'}`
      : `${count} ${count === 1 ? 'race' : 'races'} · ${wins} ${wins === 1 ? 'win' : 'wins'} · ${Math.round(100 * wins / count)}% win rate`;
    const records = $('#history-records');
    records.hidden = !isSolo || !count || !size.value || !mode.value;
    if (!records.hidden) {
      const best = runs.reduce((best, run) => ({
        speed: Math.max(best.speed, speed(run) ?? 0), ms: Math.min(best.ms, run.ms), moves: Math.min(best.moves, run.moves),
      }), { speed: 0, ms: Infinity, moves: Infinity });
      records.textContent = `Personal bests · ${formatEffectiveMoves(best.speed || null)} · ${seconds(best.ms)} · ${best.moves} moves`;
    }
    $('#history-figure').hidden = !isSolo || !count;
    const selectedMetric = metrics[metric.value];
    $('#history-speed-note').hidden = metric.value !== 'speed';
    if (isSolo && count) {
      const plottable = runs.filter(run => selectedMetric.value(run) !== null).slice(-100);
      $('#history-chart').hidden = !plottable.length;
      if (plottable.length) drawChart(plottable, selectedMetric);
      else $('#history-caption').textContent = 'No timed solves to calculate effective moves per second yet.';
    }
    $('#history-list').replaceChildren(...runs.slice(-limit).reverse().map(runRow));
    more.hidden = count <= limit;
  }

  $('#open-history').onclick = () => {
    const current = currentRun();
    kind.value = current.kind;
    mode.value = current.category?.mode ?? '';
    size.value = current.category?.size ?? '';
    history.refresh();
    limit = 15;
    dialog.showModal(); // SVG text can only be measured once the dialog is visible.
    render();
  };
  for (const input of [kind, mode, size, metric]) input.onchange = () => { limit = 15; render(); };
  more.onclick = () => { limit += 15; render(); };
  window.addEventListener('storage', event => {
    if (dialog.open && (event.key === HISTORY_KEY || event.key === null)) { history.refresh(); render(); }
  });
  return () => { if (dialog.open) render(); };
}
