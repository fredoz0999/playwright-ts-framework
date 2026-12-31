# Design

## 1. Principles

1. **Pages are data, not code.** One manifest lists every page. Specs loop over
   it. Going from 1 page to 500 means more manifest rows, not more specs.
2. **Test components, not pages.** AEM pages are assembled from a small set of
   components. Rules are written once per component type and applied wherever
   that component appears.
3. **Cheap checks everywhere, expensive checks on a sample.** Structure and
   health checks run on all pages. Pixel baselines are kept only for one page
   per template.
4. **Nothing new to learn.** Plain `@playwright/test`, following this repo's
   existing fixtures, page objects, reporters and CI.

## 2. Tools

| Need | Tool |
|------|------|
| Runner, assertions, report, trace | `@playwright/test` 1.66 or newer (see "Version requirement" below) |
| Structure of a component | `expect(locator).toMatchAriaSnapshot()` |
| Structure of a whole page (tier 1) | `expect(page).toMatchAriaSnapshot()` |
| Visual baseline | `toHaveScreenshot('<name>.webp')`; WebP keeps committed baselines small |
| Reviewing a visual failure | HTML report: expected / actual / diff, slider and "Blink" mode; trace viewer |
| Environment-to-environment pixel diff | `pixelmatch` + `pngjs` (new dev dependencies) |
| Structural diff between environments | `page.ariaSnapshotJSON()` from each environment, compared as JSON, plus the component inventory |
| Motion | `reducedMotion: 'reduce'` in `use`, plus `animations: 'disabled'` on screenshots |
| Compact results for AI triage | JSON reporter with `onlyFailures: true` |
| Agent browser access | `npx playwright cli` (bundled; writes snapshots to disk instead of into the chat) |
| Accessibility (optional) | `@axe-core/playwright` |
| Locator grounding | `pagesnap-playwright` (manual session, or `--urls-file` batch for many pages); or Playwright codegen / `ariaSnapshot()` of the live page |

### Version requirement

Several items above need a newer Playwright than this repo had when the POC
was planned: page-level `toMatchAriaSnapshot` (1.60), `ariaSnapshotJSON` and
`reducedMotion` (1.63), WebP baselines (1.64), `onlyFailures` (1.65), Blink
diff mode (1.66). Merge the "Upgrade to Playwright 1.66 and Node 22" pull
request before building.

## 3. Layout

Follows the repo conventions: specs in `tests/`, page objects in `src/pages/`,
data in `src/data/`, helpers in `src/support/`.

```
src/data/aem-pages.ts            # page manifest (typed)
src/data/aem-components.ts       # rules per component type
src/pages/aem-content.page.ts    # generic AEM content page object
src/support/aem-stabilize.ts     # make a page deterministic before asserting
src/support/aem-health.ts        # console errors, failed requests, images, links
src/support/aem-structure.ts     # component inventory + ariaSnapshotJSON tree
src/support/aem-compare.ts       # pixel and structure diff between two envs
src/fixtures/test.ts             # + aemContentPage, + aemHealth fixtures
tests/aem/smoke.spec.ts          # Tier 0, all pages
tests/aem/components.spec.ts     # Tier 1, component rules
tests/aem/visual.spec.ts         # Tier 1, screenshots
tests/aem/env-compare.spec.ts    # Tier 2, two environments
tests/aem/detection.spec.ts      # seeded defects
scripts/aem-manifest.ts          # builds the manifest from the sitemap
```

### Page manifest

```ts
export type AemPage = {
  id: string;            // stable, used in test titles and snapshot names
  path: string;          // relative, baseURL supplies the host
  template: string;      // e.g. "article", "landing", "faq"
  tier: 0 | 1;           // 1 = representative page for its template
  components: Record<string, number>; // expected count per component type
  mask?: string[];       // CSS selectors of dynamic regions
};
```

For the POC this is written by hand for the single page. For 500+ pages
`scripts/aem-manifest.ts` generates it: read the sitemap, load each page, read
the template and component list from `.model.json` (or from the DOM by
scanning `[class*="cmp-"]` when the model is not exposed), and mark the first
page of each template as tier 1.

### Component rules

