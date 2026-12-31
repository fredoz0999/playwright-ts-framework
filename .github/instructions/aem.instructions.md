---
applyTo: "tests/aem/**/*.ts,src/pages/aem-*.ts,src/support/aem-*.ts,src/data/aem-*.ts,scripts/aem-*.ts"
---
# AEM regression tests

Design and test cases: `docs/aem-poc/design.md`, `docs/aem-poc/test-plan.md`. Read only the section a task names.

- Pages are data. Never hard-code a URL or page name in a spec; loop over `src/data/aem-pages.ts`.
- Component checks are data. Add a rule to `src/data/aem-components.ts` instead of writing a per-page test.
- AEM pages have no `data-test`. Use roles first; for a component root use its `cmp-*` class. Ground every locator in a capture of the live page: an ARIA snapshot in `snapshots/aem/`, codegen output, or a PageSnap session. PageSnap is not required here. If you cannot ground a locator, add `// TODO-LOCATOR: verify`.
- Call the stabilize helper before any `toMatchAriaSnapshot` or `toHaveScreenshot`.
- Put the test case ID from the test plan (`REG-04`, `VIS-01`, ...) in the test title and tag every test: `@aem-smoke`, `@aem-deep`, `@aem-visual`, `@aem-env` or `@aem-detect`.
- `@aem-visual` tests skip outside CI. Never create or update screenshot baselines locally. Name baselines `.webp`.
- Structure comparisons use `page.ariaSnapshotJSON()`; do not hand-roll a DOM walker.
- Never raise a tolerance or add a mask to make a test pass without saying so in your summary.
- Environment URLs come from `BASE_URL` and `COMPARE_URL`. Skip `@aem-env` when `COMPARE_URL` is unset.
- Tests are read only: no form submissions, no author-tier URLs.
