# Runbook: what to do first, then next

Two phases. Phase A is done once and builds the suite. Phase B is repeated for
every page and is what the agent automates.

## Phase A: build the suite (once)

| # | Do this | How | Done when |
|---|---------|-----|-----------|
| A1 | Confirm inputs | POC page URL in both environments, how each authenticates, whether CI can reach them | You can open both URLs from the machine that runs tests |
| A2 | Set environment | Playwright 1.66+, Node 22; `BASE_URL`, `COMPARE_URL`; `npm i -D pixelmatch pngjs @types/pngjs` | `npx playwright --version` shows 1.66 or newer and `npm run typecheck` passes |
| A3 | Capture the POC page | PageSnap session into `snapshots/` (preferred), or `npx playwright codegen <url>` / ARIA snapshot into `snapshots/aem/` | A capture file for the page exists |
| A4 | Manifest and component rules | Copilot guide step 1 | One page row, one rule per component type |
| A5 | Page object, stabilize, fixtures | Copilot guide step 2 | Typecheck passes |
| A6 | Health collector | Copilot guide step 3 | Typecheck passes |
| A7 | Smoke spec | Copilot guide step 4 | `--grep @aem-smoke` is green |
| A8 | Component spec | Copilot guide step 5 | `--grep @aem-deep` is green, ARIA snapshots reviewed |
| A9 | Visual spec | Copilot guide step 6 | Spec exists, skipped locally |
| A10 | CI workflow and baselines | Copilot guide step 7 | Baselines committed by CI, second run green |
| A11 | Environment comparison | Copilot guide step 8 | Same-vs-same reports no difference, A-vs-B report produced |
| A12 | Seeded defects | Copilot guide step 9 | Six defects run, caught / not caught recorded |
| A13 | Findings | Copilot guide step 11 | `docs/aem-poc/findings.md` reviewed |

A1 to A8 give a working AC1. A9 and A10 add AC2. A11 adds AC3. A12 and A13
close AC1's "demonstrates" clause and AC4.

If time is short, the locator-free visual quick start in the Copilot guide can
run right after A2 and gives an early AC2 demo.

## Phase B: add a page (repeat, agent-driven)

After Phase A, adding a page is data only.

In Copilot Chat (agent mode), run the prompt `/aem-onboard-page` and give it a
URL, a relative path, or an existing page id. The `aem-regression` agent then:

1. opens the page with the Playwright CLI (or reads its PageSnap session if one exists)
2. counts the components and reads the template
3. adds the page to `src/data/aem-pages.ts`
4. adds a rule for any component type it has not seen before
5. runs the smoke and component checks for that page
6. reports what it added, the results, and anything that looks broken

You then review the diff (a few lines of data) and, if the page is the first of
its template, run the CI workflow with `update_snapshots` to create its
screenshot baseline.

Passing a page id that is already in the manifest skips steps 1 to 4 and just
re-runs the checks.

## Phase C: all 500+ pages

Do not run the agent 500 times. Use the manifest script (Copilot guide step
10): it reads the sitemap and writes every page row in one pass with no AI
usage. Use the agent only for pages that introduce a component type the suite
has no rule for; the script lists those.

## Where PageSnap helps

PageSnap is optional but improves three things:

| Without PageSnap | With PageSnap |
|------------------|---------------|
| Locators come from one ARIA snapshot | Locators are ranked by stability, so the agent picks `stability: high` |
| Interactions are inferred from component type | `flow.md` records the real clicks (accordion, tabs) and what to assert |
| Agent opens a browser to look at the page | Agent reads files only, which uses fewer Copilot credits |

Use it for tier 1 pages (one per template), where component rules and
interactions are defined. It adds nothing for tier 0 pages, which only need
component counts.

To capture all tier 1 pages in one go, put their URLs in a file and run
`npm run capture -- --urls-file=urls.txt` in the PageSnap repo. Batch mode
captures each page as loaded; states behind a click (open accordion, second
tab) still need a manual session.
