import { defineConfig, type Plugin } from 'vite';
import { resolve } from 'node:path';
import { rmSync } from 'node:fs';

// Vite root is the `site/` folder. The Mapbox token is read from `.env.local`
// at the repository root (one level up) so secrets stay out of `site/`.
// `site/public/data` is a symlink to the whole `data/` folder, which also holds pipeline
// working files the site never reads. Drop those from the published build so research
// drafts and sync bookkeeping aren't served publicly.
const PIPELINE_ONLY = ['enrichment-partial', 'research-queue.json', 'sync-state.json', 'place-overrides.json'];
function pruneDataDir(): Plugin {
	return {
		name: 'prune-pipeline-data',
		apply: 'build',
		closeBundle() {
			for (const name of PIPELINE_ONLY) {
				rmSync(resolve(__dirname, 'dist/data', name), { recursive: true, force: true });
			}
		},
	};
}

export default defineConfig({
	plugins: [pruneDataDir()],
	root: 'site',
	publicDir: 'public',
	// Served from '/' locally; CI sets BASE_PATH to '/<repo>/' for GitHub Pages
	// project sites so the injected asset URLs resolve under the repo subpath.
	base: process.env.BASE_PATH || '/',
	envDir: resolve(__dirname),
	server: { port: 5180, open: true },
	build: { outDir: '../dist', emptyOutDir: true, chunkSizeWarningLimit: 2000 },
});
