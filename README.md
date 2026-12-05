# Proyecto 126 · KODEX Radar en GitHub Pages

Aplicación que se ejecuta directamente en **https://jhowsset011.github.io/proyecto-126/**, sin redirigir ni cargar la aplicación de otro alojamiento.

## Buscador por producto

El buscador acepta marcas, modelos o frases como «monitor MSI» e «impresora Epson». Cada consulta guarda un informe con sugerencias reales de Google y su clasificación lingüística. El catálogo y el tráfico de KODEX no intervienen en ese informe.

El código del conector de volúmenes e histórico por país está preparado, pero **no está activado ni validado con una cuenta autorizada**. Las publicaciones de vendedores, solicitudes públicas y comentarios siguen sin conectar. Se muestran como pendientes; los enlaces de comprobación externa no se cuentan como datos. El conector directo requiere autorización de Google y acceso Basic; los tokens son temporales y no se guardan. La lista de competidores se añadirá posteriormente. No se suman variantes importadas como tamaño del mercado.

## Versión GitHub Pages

- React y TypeScript compilados como archivos estáticos en `docs/`.
- Google Autocomplete consultado directamente desde el navegador mediante su respuesta pública JSONP. Español, preferencia de región RD; no verifica la ubicación de los usuarios ni mide búsquedas mensuales.
- Catálogo KODEX consultado directamente con CORS, clasificación conservadora de productos completos y precios normalizados.
- Se intenta consultar Trends RSS. Si la fuente no autoriza consultas entre sitios, se registra el fallo; no se inventan resultados ni se usa un proxy externo.
- Importación CSV/TSV o texto pegado, con volúmenes exactos o rangos, país declarado, fuente y período.
- Historial y favoritos en **IndexedDB del navegador**. Persisten al recargar, pero no se sincronizan entre dispositivos ni con el alojamiento anterior. El navegador puede eliminar almacenamiento; usa los respaldos.
- Exportar/restaurar respaldo JSON desde Historial. La restauración combina registros y conserva los existentes; omite duplicados. Los respaldos son privados: no subirlos a GitHub.
- Sin inicio de sesión. Quien tenga acceso a este perfil del navegador puede leer sus análisis.
- Escaneo manual mientras la página está abierta. Sin claves privadas en el cliente, llamadas al servidor anterior, telemetría ni cron en segundo plano.

Las sugerencias son pistas, no conteos de compradores. Para comparar demanda se necesitan métricas de RD importadas o de una conexión API autorizada. La intención se infiere del lenguaje y no constituye probabilidad de conversión.

## Conector directo de Google Ads

El proyecto de Google Cloud es `kodex-radar-rd-126`. El conector usa Google Identity Services y la API REST v26 directamente desde GitHub Pages. La prueba de CORS del endpoint de métricas históricas respondió permitiendo el origen `https://jhowsset011.github.io` y las cabeceras `authorization,content-type`.

`pages-app/google-config.json` acepta solo un **ID de cliente OAuth público**, nunca un secreto OAuth. Mientras `clientId` esté vacío, el botón permanece deshabilitado y no se carga el script de identidad de Google. No hay credenciales listas ni conexión implícita por haber habilitado la API.

El usuario autoriza el scope de Ads en Google y el token de corta duración se guarda solo en memoria. No se solicita refresh token, no se persisten tokens y no se implementan métodos de modificación de anuncios. La conexión se pierde al recargar. El ID de cuenta se valida y las solicitudes fijan RD (`2214`), español (`1003`) y `GOOGLE_SEARCH`. Los resultados, sus errores y la fecha se guardan como parte de cada análisis local. Se preservan valores ausentes, ceros explícitos y variantes agrupadas; no se suman variantes como tamaño del mercado.

Para activar faltan: verificar la marca para el acceso Basic, obtener la aprobación de Google para Keyword Planning, crear un cliente OAuth de tipo Web con origen autorizado `https://jhowsset011.github.io`, colocar su ID público en la configuración y autorizar una consulta real desde el sitio publicado. La creación de credenciales y la autorización de la cuenta requieren confirmación del titular. No se debe afirmar que la integración está operativa antes de esa prueba.

