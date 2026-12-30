# Implementing with GitHub Copilot

Build order for the POC. Each step is one small Copilot request that names the
files to read and the files to write, so each request stays cheap and
reviewable. Do the steps in order and commit after each one.

Copilot picks up the rules in `.github/copilot-instructions.md`,
`.github/instructions/playwright.instructions.md` and
`.github/instructions/aem.instructions.md` automatically.

## Before starting

1. Ground the locators. PageSnap is optional; use whichever is available:
   - **No tooling:** `npx playwright codegen <page-url>` and use "Assert
     snapshot" to copy the page's ARIA tree, or save
     `await page.locator("body").ariaSnapshot()` to
     `snapshots/aem/<page-id>.aria.yml`.
   - **Copilot agent mode:** run the `playwright-test-planner` agent in
     `.github/agents/` against the URL; it opens the live page and reads its
     structure itself.
   - **PageSnap**, if installed: put the session folder in `snapshots/`. For
     several pages at once, `npm run capture -- --urls-file=urls.txt` in the
     PageSnap repo captures them unattended.
2. Set the environment:

   ```
   BASE_URL=https://<environment-a>
   COMPARE_URL=https://<environment-b>
   ```

3. Install the two diff libraries: `npm i -D pixelmatch pngjs @types/pngjs`.
4. Be on Playwright 1.66 or newer (`npx playwright --version`). The steps below
   use APIs added between 1.60 and 1.66.

## Fastest start: visual check with no locators

Screenshot comparison needs no locators and no capture step, so it can run
first while the rest is built.

> Create `tests/aem/visual.spec.ts`, tag `@aem-visual`. For each page in
> `src/data/aem-pages.ts`: go to the path, disable animations, scroll to the
> bottom and back to load lazy images, then
> `await expect(page).toHaveScreenshot(`${id}.webp`, { fullPage: true })`. Skip outside CI.

The first run writes the baseline; every later run fails with expected, actual
and diff images when the page looks different. This alone covers AC2, and
with a second URL most of AC3. It does not tell you *which* component broke or
catch non-visual breaks (script errors, dead links), which is what the steps
below add.

## Steps

### Step 1: manifest and component rules

> Read `docs/aem-poc/design.md` section 3 and the page capture from
> "Before starting" (ARIA snapshot file or PageSnap session). Create `src/data/aem-pages.ts` with the `AemPage` type
> and one entry for the captured page, and `src/data/aem-components.ts` with
> the `ComponentRule` type and one rule per component type found in the
> snapshot. Take every selector from that capture. Do not create specs yet.

Review: component counts match what you see on the page.

### Step 2: page object and fixtures

> Create `src/pages/aem-content.page.ts`: a generic AEM content page with
> `goto(path)` (adds `wcmmode=disabled`) and `component(rule)` returning the
> locator for that component type. Create `src/support/aem-stabilize.ts` per
> design section 3. Set `reducedMotion: 'reduce'` in `playwright.config.ts`
> `use` instead of injecting CSS. Register `aemContentPage` in `src/fixtures/test.ts`. No
> assertions in the page object.

### Step 3: health collector

> Create `src/support/aem-health.ts`: a collector that records console errors,
> page errors and same-origin 4xx/5xx responses from the moment it is attached,
> plus `brokenImages(page)` and `deadLinks(page, request)`. Add an `aemHealth`
> fixture in `src/fixtures/test.ts` that attaches it before navigation.

### Step 4: smoke spec (REG-01, 02, 03, 04, 08)

> Read `docs/aem-poc/test-plan.md` section 5. Create `tests/aem/smoke.spec.ts`.
> Loop over `aem-pages.ts`, one `test.describe` per page, tag `@aem-smoke`, one
> test per case REG-01, REG-02, REG-03, REG-04 and REG-08. Put the case ID in
> each test title. Run typecheck and the spec.

### Step 5: component spec (REG-05, 06, 07, 09)

