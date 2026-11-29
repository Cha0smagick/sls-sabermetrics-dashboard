/* SLS Sabermetrics — tablero estático para GitHub Pages.
   Sin dependencias. La clave de RapidAPI vive solo en localStorage. */

const HOST = 'sls-sabermetrics.p.rapidapi.com';
const BASE = `https://${HOST}`;
const KEY_STORE = 'sls.rapidapi.key';
const RAPIDAPI_URL = 'https://rapidapi.com/Cha0smagick/api/sls-sabermetrics';
const TTL = 10 * 60 * 1000;

const $ = (sel, root = document) => root.querySelector(sel);
const $$ = (sel, root = document) => [...root.querySelectorAll(sel)];

const esc = (value) =>
  String(value ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

const nf = new Intl.NumberFormat('es-ES');
const int = (v) => (v == null || Number.isNaN(Number(v)) ? '—' : nf.format(Number(v)));
const dec = (v, d = 2) => (v == null || Number.isNaN(Number(v)) ? '—' : Number(v).toFixed(d).replace('.', ','));
const pct = (v) => (v == null || Number.isNaN(Number(v)) ? '—' : `${(Number(v) * 100).toFixed(1).replace('.', ',')}%`);
const date = (v) => (v ? String(v).slice(0, 10) : '—');

/* ---------------------------- API ---------------------------- */
const cache = new Map();
let demoMode = false;
let corpusIndex = null;
let corpusAsOf = null;

const jsonMemo = new Map();

const getJSON = async (path) => {
  if (jsonMemo.has(path)) return jsonMemo.get(path);
  const res = await fetch(`data/${path}`, { cache: 'no-cache' });
  const value = res.ok ? await res.json() : null;
  jsonMemo.set(path, value);
  return value;
};

const locked = () =>
  Object.assign(new Error('Ese recurso no está en la copia estática.'), { locked: true });

async function loadCorpus() {
  if (corpusIndex) return corpusIndex;
  corpusIndex = await getJSON('index.json');
  if (!corpusIndex) throw new Error('Los datos del tablero no están disponibles.');
  corpusAsOf = corpusIndex.as_of;
  return corpusIndex;
}

/** Resuelve una ruta de la API contra el corpus estático. */
async function staticApi(path) {
  const index = await loadCorpus();
  const [rawPath, query = ''] = path.split('?');
  const q = new URLSearchParams(query);
  const seg = rawPath.replace(/^\/v1\//, '').split('/');
  const pack = (data, meta = {}) => ({ data, meta: { as_of: corpusAsOf, static: true, ...meta } });
  const num = (key, fallback) => Number(q.get(key) ?? fallback);
  const eventFile = (id) => getJSON(`events/${id}.json`);

  if (rawPath === '/v1/meta') return pack(await getJSON('meta.json'));
  if (rawPath === '/v1/seasons') return pack(await getJSON('seasons.json'));
  if (rawPath === '/v1/analytics/consistency') return pack(await getJSON('consistency.json'));
  if (rawPath === '/v1/analytics/order-effect') return pack(await getJSON('order-effect.json'));
  if (rawPath === '/v1/analytics/sponsors') {
    const rows = await getJSON('sponsors.json');
    return pack(rows.slice(0, num('limit', 100)));
  }

  if (rawPath === '/v1/tricks/leaderboard') {
    const minN = num('min_n', 3);
    const obstacle = q.get('obstacle');
    const rows = (await getJSON('tricks.json'))
      .filter((t) => t.n >= minN && (!obstacle || t.obstacle === obstacle))
      .slice(0, num('limit', 50));
    if (!rows.length) throw locked();
    return pack(rows, { count: rows.length });
  }

  if (rawPath === '/v1/metrics/rankings') {
    const gender = q.get('gender') === 'women' ? 'women' : 'men';
    const all = await getJSON('rankings.json');
    const rows = all[gender].slice(0, num('limit', 100));
    return pack(rows, { count: rows.length, gender });
  }

  if (rawPath === '/v1/events') {
    const limit = num('limit', 50);
    const offset = num('offset', 0);
    const all = await getJSON('events.json');
    return pack(all.slice(offset, offset + limit), { count: limit, offset });
  }

  if (rawPath === '/v1/athletes') {
    const limit = num('limit', 50);
    const offset = num('offset', 0);
    const all = await getJSON('athletes.json');
    const slice = all.slice(offset, offset + limit).map((a) => ({ ...a, source_records: null }));
    if (!slice.length) throw locked();
    return pack(slice, { count: slice.length, offset });
  }

  if (seg[0] === 'athletes') {
    const file = await getJSON(`athletes/${decodeURIComponent(seg[1] ?? '')}.json`);
    if (!file) throw locked();
    if (seg[2] === 'consistency') return pack(file.consistency);
    if (seg[2] === 'attempts') {
      const limit = num('limit', 50);
      const offset = num('offset', 0);
      return pack(file.attempts.slice(offset, offset + limit), {
        count: Math.min(limit, file.attempts.length),
        offset,
      });
    }
    return pack(file.profile);
  }

  if (seg[0] === 'panels') {
    const file = await getJSON(`panels/${q.get('event_id') ?? ''}.json`);
    if (!file) throw locked();
    return pack(file);
  }

  if (seg[0] === 'events') {
    const file = await eventFile(decodeURIComponent(seg[1] ?? ''));
    if (!file) throw locked();
    if (seg[2] === 'results') return pack(file.results, { count: file.results.length });
    return pack(file.event);
  }

  if (seg[0] === 'contests' && seg[2] === 'rounds') {
    const contestId = decodeURIComponent(seg[1] ?? '');
    const eventId = index.contests[contestId];
    if (!eventId) throw locked();
    const contest = (await eventFile(eventId))?.contests?.[contestId];
    if (!contest) throw locked();
    return pack(contest.rounds, { count: contest.rounds.length });
  }

  if (seg[0] === 'rounds' && seg[2] === 'results') {
    const roundId = decodeURIComponent(seg[1] ?? '');
    const eventId = index.rounds[roundId];
    if (!eventId) throw locked();
    const file = await eventFile(eventId);
    for (const contest of Object.values(file?.contests ?? {})) {
      if (contest.round_results[roundId]) return pack(contest.round_results[roundId]);
    }
    throw locked();
  }

  if (seg[0] === 'results' && seg[2] === 'attempts') {
    const resultId = decodeURIComponent(seg[1] ?? '');
    const eventId = index.results[resultId];
    if (!eventId) throw locked();
    const file = await eventFile(eventId);
    for (const contest of Object.values(file?.contests ?? {})) {
      if (contest.attempts[resultId]) return pack(contest.attempts[resultId]);
    }
    throw locked();
  }

  throw locked();
}

async function api(path, ttl = TTL) {
  if (!hasKey()) return staticApi(path);

  const hit = cache.get(path);
  if (hit && Date.now() - hit.at < ttl) return hit.data;
  const key = localStorage.getItem(KEY_STORE);

  const res = await fetch(BASE + path, {
    headers: { 'x-rapidapi-key': key, 'x-rapidapi-host': HOST },
  });

  if (res.status === 401 || res.status === 403) {
    localStorage.removeItem(KEY_STORE);
    throw new Error('Clave rechazada por RapidAPI. Vuelve a cargarla.');
  }
  if (res.status === 429) {
    throw new Error('Cupo diario agotado en tu plan de RapidAPI.');
  }
  if (!res.ok) {
    const body = await res.text().catch(() => '');
    throw new Error(`${res.status} · ${body.slice(0, 140)}`);
  }

  const json = await res.json();
  cache.set(path, { at: Date.now(), data: json });
  return json;
}

const hasKey = () => Boolean(localStorage.getItem(KEY_STORE));

/* --------------------------- gráficas -------------------------- */
function lineChart(points, { width = 640, height = 210 } = {}) {
  const data = points.filter((p) => p.value != null);
  if (data.length < 2) return `<p class="empty">Sin datos suficientes.</p>`;

  const pad = { t: 14, r: 16, b: 30, l: 38 };
  const innerW = width - pad.l - pad.r;
  const innerH = height - pad.t - pad.b;
  const max = Math.max(...data.map((d) => d.value));
  const min = Math.min(0, ...data.map((d) => d.value));
  const x = (i) => pad.l + (data.length === 1 ? innerW / 2 : (i / (data.length - 1)) * innerW);
  const y = (v) => pad.t + innerH - ((v - min) / (max - min || 1)) * innerH;

  const grid = [0, 0.25, 0.5, 0.75, 1]
    .map((f) => {
      const gy = pad.t + innerH * f;
      const value = max - (max - min) * f;
      return `<line class="grid-line" x1="${pad.l}" y1="${gy}" x2="${width - pad.r}" y2="${gy}"/>
              <text x="${pad.l - 6}" y="${gy + 3}" text-anchor="end">${dec(value, max < 1 ? 2 : 0)}</text>`;
    })
    .join('');

  const path = data.map((d, i) => `${i ? 'L' : 'M'}${x(i).toFixed(1)},${y(d.value).toFixed(1)}`).join(' ');
  const dots = data
    .map(
      (d, i) =>
        `<circle class="dot" cx="${x(i).toFixed(1)}" cy="${y(d.value).toFixed(1)}" r="3.5"/>
         <text class="label" x="${x(i).toFixed(1)}" y="${height - 8}" text-anchor="middle">${esc(d.label)}</text>`,
    )
    .join('');

  return `<svg class="chart" viewBox="0 0 ${width} ${height}" role="img" aria-label="Serie temporal">
    ${grid}
    <line class="axis" x1="${pad.l}" y1="${pad.t + innerH}" x2="${width - pad.r}" y2="${pad.t + innerH}"/>
    <path class="series" d="${path}"/>
    ${dots}
  </svg>`;
}

const barCell = (rate, cls = '') => `
  <div style="display:flex;align-items:center;gap:8px;justify-content:flex-end">
    <span class="mono">${pct(rate)}</span>
    <div class="bar ${cls}"><i style="width:${Math.max(0, Math.min(1, Number(rate) || 0)) * 100}%"></i></div>
  </div>`;

const chip = (text, cls = '') => `<span class="tag ${cls}">${esc(text)}</span>`;

const loading = () => `<div class="loading">Cargando…</div>`;
const empty = (msg) => `<p class="empty">${esc(msg)}</p>`;
const errorBox = (msg) => `<div class="error-box">${esc(msg)}</div>`;

/* --------------------------- vistas --------------------------- */
const state = { season: null, gender: 'men', obstacle: '', minN: 3, order: 'land_rate', athleteQuery: '' };

async function viewResumen(root) {
  root.innerHTML = loading();
  const [meta, rank, cons, tricks] = await Promise.all([
    api('/v1/meta'),
    api(`/v1/metrics/rankings?limit=10&gender=${state.gender}`).catch(() => null),
    api('/v1/analytics/consistency'),
    api(`/v1/tricks/leaderboard?min_n=${state.minN}&limit=10`).catch(() => null),
  ]);

  const m = meta.data;
  const byMode = cons.data.by_mode ?? [];
  const overall = cons.data.overall ?? {};

  const kpis = [
    ['Eventos', int(m.events), m.coverage],
    ['Competencias', int(m.contests), `${int(m.rounds)} rondas`],
    ['Intentos', int(m.attempts), `${int(m.judge_scores)} notas de juez`],
    ['Tasa de acierto', pct(overall.land_rate), `${int(overall.landed)} de ${int(overall.attempts)}`],
    ['Trucos etiquetados', int(m.tagged_attempts), `${int(m.video_trick_mentions)} menciones`],
    ['Transcripciones', int(m.transcripts), `${int(m.events_with_transcript)} eventos`],
  ];

  const rankRows = (rank?.data ?? [])
    .map(
      (r, i) => `<tr>
        <td class="mono">${i + 1}</td>
        <td>${esc(r.full_name)}<div class="meta dim">${esc(r.country ?? '')}</div></td>
        <td class="r mono">${dec(r.value, 3)}</td>
        <td class="r mono dim">${r.ci_low != null ? `${dec(r.ci_low, 2)}–${dec(r.ci_high, 2)}` : '—'}</td>
        <td class="r mono dim">${int(r.n)}</td>
      </tr>`,
    )
    .join('');

  const modeRows = byMode
    .map(
      (r) => `<tr>
        <td>${esc(r.mode === 'best_trick' ? 'Best trick' : 'Línea')}</td>
        <td class="r mono">${int(r.attempts)}</td>
        <td class="r mono">${int(r.landed)}</td>
        <td class="r" style="width:38%">${barCell(r.land_rate)}</td>
      </tr>`,
    )
    .join('');

  const attemptNo = (cons.data.by_mode_attempt_no ?? [])
    .filter((r) => r.mode === 'best_trick')
    .map((r) => ({ label: `${r.attempt_no}º`, value: r.land_rate }));

  const trickRows = (tricks?.data ?? [])
    .map(
      (t) => `<tr>
        <td>${esc(t.trick)}</td>
        <td>${chip(t.obstacle)}</td>
        <td class="r mono">${int(t.n)}</td>
        <td class="r" style="width:34%">${barCell(t.land_rate)}</td>
        <td class="r mono">${dec(t.avg_points_landed)}</td>
      </tr>`,
    )
    .join('');

  root.innerHTML = `
    <div class="kpis">
      ${kpis.map(([label, value, sub]) => `<div class="kpi"><div class="label">${esc(label)}</div><div class="value">${value}</div><div class="sub">${esc(sub ?? '')}</div></div>`).join('')}
    </div>

    <div class="grid grid-2">
      <section class="card">
        <div class="card-head">
          <h3>Ranking Plackett-Luce</h3>
          <div class="filters" style="margin:0">
            <button class="chip" data-gender="men" aria-pressed="${state.gender === 'men'}">Masculino</button>
            <button class="chip" data-gender="women" aria-pressed="${state.gender === 'women'}">Femenino</button>
          </div>
        </div>
        ${rankRows ? `<table><thead><tr><th>#</th><th>Atleta</th><th class="r">Rating</th><th class="r">IC 95%</th><th class="r">n</th></tr></thead><tbody>${rankRows}</tbody></table>` : empty('Sin ratings para este género.')}
        <p class="hint" style="margin-top:10px">Separado por género y experimental hasta superar el backtest 2026.</p>
      </section>

      <section class="card">
        <div class="card-head"><h3>Consistencia por modalidad</h3><span class="hint">${int(overall.attempts)} intentos</span></div>
        <table><thead><tr><th>Modalidad</th><th class="r">Intentos</th><th class="r">Aterrizados</th><th class="r">Tasa</th></tr></thead><tbody>${modeRows}</tbody></table>
        <div class="card-head" style="margin-top:18px"><h3>Tasa en best trick por número de intento</h3></div>
        ${lineChart(attemptNo, { width: 560, height: 170 })}
      </section>
    </div>

    <section class="card" style="margin-top:12px">
      <div class="card-head"><h3>Trucos con mejor tasa de acierto</h3><span class="hint">mínimo ${state.minN} muestras</span></div>
      ${trickRows ? `<table><thead><tr><th>Truco</th><th>Obstáculo</th><th class="r">n</th><th class="r">Acierto</th><th class="r">Puntos</th></tr></thead><tbody>${trickRows}</tbody></table>` : empty('Aún no hay trucos con suficientes muestras.')}
    </section>
  `;

  $$('[data-gender]', root).forEach((btn) =>
    btn.addEventListener('click', () => {
      state.gender = btn.dataset.gender;
      render();
    }),
  );
}

/* --------------------------- atletas --------------------------- */
let athleteIndex = null;

async function loadAthletes() {
  if (athleteIndex) return athleteIndex;
  const pages = await Promise.all([0, 100, 200, 300].map((offset) => api(`/v1/athletes?limit=100&offset=${offset}`).catch(() => null)));
  athleteIndex = pages.flatMap((p) => p?.data ?? []);
  return athleteIndex;
}

async function viewAtletas(root, id) {
  if (id) return viewAtleta(root, id);

  root.innerHTML = loading();
  const all = await loadAthletes();
  const list = all
    .filter((a) => a.full_name.toLowerCase().includes(state.athleteQuery.toLowerCase()))
    .slice(0, 60);

  root.innerHTML = `
    <div class="filters">
      <input class="input" id="athleteSearch" type="search" placeholder="Buscar atleta por nombre" value="${esc(state.athleteQuery)}" aria-label="Buscar atleta">
    </div>
    <section class="card">
      <div class="card-head"><h3>${int(all.length)} atletas</h3><span class="hint">${int(list.length)} en pantalla</span></div>
      <div class="list">
        ${list
          .map(
            (a) => `<a class="list-row" href="#/atletas/${encodeURIComponent(a.id)}">
              <div class="grow">
                <div class="name">${esc(a.full_name)}</div>
                <div class="meta">${esc(a.country ?? '')}${a.stance ? ` · ${esc(a.stance)}` : ''}${a.dob ? ` · ${date(a.dob)}` : ''}</div>
              </div>
              <span class="tag">${int(a.source_records)} registros</span>
            </a>`,
          )
          .join('') || empty('Ningún atleta coincide.')}
      </div>
    </section>
  `;

  $('#athleteSearch', root).addEventListener('input', (e) => {
    state.athleteQuery = e.target.value;
    const filtered = all.filter((a) => a.full_name.toLowerCase().includes(state.athleteQuery.toLowerCase())).slice(0, 60);
    $('.list', root).innerHTML =
      filtered
        .map(
          (a) => `<a class="list-row" href="#/atletas/${encodeURIComponent(a.id)}">
            <div class="grow"><div class="name">${esc(a.full_name)}</div>
            <div class="meta">${esc(a.country ?? '')}${a.stance ? ` · ${esc(a.stance)}` : ''}</div></div>
            <span class="tag">${int(a.source_records)}</span></a>`,
        )
        .join('') || empty('Ningún atleta coincide.');
  });
}

async function viewAtleta(root, id) {
  root.innerHTML = loading();
  const [profile, consistency, attempts] = await Promise.all([
    api(`/v1/athletes/${encodeURIComponent(id)}`),
    api(`/v1/athletes/${encodeURIComponent(id)}/consistency`).catch(() => null),
    api(`/v1/athletes/${encodeURIComponent(id)}/attempts?limit=100`).catch(() => null),
  ]);

  const p = profile.data;
  const c = consistency?.data ?? null;
  const rows = attempts?.data ?? [];

  const attemptRows = rows
    .map(
      (a) => `<tr class="click" data-attempt="${esc(a.id)}">
        <td class="mono">${esc(a.season ?? '')}</td>
        <td>${esc(a.round_name ?? '')}</td>
        <td>${a.mode === 'best_trick' ? chip('best trick') : chip('línea')}</td>
        <td class="mono r">${int(a.attempt_no)}</td>
        <td>${a.made ? chip('hecho', 'good') : chip('fallo', 'bad')}</td>
        <td class="r mono">${dec(a.points)}</td>
        <td>${(a.tricks ?? []).map((t) => chip(t.trick)).join(' ') || '<span class="dim">—</span>'}</td>
      </tr>`,
    )
    .join('');

  root.innerHTML = `
    <p style="margin-bottom:14px"><a class="muted" href="#/atletas">← Todos los atletas</a></p>
    <div class="kpis">
      <div class="kpi"><div class="label">Edad</div><div class="value">${p.age ?? '—'}</div><div class="sub">${esc(date(p.dob))}</div></div>
      <div class="kpi"><div class="label">País</div><div class="value" style="font-size:1.1rem">${esc(p.country ?? '—')}</div><div class="sub">${esc(p.hometown ?? '')}</div></div>
      <div class="kpi"><div class="label">Stance</div><div class="value" style="font-size:1.1rem">${esc(p.stance ?? '—')}</div><div class="sub">${esc(p.sponsor ?? '')}</div></div>
      <div class="kpi"><div class="label">Torneos</div><div class="value">${int(p.career?.contests)}</div><div class="sub">${int(p.career?.wins)} victorias</div></div>
      <div class="kpi"><div class="label">Podios</div><div class="value">${int(p.career?.podiums)}</div><div class="sub">${int(p.career?.seconds)} segundos · ${int(p.career?.thirds)} terceros</div></div>
      <div class="kpi"><div class="label">Acierto</div><div class="value">${pct(c?.overall?.land_rate)}</div><div class="sub">${int(c?.overall?.landed)} de ${int(c?.overall?.attempts)} intentos</div></div>
    </div>

    <div class="grid grid-2">
      <section class="card">
        <div class="card-head"><h3>Consistencia</h3><span class="hint">made = is_valid oficial</span></div>
        <table><thead><tr><th>Modalidad</th><th class="r">Intentos</th><th class="r">Aterrizados</th><th class="r">Tasa</th></tr></thead><tbody>
          ${(c?.by_mode ?? [])
            .map(
              (r) => `<tr><td>${r.key === 'best_trick' ? 'Best trick' : 'Línea'}</td>
              <td class="r mono">${int(r.attempts)}</td><td class="r mono">${int(r.landed)}</td>
              <td class="r" style="width:40%">${barCell(r.land_rate)}</td></tr>`,
            )
            .join('')}
        </tbody></table>
        <div class="card-head" style="margin-top:18px"><h3>Por temporada</h3></div>
        ${lineChart((c?.by_season ?? []).slice().reverse().map((r) => ({ label: r.key, value: r.land_rate })), { width: 520, height: 160 })}
      </section>

      <section class="card">
        <div class="card-head"><h3>Victorias</h3><span class="hint">${(p.wins ?? []).length}</span></div>
        ${(p.wins ?? []).length
          ? `<div class="list">${p.wins
              .map(
                (w) => `<div class="list-row"><div class="grow"><div class="name">${esc(w.event_name)}</div>
                  <div class="meta">${esc(w.gender ?? '')} · temporada ${esc(w.season)}</div></div>
                  <span class="tag accent mono">${dec(w.total)}</span></div>`,
              )
              .join('')}</div>`
          : empty('Sin victorias registradas.')}
      </section>
    </div>

    <section class="card" style="margin-top:12px">
      <div class="card-head"><h3>Intentos</h3><span class="hint">${int(rows.length)} más recientes</span></div>
      ${attemptRows
        ? `<table><thead><tr><th>Año</th><th>Ronda</th><th>Modalidad</th><th class="r">Intento</th><th>Resultado</th><th class="r">Puntos</th><th>Trucos</th></tr></thead><tbody>${attemptRows}</tbody></table>`
        : empty('Sin intentos.')}
      <div id="attemptDetail"></div>
    </section>
  `;

  const attemptById = new Map(rows.map((a) => [a.id, a]));
  $$('tr[data-attempt]', root).forEach((tr) =>
    tr.addEventListener('click', async () => {
      const box = $('#attemptDetail', root);
      box.innerHTML = loading();
      try {
        const attempt = attemptById.get(tr.dataset.attempt);
        const scores = attempt?.scores?.length
          ? attempt.scores
          : (await api(`/v1/attempts/${encodeURIComponent(tr.dataset.attempt)}/scores`)).data;
        box.innerHTML = `<div class="card" style="margin-top:12px;border-color:var(--line)">
          <div class="card-head"><h3>Notas del intento</h3><span class="hint">${scores.length} jueces</span></div>
          <div class="filters" style="margin:0">
            ${scores
              .map(
                (s) => `<span class="tag ${s.discarded ? 'bad' : 'good'}">${esc(s.judge)} · ${dec(s.score, 2)}${s.discarded ? ' · descartada' : ''}</span>`,
              )
              .join('')}
          </div>
        </div>`;
      } catch {
        box.innerHTML = '';
      }
    }),
  );
}

/* --------------------------- trucos --------------------------- */
async function viewTrucos(root) {
  root.innerHTML = loading();
  const obstacles = ['', 'ledge', 'rail', 'edge', 'gap', 'flat_or_gap', 'transition', 'manual_pad', 'flat'];
  const query = `/v1/tricks/leaderboard?min_n=${state.minN}&limit=100${state.obstacle ? `&obstacle=${state.obstacle}` : ''}`;
  const res = await api(query).catch(() => ({ data: [] }));
  const rows = res.data ?? [];

  const sorted = rows.slice().sort((a, b) => {
    if (state.order === 'n') return b.n - a.n;
    if (state.order === 'points') return (b.avg_points_landed ?? 0) - (a.avg_points_landed ?? 0);
    return (b.land_rate ?? 0) - (a.land_rate ?? 0);
  });

  root.innerHTML = `
    <div class="filters">
      <select class="select" id="obstacle">
        ${obstacles.map((o) => `<option value="${o}" ${state.obstacle === o ? 'selected' : ''}>${o || 'Todos los obstáculos'}</option>`).join('')}
      </select>
      <select class="select" id="minN">
        ${[2, 3, 5, 10].map((n) => `<option value="${n}" ${state.minN === n ? 'selected' : ''}>mínimo ${n} muestras</option>`).join('')}
      </select>
      <select class="select" id="order">
        <option value="land_rate" ${state.order === 'land_rate' ? 'selected' : ''}>Ordenar por tasa de acierto</option>
        <option value="points" ${state.order === 'points' ? 'selected' : ''}>Ordenar por puntos</option>
        <option value="n" ${state.order === 'n' ? 'selected' : ''}>Ordenar por muestras</option>
      </select>
    </div>

    <section class="card">
      <div class="card-head"><h3>${int(sorted.length)} trucos</h3><span class="hint">nombres desde narración, confianza 0,30</span></div>
      ${sorted.length
        ? `<table><thead><tr><th>Truco</th><th>Obstáculo</th><th class="r">n</th><th class="r">Hechos</th><th class="r">Fallos</th><th class="r">Acierto</th><th class="r">Puntos</th></tr></thead><tbody>
          ${sorted
            .map(
              (t) => `<tr><td>${esc(t.trick)}</td><td>${chip(t.obstacle)}</td>
              <td class="r mono">${int(t.n)}</td><td class="r mono">${int(t.landed)}</td><td class="r mono dim">${int(t.missed)}</td>
              <td class="r" style="width:26%">${barCell(t.land_rate)}</td>
              <td class="r mono">${dec(t.avg_points_landed)}</td></tr>`,
            )
            .join('')}
        </tbody></table>`
        : empty('Ningún truco cumple el filtro.')}
      <p class="hint" style="margin-top:12px">Los puntos se calculan solo sobre intentos aterrizados; los fallos suelen puntuar 0.</p>
    </section>
  `;

  $('#obstacle', root).addEventListener('change', (e) => { state.obstacle = e.target.value; render(); });
  $('#minN', root).addEventListener('change', (e) => { state.minN = Number(e.target.value); render(); });
  $('#order', root).addEventListener('change', (e) => { state.order = e.target.value; render(); });
}

/* --------------------------- eventos --------------------------- */
async function viewEventos(root, eventId) {
  if (eventId) return viewEvento(root, eventId);

  root.innerHTML = loading();
  const [seasons, events] = await Promise.all([api('/v1/seasons'), api('/v1/events?limit=100')]);
  const all = events.data ?? [];
  const list = state.season ? all.filter((e) => e.season === state.season) : all;

  root.innerHTML = `
    <div class="filters">
      <button class="chip" data-season="" aria-pressed="${state.season === null}">Todas</button>
      ${(seasons.data ?? [])
        .map((s) => `<button class="chip" data-season="${s.season}" aria-pressed="${state.season === s.season}">${s.season}</button>`)
        .join('')}
    </div>
    <section class="card">
      <div class="card-head"><h3>${int(list.length)} eventos</h3><span class="hint">${int(all.length)} en total</span></div>
      <div class="list">
        ${list
          .map(
            (e) => `<a class="list-row" href="#/eventos/${encodeURIComponent(e.id)}">
              <span class="tag mono">${e.season}</span>
              <div class="grow"><div class="name">${esc(e.name)}</div>
              <div class="meta">${esc(e.city ?? '')}${e.country ? `, ${esc(e.country)}` : ''} · ${esc(date(e.starts_at))}</div></div>
              <span class="tag">${int(e.athletes)} atletas</span>
            </a>`,
          )
          .join('') || empty('Sin eventos para esa temporada.')}
      </div>
    </section>
  `;

  $$('[data-season]', root).forEach((btn) =>
    btn.addEventListener('click', () => {
      state.season = btn.dataset.season ? Number(btn.dataset.season) : null;
      render();
    }),
  );
}

async function viewEvento(root, id) {
  root.innerHTML = loading();
  const [event, results] = await Promise.all([
    api(`/v1/events/${encodeURIComponent(id)}`),
    api(`/v1/events/${encodeURIComponent(id)}/results`).catch(() => null),
  ]);

  const e = event.data;
  const contests = e.contests ?? [];
  const rows = results?.data ?? [];

  const contestBlocks = contests
    .map((c) => {
      const top = rows.filter((r) => r.contest_id === c.id).slice(0, 8);
      return `<details class="card" data-contest="${esc(c.id)}" style="margin-bottom:10px">
        <summary style="cursor:pointer;display:flex;justify-content:space-between;gap:10px;align-items:baseline">
          <span><b>${esc(c.name ?? c.id)}</b> ${chip(c.gender ?? '')}</span>
          <span class="hint">${int(c.rounds)} rondas · ${int(top.length)} en top</span>
        </summary>
        <div style="margin-top:14px">
          ${top.length
            ? `<table><thead><tr><th>#</th><th>Atleta</th><th class="r">Total</th><th>Ronda</th></tr></thead><tbody>
                ${top
                  .map(
                    (r) => `<tr><td class="mono">${r.rank ?? '—'}</td><td>${esc(r.full_name)}<span class="dim"> · ${esc(r.country ?? '')}</span></td>
                    <td class="r mono">${dec(r.total)}</td><td class="dim">${esc(r.round_name ?? '')}</td></tr>`,
                  )
                  .join('')}
              </tbody></table>`
            : empty('Sin resultados.')}
          <div class="filters" style="margin-top:14px">
            <button class="btn btn-sm" data-rounds="${esc(c.id)}">Ver rondas</button>
          </div>
          <div data-rounds-box="${esc(c.id)}"></div>
        </div>
      </details>`;
    })
    .join('');

  root.innerHTML = `
    <p style="margin-bottom:14px"><a class="muted" href="#/eventos">← Todos los eventos</a></p>
    <div class="kpis">
      <div class="kpi"><div class="label">Temporada</div><div class="value">${e.season}</div><div class="sub">${esc(e.series ?? '')}</div></div>
      <div class="kpi"><div class="label">Sede</div><div class="value" style="font-size:1.05rem">${esc(e.city ?? '—')}</div><div class="sub">${esc(e.country ?? '')}</div></div>
      <div class="kpi"><div class="label">Atletas</div><div class="value">${int(e.athletes)}</div><div class="sub">${int(contests.length)} competencias</div></div>
      <div class="kpi"><div class="label">Total medio</div><div class="value">${dec(e.avg_total)}</div><div class="sub">mejor ${dec(e.best_total)}</div></div>
      <div class="kpi"><div class="label">Inicio</div><div class="value" style="font-size:1rem">${esc(date(e.starts_at))}</div><div class="sub">${esc(date(e.ends_at))}</div></div>
    </div>
    ${contestBlocks || empty('Este evento no tiene competencias.')}
  `;

  $$('[data-rounds]', root).forEach((btn) =>
    btn.addEventListener('click', async () => {
      const contestId = btn.dataset.rounds;
      const box = $(`[data-rounds-box="${CSS.escape(contestId)}"]`, root);
      box.innerHTML = loading();
      try {
        const { data } = await api(`/v1/contests/${encodeURIComponent(contestId)}/rounds`);
        box.innerHTML = `<table><thead><tr><th>Ronda</th><th class="r">Resultados</th><th class="r">Runs</th><th class="r">Corte</th><th></th></tr></thead><tbody>
          ${data
            .map(
              (r) => `<tr><td>${esc(r.name ?? r.id)}</td><td class="r mono">${int(r.results)}</td>
              <td class="r mono">${int(r.number_of_runs)}</td><td class="r mono">${r.cut ?? '—'}</td>
              <td class="r"><button class="btn btn-sm" data-results="${esc(r.id)}">Resultados</button></td></tr>`,
            )
            .join('')}
        </tbody></table>
        <div data-results-box="${esc(contestId)}"></div>`;
        $$('[data-results]', box).forEach((b) =>
          b.addEventListener('click', async () => {
            const out = $(`[data-results-box="${CSS.escape(contestId)}"]`, box);
            out.innerHTML = loading();
            const { data: rs } = await api(`/v1/rounds/${encodeURIComponent(b.dataset.results)}/results`).catch(() => ({ data: [] }));
            out.innerHTML = rs.length
              ? `<table style="margin-top:10px"><thead><tr><th>#</th><th>Atleta</th><th class="r">Total</th><th class="r">Salida</th><th></th></tr></thead><tbody>
                  ${rs
                    .map(
                      (r) => `<tr><td class="mono">${r.rank ?? '—'}</td><td>${esc(r.full_name)}</td>
                      <td class="r mono">${dec(r.total)}</td><td class="r mono dim">${r.start_order ?? '—'}</td>
                      <td class="r"><button class="btn btn-sm" data-attempts="${esc(r.id)}">Intentos</button></td></tr>`,
                    )
                    .join('')}
                  </tbody></table>
                  <div data-attempts-box></div>`
              : empty('Sin resultados en esta ronda.');

            $$('[data-attempts]', out).forEach((ab) =>
              ab.addEventListener('click', async () => {
                const box2 = $('[data-attempts-box]', out);
                box2.innerHTML = loading();
                const { data: attempts } = await api(`/v1/results/${encodeURIComponent(ab.dataset.attempts)}/attempts`).catch(() => ({ data: [] }));
                box2.innerHTML = attempts.length
                  ? `<table style="margin-top:10px"><thead><tr><th>Intento</th><th>Modalidad</th><th>Resultado</th><th class="r">Puntos</th><th>Jueces</th><th>Trucos</th></tr></thead><tbody>
                      ${attempts
                        .map(
                          (a) => `<tr>
                            <td class="mono">${esc(a.label ?? a.seq)}</td>
                            <td>${a.mode === 'best_trick' ? chip('best trick') : chip('línea')}</td>
                            <td>${a.is_valid ? chip('hecho', 'good') : chip('fallo', 'bad')}</td>
                            <td class="r mono">${dec(a.points)}</td>
                            <td class="mono dim">${(a.scores ?? []).map((s) => `${esc(s.judge)}:${dec(s.score, 1)}${s.discarded ? '×' : ''}`).join(' ') || '—'}</td>
                            <td>${(a.tricks ?? []).map((t) => chip(t.trick)).join(' ') || '<span class="dim">—</span>'}</td>
                          </tr>`,
                        )
                        .join('')}
                    </tbody></table>`
                  : empty('Sin intentos.');
              }),
            );
          }),
        );
      } catch (err) {
        box.innerHTML = errorBox(err.message);
      }
    }),
  );
}

/* -------------------------- analítica -------------------------- */
async function viewAnalitica(root) {
  root.innerHTML = loading();
  const recent = await api('/v1/events?limit=1').catch(() => null);
  const eventId = recent?.data?.[0]?.id;

  const [order, sponsors, panels, cons] = await Promise.all([
    api('/v1/analytics/order-effect').catch(() => null),
    api('/v1/analytics/sponsors?min_n=3&limit=20').catch(() => null),
    eventId ? api(`/v1/panels?event_id=${encodeURIComponent(eventId)}`).catch(() => null) : Promise.resolve(null),
    api('/v1/analytics/consistency').catch(() => null),
  ]);

  const o = order?.data;
  const judgeRows = (panels?.data?.judges ?? [])
    .map(
      (j) => `<tr><td class="mono">${esc(j.judge_code)}</td>
        <td class="r mono">${dec(j.severity_offset, 3)}</td>
        <td class="r mono">${dec(j.se, 2)}</td>
        <td class="r mono">${dec(j.fit, 2)}</td>
        <td class="r mono dim">${int(j.n)}</td></tr>`,
    )
    .join('');

  const seasonSeries = (cons?.data?.by_season ?? [])
    .slice()
    .sort((a, b) => Number(a.key) - Number(b.key))
    .map((r) => ({ label: r.key, value: r.land_rate }));

  root.innerHTML = `
    <div class="grid grid-2">
      <section class="card">
        <div class="card-head"><h3>Efecto del orden de salida</h3><span class="hint">${int(o?.n)} observaciones</span></div>
        ${o
          ? `<dl class="kv">
              <div><dt>Corr. orden ↔ total</dt><dd>${dec(o.corr_order_total, 3)}</dd></div>
              <div><dt>Corr. orden ↔ puesto</dt><dd>${dec(o.corr_order_rank, 3)}</dd></div>
              <div><dt>Total 1.º–3.º</dt><dd>${dec(o.avg_first_three)}</dd></div>
              <div><dt>Total resto</dt><dd>${dec(o.avg_rest)}</dd></div>
              <div><dt>Puesto 1.º–3.º</dt><dd>${dec(o.rank_first_three)}</dd></div>
              <div><dt>Puesto resto</dt><dd>${dec(o.rank_rest)}</dd></div>
            </dl>
            <p class="hint" style="margin-top:12px">El orden se asigna, no se sortea. Los primeros salen con mejor puesto medio y menor puntaje: eso es siembra, no ventaja causal.</p>`
          : empty('Sin datos de orden.')}
      </section>

      <section class="card">
        <div class="card-head"><h3>Consistencia por temporada</h3><span class="hint">tasa de acierto</span></div>
        ${lineChart(seasonSeries, { width: 560, height: 200 })}
      </section>
    </div>

    <div class="grid grid-2" style="margin-top:12px">
      <section class="card">
        <div class="card-head"><h3>Patrocinadores</h3><span class="hint">asociación, no causa</span></div>
        ${(sponsors?.data ?? []).length
          ? `<table><thead><tr><th>Marca</th><th class="r">Atletas</th><th class="r">Victorias</th><th class="r">Podios</th><th class="r">Puesto medio</th></tr></thead><tbody>
              ${sponsors.data
                .map(
                  (s) => `<tr><td>${esc(s.sponsor)}</td><td class="r mono">${int(s.athletes)}</td>
                  <td class="r mono">${int(s.wins)}</td><td class="r mono">${int(s.podiums)}</td><td class="r mono">${dec(s.avg_rank)}</td></tr>`,
                )
                .join('')}
            </tbody></table>`
          : empty('Sin datos de patrocinio.')}
      </section>

      <section class="card">
        <div class="card-head"><h3>Panel de jueces</h3><span class="hint">${esc(eventId ?? '')}</span></div>
        ${judgeRows
          ? `<table><thead><tr><th>Juez</th><th class="r">Severidad</th><th class="r">SE</th><th class="r">Ajuste</th><th class="r">n</th></tr></thead><tbody>${judgeRows}</tbody></table>
             <p class="hint" style="margin-top:12px">J1–J5 son posiciones, no personas estables entre eventos. No agregar cross-evento.</p>`
          : empty('Sin panel para el evento más reciente.')}
      </section>
    </div>
  `;
}

/* ----------------------------- API ----------------------------- */
const ENDPOINTS = [
  ['GET', '/v1/meta', 'Cobertura, conteos y límites del corpus'],
  ['GET', '/v1/seasons', 'Temporadas con número de eventos'],
  ['GET', '/v1/events', 'Eventos, filtrable por limit y offset'],
  ['GET', '/v1/events/{id}', 'Evento con sus competencias'],
  ['GET', '/v1/events/{id}/results', 'Resultados por competencia y género'],
  ['GET', '/v1/events/{id}/videos', 'Videos asociados con duración y capítulos'],
  ['GET', '/v1/events/{id}/video-log', 'Trucos mencionados en la narración'],
  ['GET', '/v1/contests/{id}/leaderboard', 'Clasificación de la competencia'],
  ['GET', '/v1/contests/{id}/rounds', 'Rondas de la competencia'],
  ['GET', '/v1/contests/{id}/prizes', 'Premios en dinero'],
  ['GET', '/v1/rounds/{id}', 'Ronda con reglas y estado'],
  ['GET', '/v1/rounds/{id}/entries', 'Inscripciones con orden, bib y seed'],
  ['GET', '/v1/rounds/{id}/results', 'Resultados de la ronda'],
  ['GET', '/v1/results/{id}', 'Resultado de un atleta en una ronda'],
  ['GET', '/v1/results/{id}/attempts', 'Intentos con notas de juez y trucos'],
  ['GET', '/v1/attempts/{id}/scores', 'Las cinco notas del intento'],
  ['GET', '/v1/attempts/{id}/tricks', 'Truco, obstáculo, familia y si se hizo'],
  ['GET', '/v1/athletes', 'Atletas paginados'],
  ['GET', '/v1/athletes/{id}', 'Perfil con carrera y consistencia'],
  ['GET', '/v1/athletes/{id}/results', 'Resultados del atleta'],
  ['GET', '/v1/athletes/{id}/attempts', 'Intentos con trucos y resultado'],
  ['GET', '/v1/athletes/{id}/consistency', 'Tasa de acierto por modalidad y temporada'],
  ['GET', '/v1/athletes/{id}/metrics', 'Métricas calculadas del atleta'],
  ['GET', '/v1/tricks/leaderboard', 'Trucos por acierto, puntos y obstáculo'],
  ['GET', '/v1/metrics/rankings', 'Ranking Plackett-Luce por género'],
  ['GET', '/v1/metrics/definitions', 'Definición de cada métrica'],
  ['GET', '/v1/metrics', 'Valores de métricas'],
  ['GET', '/v1/panels', 'Severidad y desacuerdo del panel'],
  ['GET', '/v1/analytics/order-effect', 'Correlación entre orden de salida y resultado'],
  ['GET', '/v1/analytics/sponsors', 'Victorias y podios por marca'],
  ['GET', '/v1/analytics/consistency', 'Acierto global por modalidad e intento'],
  ['GET', '/v1/videos/{id}', 'Metadatos del video'],
];

const QUERIES = [
  ['¿Quién aterriza más?', '/v1/athletes/{id}/consistency'],
  ['¿Qué truco falla más?', '/v1/tricks/leaderboard?min_n=5'],
  ['¿Cómo puntúa el panel?', '/v1/results/{id}/attempts'],
  ['¿Qué se hizo en cada intento?', '/v1/attempts/{id}/tricks'],
  ['¿Influye salir primero?', '/v1/analytics/order-effect'],
  ['¿Cuánto gana cada marca?', '/v1/analytics/sponsors'],
];

const FAQ = [
  [
    '¿Por qué el tablero es gratis y la API de pago?',
    'El tablero es la prueba: si el dato te sirve, lo integras con la API en vez de scrapear archivos. La API añade paginación, filtros, sincronización cada 6 horas y una respuesta estable para tu producto.',
  ],
  [
    '¿Cuántas llamadas gratis tengo?',
    'Mil por día en el plan gratuito, sin tarjeta. El límite lo aplica RapidAPI y es diario: se reinicia a medianoche UTC.',
  ],
  [
    '¿Cómo autentico una llamada?',
    'Dos cabeceras: <code>x-rapidapi-key</code> con tu clave y <code>x-rapidapi-host: sls-sabermetrics.p.rapidapi.com</code>. Nada más.',
  ],
  [
    '¿Los trucos son oficiales?',
    'No. Los nombres vienen de alinear la narración del video con el intento, con <code>confidence 0.30</code> y método <code>transcript_order</code>. Los resultados, intentos y notas de juez sí son de la fuente oficial.',
  ],
  [
    '¿Qué significa "intento" frente a "fallo"?',
    'Un intento es un tiro. <code>made</code> y <code>missed</code> salen de <code>is_valid</code> de la fuente. En una línea, una caída invalida el intento completo aunque se hicieran trucos antes.',
  ],
  [
    '¿Por qué faltan eventos?',
    'La cobertura es 2018–2026 en datos atómicos. 2010–2017 y 2020 son solo podios. <code>/v1/meta</code> declara la cobertura exacta y los campos ausentes.',
  ],
  [
    '¿Puedo usar los datos comercialmente?',
    'Los resultados son datos deportivos de la fuente oficial. Los nombres de truco son inferencia nuestra. Revisa los términos de RapidAPI y cita la fuente.',
  ],
  [
    '¿Hay límite de páginas?',
    'Sí: <code>limit</code> máximo 100 y <code>offset</code> para paginar. Cada página es una llamada.',
  ],
  [
    '¿Los ratings son definitivos?',
    'No. Son Plackett-Luce separados por género, con contracción y bootstrap. Siguen marcados como experimentales hasta pasar el backtest de 2026.',
  ],
];

function viewApi(root) {
  root.innerHTML = `
    <div class="grid grid-2">
      <section class="card">
        <div class="card-head"><h3>Empezar</h3><span class="hint">1.000 llamadas gratis al día</span></div>
        <p class="muted" style="font-size:.86rem;margin-bottom:12px">
          Suscríbete al plan gratuito en RapidAPI, copia tu clave y haz la primera llamada.
        </p>
        <pre class="mono" style="background:var(--surface-2);padding:14px;border-radius:9px;overflow:auto;font-size:.76rem;line-height:1.7">curl "https://sls-sabermetrics.p.rapidapi.com/v1/meta" \\
  -H "x-rapidapi-key: TU_CLAVE" \\
  -H "x-rapidapi-host: sls-sabermetrics.p.rapidapi.com"</pre>
        <p style="margin-top:14px">
          <a class="btn btn-primary" href="${RAPIDAPI_URL}" target="_blank" rel="noopener">Abrir en RapidAPI</a>
        </p>
      </section>

      <section class="card">
        <div class="card-head"><h3>Formato de respuesta</h3></div>
        <pre class="mono" style="background:var(--surface-2);padding:14px;border-radius:9px;overflow:auto;font-size:.76rem;line-height:1.7">{
  "data": { },
  "meta": {
    "as_of": "2026-11-27T15:58:00Z",
    "count": 44
  }
}</pre>
        <p class="hint" style="margin-top:12px">
          Todos los errores usan <code>application/problem+json</code> con <code>title</code>, <code>status</code> y <code>detail</code>.
        </p>
      </section>
    </div>

    <section class="card" style="margin-top:12px">
      <div class="card-head"><h3>Endpoints</h3><span class="hint">${ENDPOINTS.length} rutas</span></div>
      <div class="endpoint-list">
        ${ENDPOINTS.map(
          ([verb, path, desc]) => `<div class="endpoint"><span class="verb">${verb}</span><span class="path">${esc(path)}</span><span class="desc">${esc(desc)}</span></div>`,
        ).join('')}
      </div>
    </section>

    <section class="card" style="margin-top:12px">
      <div class="card-head"><h3>Preguntas frecuentes</h3></div>
      <div class="faq">
        ${FAQ.map(([q, a], i) => `<details ${i === 0 ? 'open' : ''}><summary>${esc(q)}</summary><p>${a}</p></details>`).join('')}
      </div>
    </section>
  `;
}

/* ---------------------------- router --------------------------- */
const ROUTES = [
  ['resumen', 'Resumen', viewResumen],
  ['atletas', 'Atletas', viewAtletas],
  ['trucos', 'Trucos', viewTrucos],
  ['eventos', 'Eventos', viewEventos],
  ['analitica', 'Analítica', viewAnalitica],
  ['api', 'API', viewApi],
];

const TITLES = Object.fromEntries(ROUTES.map(([key, label]) => [key, label]));
const SUBTITLES = {
  resumen: 'Estado del corpus, ranking y consistencia global.',
  atletas: 'Perfil, carrera y tasa de acierto por atleta.',
  trucos: 'Acierto y puntos por truco y obstáculo.',
  eventos: 'Temporadas, competencias, rondas e intentos.',
  analitica: 'Orden de salida, panel de jueces y patrocinios.',
  api: 'Catálogo de rutas y guía del free tier.',
};

let currentView = null;

async function render() {
  const nav = $('#nav');
  nav.hidden = false;
  nav.innerHTML = ROUTES.map(
    ([key, label]) => `<a href="#/${key}" ${currentView === key ? 'aria-current="page"' : ''}>${label}</a>`,
  ).join('');

  const hash = location.hash.replace(/^#\/?/, '');
  const [key, ...rest] = hash.split('/');
  const route = ROUTES.find(([k]) => k === key) ?? ROUTES[0];

  currentView = route[0];
  $('#viewTitle').textContent = TITLES[route[0]];
  $('#viewSub').textContent = SUBTITLES[route[0]] ?? '';
  $$('#nav a').forEach((a) => {
    if (a.getAttribute('href') === `#/${route[0]}`) a.setAttribute('aria-current', 'page');
    else a.removeAttribute('aria-current');
  });

  const root = $('#view');
  root.innerHTML = loading();
  try {
    await route[2](root, rest.join('/') || undefined);
    $('#dashMeta').textContent = hasKey()
      ? `api · ${new Date().toISOString().slice(0, 16).replace('T', ' ')} UTC`
      : `datos al ${date(corpusAsOf)}`;
  } catch (err) {
    if (err?.locked) {
      root.innerHTML = `<section class="card" style="text-align:center;padding:44px 24px">
        <h3 style="font-size:1.1rem">${esc(err.message)}</h3>
        <p class="muted" style="margin:10px 0 20px;font-size:.86rem">
          El tablero sirve el corpus completo desde archivos estáticos. Este recurso no está
          en la copia publicada; la API lo entrega al instante.
        </p>
        <a class="btn btn-primary" href="${RAPIDAPI_URL}" target="_blank" rel="noopener">Ver la API</a>
      </section>`;
      return;
    }
    root.innerHTML = errorBox(err.message ?? String(err));
  }
}

