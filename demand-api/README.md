# Servidor del buscador de demanda (Cloudflare Worker)

Intermediario entre la página (GitHub Pages) y DataForSEO. Guarda las credenciales, exige un código de acceso, limita el gasto diario y cachea resultados 7 días.

## Rutas
- `POST /api/volume` `{ "keywords": ["impresora epson", "ps5"] }` (máx. 50) → búsquedas mensuales en Google RD (`location_code` 2214).
- `POST /api/related` `{ "keyword": "impresora epson" }` → hasta 30 variantes con volumen.
- Cabecera obligatoria `X-Access-Code`. Solo se aceptan los orígenes de `ALLOWED_ORIGINS`.

## Configuración en Cloudflare
1. KV namespace `DEMAND_CACHE`; poner su ID en `wrangler.toml` (no es secreto).
2. Workers & Pages → Import a repository → este repositorio, carpeta raíz `demand-api`.
3. Settings → Variables and Secrets (tipo *Secret*): `DATAFORSEO_LOGIN`, `DATAFORSEO_PASSWORD` (los de DataForSEO → API Access) y `ACCESS_CODE`.
4. Compilar la página con `VITE_DEMAND_API_URL=https://<worker>.workers.dev npm run build:pages`.

`DAILY_BUDGET_USD` (por defecto 1) se cambia en `wrangler.toml`. El contador usa KV y es aproximado si hay muchas consultas simultáneas.
