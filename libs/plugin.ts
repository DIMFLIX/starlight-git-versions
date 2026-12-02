/** Component override wiring, shared by the plugin entrypoint. */

import type { AstroIntegrationLogger } from 'astro';

export interface ComponentOverride {
	/** Starlight component slot to override. */
	name: string;
	/** File inside this package's `components` directory. */
	fallback: string;
}

/**
 * Merge our overrides into the site's component map. A component the user has
 * already overridden is never replaced: we warn instead, so a custom footer or
 * page title keeps working and the version UI degrades gracefully.
 */
export function overrideComponents(
	overrides: ComponentOverride[],
	userComponents: Record<string, string> | undefined,
	logger: AstroIntegrationLogger
): Record<string, string> {
	const components: Record<string, string> = { ...userComponents };
	for (const { name, fallback } of overrides) {
		if (userComponents?.[name]) {
			logger.warn(
				`The \`${name}\` component is already overridden by your project; ` +
					`the starlight-git-versions UI for it will not be used.`
			);
			continue;
		}
		components[name] = `starlight-git-versions/components/${fallback}`;
	}
	return components;
}
