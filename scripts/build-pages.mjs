import {build} from 'vite';
import {copyFile,mkdir,writeFile,rm} from 'node:fs/promises';
import path from 'node:path';
const root=process.cwd();await mkdir(path.join(root,'docs'),{recursive:true});await rm(path.join(root,'docs/assets'),{recursive:true,force:true});await build({configFile:path.join(root,'pages-app/vite.config.ts')});await copyFile(path.join(root,'public/favicon.svg'),path.join(root,'docs/favicon.svg'));await writeFile(path.join(root,'docs/.nojekyll'),'');

await copyFile(path.join(root,'pages-app/privacidad.html'),path.join(root,'docs/privacidad.html'));
