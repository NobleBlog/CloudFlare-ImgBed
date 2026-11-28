import { execFileSync } from 'node:child_process';
import { mkdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const projectRoot = fileURLToPath(new URL('../../', import.meta.url));
const outputDirectory = join(projectRoot, process.env.CF_PAGES === '1' ? 'frontend-dist' : 'data/pages-build');
const wranglerDirectory = dirname(fileURLToPath(import.meta.resolve('wrangler/package.json')));
const wrangler = join(wranglerDirectory, 'bin', 'wrangler.js');

mkdirSync(outputDirectory, { recursive: true });
execFileSync(process.execPath, [
    wrangler, 'pages', 'functions', 'build', 'functions',
    '--compatibility-date', '2024-09-23',
    '--compatibility-flag', 'nodejs_compat',
    '--minify',
    '--outdir', join(outputDirectory, '_worker.js'),
    '--build-output-directory', outputDirectory,
    '--output-routes-path', join(outputDirectory, '_routes.json'),
], { cwd: projectRoot, stdio: 'inherit' });
