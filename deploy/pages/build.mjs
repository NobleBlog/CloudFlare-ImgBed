import { execFileSync } from 'node:child_process';
import { mkdirSync } from 'node:fs';
import { isBuiltin } from 'node:module';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';

const projectRoot = fileURLToPath(new URL('../../', import.meta.url));
const outputDirectory = join(projectRoot, process.env.CF_PAGES === '1' ? 'frontend-dist' : 'data/pages-build');
const wranglerDirectory = dirname(fileURLToPath(import.meta.resolve('wrangler/package.json')));
const wrangler = join(wranglerDirectory, 'bin', 'wrangler.js');
const workerDirectory = join(outputDirectory, '_worker.js');
const workerEntry = join(workerDirectory, 'index.js');

mkdirSync(outputDirectory, { recursive: true });
execFileSync(process.execPath, [
    wrangler, 'pages', 'functions', 'build', 'functions',
    '--compatibility-date', '2024-09-23',
    '--compatibility-flag', 'nodejs_compat',
    '--outdir', workerDirectory,
    '--output-routes-path', join(outputDirectory, '_routes.json'),
], { cwd: projectRoot, stdio: 'inherit' });

// Pages' uploader bundles advanced-mode Workers again. Use explicit node: imports
// so the uploader can recognize built-ins even with an older Wrangler.
await build({
    entryPoints: [workerEntry],
    outfile: workerEntry,
    allowOverwrite: true,
    bundle: true,
    format: 'esm',
    platform: 'neutral',
    minify: true,
    external: ['cloudflare:*'],
    plugins: [{
        name: 'node-builtins',
        setup(builder) {
            builder.onResolve({ filter: /^[a-z]/ }, ({ path }) => {
                if (isBuiltin(path)) {
                    return { path: path.startsWith('node:') ? path : `node:${path}`, external: true };
                }
            });
        },
    }],
});