La política pública de la aplicación está en `pages-app/privacidad.html` y se copia a `docs/privacidad.html` en el build. Consultar las [reglas de acceso](https://developers.google.com/google-ads/api/docs/api-policy/access-levels), [verificación de marca](https://developers.google.com/google-ads/api/docs/api-policy/brand-verification) y [modelo de token](https://developers.google.com/identity/oauth2/web/guides/use-token-model) antes de configurar Google.

## Construir y publicar

```sh
npm ci
npm run build:pages
npm test
node node_modules/typescript/bin/tsc --noEmit
```

`pages-app/` contiene la interfaz y el motor local. `lib/radar.ts` comparte el análisis de consultas, categorías y precios. `scripts/build-pages.mjs` produce `docs/index.html`, `docs/assets/`, `docs/favicon.svg` y `.nojekyll`. Los archivos compilados se incluyen en Git porque Pages está configurado para publicar `main:/docs`. El build conserva `docs/PLATFORM.md`.

La configuración `base: /proyecto-126/` mantiene los recursos en el mismo dominio y subdirectorio. No hay redirección, iframe remoto ni backend necesario para esta versión.

## Historial del alojamiento anterior

El código anterior con servidor y D1 se conserva en `app/`, `worker/` y `db/` como referencia y alternativa de alojamiento. Sus datos no se borran ni se transfieren automáticamente al origen de GitHub. El desarrollo y la publicación de la versión con servidor están documentados en `docs/PLATFORM.md`.

---

## Documentación de la versión anterior con servidor

# KODEX Radar RD

Aplicación nueva para descubrir productos y analizar señales comerciales en República Dominicana. No depende del proyecto anterior de Muse y no migra ni modifica su historial.

## Qué hace

- Escaneo manual de 14 categorías tecnológicas/gaming, con el mismo número de consultas por categoría.
- Google Autocomplete, con DuckDuckGo Autocomplete como respaldo, para descubrir términos (sin equiparar sugerencias con volumen).
- Google Trends RSS DO para detectar tendencias tecnológicas generales.
- Cruce con el catálogo público KODEX, precios monetarios normalizados y clasificación conservadora de productos completos.
- Búsqueda web opcional con Brave; exige `BRAVE_SEARCH_API_KEY` como secreto del servidor. Sin clave muestra «Sin conectar».
- Importación CSV/TSV UTF-8 o UTF-16 de Keyword Planner, con país declarado, fuente y mes de referencia. Conserva rangos y rechaza volúmenes inválidos y archivos repetidos.
- Clasificación explicable de intención por lenguaje: compra explícita, evaluación comercial o exploratoria. No calcula probabilidades de compra.
- Seguimiento privado por usuario, historial paginado, exportación CSV y fuentes con estado por categoría.

No hay datos de demanda simulados, índice de máximo 100%, estimaciones de personas únicas, ni censo de redes sociales. La presencia de una página comercial no cuenta como demanda de consumidores.

## Empezar

1. Abre el sitio privado e inicia sesión con ChatGPT.
2. Pulsa **Escanear ahora** para obtener términos y el cruce con inventario. Los fallos se registran por fuente.
3. Exporta búsquedas de Keyword Planner filtradas por República Dominicana.
4. Usa **Importar datos**, selecciona el archivo y declara el período y la ventana del promedio en el nombre de fuente.
5. Revisa consultas, intención y evidencia; guarda productos para validar con una oferta real.

Importación mínima:

```csv
consulta,volumen,producto,categoria,volumen anterior
```

También se admiten `Keyword` / `Avg. monthly searches` y sus equivalentes en español. `producto`, `categoria` y `volumen anterior` son opcionales. Las sumas de consultas pueden solaparse por variantes cercanas; no son tamaño total de mercado. La variación se calcula únicamente con volúmenes exactos y un valor anterior positivo, cuya comparabilidad declara quien importa.

## Arquitectura

React + Vinext, TypeScript, Cloudflare Worker y D1. El sitio es privado en Sites. Cada registro y seguimiento se vincula al ID de usuario inyectado por la plataforma; los endpoints rechazan visitantes anónimos. El estado se guarda en D1, no en el navegador. Las importaciones y exploraciones se añaden al historial. Un escaneo registra su transición de iniciado a completo/fallido; los escaneos completos anteriores se conservan.

- `app/page.tsx`, `app/globals.css`: interfaz responsive.
- `lib/radar.ts`: clasificación, CSV, moneda, categorías y validación de enlaces.
- `lib/server.ts`: recolectores y acceso a datos.
- `app/api/`: dashboard, escaneo, importación, exploración y seguimiento.
- `db/schema.ts`, `drizzle/`: esquema y migración de D1.
- `tests/domain.test.mjs`: regresiones del motor.
- `.openai/hosting.json`: identidad del sitio y binding D1 `DB`.

## Desarrollo y publicación

Node >=22.13, dependencias bloqueadas con npm. `npm ci`, `npm run dev`. Para cambios de esquema: `npm run db:generate`, revisar SQL y aplicar solo migraciones pendientes en la base local de vista previa. La documentación de operación del starter está en `docs/PLATFORM.md`.

Pruebas:

```sh
node --test tests/domain.test.mjs
node node_modules/typescript/bin/tsc --noEmit
```

Publicar mediante la habilidad Sites y sus helpers de instalación, build, sincronización y despliegue privado. El repositorio de Sites mantiene la procedencia exacta del despliegue; este repositorio GitHub conserva el código fuente del mismo proyecto. No subir `.wrangler`, credenciales, bases de datos locales, `.env`, `node_modules` ni `dist`.

## Fuentes y límites

- Catálogo: https://gaming.kodex.com.do/js/productos.json
- Autocomplete: Google con idioma español y preferencia `gl=do`; DuckDuckGo de respaldo general, sin afirmar ubicación dominicana; no verifica el país de los usuarios ni ofrece volúmenes. https://support.google.com/websearch/answer/7368877?hl=es
- Trends RSS: solo tendencias generales; que no haya coincidencias no demuestra demanda cero. https://support.google.com/trends/answer/4365533?hl=es
- Brave: `country=ALL`, contexto RD en la consulta y filtro por dominio/contenido y categoría. No se usa un código de país no soportado. https://api-dashboard.search.brave.com/api-reference/web/search/get

El catálogo puede tener clasificación incorrecta; solo se aceptan títulos compatibles con productos completos y se excluyen consumibles/accesorios identificados. Si no hay coincidencias no se afirma que el negocio carezca del producto. Las señales web y de redes requieren revisión del enlace original, no constituyen un censo ni ventas verificadas.

## Pendientes externos

- Conectar una clave de Brave para evidencia web automática. El secreto se configura en Sites, nunca en el cliente ni en GitHub.
- Importar volúmenes de búsqueda reales para medir demanda por producto.
- La primera versión se ejecuta manualmente; no se ha activado escaneo diario ni alertas comerciales con datos insuficientes.
- No se ha integrado conversión, margen, costo de importación ni ventas. Estos datos son necesarios para recomendar compras de inventario.
