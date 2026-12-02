/**
 * starlight-git-versions
 *
 * Documentation versions archived from git refs, with a changelog, sidebar
 * change markers and read state. Drop it into any Starlight project: it reads
 * the docs collection that is already there, so the project structure does not
 * have to be known in advance.
 */

import { rmSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import type { StarlightPlugin } from '@astrojs/starlight/types';

import { cleanVersionDirectories, expectedVersionFiles, writeVersionFiles } from './libs/archive.ts';
import { parseConfig, type PluginConfig, type UserConfig } from './libs/config.ts';
import { buildPayload } from './libs/payload.ts';
import { overrideComponents, type ComponentOverride } from './libs/plugin.ts';
import { buildSidebar } from './libs/sidebar.ts';
import { vitePluginData } from './libs/vite.ts';

export type { UserConfig } from './libs/config.ts';

interface LocaleInfo {
	/** Directory names under the docs root; `['']` for a single-language site. */
	dirs: string[];
	/** Real locale codes used for changelog notes and URLs. */
	codes: string[];
	defaultLocale: string;
}

function resolveLocales(starlightConfig: any): LocaleInfo {
	const locales = starlightConfig.locales;
	const defaultLocale: string = starlightConfig.defaultLocale ?? 'en';
	if (!locales) return { dirs: [''], codes: [defaultLocale], defaultLocale };
	const codes = Array.isArray(locales)
		? locales.map((entry: any) => (typeof entry === 'string' ? entry : entry.lang ?? entry.path))
		: Object.keys(locales);
	return { dirs: codes, codes, defaultLocale };
}

function syncArchives(projectRoot: string, config: PluginConfig, dirs: readonly string[]): void {
	const docsDir = path.join(projectRoot, config.docsDir);
	const keep = new Set(config.versions.filter((version) => version.enabled).map((version) => version.slug));
	cleanVersionDirectories(docsDir, dirs, keep);

	for (const version of config.versions) {
		if (!version.enabled) continue;
		const files = expectedVersionFiles(projectRoot, config, version, dirs);
		for (const dir of dirs) {
			rmSync(path.join(docsDir, dir, version.slug), { recursive: true, force: true });
		}
		writeVersionFiles(docsDir, files);
	}
}

export default function starlightGitVersions(userConfig: UserConfig): StarlightPlugin {
	const config = parseConfig(userConfig);

	return {
		name: 'starlight-git-versions',
		hooks: {
			async 'config:setup'({
				addIntegration,
				addRouteMiddleware,
				astroConfig,
				command,
				config: starlightConfig,
				logger,
				updateConfig,
			}) {
				if (command !== 'dev' && command !== 'build') return;

				const projectRoot = fileURLToPath(astroConfig.root);
				const locales = resolveLocales(starlightConfig);

				try {
					syncArchives(projectRoot, config, locales.dirs);
				} catch (error) {
					throw new Error(
						`starlight-git-versions: ${error instanceof Error ? error.message : String(error)}`
					);
				}

				const { data, problems } = buildPayload(projectRoot, config, locales.dirs, {
					codes: Object.fromEntries(locales.dirs.map((dir, index) => [dir, locales.codes[index]!])),
					defaultLocale: locales.dirs.includes(locales.defaultLocale) ? locales.defaultLocale : locales.dirs[0]!,
				});
				const payload = { ...data, markers: config.markers };
				if (problems.length) {
					logger.warn(`Changelog warnings:\n  - ${problems.join('\n  - ')}`);
				}

				updateConfig({
					sidebar: buildSidebar(projectRoot, config, data, starlightConfig.sidebar as any) as any,
					components: overrideComponents(
						buildOverrides(config),
						starlightConfig.components as Record<string, string> | undefined,
						logger
					),
				});

				addRouteMiddleware({ entrypoint: 'starlight-git-versions/middleware' });

				const route = config.changelog.enabled ? config.changelog.route.replace(/^\/+|\/+$/g, '') : null;

				addIntegration({
					name: 'starlight-git-versions-data',
					hooks: {
						'astro:config:setup': ({ injectRoute, updateConfig: updateAstroConfig }) => {
							updateAstroConfig({ vite: { plugins: [vitePluginData(payload as any)] } });
							if (!route) return;
							for (const dir of locales.dirs) {
								const pattern = dir ? `${dir}/${route}` : route;
								injectRoute({
									pattern,
									entrypoint: 'starlight-git-versions/pages/ChangelogPage.astro',
								});
							}
						},
					},
				});
			},
		},
	};
}

function buildOverrides(config: PluginConfig): ComponentOverride[] {
	const overrides: ComponentOverride[] = [];
	if (config.markers.select) overrides.push({ name: 'ThemeSelect', fallback: 'VersionSelect.astro' });
	if (config.markers.banner) overrides.push({ name: 'Banner', fallback: 'VersionBanner.astro' });
	if (config.markers.pill || config.markers.sidebar) {
		overrides.push({ name: 'MarkdownContent', fallback: 'MarkdownContent.astro' });
	}
	return overrides;
}
