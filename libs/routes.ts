/**
 * Pure helpers shared by the plugin internals, the route middleware and the UI
 * components. No Node built-ins here so the same code runs in the browser
 * bundles of the sidebar tracker.
 */

export const VERSION_SLUG_RE = /^\d+(?:\.\d+)*$/;

/** Bucket name for the docs that live at the root of the collection. */
export const LATEST_ID = 'latest';

export function isVersionSlug(value: unknown): value is string {
	return typeof value === 'string' && VERSION_SLUG_RE.test(value);
}

/**
 * Split a Starlight slug into locale, version and the version-less route.
 *
 * `en/introduction/overview` -> `{ locale: 'en', version: null, route: 'introduction/overview' }`
 * `ru/3.0/installation/builder` -> `{ locale: 'ru', version: '3.0', route: 'installation/builder' }`
 */
export function parseSlug(
	slug: string | undefined | null,
	locales: readonly string[] = ['en']
): { locale: string | null; version: string | null; route: string } {
	const segments = String(slug ?? '')
		.split('/')
		.filter(Boolean);
	const locale = segments[0] && locales.includes(segments[0]) ? segments[0] : null;
	const rest = locale ? segments.slice(1) : segments;
	const [maybeVersion, ...routeSegments] = rest;
	const version = maybeVersion && VERSION_SLUG_RE.test(maybeVersion) ? maybeVersion : null;
	const route = (version ? routeSegments : rest).join('/');
	return { locale, version, route };
}

/** Identifier used for the Pagefind `version` filter and the read-state bucket. */
export function versionFilterId(version: string | null): string {
	return version ?? LATEST_ID;
}

/** Locale-aware URL for a route inside a version (or the latest docs). */
export function routeUrl({
	locale,
	version,
	route = '',
}: {
	locale?: string | null;
	version?: string | null;
	route?: string;
}): string {
	const parts = [locale, version, route].filter(Boolean).join('/');
	return parts ? `/${parts}/` : '/';
}

/** Root URL of a version (or the latest docs) for a locale. */
export function versionUrl({
	locale,
	version,
}: {
	locale?: string | null;
	version?: string | null;
}): string {
	return routeUrl({ locale, version });
}

/** Human-readable version label, falling back to the slug. */
export function versionLabel(
	versionEntry: { label?: string } | null | undefined,
	fallback = LATEST_ID
): string {
	return versionEntry?.label ?? fallback;
}

/** Strip a leading and trailing slash. */
export function trimRoute(route: string): string {
	return String(route ?? '').replace(/^\/+|\/+$/g, '');
}
