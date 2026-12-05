import {defineConfig} from 'vite';
import react from '@vitejs/plugin-react';
import {fileURLToPath} from 'node:url';
export default defineConfig({root:fileURLToPath(new URL('.',import.meta.url)),base:'/proyecto-126/',plugins:[react()],build:{outDir:'../docs',emptyOutDir:false},server:{host:'127.0.0.1',port:5180}});
