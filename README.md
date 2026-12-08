# KODEX Radar

Radar de demanda de KODEX: cuántas veces se busca cada producto en Google desde República Dominicana.

- **Versión con login:** https://radar.kodex.com.do (Cloudflare Worker + base de datos D1).
- **Versión de ejemplo:** https://jhowsset011.github.io/proyecto-126/ (GitHub Pages, sin login, con datos reales de una prueba).

## Qué hace

- **Un producto:** búsquedas al mes, 12 meses de historial, tendencia, mejor mes, CPC y variantes.
- **Comparar:** hasta 5 productos en la misma gráfica (búsquedas o índice 100) y mapa de temporada.
- **Lista:** hasta 1,000 palabras en una sola consulta a DataForSEO, con matriz de oportunidad, mapa de calor por mes, tabla ordenable y exportación CSV.
- **Demanda por días** (menú propio): hasta 5 productos y un mes; búsquedas estimadas por día, calendario de calor, mes anterior, día de la semana, quincena, acumulado, tabla con CSV e historial.
- **Calendario de pronóstico** (menú propio): qué días de un mes próximo serán fuertes, aprendido del día de la semana, la quincena y las fechas comerciales de RD; con nivel de confianza y prueba de acierto.
- **Caché por producto y mes** en Google Trends: lo ya buscado sale gratis en cualquier combinación.
- **Caché de 30 días:** una palabra ya consultada sale gratis durante 30 días.
- **Límite diario de gasto** (`DAILY_BUDGET_USD`, 1 USD por defecto) e historial compartido del equipo.
- **Usuarios:** el administrador crea cuentas para empleados; contraseñas con PBKDF2 y sesiones en cookie HttpOnly.

Los datos vienen de DataForSEO · Google Ads Search Volume y Google Trends Explore (ubicación 2214, República Dominicana). Las claves de DataForSEO solo existen como secretos en Cloudflare; el navegador nunca las ve. Ver `demand-api/README.md` para la instalación.

## Estructura

| Carpeta | Contenido |
| --- | --- |
| `pages-app/` | Interfaz (React 19 + TypeScript + Vite + Recharts). |
| `demand-api/` | Servidor (Cloudflare Worker): login, D1, caché y llamada a DataForSEO. |
| `lib/` | Lógica compartida: limpieza de palabras, resumen de datos, intención. |
| `tests/` | Pruebas con `node --test` y una D1 simulada sobre SQLite. |
| `docs/` | Versión de ejemplo compilada para GitHub Pages (`main:/docs`). |

## Comandos

```sh
npm ci
npm test
npm run typecheck
npm run lint
npm run build:app     # versión con login → dist-app/ (la sirve el Worker)
npm run build:pages   # versión de ejemplo → docs/
npm run dev           # compila y arranca el Worker en local
```

## Publicación

Cloudflare Workers Builds publica automáticamente cada cambio en la rama de producción:

- Build: `npm ci && npm run build:app`
- Deploy: `npx wrangler deploy --config demand-api/wrangler.toml`

Secretos (solo se escriben en Cloudflare, nunca en el código ni en chats): `DATAFORSEO_LOGIN`, `DATAFORSEO_PASSWORD`, `SETUP_CODE`.
