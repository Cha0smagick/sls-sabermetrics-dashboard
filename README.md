# SLS Sabermetrics — tablero

Ventana pública de la API [SLS Sabermetrics](https://rapidapi.com/Cha0smagick/api/sls-sabermetrics):
datos de Street League Skateboarding intento por intento, con notas de juez,
trucos por intento, consistencia y ratings.

Sitio: **https://cha0smagick.github.io/sls-sabermetrics-dashboard/**

## El modelo

El dato está abierto en el tablero. Lo que se vende es la API: la misma
información servida al instante, paginada, con filtros y sincronizada cada 6 horas.

| En el tablero | Con la API |
|---|---|
| Corpus completo en JSON estático | Mismas cifras, servidas por petición |
| Foto fija de una fecha | Frescura cada 6 horas |
| Descarga manual del archivo | Paginación, filtros y soporte |

Las transcripciones de video **no** se publican aquí: son el diferencial del producto.

## Qué hay aquí

Cliente estático y datos. Sin backend, sin esquema, sin claves.

| Ruta | Contenido |
|---|---|
| `index.html` | Landing, catálogo de endpoints y FAQ |
| `styles.css` | Tokens y componentes |
| `app.js` | Cliente, router y vistas; lee `data/` |
| `data/index.json` | Índice: competencia, ronda y resultado → evento |
| `data/events/<id>.json` | Evento con rondas, resultados, intentos y notas |
| `data/athletes/<id>.json` | Perfil, consistencia e intentos con trucos |
| `check.mjs` | Autochequeo de ids del DOM y rutas de la API |

## La clave (opcional)

Sin clave el tablero funciona con los archivos de `data/`. Si pegas una clave de
RapidAPI, cambia a datos en vivo: filtros del servidor, corpus recién sincronizado
y paginación. La clave se valida contra `/v1/meta` y se guarda solo en tu navegador.

## Regenerar los datos

Desde el repositorio privado de la API:

```bash
RAPIDAPI_PROXY_SECRET=... node scripts/export-static.mjs ../sls-dashboard
```

Es reanudable: omite lo que ya existe. Con `--fresh` empieza de cero.

## Local

```bash
python -m http.server 8080
# http://localhost:8080
# http://localhost:8080/?demo=1  abre el tablero directamente
```

## Límites y honestidad

- 1.000 llamadas al día en la API, plan gratuito.
- Los resultados, intentos y notas de juez vienen de la fuente oficial.
- Los nombres de truco son alineación de narración con `confidence 0.30`, no
  etiquetado oficial. El tablero lo dice en cada vista.
- Cobertura declarada por `/v1/meta`: 2018–2026 atómico.

No afiliado a Street League Skateboarding.
