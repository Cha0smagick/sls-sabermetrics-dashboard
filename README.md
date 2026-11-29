# SLS Sabermetrics — dashboard

Public shop window for the [SLS Sabermetrics API](https://rapidapi.com/Cha0smagick/api/sls-sabermetrics):
Street League Skateboarding data, attempt by attempt, with judge scores, tricks per
attempt, consistency and ratings.

Site: **https://cha0smagick.github.io/sls-sabermetrics-dashboard/**

## The model

Atomic data is not published here: the dashboard serves aggregates only. Attempt-by-attempt detail (judge scores, per-event and per-athlete JSON) lives behind the API key.

The data is open in the dashboard. What you buy is the API: the same information
served on demand, paginated, filterable and synced every 6 hours.

| In the dashboard | With the API |
|---|---|
| Full corpus as static JSON | Same numbers, served per request |
| A snapshot of one date | Fresh every 6 hours |
| Manual file download | Pagination, filters and support |

Video transcripts are **not** published here: they are the product's differentiator.

## What is here

Static client and data. No backend, no schema, no keys.

| Path | Content |
|---|---|
| `index.html` | Landing, endpoint catalogue and FAQ |
| `styles.css` | Tokens and components |
| `app.js` | Client, router and views; reads `data/` |
| `data/index.json` | Index: competition, round and result → event |
| `check.mjs` | Self-check of DOM ids and API routes |

## The key (optional)

Without a key the dashboard runs on the files in `data/`. If you paste a RapidAPI
key it switches to live data: server-side filters, freshly synced corpus and
pagination. The key is validated against `/v1/meta` and stored only in your browser.

## Regenerating the data

From the private API repository:

```bash
RAPIDAPI_PROXY_SECRET=... node scripts/export-static.mjs ../sls-dashboard
```

It resumes: existing files are skipped. Use `--fresh` to start over.

## Local

```bash
python -m http.server 8080
# http://localhost:8080
# http://localhost:8080/?demo=1  opens the dashboard directly
```

## Limits and honesty

- 1,000 calls per day on the free API plan.
- Results, attempts and judge scores come from the official source.
- Trick names are commentary alignment at `confidence 0.30`, not official tagging.
  The dashboard says so in every view.
- Coverage declared by `/v1/meta`: 2018–2026 atomic.

Not affiliated with Street League Skateboarding.