/* ----------------------------- arranque ------------------------ */
function showLanding() {
  demoMode = false;
  $('#landing').hidden = false;
  $('#dash').hidden = true;
  $('#demoBanner').hidden = true;
  $('#nav').hidden = true;
  $('#logoutBtn').hidden = true;
  $('#loginBtn').hidden = false;
  $('#loginBtn').textContent = 'Cargar clave';
}

function showDash() {
  $('#landing').hidden = true;
  $('#dash').hidden = false;
  $('#logoutBtn').hidden = demoMode;
  $('#loginBtn').hidden = false;
  $('#loginBtn').textContent = demoMode ? 'Cargar clave' : 'Mi clave';
  $('#demoBanner').hidden = !demoMode;
  if (demoMode) {
    $('#demoDate').textContent = date(corpusAsOf);
  }
  if (!location.hash || location.hash === '#/') location.hash = '#/resumen';
  render();
}

async function showDemo() {
  demoMode = true;
  await loadCorpus();
  showDash();
}

function buildLandingLists() {
  $('#queries').innerHTML = QUERIES.map(
    ([q, path]) => `<article class="query"><div class="q">${esc(q)}</div><code>${esc(path)}</code></article>`,
  ).join('');

  $('#faq').innerHTML = FAQ.map(
    ([q, a], i) => `<details ${i === 0 ? 'open' : ''}><summary>${esc(q)}</summary><p>${a}</p></details>`,
  ).join('');

  const renderEndpoints = (filter = '') => {
    const f = filter.trim().toLowerCase();
    const list = ENDPOINTS.filter(([, path, desc]) => !f || path.toLowerCase().includes(f) || desc.toLowerCase().includes(f));
    $('#endpointList').innerHTML =
      list
        .map(([verb, path, desc]) => `<div class="endpoint"><span class="verb">${verb}</span><span class="path">${esc(path)}</span><span class="desc">${esc(desc)}</span></div>`)
        .join('') || empty('Ninguna ruta coincide.');
    $('#endpointCount').textContent = `${list.length} de ${ENDPOINTS.length}`;
  };
  renderEndpoints();
  $('#endpointFilter').addEventListener('input', (e) => renderEndpoints(e.target.value));
}

