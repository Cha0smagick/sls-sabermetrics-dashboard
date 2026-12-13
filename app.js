/* SLS Sabermetrics — static dashboard for GitHub Pages.
   No dependencies. The RapidAPI key lives only in localStorage. */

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

/* Etiquetas legibles: el valor crudo sigue siendo el que filtra la API. */
const OBSTACLE_LABEL = {
  edge: 'edge (ledge/rail)',
  flat_or_gap: 'flat / gap',
  flat: 'flat',
  gap: 'gap',
  ledge: 'ledge',
  rail: 'rail',
  bank: 'bank',
  transition: 'transition',
  manual_pad: 'manual pad',
  wall: 'wall',
  unknown: 'unknown',
};
const obstacleLabel = (v) => (v ? (OBSTACLE_LABEL[v] ?? v) : '—');

const ISO2 = {
  USA: 'US', BRA: 'BR', JPN: 'JP', CAN: 'CA', AUS: 'AU', PER: 'PE', ESP: 'ES', ARG: 'AR',
  NED: 'NL', MEX: 'MX', FRA: 'FR', GBR: 'GB', POL: 'PL', FIN: 'FI', RUS: 'RU', KOR: 'KR',
  ITA: 'IT', SWE: 'SE', NOR: 'NO', THA: 'TH', CHN: 'CN', POR: 'PT', GER: 'DE', PHI: 'PH',
  AUT: 'AT', SVK: 'SK', BOL: 'BO', NZL: 'NZ', PUR: 'PR', HUN: 'HU', SUI: 'CH', BEL: 'BE',
  CHI: 'CL', COL: 'CO', MOR: 'MA', RSA: 'ZA', LIB: 'LB', SEN: 'SN', ISR: 'IL', INA: 'ID',
  CZE: 'CZ', LAT: 'LV', IRL: 'IE', LTU: 'LT', UKR: 'UA', DEN: 'DK',
};
const flag = (code) => {
  const iso = ISO2[String(code ?? '').toUpperCase()];
  if (!iso) return '🏳️';
  return String.fromCodePoint(...[...iso].map((c) => 0x1f1e6 + c.charCodeAt(0) - 65));
};

const topCounts = (values, limit) => {
  const map = new Map();
  for (const v of values) map.set(v, (map.get(v) ?? 0) + 1);
  return [...map.entries()]
    .map(([label, value]) => ({ label, value }))
    .sort((a, b) => b.value - a.value)
    .slice(0, limit);
};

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
  Object.assign(new Error('That resource is not in the static snapshot.'), { locked: true });

async function loadCorpus() {
  if (corpusIndex) return corpusIndex;
  corpusIndex = await getJSON('index.json');
  if (!corpusIndex) throw new Error('Dashboard data is not available.');
  corpusAsOf = corpusIndex.as_of;
  return corpusIndex;
}

