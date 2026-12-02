/**
 * Configuration parsing. Hand-rolled instead of a schema library so the plugin
 * has zero runtime dependencies and cannot drift from the project's copy of
 * `zod`.
 */

export interface VersionConfig {
	/** Numeric slug, also used as the URL segment: `/en/3.0/…`. */
	slug: string;
	/** Label shown in the version picker; defaults to the slug. */
	label?: string;
	/** Git ref the archive is built from; defaults to `docs/<slug>`. */
	ref?: string;
	/** Hand-written changelog, relative to `versionsDir`. */
	changelog?: string;
	/** Sidebar for this version: file path, inline items, or `null`. */
	nav?: string | unknown[] | null;
	/** Routes (version-less) that must not exist in this archive. */
	removed: string[];
	/** Set to false to keep a version configured but not built. */
	enabled: boolean;
}

export interface PluginConfig {
	current: { label: string };
	versions: VersionConfig[];
	docsDir: string;
	versionsDir: string;
	changelog: { enabled: boolean; route: string };
	markers: {
		sidebar: boolean;
		pill: boolean;
		banner: boolean;
		select: boolean;
		unreadCounter: boolean;
	};
	/** Prefix of the hidden sidebar group labels. */
	groupsPrefix: string;
}

export interface UserConfig {
	current: { label: string };
	versions?: {
		slug: string;
		label?: string;
		ref?: string;
		changelog?: string;
		nav?: string | unknown[] | null;
		removed?: string[];
		enabled?: boolean;
	}[];
	docsDir?: string;
	versionsDir?: string;
	changelog?: { enabled?: boolean; route?: string };
	markers?: Partial<PluginConfig['markers']>;
	groupsPrefix?: string;
}

const VERSION_SLUG_RE = /^\d+(?:\.\d+)*$/;

function fail(message: string): never {
	throw new Error(`Invalid starlight-git-versions configuration: ${message}`);
}

function string(value: unknown, name: string): string {
	if (typeof value !== 'string' || value.trim() === '') fail(`\`${name}\` must be a non-empty string.`);
	return value;
}

export function parseConfig(userConfig: UserConfig): PluginConfig {
	if (!userConfig || typeof userConfig !== 'object') fail('expected a configuration object.');
	if (!userConfig.current || typeof userConfig.current !== 'object') {
		fail('`current` is required, e.g. `{ label: "2.0" }`.');
	}

	const versions = (userConfig.versions ?? []).map((version, index) => {
		const at = `versions[${index}]`;
		if (!version || typeof version !== 'object') fail(`${at} must be an object.`);
		const slug = string(version.slug, `${at}.slug`);
		if (!VERSION_SLUG_RE.test(slug)) {
			fail(`${at}.slug "${slug}" must look like "3.0" or "1.2.3" (digits and dots only).`);
		}
		return {
			slug,
			label: version.label ?? slug,
			ref: version.ref ?? `docs/${slug}`,
			changelog: version.changelog,
			nav: version.nav,
			removed: version.removed ?? [],
			enabled: version.enabled ?? true,
		} satisfies VersionConfig;
	});

	const seen = new Set<string>();
	for (const version of versions) {
		if (seen.has(version.slug)) fail(`duplicate version slug "${version.slug}".`);
		seen.add(version.slug);
	}
	if (seen.has(userConfig.current.label) && VERSION_SLUG_RE.test(userConfig.current.label)) {
		fail(`version "${userConfig.current.label}" is archived but also marked as current.`);
	}

	return {
		current: { label: string(userConfig.current.label, 'current.label') },
		versions,
		docsDir: (userConfig.docsDir ?? 'src/content/docs').replace(/\/+$/, ''),
		versionsDir: (userConfig.versionsDir ?? 'versions').replace(/\/+$/, ''),
		changelog: {
			enabled: userConfig.changelog?.enabled ?? true,
			route: (userConfig.changelog?.route ?? 'changelog').replace(/^\/+|\/+$/g, ''),
		},
		markers: {
			sidebar: userConfig.markers?.sidebar ?? true,
			pill: userConfig.markers?.pill ?? true,
			banner: userConfig.markers?.banner ?? true,
			select: userConfig.markers?.select ?? true,
			unreadCounter: userConfig.markers?.unreadCounter ?? true,
		},
		groupsPrefix: userConfig.groupsPrefix ?? 'sgv:',
	};
}
