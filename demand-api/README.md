# KODEX Radar en Cloudflare (Worker + D1)

Un solo Worker sirve la página (carpeta `dist-app/`, compilada con `npm run build:app`) y la API `/api/*`. Toda la página está protegida con usuario y contraseña; las credenciales de DataForSEO solo existen como secretos de Cloudflare.

## Rutas
- `GET /api/session`, `POST /api/setup` (primer administrador, requiere `SETUP_CODE` y solo funciona si no hay usuarios), `POST /api/login`, `POST /api/logout`, `POST /api/password`.
- `POST /api/volume` `{ "keywords": [...], "compare": bool }` (máx. 50) → búsquedas mensuales en Google RD (`location_code` 2214). Caché de 7 días en D1.
- `POST /api/related` `{ "keyword": "..." }` → hasta 30 variantes con volumen.
- `GET /api/history?offset=N` → historial de búsquedas del equipo.
- Solo administradores: `GET/POST /api/users`, `POST /api/users/:id`.

## Seguridad
- Contraseñas con PBKDF2-SHA256 y sal; sesión en cookie `HttpOnly; Secure; SameSite=Strict` de 7 días (se guarda solo el hash del token).
- 5 intentos fallidos por usuario o IP bloquean el login 15 minutos.
- Las peticiones que modifican datos exigen el mismo origen y `Content-Type: application/json`.
- Límite de gasto diario en DataForSEO: `DAILY_BUDGET_USD` (por defecto 1) en `wrangler.toml`.

## Configuración en Cloudflare
1. D1 `kodex-radar` (su ID ya está en `wrangler.toml`). Las tablas se crean solas.
2. Workers & Pages → Import a repository → este repositorio, carpeta raíz `/`.
   - Build command: `npm ci && npm run build:app`
   - Deploy command: `npx wrangler deploy --config demand-api/wrangler.toml`
   - Variable de compilación `NODE_VERSION = 22`.
3. Settings → Variables and Secrets (tipo *Secret*): `DATAFORSEO_LOGIN`, `DATAFORSEO_PASSWORD` (DataForSEO → API Access) y `SETUP_CODE` (código largo inventado, solo para crear el primer administrador).
4. Abrir la dirección del Worker y crear el administrador.
5. Dominio propio: `radar.kodex.com.do`, definido en `[[routes]]` de `wrangler.toml` (la zona `kodex.com.do` está en Cloudflare).

## Desarrollo local
`demand-api/.dev.vars` (no se sube) con `DATAFORSEO_LOGIN`, `DATAFORSEO_PASSWORD` y `SETUP_CODE`; luego `npm run build:app` y `npx wrangler dev` dentro de `demand-api/`.
