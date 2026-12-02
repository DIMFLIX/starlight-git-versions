/** Vite plugin that serves the computed docs data as a virtual module. */

import type { Plugin } from 'vite';

import type { PluginData } from './payload.ts';

export const DATA_MODULE_ID = 'virtual:starlight-git-versions';
const RESOLVED_ID = `\0${DATA_MODULE_ID}`;

export function vitePluginData(data: PluginData): Plugin {
	return {
		name: 'starlight-git-versions-data',
		resolveId(id) {
			if (id === DATA_MODULE_ID) return RESOLVED_ID;
			return undefined;
		},
		load(id) {
			if (id === RESOLVED_ID) {
				return `export default ${JSON.stringify(data)};\n`;
			}
			return undefined;
		},
		configureServer(server) {
			// Recompute on file changes instead of serving a stale snapshot.
			server.watcher.on('change', (file) => {
				if (!file.includes('/src/content/docs/')) return;
				const mod = server.moduleGraph.getModuleById(RESOLVED_ID);
				if (mod) server.moduleGraph.invalidateModule(mod);
			});
		},
	};
}
