import { readFileSync } from 'node:fs';

const html = readFileSync('index.html', 'utf8');
const js = readFileSync('app.js', 'utf8');

const ids = new Set([
  ...[...html.matchAll(/id="([^"]+)"/g)].map((m) => m[1]),
  ...[...js.matchAll(/id="([^"]+)"/g)].map((m) => m[1]),
]);
const used = new Set([...js.matchAll(/\$\('#([a-zA-Z0-9_-]+)'/g)].map((m) => m[1]));
const missing = [...used].filter((id) => !ids.has(id));

const routes = new Set(['/v1/meta', '/v1/seasons', '/v1/events', '/v1/events/{id}', '/v1/events/{id}/results',
  '/v1/events/{id}/videos', '/v1/events/{id}/video-log', '/v1/events/{id}/skate-attempts', '/v1/events/{id}/video-scores', '/v1/contests/{id}/leaderboard', '/v1/contests/{id}/rounds',
  '/v1/contests/{id}/prizes', '/v1/rounds/{id}', '/v1/rounds/{id}/entries', '/v1/rounds/{id}/results',
  '/v1/results/{id}', '/v1/results/{id}/attempts', '/v1/attempts/{id}/scores', '/v1/attempts/{id}/tricks',
  '/v1/athletes', '/v1/athletes/{id}', '/v1/athletes/{id}/results', '/v1/athletes/{id}/attempts',
  '/v1/athletes/{id}/consistency', '/v1/athletes/{id}/metrics', '/v1/tricks/leaderboard',
  '/v1/metrics/rankings', '/v1/metrics/definitions', '/v1/metrics', '/v1/panels',
  '/v1/analytics/order-effect', '/v1/analytics/sponsors', '/v1/analytics/consistency', '/v1/videos/{id}']);

const calls = [...js.matchAll(/api\(`?"?'?"?(\/v1\/[^`'"?]*)/g)].map((m) => m[1]);
const normalize = (p) => p.replace(/\$\{[^}]+\}/g, '{id}');
const unknown = [...new Set(calls.map(normalize))].filter((p) => !routes.has(p));

console.log(`ids usados: ${used.size}, faltantes: ${missing.length}${missing.length ? ` -> ${missing.join(', ')}` : ''}`);
console.log(`llamadas tipadas: ${calls.length}, rutas desconocidas: ${unknown.length}${unknown.length ? ` -> ${unknown.join(', ')}` : ''}`);

const docCount = (js.match(/^\s*\['GET', '\/v1/gm) ?? []).length;
console.log(`endpoints documentados en ENDPOINTS: ${docCount} (esperado ${routes.size})`);

if (missing.length || unknown.length || docCount !== routes.size) {
  process.exitCode = 1;
  console.log('CHEQUEO CON FALLOS');
} else {
  console.log('CHEQUEO OK');
}
