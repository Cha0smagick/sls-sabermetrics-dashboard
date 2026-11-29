# SLS Sabermetrics — tablero

Ventana pública de la API [SLS Sabermetrics](https://rapidapi.com/Cha0smagick/api/sls-sabermetrics):
datos de Street League Skateboarding intento por intento, con notas de juez,
trucos por intento, consistencia y ratings.

Sitio: **https://cha0smagick.github.io/sls-sabermetrics-dashboard/**

## Qué hay aquí

Solo el cliente estático. No hay backend, ni esquema de base de datos, ni claves.

| Archivo | Contenido |
|---|---|
| `index.html` | Landing, catálogo de endpoints y FAQ |
| `styles.css` | Tokens y componentes |
| `app.js` | Cliente de la API, router y vistas |
| `check.mjs` | Autochequeo: ids del DOM y rutas de la API |

Sin dependencias, sin build. Se sirve tal cual desde GitHub Pages.

## La clave

La landing, los endpoints y el FAQ se ven sin clave. Las vistas con datos piden
una clave de RapidAPI, la validan contra `/v1/meta` y la guardan en
`localStorage` de ese navegador. Nunca se escribe en el repositorio ni viaja a
un servidor nuestro: va directa a RapidAPI.

Para borrarla: botón «Cerrar sesión».

## Local

```bash
python -m http.server 8080
# http://localhost:8080
```

## Autochequeo

```bash
node check.mjs
```

Verifica que cada `#id` usado por el script exista y que cada llamada apunte a
una ruta real de la API.

## Límites y honestidad

- 1.000 llamadas al día en el plan gratuito; el tablero cachea 10 minutos.
- Los resultados, intentos y notas de juez vienen de la fuente oficial.
- Los nombres de truco son alineación de narración con `confidence 0.30`, no
  etiquetado oficial. El tablero lo dice en cada vista.
- Cobertura declarada por `/v1/meta`: 2018–2026 atómico.

No afiliado a Street League Skateboarding.
