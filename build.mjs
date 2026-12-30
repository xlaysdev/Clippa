import { build } from 'esbuild';
import { readFile, writeFile, mkdir } from 'node:fs/promises';

const js = (await build({ entryPoints: ['src/main.js'], bundle: true, minify: true, format: 'iife', write: false, target: 'es2022', charset: 'utf8', legalComments: 'inline' })).outputFiles[0].text;
const font = (await readFile('node_modules/@fontsource/anton/files/anton-latin-400-normal.woff2')).toString('base64');
const css = (await readFile('src/style.css', 'utf8')).replace('/*FONT*/', () => `@font-face{font-family:Anton;src:url(data:font/woff2;base64,${font}) format('woff2')}`);
const html = (await readFile('src/index.html', 'utf8')).replace('/*CSS*/', () => css).replace('/*JS*/', () => js.replace(/<\/script/gi, '<\\/script'));
await mkdir('dist', { recursive: true });
await writeFile('dist/clippa.html', html);
console.log(`dist/clippa.html ${(html.length / 1024).toFixed(0)} KB`);
