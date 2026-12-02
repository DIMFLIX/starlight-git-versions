/**
 * Builds the data every consumer needs — the sidebar, the route middleware and
 * the UI components — from the docs tree on disk (the current docs plus the
 * archives materialized from git refs).
 */

import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';

import { walkDocsFiles, routeFromFile, splitFrontmatter } from './archive.ts';
import type { PluginConfig, VersionConfig } from './config.ts';
import { isVersionSlug, trimRoute } from './routes.ts';

export interface VersionData {
	slug: string;
	label: string;
	routes: string[];
}

export interface ChangelogEntry {
	path: string;
	type: 'new' | 'changed' | 'removed';
	note: Record<string, string> | null;
	titles: Record<string, string | null>;
}

export interface ChangelogBucket {
	label: string;
	summary: string | null;
	highlights: string[];
	entries: ChangelogEntry[];
}

export interface PluginData {
	/** Docs directories, one per locale (`['en', 'ru']`, or `['']` for a flat site). */
	locales: string[];
	/** Language code of each docs directory (`{ en: 'en', ru: 'ru' }`). */
	codes: Record<string, string>;
	defaultLocale: string;
	current: { label: string; routes: string[] };
	versions: VersionData[];
	/** Page titles of the current docs: locale -> route -> title. */
	titles: Record<string, Record<string, string | null>>;
	changelog: Record<string, ChangelogBucket>;
	changelogRoute: string;
	/** Page title of the changelog: string or a per-locale map. */
	changelogTitle: string | Record<string, string> | null;
	changelogDescription: string | Record<string, string> | null;
	groupsPrefix: string;
	/** localStorage key prefix shared by the sidebar markers and the changelog. */
	storagePrefix: string;
}

const CHANGE_TYPES = new Set(['new', 'changed', 'removed']);

