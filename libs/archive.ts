/**
 * Archive materialization: read a docs tree from a git ref, move every page one
 * directory deeper (`<locale>/<route>.md` -> `<locale>/<slug>/<route>.md`) and
 * fix the references that break from that move.
 */

import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import path from 'node:path';

import type { PluginConfig, VersionConfig } from './config.ts';
import { listRefFiles, refExists, showRefFile } from './git.ts';
import { escapeRegExp } from './regexp.ts';
import { isVersionSlug } from './routes.ts';

const FRONTMATTER_RE = /^---\r?\n([\s\S]*?)\r?\n---[ \t]*\r?\n?/;

export function splitFrontmatter(content: string): {
	frontmatter: string | null;
	body: string;
} {
	const match = content.match(FRONTMATTER_RE);
	if (!match) return { frontmatter: null, body: content };
	return { frontmatter: match[1], body: content.slice(match[0].length) };
}

export function joinFrontmatter(frontmatter: string | null, body: string): string {
	if (frontmatter === null) return body;
	return `---\n${frontmatter.replace(/\r\n/g, '\n')}\n---\n${body}`;
}

const NOINDEX_BLOCK = [
	'head:',
	'  - tag: meta',
	'    attrs:',
	'      name: robots',
	'      content: noindex,follow',
].join('\n');

/** Keep archived pages out of search engines. */
export function ensureNoindex(content: string): string {
	const { frontmatter, body } = splitFrontmatter(content);
	if (frontmatter === null) return content;
	if (/noindex/i.test(frontmatter)) return content;
	// Never append a duplicate `head` key when the author already customized it.
	if (/^head\s*:/m.test(frontmatter)) return content;
	const normalized = frontmatter.replace(/\s+$/, '');
	return joinFrontmatter(`${normalized}\n${NOINDEX_BLOCK}`, body);
}

function rewriteLinks(text: string, slug: string, locales: readonly string[]): string {
	const localePattern =
		[...locales].map(escapeRegExp).join('|') || 'en';
	const prefix = `(\\/(?:${localePattern})\\/)(?!${escapeRegExp(slug)}\\/)`;
	return text.replace(
		new RegExp(`(\\]\\(|href=["']|link:\\s*["']?)${prefix}`, 'g'),
		(_match, lead, localePrefix) => `${lead}${localePrefix}${slug}/`
	);
}

/**
 * Move a page one directory deeper inside the docs tree.
 *
 * An explicit `slug` is written into the frontmatter because Astro derives
 * collection ids from the file path through `github-slugger`, which strips dots
 * (`3.0` -> `30`).
 */
