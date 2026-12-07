import {build} from 'vite';
import {copyFile,mkdir,writeFile,rm} from 'node:fs/promises';
import path from 'node:path';
const root=process.cwd();await mkdir(path.join(root,'docs'),{recursive:true});await rm(path.join(root,'docs/assets'),{recursive:true,force:true});await build({configFile:path.join(root,'pages-app/vite.config.ts')});for (const f of ['favicon.png','apple-touch-icon.png']) await copyFile(path.join(root,'public',f),path.join(root,'docs',f));await writeFile(path.join(root,'docs/.nojekyll'),'');