/** Frontmatter `title` of a docs file, used to label changelog entries. */
function frontmatterTitle(file: string): string | null {
	const { frontmatter } = splitFrontmatter(readFileSync(file, 'utf8'));
	if (frontmatter === null) return null;
	const match = frontmatter.match(/^title\s*:\s*(.+?)\s*$/m);
	if (!match) return null;
	return match[1].replace(/^['"]|['"]$/g, '').trim() || null;
}

/** route -> page title for one locale (latest docs when `slug` is null). */
function collectTitles(docsDir: string, locale: string, slug: string | null): Map<string, string | null> {
	const base = path.join(docsDir, locale);
	const titles = new Map<string, string | null>();
	if (!existsSync(base)) return titles;
	if (slug) {
		for (const file of walkDocsFiles(path.join(base, slug))) {
			titles.set(routeFromFile(base, file, slug), frontmatterTitle(file));
		}
		return titles;
	}
	for (const file of walkDocsFiles(base)) {
		const rel = path.relative(base, file).split(path.sep).join('/');
		if (isVersionSlug(rel.split('/')[0])) continue;
		titles.set(routeFromFile(base, file), frontmatterTitle(file));
	}
	return titles;
}

function collectRoutes(dir: string, slug: string | null): string[] {
	const routes = walkDocsFiles(dir)
		.map((file) => routeFromFile(dir, file, slug))
		.filter((route, index, all) => all.indexOf(route) === index)
		.sort();
	return routes;
}

function readJson(file: string): any {
	return JSON.parse(readFileSync(file, 'utf8'));
}

export function collectVersionData(
	projectRoot: string,
	config: PluginConfig,
	locales: readonly string[]
): Pick<PluginData, 'locales' | 'current' | 'versions'> {
	const versions: VersionData[] = [];
	for (const version of config.versions) {
		if (!version.enabled) continue;
		const routes: string[] = [];
		for (const locale of locales) {
			routes.push(
				...collectRoutes(path.join(projectRoot, config.docsDir, locale, version.slug), version.slug)
			);
		}
		versions.push({
			slug: version.slug,
			label: version.label ?? version.slug,
			routes: [...new Set(routes)].sort(),
		});
	}

	const currentRoutes: string[] = [];
	for (const locale of locales) {
		const localeDir = path.join(projectRoot, config.docsDir, locale);
		if (!existsSync(localeDir)) continue;
		for (const file of walkDocsFiles(localeDir)) {
			const rel = path.relative(localeDir, file).split(path.sep).join('/');
			if (isVersionSlug(rel.split('/')[0])) continue;
			currentRoutes.push(routeFromFile(localeDir, file));
		}
	}

	return {
		locales: [...locales],
		current: {
			label: config.current.label,
			routes: [...new Set(currentRoutes)].sort(),
		},
		versions,
	};
}

/** Authored changelog of a version (`<versionsDir>/<slug>/changelog.json`). */
function readChangelogFile(projectRoot: string, config: PluginConfig, version: VersionConfig | null) {
	if (!version) {
		// The changelog of the docs in development lives next to the version it
		// describes: `versions/<current label>/changelog.json`.
		const candidates = [
			path.join(projectRoot, config.versionsDir, config.current.label, 'changelog.json'),
			path.join(projectRoot, config.versionsDir, 'latest-changelog.json'),
		];
		const file = candidates.find((candidate) => existsSync(candidate));
		return file ? readJson(file) : null;
	}
	const authored = version.changelog ?? path.join(config.versionsDir, version.slug, 'changelog.json');
	const fromRoot = path.join(projectRoot, authored);
	const fromVersionsDir = path.join(projectRoot, config.versionsDir, authored);
	const file = !path.isAbsolute(authored) && !existsSync(fromRoot) ? fromVersionsDir : fromRoot;
	return existsSync(file) ? readJson(file) : null;
}

/**
 * Changelog per bucket (`latest`, `3.0`, ...). Entries are authored relative to
 * the previously archived version and enriched with page titles of every
 * locale. Buckets without a changelog file stay empty so the UI can fall back
 * to the archive description instead of inventing changes.
 */
export function collectChangelog(
	projectRoot: string,
	config: PluginConfig,
	data: Pick<PluginData, 'locales' | 'current' | 'versions'>,
	codes: Record<string, string> = {}
): { changelog: Record<string, ChangelogBucket>; problems: string[] } {
	const problems: string[] = [];

	const build = (
		bucket: string,
		label: string,
		routes: string[],
		version: VersionConfig | null
	): ChangelogBucket => {
		const source = readChangelogFile(projectRoot, config, version);
		const titles: Record<string, Map<string, string | null>> = {};
		for (const locale of data.locales) {
			titles[codes[locale] ?? locale] = collectTitles(
				path.join(projectRoot, config.docsDir),
				locale,
				bucket === 'latest' ? null : bucket
			);
		}
		const entries: ChangelogEntry[] = [];
		for (const entry of source?.entries ?? []) {
			const route = trimRoute(String(entry.path ?? ''));
			if (!CHANGE_TYPES.has(entry.type)) {
				problems.push(`${bucket}: unknown change type "${entry.type}" for "${route}"`);
				continue;
			}
			if (!routes.includes(route)) {
				problems.push(`${bucket}: changelog path "${route}" is not a page of this version`);
				continue;
			}
			const entryTitles: Record<string, string | null> = {};
			for (const locale of data.locales) {
				entryTitles[codes[locale] ?? locale] = titles[codes[locale] ?? locale].get(route) ?? null;
			}
			entries.push({ path: route, type: entry.type, note: entry.note ?? null, titles: entryTitles });
		}
		return {
			label: source?.label ?? label,
			summary: source?.summary ?? null,
			highlights: source?.highlights ?? [],
			entries,
		};
	};

	const changelog: Record<string, ChangelogBucket> = {
		latest: build('latest', data.current.label, data.current.routes, null),
	};
	for (const version of data.versions) {
		const versionConfig = config.versions.find((item) => item.slug === version.slug) ?? null;
		changelog[version.slug] = build(version.slug, version.label, version.routes, versionConfig);
	}

	return { changelog, problems };
}

export function buildPayload(
	projectRoot: string,
	config: PluginConfig,
	locales: readonly string[],
	meta: { codes: Record<string, string>; defaultLocale: string }
): { data: PluginData; problems: string[] } {
	const { codes } = meta;
	const base = collectVersionData(projectRoot, config, locales);
	const { changelog, problems } = collectChangelog(projectRoot, config, base, codes);

	const titles: Record<string, Record<string, string | null>> = {};
	for (const locale of locales) {
		titles[codes[locale] ?? locale] = Object.fromEntries(
			collectTitles(path.join(projectRoot, config.docsDir), locale, null)
		);
	}

	return {
		data: {
			...base,
			...meta,
			titles,
			changelog,
			changelogRoute: trimRoute(config.changelog.route),
			changelogTitle: config.changelog.title,
			changelogDescription: config.changelog.description,
			groupsPrefix: config.groupsPrefix,
			storagePrefix: config.storagePrefix,
		},
		problems,
	};
}
