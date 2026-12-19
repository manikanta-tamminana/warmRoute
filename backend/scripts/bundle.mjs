// Bundles each grouped Lambda handler (with @warmroute/shared and deps) into infra/.bundle/<name>/<name>.mjs.
/* global console */
import { build } from "esbuild";
import { fileURLToPath } from 'node:url';
import { resolve, dirname } from 'node:path';

const here = dirname(fileURLToPath(import.meta.url));
const out = resolve(here, '../../infra/.bundle');
for (const name of ['read', 'intake', 'allocation', 'tasks', 'admin']) {
  await build({
    entryPoints: [resolve(here, `../src/handlers/${name}.ts`)],
    outfile: resolve(out, name, `${name}.mjs`),
    bundle: true, platform: 'node', target: 'node22', format: 'esm', sourcemap: true,
    banner: { js: "import { createRequire as __cr } from 'module'; const require = __cr(import.meta.url);" },
  });
  console.log('bundled', name);
}
