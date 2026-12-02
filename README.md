# starlight-git-versions

Documentation versions for [Starlight](https://starlight.astro.build) that live in **git**, not in your working tree — plus a changelog, sidebar change markers and read state.

Unlike folder-based versioning (copy `src/content/docs` into `<version>/` and commit it), this plugin materialises an archive at build time by reading the docs tree out of a git ref (`tag`/`branch`/`commit`). Your repository keeps one copy of the docs; release tags are the source of truth for old versions.

```bash
# not on npm yet — install straight from git
npm install https://github.com/DIMFLIX/starlight-git-versions.git
```

Requires a full clone of your repo at build time (`fetch-depth: 0` in GitHub Actions), because the archive is read out of git history.

```js
// astro.config.mjs
import starlight from '@astrojs/starlight';
import starlightGitVersions from 'starlight-git-versions';

export default defineConfig({
	integrations: [
		starlight({
			title: 'My docs',
			locales: { en: { label: 'English' }, ru: { label: 'Русский' } },
			defaultLocale: 'en',
			plugins: [
				starlightGitVersions({
					current: { label: '2.0' },
					versions: [{ slug: '1.0', ref: 'docs/1.0' }],
				}),
			],
		}),
	],
});
```

That is the whole setup. The plugin then:

- copies the docs tree of `docs/1.0` into `src/content/docs/<locale>/1.0/` (build output — add it to `.gitignore`);
- rewrites relative imports, absolute links and page slugs so the archive links to itself instead of the current docs;
- adds `noindex,follow` to every archived page;
- builds one hidden sidebar group per version and shows only the group of the page being read;
- injects `/<locale>/changelog/`;
- renders change pills and sidebar dots for the current docs.

## Requirements

- Astro 5, `@astrojs/starlight` >= 0.30.
- The ref must be available locally at build time: `fetch-depth: 0` in CI (`actions/checkout`), or `git fetch --tags` before `astro build`.
- `src/content/docs/<locale>/<slug>/` must be git-ignored, otherwise the materialised archive shows up as untracked files.

## Options

```js
starlightGitVersions({
	current: { label: '2.0' },
	versions: [
		{
			slug: '1.0',            // numeric, used in URLs: /1.0/…
			label: '1.0',           // sidebar label, defaults to slug
			ref: 'docs/1.0',        // git ref, defaults to `docs/<slug>`
			nav: 'versions/1.0/nav.json', // optional authored sidebar for the archive
			removed: ['old/page'],  // routes dropped from this version
			changelog: 'versions/2.0/changelog.json', // optional override
		},
	],
	docsDir: 'src/content/docs',
	versionsDir: 'versions',
	changelog: { enabled: true, route: 'changelog' },
	markers: { sidebar: true, pill: true, banner: true, select: true },
});
```

## Changelog

`versions/<current label>/changelog.json` describes what changed since the previous release:

```json
{
	"label": "2.0",
	"summary": "Совместимость с новым конфигом.",
	"highlights": ["Одна команда для установки"],
	"entries": [
		{ "path": "guide/install", "type": "changed", "note": { "en": "One command", "ru": "Одна команда" } },
		{ "path": "guide/hyprland", "type": "new" }
	]
}
```

`path` is the route without locale and version. `type` is `new`, `changed` or `removed`. `note` may be a string (single language) or an object keyed by locale. Unknown types and paths that are not pages of that version are reported as warnings at build time instead of failing the build.

## What lives where

| Piece | Where |
| --- | --- |
| Archive source | git ref per version |
| Materialised archive | `src/content/docs/<locale>/<slug>` (git-ignored) |
| Changelog | `versions/<label>/changelog.json` |
| Authored archive sidebar | `versions/<slug>/nav.json` |
| Read state | `localStorage` key `starlight-git-versions:read:<version>:<locale>` |

## Limitations (v0.1)

- Site search still covers archived pages; per-version search filtering is not wired up yet.
- Auto-generated labels for archived versions use the default locale titles.
- `astro dev` materialises the archive on start; archived pages are build output, so fix a typo in an old version by tagging a corrected ref rather than editing the copy.

## License

GPL-3.0-or-later. See [LICENSE](./LICENSE).
