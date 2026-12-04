import { copyFile, mkdir, readFile, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { createRuntimeConfig, loadRuntimeEnv, runtimeConfigScript } from './env.mjs';

const root = resolve('.');
const dist = resolve(root, 'dist');
await mkdir(dist, { recursive: true });
const html = await readFile(resolve(root, 'index.html'), 'utf8');
const productionHtml = html
  .replace('href="/src/styles.css"', 'href="/styles.css"')
  .replace('src="/dist/main.js"', 'src="/main.js"');
await writeFile(resolve(dist, 'index.html'), productionHtml, 'utf8');
await copyFile(resolve(root, 'src/styles.css'), resolve(dist, 'styles.css'));
const runtimeConfig = createRuntimeConfig(await loadRuntimeEnv());
await writeFile(resolve(dist, 'vault-config.js'), runtimeConfigScript(runtimeConfig), 'utf8');
console.log('Assets estáticos e configuração preparados em dist/.');