/** Resolves an API route against the static corpus. */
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

  if (seg[0] === 'events' && seg[2] === 'skate-attempts') {
    const file = await getJSON(`skate/${decodeURIComponent(seg[1] ?? '')}.json`);
    if (!file) throw locked();
    return pack(file.attempts, { count: file.attempts.length });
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
    throw new Error('RapidAPI rejected the key. Load it again.');
  }
  if (res.status === 429) {
    throw new Error('Daily quota exhausted on your RapidAPI plan.');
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

/* --------------------------- charts -------------------------- */
function lineChart(points, { width = 640, height = 210 } = {}) {
  const data = points.filter((p) => p.value != null);
  if (data.length < 2) return `<p class="empty">Not enough data.</p>`;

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

/** Barras horizontales con etiqueta y valor. */
function barChart(items, { width = 520, height = 190 } = {}) {
  const data = items.filter((i) => i.value > 0).sort((a, b) => b.value - a.value);
  if (!data.length) return `<p class="empty">Not enough data.</p>`;
  const max = Math.max(...data.map((d) => d.value));
  const rowH = height / data.length;
  const left = 108;
  return `<svg class="chart" viewBox="0 0 ${width} ${height}" role="img" aria-label="Distribution">
    ${data
      .map((d, i) => {
        const y = i * rowH + rowH * 0.22;
        const w = Math.max(3, (d.value / max) * (width - left - 44));
        return `<rect class="bar-fill${i % 2 ? ' alt' : ''}" x="${left}" y="${y}" width="${w}" height="${rowH * 0.56}" rx="3"/>
          <text x="${left - 8}" y="${y + rowH * 0.4}" text-anchor="end">${esc(d.label)}</text>
          <text class="label" x="${left + w + 8}" y="${y + rowH * 0.4}">${int(d.value)}</text>`;
      })
      .join('')}
  </svg>`;
}

const barCell = (rate, cls = '') => `  <div style="display:flex;align-items:center;gap:8px;justify-content:flex-end">
    <span class="mono">${pct(rate)}</span>
    <div class="bar ${cls}"><i style="width:${Math.max(0, Math.min(1, Number(rate) || 0)) * 100}%"></i></div>
  </div>`;

const chip = (text, cls = '') => `<span class="tag ${cls}">${esc(text)}</span>`;

const trickChips = (tricks) =>
  (tricks ?? [])
    .map((t) => {
      const rotation =
        t.rotation && !String(t.trick).includes(String(t.rotation)) ? chip(`${t.rotation}°`) : '';
      const stance =
        t.stance && t.stance !== 'regular' && !String(t.trick).includes(t.stance)
          ? chip(t.stance)
          : '';
      return chip(t.trick) + rotation + stance + (t.via_gap ? chip('via gap', 'accent') : '');
    })
    .join(' ') || '<span class="dim">—</span>';

const loading = () => `<div class="loading">Loading…</div>`;

let photoMap = null;
async function loadPhotos() {
  if (!photoMap) photoMap = (await getJSON('photos.json')) ?? {};
  return photoMap;
}

const initials = (name) =>
  String(name ?? '?')
    .split(/\s+/)
    .map((p) => p[0])
    .join('')
    .slice(0, 2)
    .toUpperCase();

function avatar(athlete, big = false) {
  const photo =
    photoMap?.[athlete.id] ??
    (athlete.sls?.photo_url
      ? { url: athlete.sls.photo_url, credit: 'SLS' }
      : athlete.wiki?.thumbnail_url
        ? { url: athlete.wiki.thumbnail_url, credit: 'Wikipedia' }
        : null);
  const cls = `avatar${big ? ' big' : ''}`;
  if (photo?.url) {
    return `<img class="${cls}" src="${esc(photo.url)}" alt="${esc(athlete.full_name)}" loading="lazy" title="${esc(photo.credit ?? '')}">`;
  }
  return `<span class="${cls} fallback" aria-hidden="true">${esc(initials(athlete.full_name))}</span>`;
}
const empty = (msg) => `<p class="empty">${esc(msg)}</p>`;
const errorBox = (msg) => `<div class="error-box">${esc(msg)}</div>`;

/* --------------------------- views --------------------------- */
const state = { season: null, gender: 'men', family: '', stance: '', obstacle: '', minN: 2, order: 'land_rate', query: '', athleteQuery: '' };

async function viewResumen(root) {
  root.innerHTML = loading();
  const [meta, rank, cons, tricks] = await Promise.all([
    api('/v1/meta'),
    api(`/v1/metrics/rankings?limit=10&gender=${state.gender}`).catch(() => null),
    api('/v1/analytics/consistency'),
    api(`/v1/tricks/leaderboard?min_n=${state.minN}&limit=10`).catch(() => null),
  ]);
  const [athletes, allTags] = await Promise.all([getJSON('athletes.json'), getJSON('tags.json')]);

  const m = meta.data;
  const byMode = cons.data.by_mode ?? [];
  const overall = cons.data.overall ?? {};

  const kpis = [
    ['Events', int(m.events), m.coverage],
    ['Competitions', int(m.contests), `${int(m.rounds)} rounds`],
    ['Attempts', int(m.attempts), `${int(m.judge_scores)} notas of juez`],
    ['Land rate', pct(overall.land_rate), `${int(overall.landed)} of ${int(overall.trick_attempts ?? overall.attempts)} best tricks`],
    ['Tagged tricks', int(m.tagged_attempts), `${int(m.video_trick_mentions)} mentions`],
    ['Transcripts', int(m.transcripts), `${int(m.events_with_transcript)} events`],
  ];

  const rankRows = (rank?.data ?? [])
    .map(
      (r, i) => `<tr>
        <td class="mono">${i + 1}</td>
        <td><a href="#/athletes/${encodeURIComponent(r.person_id)}">${esc(r.full_name)}</a><div class="meta dim">${esc(r.country ?? '')}</div></td>
        <td class="r mono">${dec(r.value, 3)}</td>
        <td class="r mono dim">${r.ci_low != null ? `${dec(r.ci_low, 2)}–${dec(r.ci_high, 2)}` : '—'}</td>
        <td class="r mono dim">${int(r.n)}</td>
      </tr>`,
    )
    .join('');

  const modeRows = byMode
    .map((r) => {
      const isRun = r.mode !== 'best_trick';
      return `<tr>
        <td>${isRun ? 'Run' : 'Best trick'}</td>
        <td class="r mono">${int(r.attempts)}</td>
        <td class="r mono">${isRun ? int(r.clean_runs) : int(r.landed)}</td>
        <td class="r" style="width:38%">${
          isRun
            ? `<span class="mono">${dec(r.median_run_points)}</span> <span class="dim">pts median</span>`
            : barCell(r.land_rate)
        }</td>
      </tr>`;
    })
    .join('');

  const attemptNo = (cons.data.by_mode_attempt_no ?? [])
    .filter((r) => r.mode === 'best_trick')
    .map((r) => ({ label: `#${r.attempt_no}`, value: r.land_rate }));

  const runAttemptNo = (cons.data.by_mode_attempt_no ?? [])
    .filter((r) => r.mode === 'run')
    .map((r) => ({ label: `#${r.attempt_no}`, value: r.median_run_points }));

  const trickRows = (tricks?.data ?? [])
    .map(
      (t) => `<tr>
        <td>${esc(t.trick)}</td>
        <td>${chip(obstacleLabel(t.obstacle))}</td>
        <td class="r mono">${int(t.n)}</td>
        <td class="r" style="width:34%">${barCell(t.land_rate)}</td>
        <td class="r mono">${dec(t.avg_points_landed)}</td>
      </tr>`,
    )
    .join('');

  const countryList = topCounts((athletes ?? []).map((a) => a.country).filter(Boolean), 6);
  const stanceList = topCounts((athletes ?? []).map((a) => a.stance).filter(Boolean), 3);
  const seasonList = topCounts((allTags ?? []).map((t) => t.season).filter((v) => v != null), 12).sort(
    (a, b) => Number(a.label) - Number(b.label),
  );
  const miniList = (rows, render) =>
    rows.length
      ? `<div class="list">${rows
          .map(
            (r) => `<div class="list-row"><span class="grow">${render(r)}</span>
            <span class="mono dim">${int(r.value)}</span></div>`,
          )
          .join('')}</div>`
      : empty('No data.');

  root.innerHTML = `
    <div class="kpis">
      ${kpis.map(([label, value, sub]) => `<div class="kpi"><div class="label">${esc(label)}</div><div class="value">${value}</div><div class="sub">${esc(sub ?? '')}</div></div>`).join('')}
    </div>

    <div class="grid grid-2">
      <section class="card">
        <div class="card-head">
          <h3>Plackett-Luce ranking</h3>
          <div class="filters" style="margin:0">
            <button class="chip" data-gender="men" aria-pressed="${state.gender === 'men'}">Men</button>
            <button class="chip" data-gender="women" aria-pressed="${state.gender === 'women'}">Women</button>
          </div>
        </div>
        ${rankRows ? `<table><thead><tr><th>#</th><th>Athlete</th><th class="r">Rating</th><th class="r">95% CI</th><th class="r">n</th></tr></thead><tbody>${rankRows}</tbody></table>` : empty('No ratings for this gender.')}
        <p class="hint" style="margin-top:10px">Gender-separated and experimental until the 2026 backtest passes.</p>
      </section>

      <section class="card">
        <div class="card-head"><h3>Consistency by format</h3><span class="hint">${int(overall.attempts)} attempts</span></div>
        <table><thead><tr><th>Format</th><th class="r">Attempts</th><th class="r">Landed / clean</th><th class="r">Rate / median pts</th></tr></thead><tbody>${modeRows}</tbody></table>
        <div class="card-head" style="margin-top:18px"><h3>Best-trick land rate by attempt number</h3></div>
        ${lineChart(attemptNo, { width: 560, height: 170 })}
        <div class="card-head" style="margin-top:18px"><h3>Run median points by attempt number</h3></div>
        ${lineChart(runAttemptNo, { width: 560, height: 170 })}
      </section>
    </div>

    <section class="card" style="margin-top:12px">
      <div class="card-head"><h3>Tricks with the best land rate</h3><span class="hint">best tricks · minimum ${state.minN} samples</span></div>
      ${trickRows ? `<table><thead><tr><th>Trick</th><th>Obstacle</th><th class="r">n</th><th class="r">Land rate</th><th class="r">Points</th></tr></thead><tbody>${trickRows}</tbody></table>` : empty('No tricks with enough samples yet.')}
    </section>

    <section class="card" style="margin-top:12px">
      <div class="card-head"><h3>Corpus at a glance</h3><span class="hint">${int(athletes?.length)} athletes · ${int(allTags?.length)} tags</span></div>
      <div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(190px,1fr));gap:18px">
        <div>
          <p class="hint" style="margin-bottom:8px">Top countries</p>
          ${miniList(countryList, (r) => `${flag(r.label)} ${esc(r.label)}`)}
        </div>
        <div>
          <p class="hint" style="margin-bottom:8px">Stance</p>
          ${miniList(stanceList, (r) => esc(r.label))}
        </div>
        <div>
          <p class="hint" style="margin-bottom:8px">Trick tags by season</p>
          ${miniList(seasonList, (r) => esc(r.label))}
        </div>
      </div>
    </section>
  `;

  $$('[data-gender]', root).forEach((btn) =>
    btn.addEventListener('click', () => {
      state.gender = btn.dataset.gender;
      render();
    }),
  );
}

/* --------------------------- athletes --------------------------- */
let athleteIndex = null;

async function loadAthletes() {
  if (athleteIndex) return athleteIndex;
  const pages = await Promise.all([0, 100, 200, 300].map((offset) => api(`/v1/athletes?limit=100&offset=${offset}`).catch(() => null)));
  athleteIndex = pages.flatMap((p) => p?.data ?? []);
  return athleteIndex;
}

async function viewAthletes(root, id) {
  if (id) return viewAthlete(root, id);

  root.innerHTML = loading();
  const all = await loadAthletes();
  await loadPhotos();
  const list = all
    .filter((a) => a.full_name.toLowerCase().includes(state.athleteQuery.toLowerCase()))
    .slice(0, 60);

  root.innerHTML = `
    <div class="filters">
      <input class="input" id="athleteSearch" type="search" placeholder="Search athlete by name" value="${esc(state.athleteQuery)}" aria-label="Buscar atleta">
    </div>
    <section class="card">
      <div class="card-head"><h3>${int(all.length)} athletes</h3><span class="hint">${int(list.length)} shown</span></div>
      <div class="list">
        ${list
          .map(
            (a) => `<a class="list-row" href="#/athletes/${encodeURIComponent(a.id)}">${avatar(a)}
              <div class="grow">
                <div class="name">${esc(a.full_name)}</div>
                <div class="meta">${esc(a.country ?? '')}${a.stance ? ` · ${esc(a.stance)}` : ''}${a.dob ? ` · ${date(a.dob)}` : ''}</div>
              </div>
              <span class="tag">${int(a.source_records)} records</span>
            </a>`,
          )
          .join('') || empty('No athlete matches.')}
      </div>
    </section>
  `;

  $('#athleteSearch', root).addEventListener('input', (e) => {
    state.athleteQuery = e.target.value;
    const filtered = all.filter((a) => a.full_name.toLowerCase().includes(state.athleteQuery.toLowerCase())).slice(0, 60);
    $('.list', root).innerHTML =
      filtered
        .map(
          (a) => `<a class="list-row" href="#/athletes/${encodeURIComponent(a.id)}">${avatar(a)}
            <div class="grow"><div class="name">${esc(a.full_name)}</div>
            <div class="meta">${esc(a.country ?? '')}${a.stance ? ` · ${esc(a.stance)}` : ''}</div></div>
            <span class="tag">${int(a.source_records)}</span></a>`,
        )
        .join('') || empty('No athlete matches.');
  });
}

async function viewAthlete(root, id) {
  root.innerHTML = loading();
  const [profile, consistency, attempts] = await Promise.all([
    api(`/v1/athletes/${encodeURIComponent(id)}`),
    api(`/v1/athletes/${encodeURIComponent(id)}/consistency`).catch(() => null),
    api(`/v1/athletes/${encodeURIComponent(id)}/attempts?limit=100`).catch(() => null),
  ]);

  const p = profile.data;
  await loadPhotos();
  const c = consistency?.data ?? null;
  const rows = attempts?.data ?? [];

  const attemptRows = rows
    .map(
      (a) => `<tr class="click" data-attempt="${esc(a.id)}">
        <td class="mono">${esc(a.season ?? '')}</td>
        <td>${esc(a.round_name ?? '')}</td>
        <td>${a.mode === 'best_trick' ? chip('best trick') : chip('run')}</td>
        <td class="mono r">${int(a.attempt_no)}</td>
        <td>${a.made ? chip('landed', 'good') : chip('missed', 'bad')}</td>
        <td class="r mono">${dec(a.points)}</td>
        <td>${trickChips(a.tricks)}</td>
      </tr>`,
    )
    .join('');

  root.innerHTML = `
    <p style="margin-bottom:14px"><a class="muted" href="#/athletes">← All athletes</a></p>
    <div style="display:flex;gap:16px;align-items:center;margin-bottom:18px">
      ${avatar(p, true)}
      <div>
        <h2 style="font-size:1.4rem">${esc(p.full_name)}</h2>
        <p class="muted" style="font-size:.85rem">${esc(p.country ?? '')}${p.stance ? ` · ${esc(p.stance)}` : ''}</p>
        ${p.wiki?.extract ? `<p class="muted" style="font-size:.82rem;max-width:640px;margin-top:8px">${esc(String(p.wiki.extract).slice(0, 320))}${String(p.wiki.extract).length > 320 ? '…' : ''} <a href="${esc(p.wiki.url)}" target="_blank" rel="noopener">Wikipedia</a></p>` : ''}
        ${photoMap?.[p.id]?.credit ? `<p class="credit">Photo: ${esc(photoMap[p.id].credit)}</p>` : ''}
      </div>
    </div>
    <div class="kpis">
      <div class="kpi"><div class="label">🎂 Age</div><div class="value">${p.age ?? '—'}</div><div class="sub">${esc(date(p.dob))}</div></div>
      <div class="kpi"><div class="label">🌍 Country</div><div class="value" style="font-size:1.1rem">${flag(p.country)} ${esc(p.country ?? '—')}</div><div class="sub">${esc(p.hometown ?? '')}</div></div>
      <div class="kpi"><div class="label">🛹 Stance</div><div class="value" style="font-size:1.1rem">${esc(p.stance ?? '—')}</div><div class="sub">${esc(p.sponsor ?? '')}</div></div>
      <div class="kpi"><div class="label">🏁 Contests</div><div class="value">${int(p.career?.contests)}</div><div class="sub">🥇 ${int(p.career?.wins)} wins</div></div>
      <div class="kpi"><div class="label">🏆 Podiums</div><div class="value">${int(p.career?.podiums)}</div><div class="sub">🥈 ${int(p.career?.seconds)} · 🥉 ${int(p.career?.thirds)}</div></div>
      <div class="kpi"><div class="label">🎯 Land rate</div><div class="value">${pct(c?.overall?.land_rate)}</div><div class="sub">${int(c?.overall?.landed)} of ${int(c?.overall?.trick_attempts)} best tricks</div></div>
      ${p.sls?.rank_street != null ? `<div class="kpi"><div class="label">📈 SLS rank</div><div class="value">${dec(p.sls.rank_street, 1)}</div><div class="sub">street · oficial</div></div>` : ''}
    </div>

    <div class="grid grid-2">
      <section class="card">
        <div class="card-head"><h3>Consistencia</h3><span class="hint">made = official is_valid</span></div>
        <table><thead><tr><th>Format</th><th class="r">Attempts</th><th class="r">Landed / clean</th><th class="r">Rate / median pts</th></tr></thead><tbody>
          ${(c?.by_mode ?? [])
            .map((r) => {
              const isRun = r.key !== 'best_trick';
              return `<tr><td>${isRun ? 'Run' : 'Best trick'}</td>
              <td class="r mono">${int(r.attempts)}</td><td class="r mono">${isRun ? int(r.clean_runs) : int(r.landed)}</td>
              <td class="r" style="width:40%">${
                isRun
                  ? `<span class="mono">${dec(r.median_run_points)}</span> <span class="dim">pts median</span>`
                  : barCell(r.land_rate)
              }</td></tr>`;
            })
            .join('')}
        </tbody></table>
        <div class="card-head" style="margin-top:18px"><h3>Best-trick land rate by season</h3></div>
        ${lineChart((c?.by_season ?? []).slice().reverse().map((r) => ({ label: r.key, value: r.land_rate })), { width: 520, height: 160 })}
        <div class="card-head" style="margin-top:18px"><h3>Run median points by season</h3></div>
        ${lineChart((c?.by_season ?? []).slice().reverse().map((r) => ({ label: r.key, value: r.median_run_points })), { width: 520, height: 160 })}
      </section>

      ${p.sls ? `<section class="card">
        <div class="card-head"><h3>SLS official</h3><span class="hint">streetleague.com</span></div>
        <dl class="kv">
          <div><dt>Street rank</dt><dd>${dec(p.sls.rank_street, 1)}</dd></div>
          <div><dt>Events</dt><dd>${int(p.sls.event_stats?.n_events)}</dd></div>
          <div><dt>Finals</dt><dd>${int(p.sls.event_stats?.n_finals)}</dd></div>
          <div><dt>Avg run</dt><dd>${dec(p.sls.run_stats?.run_avg_score)}</dd></div>
          <div><dt>Best-trick avg</dt><dd>${dec(p.sls.run_stats?.best_trick_avg_score)}</dd></div>
        </dl>
        ${(p.sls.top_tricks ?? []).length
          ? `<div class="card-head" style="margin-top:16px"><h3>Top tricks</h3></div>
          <table><thead><tr><th>Trick</th><th class="r">Landed</th><th class="r">Bailed</th></tr></thead><tbody>
            ${(p.sls.top_tricks ?? [])
              .slice(0, 6)
              .map(
                (t) => `<tr><td>${esc(t.trick?.name ?? '')}</td>
                <td class="r mono">${int(t.landed)}</td><td class="r mono dim">${int(t.bailed)}</td></tr>`,
              )
              .join('')}
          </tbody></table>`
          : ''}
      </section>` : ''}

      <section class="card">
        <div class="card-head"><h3>Wins</h3><span class="hint">${(p.wins ?? []).length}</span></div>
        ${(p.wins ?? []).length
          ? `<div class="list">${p.wins
              .map(
                (w) => `<div class="list-row"><div class="grow"><div class="name">${esc(w.event_name)}</div>
                  <div class="meta">${esc(w.gender ?? '')} · temporada ${esc(w.season)}</div></div>
                  <span class="tag accent mono">${dec(w.total)}</span></div>`,
              )
              .join('')}</div>`
          : empty('No wins recorded.')}
      </section>
    </div>

    <section class="card" style="margin-top:12px">
      <div class="card-head"><h3>Attempts</h3><span class="hint">${int(rows.length)} most recent</span></div>
      ${attemptRows
        ? `<table><thead><tr><th>Year</th><th>Round</th><th>Format</th><th class="r">Attempt</th><th>Result</th><th class="r">Points</th><th>Tricks</th></tr></thead><tbody>${attemptRows}</tbody></table>`
        : empty('No attempts.')}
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
          <div class="card-head"><h3>Attempt scores</h3><span class="hint">${scores.length} judges</span></div>
          <div class="filters" style="margin:0">
            ${scores
              .map(
                (s) => `<span class="tag ${s.discarded ? 'bad' : 'good'}">${esc(s.judge)} · ${dec(s.score, 2)}${s.discarded ? ' · discarded' : ''}</span>`,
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

/* --------------------------- tricks --------------------------- */
async function viewTricks(root) {
  root.innerHTML = loading();
  const tags = (await getJSON('tags.json')) ?? [];
  if (!tags.length) {
    // Sin datos atómicos publicados: se sirve el agregado de la base.
    const res = await api(`/v1/tricks/leaderboard?min_n=${state.minN}&limit=100`).catch(() => null);
    const rows = (res?.data ?? [])
      .filter((t) => !state.obstacle || t.obstacle === state.obstacle)
      .sort((a, b) => (state.order === 'points' ? (b.avg_points_landed ?? 0) - (a.avg_points_landed ?? 0) : (b.land_rate ?? 0) - (a.land_rate ?? 0)))
      .slice(0, 100);
    const obstacles = [...new Set((res?.data ?? []).map((t) => t.obstacle).filter(Boolean))].sort();
    root.innerHTML = `
      <div class="filters">
        <select class="select" id="obstacle">
          <option value="">All obstacles</option>
          ${obstacles.map((o) => `<option value="${esc(o)}" ${state.obstacle === o ? 'selected' : ''}>${esc(obstacleLabel(o))}</option>`).join('')}
        </select>
        <select class="select" id="minN">
          ${[2, 3, 5, 10].map((n) => `<option value="${n}" ${state.minN === n ? 'selected' : ''}>min ${n} samples</option>`).join('')}
        </select>
        <select class="select" id="order">
          <option value="land_rate" ${state.order === 'land_rate' ? 'selected' : ''}>Sort by land rate</option>
          <option value="points" ${state.order === 'points' ? 'selected' : ''}>Sort by points</option>
        </select>
      </div>
      <section class="card">
        <div class="card-head"><h3>${int(rows.length)} tricks</h3><span class="hint">aggregated · ${int(res?.meta?.n ?? rows.length)} rows</span></div>
        ${
          rows.length
            ? `<table><thead><tr><th>Trick</th><th>Obstacle</th><th class="r">n</th><th class="r">Landed</th><th class="r">Missed</th><th class="r">Land rate</th><th class="r">Points</th></tr></thead><tbody>
              ${rows
                .map(
                  (t) => `<tr><td>${esc(t.trick)}</td><td>${chip(obstacleLabel(t.obstacle))}</td>
                  <td class="r mono">${int(t.n)}</td><td class="r mono">${int(t.landed)}</td><td class="r mono dim">${int(t.missed)}</td>
                  <td class="r" style="width:24%">${barCell(t.land_rate)}</td><td class="r mono">${dec(t.avg_points_landed)}</td></tr>`,
                )
                .join('')}
              </tbody></table>`
            : empty('No trick matches the filter.')
        }
        <p class="hint" style="margin-top:12px">
          Public aggregates. Stance, rotation and the attempt-by-attempt detail live in the API.
        </p>
      </section>`;
    $('#obstacle', root).addEventListener('change', (e) => { state.obstacle = e.target.value; render('tricks'); });
    $('#minN', root).addEventListener('change', (e) => { state.minN = Number(e.target.value); render('tricks'); });
    $('#order', root).addEventListener('change', (e) => { state.order = e.target.value; render('tricks'); });
    return;
  }

  const families = [...new Set(tags.map((t) => t.family).filter(Boolean))].sort();
  const obstacles = [...new Set(tags.map((t) => t.obstacle).filter(Boolean))].sort();
  const stances = [...new Set(tags.map((t) => t.stance).filter(Boolean))].sort();
  const q = (state.query ?? '').toLowerCase();

  // El land rate es de best tricks: un truco dentro de un run no se aterriza, se ejecuta.
  const bestTags = tags.filter((t) => t.mode === 'best_trick');

  const filtered = bestTags.filter(
    (t) =>
      (!state.family || t.family === state.family) &&
      (!state.stance || t.stance === state.stance) &&
      (!state.obstacle || t.obstacle === state.obstacle) &&
      (!q || `${t.trick} ${t.athlete ?? ''} ${t.event ?? ''}`.toLowerCase().includes(q)),
  );

  const groups = new Map();
  for (const t of filtered) {
    const key = `${t.trick}|${t.stance ?? ''}|${t.rotation ?? ''}|${t.direction ?? ''}|${t.obstacle ?? ''}`;
    const g = groups.get(key) ?? {
      trick: t.trick,
      stance: t.stance,
      rotation: t.rotation,
      direction: t.direction,
      family: t.family,
      obstacle: t.obstacle,
      n: 0,
      landed: 0,
      points: [],
    };
    g.n += 1;
    if (t.made) {
      g.landed += 1;
      if (t.points != null) g.points.push(Number(t.points));
    }
    groups.set(key, g);
  }

  const rows = [...groups.values()]
    .map((g) => ({
      ...g,
      rate: g.n ? g.landed / g.n : 0,
      avg: g.points.length ? g.points.reduce((a, b) => a + b, 0) / g.points.length : null,
    }))
    .filter((g) => g.n >= state.minN)
    .sort((a, b) => {
      if (state.order === 'n') return b.n - a.n;
      if (state.order === 'points') return (b.avg ?? 0) - (a.avg ?? 0);
      return b.rate - a.rate;
    })
    .slice(0, 100);

  const countBy = (field) => {
    const map = new Map();
    for (const t of filtered) map.set(t[field] ?? 'unknown', (map.get(t[field] ?? 'unknown') ?? 0) + 1);
    return [...map.entries()].map(([label, value]) => ({ label, value }));
  };

  const option = (value, current, label) =>
    `<option value="${esc(value)}" ${current === value ? 'selected' : ''}>${esc(label)}</option>`;

  root.innerHTML = `
    <div class="filters">
      <input class="input" id="trickSearch" type="search" placeholder="Search trick, skater or event" value="${esc(state.query ?? '')}" style="max-width:260px">
      <select class="select" id="family">
        ${option('', state.family, 'All families')}
        ${families.map((f) => option(f, state.family, f)).join('')}
      </select>
      <select class="select" id="stance">
        ${option('', state.stance, 'All stances')}
        ${stances.map((s) => option(s, state.stance, s)).join('')}
      </select>
      <select class="select" id="obstacle">
        ${option('', state.obstacle, 'All obstacles')}
        ${obstacles.map((o) => option(o, state.obstacle, obstacleLabel(o))).join('')}
      </select>
      <select class="select" id="minN">
        ${[1, 2, 3, 5, 10].map((n) => option(n, state.minN, `min ${n} samples`)).join('')}
      </select>
      <select class="select" id="order">
        ${option('land_rate', state.order, 'Sort by land rate')}
        ${option('points', state.order, 'Sort by points')}
        ${option('n', state.order, 'Sort by samples')}
      </select>
    </div>

    <div class="grid grid-2">
      <section class="card">
        <div class="card-head"><h3>By family</h3><span class="hint">${int(filtered.length)} tags</span></div>
        ${barChart(countBy('family'))}
      </section>
      <section class="card">
        <div class="card-head"><h3>By obstacle</h3><span class="hint">where the trick happens</span></div>
        ${barChart(countBy('obstacle'))}
      </section>
    </div>

    <section class="card" style="margin-top:12px">
      <div class="card-head"><h3>${int(rows.length)} trick variants</h3><span class="hint">name + stance + rotation + obstacle</span></div>
      ${
        rows.length
          ? `<table><thead><tr><th>Trick</th><th>Stance</th><th class="r">Rotation / direction</th><th>Family</th><th>Obstacle</th><th class="r">n</th><th class="r">Landed</th><th class="r">Land rate</th><th class="r">Points</th></tr></thead><tbody>
          ${rows
            .map(
              (t) => `<tr><td>${esc(t.trick)}</td><td>${t.stance ? chip(t.stance) : '<span class="dim">—</span>'}</td>
              <td class="r mono">${t.rotation ? `${t.rotation}°` : ''}${t.direction ? ` ${t.direction}` : (t.rotation ? ' <span class="dim">dir?</span>' : '')}</td>
              <td>${chip(t.family)}</td><td>${chip(obstacleLabel(t.obstacle))}</td>
              <td class="r mono">${int(t.n)}</td><td class="r mono">${int(t.landed)}</td>
              <td class="r" style="width:22%">${barCell(t.rate)}</td>
              <td class="r mono">${t.avg == null ? '—' : dec(t.avg)}</td></tr>`,
            )
            .join('')}
        </tbody></table>`
          : empty('No trick matches the filter.')
      }
      <p class="hint" style="margin-top:12px">Land rate counts best-trick attempts only. <strong>flat / gap</strong> means the commentary did not say whether the trick was on flat ground or over a gap; <strong>edge</strong> groups ledge and rail. Names come from commentary at confidence 0.30; points are computed on landed attempts.</p>
    </section>
  `;

  $('#trickSearch', root).addEventListener('input', (e) => {
    state.query = e.target.value;
    clearTimeout(viewTricks.timer);
    viewTricks.timer = setTimeout(async () => {
      await render('tricks');
      const input = $('#trickSearch');
      if (input) {
        input.focus();
        input.setSelectionRange(input.value.length, input.value.length);
      }
    }, 250);
  });
  $('#family', root).addEventListener('change', (e) => { state.family = e.target.value; render('tricks'); });
  $('#stance', root).addEventListener('change', (e) => { state.stance = e.target.value; render('tricks'); });
  $('#obstacle', root).addEventListener('change', (e) => { state.obstacle = e.target.value; render('tricks'); });
  $('#minN', root).addEventListener('change', (e) => { state.minN = Number(e.target.value); render('tricks'); });
  $('#order', root).addEventListener('change', (e) => { state.order = e.target.value; render('tricks'); });
}

/* --------------------------- events --------------------------- */
async function viewEvents(root, eventId) {
  if (eventId) return viewEvento(root, eventId);

  root.innerHTML = loading();
  const [seasons, events] = await Promise.all([api('/v1/seasons'), api('/v1/events?limit=100')]);
  const all = events.data ?? [];
  const q = (state.eventQuery ?? '').toLowerCase();
  const list = all
    .filter((e) => !state.season || e.season === state.season)
    .filter((e) => !q || `${e.name} ${e.city ?? ''} ${e.country ?? ''}`.toLowerCase().includes(q));

  root.innerHTML = `
    <div class="filters">
      <input class="input" id="eventSearch" type="search" placeholder="Search event or city" value="${esc(state.eventQuery ?? '')}" style="max-width:240px">
      <button class="chip" data-season="" aria-pressed="${state.season === null}">All</button>
      ${(seasons.data ?? [])
        .map((s) => `<button class="chip" data-season="${s.season}" aria-pressed="${state.season === s.season}">${s.season}</button>`)
        .join('')}
    </div>
    <section class="card">
      <div class="card-head"><h3>${int(list.length)} events</h3><span class="hint">${int(all.length)} in total</span></div>
      <div class="list">
        ${list
          .map(
            (e) => `<a class="list-row" href="#/events/${encodeURIComponent(e.id)}">
              <span class="tag mono">${e.season}</span>
              <div class="grow"><div class="name">${esc(e.name)}</div>
              <div class="meta">${esc(e.city ?? '')}${e.country ? `, ${esc(e.country)}` : ''} · ${esc(date(e.starts_at))}</div></div>
              <span class="tag">${int(e.athletes)} athletes</span>
            </a>`,
          )
          .join('') || empty('No events for that season.')}
      </div>
    </section>
  `;

  $$('[data-season]', root).forEach((btn) =>
    btn.addEventListener('click', () => {
      state.season = btn.dataset.season ? Number(btn.dataset.season) : null;
      render('events');
    }),
  );

  const search = $('#eventSearch', root);
  if (search) {
    search.addEventListener('input', (e) => {
      state.eventQuery = e.target.value;
      clearTimeout(viewEvents.timer);
      viewEvents.timer = setTimeout(async () => {
        await render('events');
        const input = $('#eventSearch');
        if (input) {
          input.focus();
          input.setSelectionRange(input.value.length, input.value.length);
        }
      }, 250);
    });
  }
}

async function viewEvento(root, id) {
  root.innerHTML = loading();
  const [event, results] = await Promise.all([
    api(`/v1/events/${encodeURIComponent(id)}`),
    api(`/v1/events/${encodeURIComponent(id)}/results`).catch(() => null),
  ]);

  const e = event.data;
  const videos = (await getJSON('videos.json'))?.[e.id] ?? [];
  const contests = e.contests ?? [];
  const rows = results?.data ?? [];
  const skate = (await api(`/v1/events/${encodeURIComponent(id)}/skate-attempts`).catch(() => null))?.data ?? [];
  const skateCard = skate.length
    ? (() => {
        const count = (k) => skate.filter((a) => a.obstacle === k).length;
        const landed = skate.filter((a) => a.landed === true).length;
        const missed = skate.filter((a) => a.landed === false).length;
        const air = skate.map((a) => Number(a.air_s)).sort((a, b) => a - b);
        const median = air[Math.floor(air.length / 2)] ?? 0;
        const board = skate.filter((a) => Number(a.board_rise) >= 0.15).length;
        const bySkater = new Map();
        for (const a of skate) {
          const key = a.skater ?? '—';
          const row = bySkater.get(key) ?? { attempts: 0, landed: 0, missed: 0, edge: 0, air: [] };
          row.attempts++;
          if (a.landed === true) row.landed++;
          if (a.landed === false) row.missed++;
          if (a.obstacle === 'edge') row.edge++;
          row.air.push(Number(a.air_s));
          bySkater.set(key, row);
        }
        const skaterRows = [...bySkater.entries()]
          .filter(([name]) => name !== '—')
          .sort((a, b) => b[1].attempts - a[1].attempts)
          .map(([name, r]) => {
            const med = [...r.air].sort((x, y) => x - y)[Math.floor(r.air.length / 2)] ?? 0;
            const rate = r.landed + r.missed ? Math.round((100 * r.landed) / (r.landed + r.missed)) : null;
            return `<tr><td>${esc(name)}</td><td class="r mono">${int(r.attempts)}</td>
              <td class="r mono">${int(r.landed)}</td><td class="r mono">${int(r.missed)}</td>
              <td class="r mono">${rate == null ? '—' : rate + '%'}</td>
              <td style="width:90px">${
                rate == null
                  ? ''
                  : `<span style="display:inline-block;height:6px;width:${rate}%;border-radius:3px;background:currentColor;opacity:.45"></span>`
              }</td>
              <td class="r mono">${int(r.edge)}</td><td class="r mono">${med.toFixed(2)}s</td></tr>`;
          })
          .join('');
        const skaterHead =
          '<tr><th>skater</th><th class="r">attempts</th><th class="r">landed</th><th class="r">missed</th><th class="r">land rate</th><th></th><th class="r">edge</th><th class="r">median air</th></tr>';
        return `<div class="card" style="margin-bottom:14px">
          <div class="card-head"><h3>Attempts measured from video</h3>
          <span class="hint">air phase, not a judge score</span></div>
          <table><thead><tr><th>attempts</th><th>board seen</th><th>landed</th><th>missed</th><th>edge</th><th>flat</th><th>unknown</th><th class="r">median air</th></tr></thead>
          <tbody><tr><td class="mono">${int(skate.length)}</td><td class="mono">${int(board)}</td>
          <td class="mono">${int(landed)}</td><td class="mono">${int(missed)}</td>
          <td class="mono">${int(count('edge'))}</td><td class="mono">${int(count('flat'))}</td>
          <td class="mono">${int(count('unknown'))}</td><td class="r mono">${median.toFixed(2)}s</td></tr></tbody></table>
          ${
            skaterRows
              ? `<table style="margin-top:12px"><thead>${skaterHead}</thead>
                 <tbody>${skaterRows}</tbody></table>`
              : ''
          }
          <p class="hint" style="margin-top:10px">Landed = the board came back under the skater within 1.2 s; missed = it did not. Skater comes from the on-screen lower third, then the scoreboard panel. Obstacle comes from the nearest named trick; unknown means no mention.</p>
        </div>`;
      })()
    : '';

  const contestBlocks = contests
    .map((c) => {
      const top = rows.filter((r) => r.contest_id === c.id).slice(0, 8);
      return `<details class="card" data-contest="${esc(c.id)}" style="margin-bottom:10px">
        <summary style="cursor:pointer;display:flex;justify-content:space-between;gap:10px;align-items:baseline">
          <span><b>${esc(c.name ?? c.id)}</b> ${chip(c.gender ?? '')}</span>
          <span class="hint">${int(c.rounds)} rounds · ${int(top.length)} listed</span>
        </summary>
        <div style="margin-top:14px">
          ${top.length
            ? `<table><thead><tr><th>#</th><th>Athlete</th><th class="r">Total</th><th>Round</th></tr></thead><tbody>
                ${top
                  .map(
                    (r) => `<tr><td class="mono">${r.rank ?? '—'}</td><td>${esc(r.full_name)}<span class="dim"> · ${esc(r.country ?? '')}</span></td>
                    <td class="r mono">${dec(r.total)}</td><td class="dim">${esc(r.round_name ?? '')}</td></tr>`,
                  )
                  .join('')}
              </tbody></table>`
            : empty('No results.')}
          <div class="filters" style="margin-top:14px">
            <button class="btn btn-sm" data-rounds="${esc(c.id)}">Ver rounds</button>
          </div>
          <div data-rounds-box="${esc(c.id)}"></div>
        </div>
      </details>`;
    })
    .join('');

  root.innerHTML = `
    <p style="margin-bottom:14px"><a class="muted" href="#/events">← All events</a></p>
    ${
      videos.length
        ? `<p style="margin-bottom:14px"><a class="btn btn-sm" href="${esc(videos[0].url)}" target="_blank" rel="noopener">▶ Watch on YouTube</a>
           <span class="hint" style="margin-left:8px">${esc(videos[0].title ?? '')}</span></p>`
        : ''
    }
    <div class="kpis">
      <div class="kpi"><div class="label">Season</div><div class="value">${e.season}</div><div class="sub">${esc(e.series ?? '')}</div></div>
      <div class="kpi"><div class="label">Venue</div><div class="value" style="font-size:1.05rem">${esc(e.city ?? '—')}</div><div class="sub">${esc(e.country ?? '')}</div></div>
      <div class="kpi"><div class="label">Athletes</div><div class="value">${int(e.athletes)}</div><div class="sub">${int(contests.length)} competitions</div></div>
      <div class="kpi"><div class="label">Average total</div><div class="value">${dec(e.avg_total)}</div><div class="sub">best ${dec(e.best_total)}</div></div>
      <div class="kpi"><div class="label">Start</div><div class="value" style="font-size:1rem">${esc(date(e.starts_at))}</div><div class="sub">${esc(date(e.ends_at))}</div></div>
    </div>
    ${skateCard}
    ${contestBlocks || empty('This event has no competitions.')}
  `;

  $$('[data-rounds]', root).forEach((btn) =>
    btn.addEventListener('click', async () => {
      const contestId = btn.dataset.rounds;
      const box = $(`[data-rounds-box="${CSS.escape(contestId)}"]`, root);
      box.innerHTML = loading();
      try {
        const { data } = await api(`/v1/contests/${encodeURIComponent(contestId)}/rounds`);
        box.innerHTML = `<table><thead><tr><th>Round</th><th class="r">Results</th><th class="r">Runs</th><th class="r">Cut</th><th></th></tr></thead><tbody>
          ${data
            .map(
              (r) => `<tr><td>${esc(r.name ?? r.id)}</td><td class="r mono">${int(r.results)}</td>
              <td class="r mono">${int(r.number_of_runs)}</td><td class="r mono">${r.cut ?? '—'}</td>
              <td class="r"><button class="btn btn-sm" data-results="${esc(r.id)}">Results</button></td></tr>`,
            )
            .join('')}
        </tbody></table>
        <div data-results-box="${esc(contestId)}"></div>`;
        $$('[data-results]', box).forEach((b) =>
          b.addEventListener('click', async () => {
            const out = $(`[data-results-box="${CSS.escape(contestId)}"]`, box);
            out.innerHTML = loading();
            const { data: rs } = await api(`/v1/rounds/${encodeURIComponent(b.dataset.results)}/results`).catch(() => ({ data: [] }));
            // Intentos de cada skater, con los ceros visibles: son informacion, no ruido.
            const withAttempts = await Promise.all(
              rs.slice(0, 40).map(async (r) => ({
                ...r,
                attempts: (await api(`/v1/results/${encodeURIComponent(r.id)}/attempts`).catch(() => ({ data: [] }))).data,
              })),
            );
            const scoreCell = (list) =>
              list.length
                ? list
                    .map((a) => {
                      const v = Number(a.points);
                      return `<span class="${v > 0 ? '' : 'dim'}">${dec(a.points)}${a.is_valid === false ? '×' : ''}</span>`;
                    })
                    .join(' · ')
                : '—';
            out.innerHTML = rs.length
              ? `<table style="margin-top:10px"><thead><tr><th>#</th><th>Athlete</th><th class="r">Total</th><th>Attempts</th><th class="r">Start</th><th></th></tr></thead><tbody>
                  ${withAttempts
                    .map(
                      (r) => `<tr><td class="mono">${r.rank ?? '—'}</td><td>${esc(r.full_name)}</td>
                      <td class="r mono">${dec(r.total)}</td><td class="mono" style="font-size:.92em">${scoreCell(r.attempts)}</td>
                      <td class="r mono dim">${r.start_order ?? '—'}</td>
                      <td class="r"><button class="btn btn-sm" data-attempts="${esc(r.id)}">Attempts</button></td></tr>`,
                    )
                    .join('')}
                  </tbody></table>
                  <div data-attempts-box></div>`
              : empty('No results in this round.');

            $$('[data-attempts]', out).forEach((ab) =>
              ab.addEventListener('click', async () => {
                const box2 = $('[data-attempts-box]', out);
                box2.innerHTML = loading();
                const { data: attempts } = await api(`/v1/results/${encodeURIComponent(ab.dataset.attempts)}/attempts`).catch(() => ({ data: [] }));
                box2.innerHTML = attempts.length
                  ? `<table style="margin-top:10px"><thead><tr><th>Attempt</th><th>Format</th><th>Result</th><th class="r">Points</th><th>Jueces</th><th>Tricks</th></tr></thead><tbody>
                      ${attempts
                        .map(
                          (a) => `<tr>
                            <td class="mono">${esc(a.label ?? a.seq)}</td>
                            <td>${a.mode === 'best_trick' ? chip('best trick') : chip('run')}</td>
                            <td>${a.is_valid ? chip('landed', 'good') : chip('missed', 'bad')}</td>
                            <td class="r mono">${dec(a.points)}</td>
                            <td class="mono dim">${(a.scores ?? []).map((s) => `${esc(s.judge)}:${dec(s.score, 1)}${s.discarded ? '×' : ''}`).join(' ') || '—'}</td>
                            <td>${trickChips(a.tricks)}</td>
                          </tr>`,
                        )
                        .join('')}
                    </tbody></table>`
                  : empty('No attempts.');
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

/* -------------------------- analytics -------------------------- */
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
        <div class="card-head"><h3>Start-order effect</h3><span class="hint">${int(o?.n)} observations</span></div>
        ${o
          ? `<dl class="kv">
              <div><dt>Corr. order ↔ total</dt><dd>${dec(o.corr_order_total, 3)}</dd></div>
              <div><dt>Corr. order ↔ rank</dt><dd>${dec(o.corr_order_rank, 3)}</dd></div>
              <div><dt>Total 1st–3rd</dt><dd>${dec(o.avg_first_three)}</dd></div>
              <div><dt>Total rest</dt><dd>${dec(o.avg_rest)}</dd></div>
              <div><dt>Rank 1st–3rd</dt><dd>${dec(o.rank_first_three)}</dd></div>
              <div><dt>Rank rest</dt><dd>${dec(o.rank_rest)}</dd></div>
            </dl>
            <p class="hint" style="margin-top:12px">Start order is assigned, not drawn. The first skaters post a better average rank with a lower score: that is seeding, not a causal advantage.</p>`
          : empty('No order data.')}
      </section>

      <section class="card">
        <div class="card-head"><h3>Consistency by season</h3><span class="hint">tasa of acierto</span></div>
        ${lineChart(seasonSeries, { width: 560, height: 200 })}
      </section>
    </div>

    <div class="grid grid-2" style="margin-top:12px">
      <section class="card">
        <div class="card-head"><h3>Sponsors</h3><span class="hint">association, not causation</span></div>
        ${(sponsors?.data ?? []).length
          ? `<table><thead><tr><th>Brand</th><th class="r">Athletes</th><th class="r">Wins</th><th class="r">Podiums</th><th class="r">Average rank</th></tr></thead><tbody>
              ${sponsors.data
                .map(
                  (s) => `<tr><td>${esc(s.sponsor)}</td><td class="r mono">${int(s.athletes)}</td>
                  <td class="r mono">${int(s.wins)}</td><td class="r mono">${int(s.podiums)}</td><td class="r mono">${dec(s.avg_rank)}</td></tr>`,
                )
                .join('')}
            </tbody></table>`
          : empty('No sponsorship data.')}
      </section>

      <section class="card">
        <div class="card-head"><h3>Judges panel</h3><span class="hint">${esc(eventId ?? '')}</span></div>
        ${judgeRows
          ? `<table><thead><tr><th>Judge</th><th class="r">Severity</th><th class="r">SE</th><th class="r">Ajuste</th><th class="r">n</th></tr></thead><tbody>${judgeRows}</tbody></table>
             <p class="hint" style="margin-top:12px">J1–J5 are slots, not stable people across events. Do not aggregate across events.</p>`
          : empty('No panel for the latest event.')}
      </section>
    </div>
  `;
}

/* ----------------------------- API ----------------------------- */
const ENDPOINTS = [
  ['GET', '/v1/meta', 'Coverage, counts and corpus limits'],
  ['GET', '/v1/seasons', 'Seasons with event counts'],
  ['GET', '/v1/events', 'Events, paged with limit and offset'],
  ['GET', '/v1/events/{id}', 'Event with its competitions'],
  ['GET', '/v1/events/{id}/results', 'Results by competition and gender'],
  ['GET', '/v1/events/{id}/videos', 'Linked videos with duration and chapters'],
  ['GET', '/v1/events/{id}/video-log', 'Tricks mentioned in the commentary'],
  ['GET', '/v1/events/{id}/skate-attempts', 'Attempts measured from video: air, pop, obstacle, landed'],
  ['GET', '/v1/events/{id}/video-scores', 'Scores read off the broadcast scoreboard (OCR)'],
  ['GET', '/v1/contests/{id}/leaderboard', 'Competition standings'],
  ['GET', '/v1/contests/{id}/rounds', 'Rounds of the competition'],
  ['GET', '/v1/contests/{id}/prizes', 'Prize money'],
  ['GET', '/v1/rounds/{id}', 'Round with rules and state'],
  ['GET', '/v1/rounds/{id}/entries', 'Entries with order, bib and seed'],
  ['GET', '/v1/rounds/{id}/results', 'Round results'],
  ['GET', '/v1/results/{id}', 'One skater result in one round'],
  ['GET', '/v1/results/{id}/attempts', 'Attempts with judge scores and tricks'],
  ['GET', '/v1/attempts/{id}/scores', 'The five scores of one attempt'],
  ['GET', '/v1/attempts/{id}/tricks', 'Trick, obstacle, family and whether it landed'],
  ['GET', '/v1/athletes', 'Paged athletes'],
  ['GET', '/v1/athletes/{id}', 'Profile with career and consistency'],
  ['GET', '/v1/athletes/{id}/results', 'Athlete results'],
  ['GET', '/v1/athletes/{id}/attempts', 'Attempts with tricks and outcome'],
  ['GET', '/v1/athletes/{id}/consistency', 'Land rate by format and season'],
  ['GET', '/v1/athletes/{id}/metrics', 'Computed metrics for the athlete'],
  ['GET', '/v1/tricks/leaderboard', 'Tricks by land rate, points and obstacle'],
  ['GET', '/v1/metrics/rankings', 'Plackett-Luce ranking by gender'],
  ['GET', '/v1/metrics/definitions', 'Definition of every metric'],
  ['GET', '/v1/metrics', 'Metric values'],
  ['GET', '/v1/panels', 'Panel severity and disagreement'],
  ['GET', '/v1/analytics/order-effect', 'Start order against outcome'],
  ['GET', '/v1/analytics/sponsors', 'Wins and podiums by brand'],
  ['GET', '/v1/analytics/consistency', 'Global land rate by format and attempt'],
  ['GET', '/v1/videos/{id}', 'Video metadata'],
];

const QUERIES = [
  ['Who lands the most?', '/v1/athletes/{id}/consistency'],
  ['Which trick gets missed most?', '/v1/tricks/leaderboard?min_n=5'],
  ['How does the panel score?', '/v1/results/{id}/attempts'],
  ['What was done on each attempt?', '/v1/attempts/{id}/tricks'],
  ['Does going first matter?', '/v1/analytics/order-effect'],
  ['How much does each brand win?', '/v1/analytics/sponsors'],
];

const FAQ = [
  [
    'Why is the dashboard free and the API paid?',
    'The dashboard is the proof: if the data is useful, you integrate it with the API instead of scraping files. The API adds pagination, filters, a sync every 6 hours and a stable response for your product.',
  ],
  [
    'How many free calls do I get?',
    'One thousand per day on the free plan, no credit card. RapidAPI enforces the limit and it resets daily at midnight UTC.',
  ],
  [
    'How do I authenticate a call?',
    'Two headers: <code>x-rapidapi-key</code> with your key and <code>x-rapidapi-host: sls-sabermetrics.p.rapidapi.com</code>. Nothing else.',
  ],
  [
    'Are the tricks official?',
    'No. Names come from aligning the video commentary with the attempt, at <code>confidence 0.30</code> and method <code>transcript_order</code>. Results, attempts and judge scores do come from the official source.',
  ],
  [
    'What is an attempt versus a miss?',
    'An attempt is one try. <code>made</code> and <code>missed</code> come from the source <code>is_valid</code>. In a run, a fall invalidates the whole attempt even if tricks were landed before it.',
  ],
  [
    'Why are some events missing?',
    'Coverage is 2018–2026 in atomic data. 2010–2017 and 2020 are podiums only. <code>/v1/meta</code> declares the exact coverage and the missing fields.',
  ],
  [
    'Can I use the data commercially?',
    'Results are sports data from the official source. Trick names are our inference. Check the RapidAPI terms and credit the source.',
  ],
  [
    'Is there a page limit?',
    'Yes: <code>limit</code> is capped at 100 and <code>offset</code> pages through the data. Each page is one call.',
  ],
  [
    'Are the ratings final?',
    'No. They are gender-separated Plackett-Luce with shrinkage and bootstrap. They stay marked experimental until the 2026 backtest passes.',
  ],
];

function viewApi(root) {
  root.innerHTML = `
    <div class="grid grid-2">
      <section class="card">
        <div class="card-head"><h3>Get started</h3><span class="hint">1,000 free calls per day</span></div>
        <p class="muted" style="font-size:.86rem;margin-bottom:12px">
          Subscribe to the free plan on RapidAPI, copy your key and make the first call.
        </p>
        <pre class="mono" style="background:var(--surface-2);padding:14px;border-radius:9px;overflow:auto;font-size:.76rem;line-height:1.7">curl "https://sls-sabermetrics.p.rapidapi.com/v1/meta" \\
  -H "x-rapidapi-key: YOUR_KEY" \\
  -H "x-rapidapi-host: sls-sabermetrics.p.rapidapi.com"</pre>
        <p style="margin-top:14px">
          <a class="btn btn-primary" href="${RAPIDAPI_URL}" target="_blank" rel="noopener">Open on RapidAPI</a>
        </p>
      </section>

      <section class="card">
        <div class="card-head"><h3>Response format</h3></div>
        <pre class="mono" style="background:var(--surface-2);padding:14px;border-radius:9px;overflow:auto;font-size:.76rem;line-height:1.7">{
  "data": { },
  "meta": {
    "as_of": "2026-11-27T15:58:00Z",
    "count": 44
  }
}</pre>
        <p class="hint" style="margin-top:12px">
          All errors use <code>application/problem+json</code> with <code>title</code>, <code>status</code> and <code>detail</code>.
        </p>
      </section>
    </div>

    <section class="card" style="margin-top:12px">
      <div class="card-head"><h3>Endpoints</h3><span class="hint">${ENDPOINTS.length} routes</span></div>
      <div class="endpoint-list">
        ${ENDPOINTS.map(
          ([verb, path, desc]) => `<div class="endpoint"><span class="verb">${verb}</span><span class="path">${esc(path)}</span><span class="desc">${esc(desc)}</span></div>`,
        ).join('')}
      </div>
    </section>

    <section class="card" style="margin-top:12px">
      <div class="card-head"><h3>Frequently asked questions</h3></div>
      <div class="faq">
        ${FAQ.map(([q, a], i) => `<details ${i === 0 ? 'open' : ''}><summary>${esc(q)}</summary><p>${a}</p></details>`).join('')}
      </div>
    </section>
  `;
}

/* ---------------------------- router --------------------------- */
const ROUTES = [
  ['overview', 'Overview', viewResumen],
  ['athletes', 'Athletes', viewAthletes],
  ['tricks', 'Tricks', viewTricks],
  ['events', 'Events', viewEvents],
  ['analytics', 'Analytics', viewAnalitica],
  ['api', 'API', viewApi],
];

const TITLES = Object.fromEntries(ROUTES.map(([key, label]) => [key, label]));
const SUBTITLES = {
  overview: 'Corpus status, ranking and global consistency.',
  athletes: 'Profile, career and land rate per athlete.',
  tricks: 'Land rate and points per trick and obstacle.',
  events: 'Seasons, competitions, rounds and attempts.',
  analytics: 'Start order, judge panel and sponsorships.',
  api: 'Route catalogue and free-tier guide.',
};

let currentView = null;

async function render(explicitKey) {
  const nav = $('#nav');
  nav.hidden = false;
  nav.innerHTML = ROUTES.map(
    ([key, label]) => `<a href="#/${key}" ${currentView === key ? 'aria-current="page"' : ''}>${label}</a>`,
  ).join('');

  const hash = explicitKey ?? location.hash.replace(/^#\/?/, '');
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
    decorateCards(root);
    $('#dashMeta').textContent = hasKey()
      ? `api · ${new Date().toISOString().slice(0, 16).replace('T', ' ')} UTC`
      : `data as of ${date(corpusAsOf)}`;
  } catch (err) {
    if (err?.locked) {
      root.innerHTML = `<section class="card" style="text-align:center;padding:44px 24px">
        <h3 style="font-size:1.1rem">${esc(err.message)}</h3>
        <p class="muted" style="margin:10px 0 20px;font-size:.86rem">
          The dashboard serves the full corpus from static files. This resource is not
          in the published snapshot; the API delivers it instantly.
        </p>
        <a class="btn btn-primary" href="${RAPIDAPI_URL}" target="_blank" rel="noopener">See the API</a>
      </section>`;
      return;
    }
    root.innerHTML = errorBox(err.message ?? String(err));
  }
}

/* Secciones retraibles: click en la cabecera de una tarjeta. */
document.addEventListener('click', (event) => {
  const head = event.target.closest('.card > .card-head');
  if (!head) return;
  if (event.target.closest('button, a, select, input, option')) return;
  head.parentElement.classList.toggle('collapsed');
});

/** Añade un botón visible de plegar a cada tarjeta. */
function decorateCards(root = document) {
  $$('.card > .card-head', root).forEach((head) => {
    if (head.querySelector('.card-toggle')) return;
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'card-toggle';
    btn.textContent = '▾';
    btn.setAttribute('aria-expanded', 'true');
    btn.setAttribute('aria-label', 'Collapse section');
    btn.addEventListener('click', (event) => {
      event.stopPropagation();
      const card = head.parentElement;
      const collapsed = card.classList.toggle('collapsed');
      btn.textContent = collapsed ? '▸' : '▾';
      btn.setAttribute('aria-expanded', String(!collapsed));
    });
    head.appendChild(btn);
  });
}

/* ----------------------------- boot ------------------------ */
function showLanding() {
  demoMode = false;
  $('#landing').hidden = false;
  $('#dash').hidden = true;
  $('#demoBanner').hidden = true;
  $('#nav').hidden = true;
  $('#logoutBtn').hidden = true;
  $('#loginBtn').hidden = false;
  $('#loginBtn').textContent = 'Load key';
}

function showDash() {
  $('#landing').hidden = true;
  $('#dash').hidden = false;
  $('#logoutBtn').hidden = demoMode;
  $('#loginBtn').hidden = false;
  $('#loginBtn').textContent = demoMode ? 'Load key' : 'My key';
  $('#demoBanner').hidden = !demoMode;
  if (demoMode) {
    $('#demoDate').textContent = date(corpusAsOf);
  }
  const target = pendingView
    ? `#/${pendingView}`
    : !location.hash || location.hash === '#/'
      ? '#/overview'
      : null;
  const key = pendingView;
  pendingView = null;
  if (target) history.replaceState(null, '', target);
  render(key);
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
        .join('') || empty('No route matches.');
    $('#endpointCount').textContent = `${list.length} of ${ENDPOINTS.length}`;
  };
  renderEndpoints();
  $('#endpointFilter').addEventListener('input', (e) => renderEndpoints(e.target.value));
}

let openKeyDialog = () => {};
let pendingView = null;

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
      if (!res.ok) throw new Error(`RapidAPI responded ${res.status}`);
      localStorage.setItem(KEY_STORE, key);
      cache.clear();
      athleteIndex = null;
      demoMode = false;
      dialog.close();
      showDash();
    } catch (err) {
      error.textContent = `Could not validate the key: ${err.message}`;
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

  // Enlace directo que sobrevive cuando el cliente pierde el fragmento.
  const params = new URLSearchParams(location.search);
  const requestedView = params.get('view');
  if (requestedView) pendingView = requestedView;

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
  else if (params.has('demo')) showDemo().catch(() => showLanding());
  else showLanding();
}

boot();