> Create `tests/aem/components.spec.ts`, tag `@aem-deep`, tier 1 pages only.
> For each component rule on the page: required content, `toMatchAriaSnapshot`,
> and the interaction named in the rule. Add REG-09 using `aemHealth`. Run it
> once with `--update-snapshots` to create the ARIA snapshots, then again to
> confirm it passes.

Review: read the generated ARIA snapshots. They are the structural baseline.

### Step 6: visual spec (VIS-01 to 04)

> Create `tests/aem/visual.spec.ts`, tag `@aem-visual`, tier 1 pages, desktop
> and mobile viewports. Stabilize, then `toHaveScreenshot` with a `.webp`
> name for the full page with the page's masks, and one per component type.
> Add `expect(page).toMatchAriaSnapshot()` as the page's structure baseline. Skip when not running in
> CI. Do not generate baselines locally.

### Step 7: CI workflow and baselines

> Create `.github/workflows/aem-regression.yml` modeled on `test.yml`, running
> in the Playwright Docker image that matches the version in `package.json`,
> on Node 22. Add the JSON reporter with `onlyFailures: true` writing
> `test-results/failures.json` for triage.
> Inputs: `base_url`, `compare_url`, `grep`, `update_snapshots`. Upload the
> HTML report as an artifact. When `update_snapshots` is true, commit the new
> baselines to the branch.

Run it once with `update_snapshots` to create the baselines, then again to
confirm a clean pass.

### Step 8: environment comparison (ENV-01 to 04)

> Create `src/support/aem-structure.ts` (component inventory by type and
> count, plus `page.ariaSnapshotJSON()` with host-specific URLs removed) and
> `src/support/aem-compare.ts` (pixelmatch diff of two PNG buffers from
> `page.screenshot()` returning the diff ratio and a diff image). Create
> `tests/aem/env-compare.spec.ts`, tag `@aem-env`: open the page on `BASE_URL`
> and on `COMPARE_URL` in two contexts with the same viewport, stabilize both,
> then assert the structure is equal and the pixel diff is under tolerance.
> Attach both screenshots and the diff image to the report. Skip when
> `COMPARE_URL` is not set.

Run ENV-04 first (`COMPARE_URL` equal to `BASE_URL`) to measure the noise floor.

### Step 9: seeded defects (DET-01 to 06)

> Create `tests/aem/detection.spec.ts`, tag `@aem-detect`. For each DET case in
> the test plan, inject the defect with `page.route` or `page.addStyleTag`,
> run the named check, and assert that the check reports the problem. Do not
> change any existing assertion.

### Step 10: scale to all pages

> Create `scripts/aem-manifest.ts`: read the sitemap at `BASE_URL`, visit each
> page, read template and component counts, mark one tier 1 page per template
> per `docs/aem-poc/design.md` section 5, and write `src/data/aem-pages.ts`.
> Add an `aem:manifest` npm script.

Then add sharding to the nightly job. No spec changes are needed.

### Step 11: findings

> Using the HTML/JSON report from the last CI run and
> `docs/aem-poc/test-plan.md` sections 9 and 10, draft
> `docs/aem-poc/findings.md`. State only what the results show and mark
> anything not measured as not measured.

## Running

```
npx playwright test --grep @aem-smoke
npx playwright test --grep @aem-deep
npx playwright test --grep @aem-detect
COMPARE_URL=https://<environment-b> npx playwright test --grep @aem-env
```

`@aem-visual` runs in CI only.

## Keeping Copilot usage low

- One step per request; do not ask for the whole POC at once.
- Name the exact files to read. Do not attach whole session folders.
- Let Copilot run typecheck and the single affected spec, not the full suite.
- When a run fails, give Copilot `test-results/failures.json` (failures only),
  not the full report.
- The `aem-regression` agent drives the browser with `npx playwright cli`,
  which saves page snapshots to `.playwright-cli/` on disk and returns a short
  summary, so page trees do not fill the chat.
- Steps 1, 4 and 10 are the most mechanical and are good candidates for a
  cheaper model.
