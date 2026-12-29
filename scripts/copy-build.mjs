// The TypeScript source lives in src/ and compiles to dist/. This copies the compiled files to
// the paths the app, the tests and the host already use: lib/, api/, status/, ui.js, server.js.
// Keeping the output paths identical is what lets the source become TypeScript without touching
// the deployed routing, the static assets or the CI commands.
import { cpSync, existsSync, mkdirSync, rmSync } from 'node:fs';
import { dirname } from 'node:path';

const copies = [
  ['dist/lib', 'lib'],
  ['dist/api', 'api'],
  ['dist/status', 'status'],
  ['dist/server.js', 'server.js'],
];

for (const [from, to] of copies) {
  rmSync(to, { recursive: true, force: true });
  mkdirSync(to.endsWith('.js') ? dirname(to) : to, { recursive: true });
  cpSync(from, to, { recursive: true });
}
// The host runs this build and then serves the output directory it was configured with, which is
// public/. Every request that is not one of the rewrites comes from there, so the static surface
// has to be in it: without this the deploy fails with "No Output Directory named public".
const statics = ['index.html', 'ui.js', 'styles.css', 'status.html', 'case-study.html', 'status.json', 'en'];
rmSync('public', { recursive: true, force: true });
mkdirSync('public', { recursive: true });
for (const name of statics) {
  if (existsSync(name)) cpSync(name, `public/${name}`, { recursive: true });
}
console.log('copied the compiled output to lib/, api/, status/, ui.js, server.js, and the static files to public/');
