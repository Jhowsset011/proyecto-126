// Compila la versión con login para Cloudflare (dist-app/), servida en la raíz del subdominio.
import {build} from 'vite';
import {copyFile, mkdir, rm, writeFile} from 'node:fs/promises';
import path from 'node:path';
const root = process.cwd(), out = path.join(root, 'dist-app');
await rm(out, {recursive: true, force: true});
await mkdir(out, {recursive: true});
process.env.VITE_APP_MODE = 'server';
await build({configFile: path.join(root, 'pages-app/vite.config.ts'), base: '/', build: {outDir: out, emptyOutDir: true}});
for (const f of ['favicon.png','apple-touch-icon.png']) await copyFile(path.join(root,'public',f),path.join(out,f));
// Cabeceras de seguridad para los archivos estáticos (Cloudflare las lee de _headers).
const csp = ["default-src 'self'", "script-src 'self' https://suggestqueries.google.com", "connect-src 'self' https://gaming.kodex.com.do https://trends.google.com", "img-src 'self' data:", "style-src 'self' 'unsafe-inline'", "font-src 'self'", "frame-ancestors 'none'", "base-uri 'self'", "form-action 'self'"].join('; ');
await writeFile(path.join(out, '_headers'), `/*\n  Content-Security-Policy: ${csp}\n  X-Frame-Options: DENY\n  X-Content-Type-Options: nosniff\n  Referrer-Policy: same-origin\n  Permissions-Policy: camera=(), microphone=(), geolocation=()\n  Strict-Transport-Security: max-age=31536000\n`);
console.log('Versión con login compilada en dist-app/');
