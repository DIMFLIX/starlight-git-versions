/** Re-exports of the computed data for the Astro components. */

import pluginData from 'virtual:starlight-git-versions';

/** Data used by the version UI: locales, the current bucket and the archives. */
export const versionsData = {
	locales: pluginData.locales,
	current: pluginData.current,
	versions: pluginData.versions,
	changelogRoute: pluginData.changelogRoute,
	storagePrefix: pluginData.storagePrefix,
};

export const changelogData = pluginData.changelog;
export const changelogRoute = pluginData.changelogRoute;
export const defaultLocale = pluginData.defaultLocale;
export const markers = pluginData.markers;

export default pluginData;