export function transformForArchive(
	content: string,
	{
		slug,
		locale,
		route,
		locales,
		move = true,
	}: { slug: string; locale: string; route: string; locales: readonly string[]; move?: boolean }
): string {
	const { frontmatter, body } = splitFrontmatter(content);
	const explicitSlug = [locale, slug, route].filter(Boolean).join('/');
	let nextFrontmatter = frontmatter;
	let nextBody = body;

	if (nextFrontmatter !== null) {
		const lines = nextFrontmatter.split('\n');
		// The explicit slug is required: without it Astro slugifies the file path
		// and `3.0` becomes `30`.
		const slugLine = `slug: "${explicitSlug}"`; // quoted: `1.0` would parse as a float
		const slugIndex = lines.findIndex((line) => /^slug\s*:/.test(line));
		if (slugIndex === -1) lines.unshift(slugLine);
		else lines[slugIndex] = slugLine;
		nextFrontmatter = lines.join('\n');
		// Asset paths in `hero.image.file` and similar fields gain one level —
		// but only when the page is actually moved one directory deeper.
		if (move) nextFrontmatter = nextFrontmatter.replace(/(file:\s*['"]?)\.\.\//g, '$1../../');
		nextFrontmatter = rewriteLinks(nextFrontmatter, slug, locales);
	}

	if (move) nextBody = nextBody.replace(/(from\s+['"])\.\.\//g, '$1../../');
	nextBody = rewriteLinks(nextBody, slug, locales);

	return ensureNoindex(joinFrontmatter(nextFrontmatter, nextBody));
}

/** Route of a docs file relative to a locale directory (`index` is collapsed). */
export function routeFromFile(baseDir: string, file: string, versionSlug?: string | null): string {
	let rel = path.relative(baseDir, file).split(path.sep).join('/');
	if (versionSlug && rel.startsWith(`${versionSlug}/`)) rel = rel.slice(versionSlug.length + 1);
	const withoutExt = rel.replace(/\.(md|mdx|markdown)$/i, '');
	const withoutIndex = withoutExt.replace(/(^|\/)index$/i, '');
	return withoutIndex.replace(/\/$/, '');
}

export function walkFiles(dir: string, result: string[] = []): string[] {
	if (!existsSync(dir)) return result;
	for (const entry of readdirSync(dir, { withFileTypes: true })) {
		const full = path.join(dir, entry.name);
		if (entry.isDirectory()) walkFiles(full, result);
		else result.push(full);
	}
	return result;
}

export function walkDocsFiles(dir: string, result: string[] = []): string[] {
	return walkFiles(dir, result).filter((file) => /\.(md|mdx|markdown)$/i.test(file));
}

/**
 * Files an archived version should contain: the transformed git snapshot, then
 * overrides, minus `removed` entries. Keys are docs-relative paths.
 */
export function expectedVersionFiles(
	projectRoot: string,
	config: PluginConfig,
	version: VersionConfig,
	locales: readonly string[]
): Map<string, string> {
	const files = new Map<string, string>();
	const ref = version.ref ?? `docs/${version.slug}`;
	// `versioned` archives already live inside their slug directory in the ref,
	// so their pages are copied in place instead of being moved one level down.
	const move = version.layout !== 'versioned';

	if (!refExists(projectRoot, ref)) {
		throw new Error(
			`Version "${version.slug}" references missing git ref "${ref}". ` +
				'Create it with `git tag docs/' +
				version.slug +
				'` or push the tag and fetch it (`fetch-depth: 0` in CI).'
		);
	}

	for (const locale of locales) {
		// `locale` is empty for a single-language site whose docs live at the
		// docs root, so the prefix must not keep a trailing slash.
		const prefix = [config.docsDir, locale, move ? '' : version.slug]
			.filter(Boolean)
			.join('/')
			.replace(/\/+$/, '');
		for (const repoPath of listRefFiles(projectRoot, ref, prefix)) {
			const rel = repoPath.slice(prefix.length).replace(/^\/+/, '');
			if (!rel || rel.startsWith('_')) continue;
			const segments = rel.split('/');
			// Skip archives that already exist inside the snapshot itself.
			if (move && segments.length > 1 && isVersionSlug(segments[0])) continue;
			const content = showRefFile(projectRoot, ref, repoPath);
			const route = routeFromFile(prefix, repoPath, null);
			files.set(
				[locale, version.slug, rel].filter(Boolean).join('/'),
				/\.(md|mdx)$/.test(rel)
					? transformForArchive(content, { slug: version.slug, locale, route, locales, move })
					: content
			);
		}
	}

	const overridesRoot = path.join(
		projectRoot,
		version.overrides ?? path.join(config.versionsDir, version.slug, 'content')
	);
	if (existsSync(overridesRoot)) {
		for (const file of walkFiles(overridesRoot)) {
			const rel = path.relative(overridesRoot, file).split(path.sep).join('/');
			const content = readFileSync(file, 'utf8');
			files.set(rel, /\.(md|mdx)$/.test(rel) ? ensureNoindex(content) : content);
		}
	}

	for (const rel of version.removed) {
		const trimmed = rel.replace(/^\/+|\/+$/g, '');
		for (const key of [...files.keys()]) {
			if (key === trimmed || key.startsWith(`${trimmed}/`)) files.delete(key);
		}
	}

	return files;
}

export function writeVersionFiles(docsDir: string, files: Map<string, string>): void {
	for (const [rel, content] of files) {
		const dest = path.join(docsDir, rel);
		mkdirSync(path.dirname(dest), { recursive: true });
		writeFileSync(dest, content);
	}
}

/** Remove archive directories of versions that are no longer configured. */
export function cleanVersionDirectories(
	docsDir: string,
	locales: readonly string[],
	keep: Set<string>
): void {
	for (const locale of locales) {
		const localeDir = path.join(docsDir, locale);
		if (!existsSync(localeDir)) continue;
		for (const entry of readdirSync(localeDir, { withFileTypes: true })) {
			if (!entry.isDirectory() || !isVersionSlug(entry.name)) continue;
			if (keep.has(entry.name)) continue;
			rmSync(path.join(localeDir, entry.name), { recursive: true, force: true });
		}
	}
}
