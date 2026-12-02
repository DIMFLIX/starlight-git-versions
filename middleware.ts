/**
 * Route middleware: keep only the sidebar group of the version being read and
 * drop prev/next links that would jump into another version.
 *
 * The sidebar built by the plugin contains one group per version, labelled
 * `sgv:latest`, `sgv:3.0`, … so the visitor never sees a mixed tree.
 */

import { defineRouteMiddleware } from '@astrojs/starlight/route-data';

import pluginData from 'virtual:starlight-git-versions';
import { parseSlug } from './libs/routes.ts';

export const onRequest = defineRouteMiddleware((context) => {
	const { starlightRoute } = context.locals;
	if (!starlightRoute?.entry) return;

	const { entry, pagination } = starlightRoute;
	const { locale, version } = parseSlug(entry.slug, pluginData.locales);
	const group = starlightRoute.sidebar.find(
		(item) => item.type === 'group' && item.label === `${pluginData.groupsPrefix}${version ?? 'latest'}`
	);
	if (group && group.type === 'group') {
		starlightRoute.sidebar = group.entries;
	}

	const inVersion = (href: string | undefined) => {
		const parsed = parseSlug(String(href ?? '').replace(/^\/+/, ''), pluginData.locales);
		return parsed.version === version && (!locale || !parsed.locale || parsed.locale === locale);
	};

	if (pagination.prev && !inVersion(pagination.prev.href)) pagination.prev = undefined;
	if (pagination.next && !inVersion(pagination.next.href)) pagination.next = undefined;
});
