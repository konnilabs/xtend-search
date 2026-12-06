# XTend.search 0.7.7

Brave Web can send opaque `/go/v1/…` result links. SearXNG could serialize
those relative paths as `http:///go/v1/…`, which Node's URL parser then
interprets as host `go`. The Search adapter and the shared result renderer
now omit those links. Direct links in mixed responses stay clickable,
including legitimate `/go/v1/` paths on other websites. The shell does not
contact the redirect provider to recover a missing target.

Five-digit German postcodes, including leading zeroes, use the local [GeoNames index](../vendor-inputs/postcodes/provenance.json). Open-Meteo's global search returned New York for `10115` and no result for `01067`, even after adding a German country filter. The local lookup resolves those codes to Berlin and Dresden. Unknown German postcodes do not fall through to a foreign match. Only the representative coordinates are sent to the forecast API. Place names still use the existing geocoder.

## SearXNG and provider policies

- Reviewed rolling upstream: [SearXNG `2026.12.6+410179429`](https://github.com/searxng/searxng/commit/41017942909eb759cf3f0ed820d7b8001582ef0a), 99 upstream commits after `2026.10.23+629368e40`.
- Upstream [disabled Brave Web](https://github.com/searxng/searxng/pull/6971) because of its [cloaked results](https://github.com/searxng/searxng/issues/6967). The XTend.search adapter omits `brave` from dispatch, including for previously approved configurations. SearXNG still registers the engine to provide a shared network for the media sources. `brave.images`, `brave.news`, and `brave.videos` remain separate sources.
- The update also brings provider parser and request changes, including DuckDuckGo and Brave API, and upstream engine data. New sources still require Observatory approval. Capability changes continue to require policy review against the new fingerprint.
- The local engine-attribution, filter, private backend authentication, health, streaming, and favicon contracts remain in place. The front and backend attestation requires the new core version.

## SDK and dependencies

XTend 0.9.1 is built from commit [`b9c1d5977aa2`](https://github.com/konnilabs/xtend/commit/b9c1d5977aa22253ee9365f6da7b8f01f40ae47e). The locally packed runtime and build-only compiler peers are recorded in [SDK provenance](../vendor-inputs/sdk-provenance.json). Prebuilt editor extensions are excluded from the runtime archive. The existing strict HTML audit runs with the matching compiler. Maraca owns component registration. The [form overlay](../patches/xtend-0.9.1-search-forms.patch) permits the declared first-party Search and Observatory forms with static local routes in the descriptor renderer. The [visibility overlay](../patches/xtend-0.9.1-transition-owned-views.patch) keeps classic RMT views mounted when their initial model visibility is hidden, so the transition runtime can open the image preview.
The build-only RMT dependency uses a project override for DOMPurify 3.5.0, which closes the advisories reported against its bundled dependency pin.

The Python pins and runtime lock cover #66. The upstream Simple theme includes the updates from #65. The Search lock includes Playwright 1.65.2 (#64), Rollup 4.69.2 (#63), and Terser 5.51.4 (#59).

## Upgrade

Build and update the frontend and private backend together using the new `0.7.7` image tags. Keep the existing volumes and settings. The previous matching image pair remains the rollback target. After the update, check readiness and the Observatory's available web sources, particularly if Brave Web was previously the only approved source.