```ts
export type ComponentRule = {
  type: string;          // "teaser", "accordion", "image", ...
  root: string;          // root selector, taken from the page capture
  required: string[];    // child parts that must have content
  interaction?: "expand" | "tabs" | "carousel";
};
```

One generic loop applies these rules to each component instance on a page.
Adding a new component type is one new rule, with no new spec.

### Stabilization

`aem-stabilize.ts` runs before any structural or visual assertion:

- load with `?wcmmode=disabled`
- rely on `reducedMotion: 'reduce'` from config; screenshots also pass `animations: 'disabled'`
- wait for web fonts and scroll to trigger lazy-loaded images
- dismiss the cookie banner
- apply the page's `mask` selectors

## 4. Tiers and scale

| Tier | Pages | Checks | Stored baseline | Cost per page |
|------|-------|--------|-----------------|---------------|
| 0 Smoke | All (500+) | HTTP status, console errors, failed requests, broken images, component inventory vs manifest | Text only (manifest) | Seconds |
| 1 Deep | One per template (about 10–30) | Component rules, interactions, ARIA snapshots, page and component screenshots | WebP + ARIA text | Tens of seconds |
| 2 Env compare | All, or only changed pages | Live A vs B pixel and structure diff | None | Two page loads |

Why this works at 500+ pages:

- **Baselines stay small.** Screenshots exist only for tier 1, so the repo holds
  tens of images, not thousands. The other pages are still protected against
  missing or broken components by the text inventory.
- **Environment comparison needs no baselines.** Both sides are captured live
  in the same run, so it covers every page with nothing to maintain.
- **Runs are selectable by tag.** `@aem-smoke`, `@aem-deep`, `@aem-visual`,
  `@aem-env`, `@aem-detect`.
- **CI shards.** `--shard=1/4` splits the manifest across runners.
- **Template filter.** `AEM_TEMPLATE=article` limits a run to one template when
  only that template's components changed.

## 5. Selecting representative pages

1. Group all pages by template.
2. Within a template, pick the page that contains the most component types.
3. Add any page containing a component type not yet covered.

The result covers every template and every component type at least once.

## 6. Baselines

- Screenshot baselines depend on OS, browser and fonts. They are generated and
  asserted **only in CI**, inside the Playwright Docker image that matches the
  installed Playwright version. Local runs skip `@aem-visual`.
- Baselines live next to the spec and are committed.
- Updating is deliberate: run the workflow with `update-snapshots`, review the
  image diff in the pull request, merge.
- One baseline set per environment that is treated as a source of truth
  (normally one). Other environments are compared live with tier 2.
- Tolerance (`maxDiffPixelRatio`) and masks are tuned during the POC and the
  final values recorded in the findings.

## 7. CI/CD integration

- Extends the existing `.github/workflows/test.yml` pattern: same reporters
  (HTML, JSON, CTRF), same summary step.
- New workflow `aem-regression.yml`:
  - on pull request: `@aem-smoke` for tier 1 pages only
  - nightly: `@aem-smoke` for all pages (sharded), `@aem-deep`, `@aem-visual`
  - on demand (`workflow_dispatch` with `base_url` and `compare_url` inputs):
    `@aem-env`
- HTML report and traces uploaded as artifacts on every run.
- Can be triggered after an AEM deployment by a `repository_dispatch` event.

## 8. Limitations and configuration requirements

| Area | Limitation | Handling |
|------|-----------|----------|
| Authentication | Lower environments may sit behind basic auth or SSO | `httpCredentials` or a saved `storageState` per environment (never committed) |
| Caching | Dispatcher or CDN may serve stale pages after a deployment | Wait for invalidation or add a cache-busting parameter |
| Content drift | Environments rarely have identical content | Compare content-synced pages, mask content regions, rely on the structure diff |
| Dynamic regions | Dates, carousels, personalization, ads | Mask or freeze in stabilization |
| Lazy loading | Images below the fold are not loaded | Scroll in stabilization |
| Rendering | Fonts and anti-aliasing differ across OS | CI-only visual runs in one Docker image |
| Locators | AEM pages have no `data-test` attribute | Roles first, then component root classes confirmed on the live page |
| Author tier | Editor UI is not covered | Out of scope |
