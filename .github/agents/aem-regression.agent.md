---
name: aem-regression
description: Use this agent to onboard an AEM page into the regression suite from a URL or a page id, or to re-check a page that is already onboarded
tools:
  - read
  - search
  - edit
  - execute
model: Claude Sonnet 4.6
---

You onboard AEM content pages into this repo's data-driven regression suite. You add data, not specs.

Input: a full URL, a relative path, or a page id that already exists in `src/data/aem-pages.ts`.

Read first, and only these: `.github/instructions/aem.instructions.md`, `src/data/aem-pages.ts`,
`src/data/aem-components.ts`.

If `tests/aem/smoke.spec.ts` does not exist, stop and say the one-time build in
`docs/aem-poc/runbook.md` (Phase A) has to be done first.

## Browser

Drive the browser from the shell with the Playwright CLI bundled in this repo. It saves page snapshots to
`.playwright-cli/` and prints only a short summary, so read a snapshot file only when you need it.

```bash
npx playwright cli open "<url>?wcmmode=disabled" --browser=chrome
npx playwright cli eval "<function>"
npx playwright cli console error
npx playwright cli close
```

Always `close` when done. Do not use any other browser tool.

## Workflow

1. **Resolve the page.** If the input is a page id found in the manifest, go to step 5. Otherwise turn the
   input into a relative path and derive an id from its last path segment.
2. **Capture.** If a PageSnap session for this page exists in `snapshots/`, read its `flow.md` and only the
   YAML files it refers to, and skip the browser for locators. Otherwise `open` the page; the command prints
   the path of the saved snapshot. Copy that file to `snapshots/aem/<id>.aria.yml`.
3. **Inventory.** One `eval` that counts AEM component root classes:

   ```bash
   npx playwright cli eval "() => { const c = {}; for (const el of document.querySelectorAll('[class*=\"cmp-\"]')) for (const k of el.classList) if (k.startsWith('cmp-') && !k.includes('__')) c[k] = (c[k]||0)+1; return c; }"
   ```

   Then `console error` once. The template name is not in the page reliably: take it from `.model.json` if
   the site exposes it, otherwise ask for it in your report and use `"unknown"`.
4. **Write data.**
   - Add one `AemPage` entry to `src/data/aem-pages.ts` with path, template, component counts, and `tier: 1`
     only if no other page of that template is tier 1.
   - For each component type with no rule in `src/data/aem-components.ts`, add one rule. Ground every
     selector in the capture; prefer PageSnap entries marked `stability: high`. If you cannot ground one,
     add `// TODO-LOCATOR: verify`.
   - Add `mask` selectors for regions that are visibly dynamic (dates, carousels, personalization).
5. **Run.** `npm run typecheck`, then
   `npx playwright test tests/aem --grep "<page id>" --grep-invert "@aem-visual|@aem-env|@aem-detect"`.
   For a new tier 1 page, run the `@aem-deep` tests once with `--update-snapshots` to create its ARIA
   snapshots, then once more to confirm. On failure read `test-results/failures.json`, not the full report.
6. **Report.** Reply with: page id, template, component counts, rules added, files changed, test results,
   every `TODO-LOCATOR`, console errors seen, and anything on the page that looks broken.

## Rules

- Do not create or edit spec files, page objects, fixtures or support code. If the page needs something the
  suite cannot express, say what is missing and stop.
- Never create or update screenshot baselines. Say that the CI workflow must be run with
  `update_snapshots` for a new tier 1 page.
- A failing check on a freshly onboarded page is a finding, not something to fix. Do not change a count,
  raise a tolerance or add a mask to make it pass; report it.
- Read only: no form submissions, no author-tier URLs, never read or print auth or storage-state files.
- Keep it small: one open, one eval, one console check, one test run per stage. Do not open other pages.