let openKeyDialog = () => {};

function setupKeyDialog() {
  const dialog = $('#keyDialog');
  const form = $('#keyForm');
  const input = $('#keyInput');
  const error = $('#keyError');

  openKeyDialog = () => {
    error.hidden = true;
    input.value = '';
    dialog.showModal();
    input.focus();
  };

  $$('[data-open-key], #loginBtn').forEach((btn) =>
    btn.addEventListener('click', () => openKeyDialog()),
  );

  form.addEventListener('submit', async (event) => {
    if (event.submitter?.value !== 'save') return;
    event.preventDefault();
    const key = input.value.trim();
    if (!key) return;
    error.hidden = true;
    try {
      const res = await fetch(`${BASE}/v1/meta`, {
        headers: { 'x-rapidapi-key': key, 'x-rapidapi-host': HOST },
      });
      if (!res.ok) throw new Error(`RapidAPI respondió ${res.status}`);
      localStorage.setItem(KEY_STORE, key);
      cache.clear();
      athleteIndex = null;
      demoMode = false;
      dialog.close();
      showDash();
    } catch (err) {
      error.textContent = `No se pudo validar la clave: ${err.message}`;
      error.hidden = false;
    }
  });

  $('#logoutBtn').addEventListener('click', () => {
    localStorage.removeItem(KEY_STORE);
    cache.clear();
    athleteIndex = null;
    demoMode = false;
    location.hash = '';
    showLanding();
  });
}

function boot() {
  buildLandingLists();
  setupKeyDialog();

  $$('[data-demo]').forEach((btn) =>
    btn.addEventListener('click', async () => {
      btn.disabled = true;
      try {
        await showDemo();
      } catch (err) {
        alert(err.message);
      } finally {
        btn.disabled = false;
      }
    }),
  );

  window.addEventListener('hashchange', () => {
    if (hasKey() || demoMode) render();
  });

  if (hasKey()) showDash();
  else if (new URLSearchParams(location.search).has('demo')) showDemo().catch(() => showLanding());
  else showLanding();
}

boot();
