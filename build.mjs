// Produces a single-file index.html. No dependencies.
// Usage: node build.mjs  (run inside ROOT)
import { readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = dirname(fileURLToPath(import.meta.url));
const read = (rel) => readFileSync(join(ROOT, rel), 'utf8');

const template = read('src/template.html');
const parts = {
  '/*@@CORE@@*/': read('src/core.js'),
  '/*@@SCENE@@*/': read('src/scene.js'),
  '/*@@UI@@*/': read('src/ui.js'),
  '/*@@MAIN@@*/': read('src/main.js'),
};

// Sources must not contain import/export (they are merged into a single module).
for (const [ph, src] of Object.entries(parts)) {
  if (/^\s*(import|export)\s/m.test(src)) {
    throw new Error(`${ph}: import/export found in source; remove it for a single module.`);
  }
}

let html = template;
for (const [ph, src] of Object.entries(parts)) {
  const count = html.split(ph).length - 1;
  if (count !== 1) throw new Error(`${ph} must appear exactly once in the template, found: ${count}`);
  const body = ph === '/*@@CORE@@*/'
    ? `/*CORE-BEGIN*/\n${src}\n/*CORE-END*/`
    : src;
  // Function-based replacement: $ characters in the source are not interpreted.
  html = html.replace(ph, () => body);
}

if (/\/\*@@[A-Z]+@@\*\//.test(html)) throw new Error('Unresolved placeholder remains.');

const out = join(ROOT, 'index.html');
writeFileSync(out, html, 'utf8');
console.log(`Written: ${out} (${Buffer.byteLength(html, 'utf8')} bytes)`);
