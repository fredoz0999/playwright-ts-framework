# AEM Knowledge Hub regression spike: design and Copilot brief

**Goal:** find out whether Playwright can reliably catch problems on AEM content pages after component changes, and recommend whether to adopt it.

**This is a feasibility spike, not a production framework.** Prefer the smallest thing that produces evidence.

---

## 1. Instructions for Copilot

This design was written without seeing this repository. The repository's own conventions win over the file names and code style below. The checks, the evidence and the acceptance criteria do not change.

### Step 1: review only, change nothing

1. Inspect the repo: language, Playwright version, test runner (`@playwright/test`, Cucumber, other), config, folder layout, fixtures, page objects, reporters, CI, environment handling and login.
2. Reply with this table, one row per check in section 4:

   | Check | Already in this repo? (file) | Reuse, extend or add | Conflict or risk |
   |---|---|---|---|

3. List anything in this design that does not fit this repo, and what you would do instead.
4. List the open questions from section 9 that the repo does not answer.
5. Stop and wait for approval.

### Step 2: build, after approval

Follow the order in section 7, one step per request. After each step, run only the affected tests and report the result.

### Rules

- Reuse existing fixtures, helpers, config and login. Do not add a second way of doing something.
- Do not invent selectors. Take them from the live page or an existing page object. Mark any guess `// TODO: verify selector`.
- Do not raise a tolerance, add a mask, change an expected count or delete a check just to make a test pass. Report it as a finding.
- Read only: no form submissions, no AEM author URLs, no change to any environment.
- Never print or commit credentials, cookies or storage state.
- Ask before adding a dependency. Only `pixelmatch` and `pngjs` are expected.

---

## 2. Scope

| In | Out (mention in the recommendation only) |
|---|---|
| 3 to 5 pages with different templates and components | All 500+ pages |
| Publish-tier pages, Chromium, one desktop viewport | Author tier, other browsers, mobile |
| Two environments | Nightly schedules, sharding, dashboards |
| Deliberate breaks, made in the test browser only | Changing or deploying AEM components |
| Findings and a recommendation | Page crawler, AI agents, self-healing |

**Choosing pages:** pick pages that together cover the most-used templates and components. Include one page with an interactive component (accordion or tabs) and one that is image-heavy. Record which components are not covered.

---

## 3. Acceptance criteria and evidence

| Scenario | Criterion | How it is proven | Evidence |
|---|---|---|---|
| 1 | Representative set of pages | 3 to 5 pages in the page list | Page list with reasons |
| 1 | Key components render correctly | REG-1, REG-2 | Passing run |
| 1 | Missing or broken elements identified | REG-1 to REG-5 | Passing run |
| 1 | Shows whether component regressions can be detected | DET-1 to DET-6 | Caught / missed table |
| 2 | Established visual baseline | VIS-1 | Reviewed baseline images |
| 2 | Component change is identified visually | DET-5 | Caught / missed table |
| 2 | Enough information to investigate | VIS-2 | HTML report: expected, actual, diff, trace |
| 3 | Same page compared in two environments | ENV-1, ENV-2, ENV-3 | Report with both images, diff and structure diff |
| 3 | Limitations and configuration documented | Section 8, confirmed or corrected | Findings, part 3 |
| 4 | Six findings topics documented | Section 10 | Findings document |

---

## 4. Checks

### Regression (Scenario 1)

| ID | Check | Passes when |
|---|---|---|
| REG-1 | Component count | Each component type appears the expected number of times |
| REG-2 | Component rendered | Each instance has a visible size |
| REG-3 | Images | Every image has loaded |
| REG-4 | Page health | No script errors, console errors or same-site 4xx/5xx responses |
| REG-5 | Links | Every same-site link answers below 400 |
| REG-6 | Interaction | The accordion opens or the tab switches. Write this per component; there is no sample below |

### Visual (Scenario 2)

| ID | Check | Passes when |
|---|---|---|
| VIS-1 | Full page against baseline | Difference is within tolerance |
| VIS-2 | Failure report | A forced failure shows expected, actual and diff images |

### Environment comparison (Scenario 3)

| ID | Check | Passes when |
|---|---|---|
| ENV-1 | Environment A against itself | No difference. **Run this first**: anything it reports is noise |
| ENV-2 | Structure, A against B | Outlines match, or each difference is listed and explained |
| ENV-3 | Pixels, A against B | Within tolerance, or the diff image is explained |

For ENV-2 and ENV-3, a red result can be a correct result. The spike asks whether differences *can be detected*, not whether the environments are identical.

### Detection: break the page on purpose

Each break happens only inside the test browser. The detection test passes when the check reports the problem.

| ID | Break | Should be caught by |
|---|---|---|
| DET-1 | Remove a component | REG-1 |
| DET-2 | Block images | REG-3 |
| DET-3 | Point a link at a missing page | REG-5 |
| DET-4 | Change a heading | Structure outline |
| DET-5 | Change a component's CSS | VIS-1 |
| DET-6 | Block the component's script | REG-4 or REG-6 |

If a break is **not** caught, keep it and record it as missed. That is a finding.

---

## 5. Design

```
page list (data)  ->  open and stabilize  ->  checks return a list of problems
                                          ->  structure outline (text)
                                          ->  screenshot
                                                 |
            regression tests, visual tests and environment tests use these three
```

1. **Pages are data.** Adding a page means adding one entry, not a new test.
2. **Checks return a list of problems** instead of asserting. A normal test expects an empty list, and a detection test expects a specific problem. Both use the same check, so detection proves the real check works.
3. **Everything goes through one "open and stabilize" step.** Most visual noise is solved there.
4. **Environment comparison stores nothing.** Both sides are captured live in the same run.

| Need | Use |
|---|---|
| Visual baseline | Playwright `toHaveScreenshot()` |
| Structure outline | Playwright `locator.ariaSnapshot()` (needs 1.49 or newer) |
| Pixel diff between environments | `pixelmatch` and `pngjs` |
| Report | Playwright HTML report with traces kept on failure |

**If this repo uses Cucumber or another runner:** `toHaveScreenshot()`, `testInfo` and traces on failure belong to the `@playwright/test` runner. Under another runner, either run the spike as a small separate `@playwright/test` project in the same repo (preferred), or compare screenshots with the `comparePng` helper below and attach images through that runner. State which one you chose and why.

---

## 6. Reference code

This code was run with Playwright 1.66 against a small mock page served as two environments. It has **not** been run against AEM. Selectors and counts are placeholders.

The tests read `BASE_URL` and `COMPARE_URL`. Map these to whatever this repo already uses.

### pages.ts

```ts
export type AemPage = {
  id: string;                          // short name used in test titles and file names
  path: string;                        // relative path, same in both environments
  components: Record<string, number>;  // root selector -> expected count
  mask?: string[];                     // regions that change by themselves (dates, carousels)
};

export const pages: AemPage[] = [
  {
    id: 'article',
    path: '/article.html',
    components: { '.cmp-teaser': 2, '.cmp-accordion': 1, '.cmp-image': 1 },
  },
];
```

### checks.ts

```ts
import type { Page } from '@playwright/test';
import type { AemPage } from './pages';

/** Opens the page and waits until it is stable. Returns load problems, which keep filling as they happen. */
export async function openPage(page: Page, url: string): Promise<string[]> {
  const problems: string[] = [];
  const origin = new URL(url).origin;
  page.on('pageerror', (e) => problems.push(`script error: ${e.message}`));
  page.on('console', (m) => { if (m.type() === 'error') problems.push(`console error: ${m.text()}`); });
  page.on('response', (r) => {
    if (r.status() >= 400 && r.url().startsWith(origin)) problems.push(`HTTP ${r.status()}: ${r.url()}`);
  });
  await page.goto(url);
  // Scroll through the page so lazy images load, then wait for images and fonts.
  await page.evaluate(async () => {
    for (let y = 0; y < document.body.scrollHeight; y += window.innerHeight) {
      window.scrollTo(0, y);
      await new Promise((r) => setTimeout(r, 100));
    }
    window.scrollTo(0, 0);
    await document.fonts.ready;
    const settled = Promise.all([...document.images].filter((i) => !i.complete)
      .map((i) => new Promise((r) => { i.onload = i.onerror = r; })));
    await Promise.race([settled, new Promise((r) => setTimeout(r, 10_000))]);
  });
  return problems;
}

/** Scenario 1 checks. Returns a list of problems; an empty list means the page is healthy. */
export async function findProblems(page: Page, spec: AemPage): Promise<string[]> {
  const problems: string[] = [];

  for (const [selector, expected] of Object.entries(spec.components)) {
    const items = page.locator(selector);
    const count = await items.count();
    if (count !== expected) problems.push(`${selector}: expected ${expected}, found ${count}`);
    for (let i = 0; i < count; i++) {
      const box = await items.nth(i).boundingBox();
      if (!box || box.width === 0 || box.height === 0) problems.push(`${selector} #${i + 1}: not rendered`);
    }
  }

  const broken = await page.locator('img').evaluateAll((imgs) =>
    (imgs as HTMLImageElement[]).filter((i) => i.naturalWidth === 0).map((i) => i.currentSrc || i.src));
  problems.push(...broken.map((src) => `broken image: ${src}`));

  const origin = new URL(page.url()).origin;
  const links = await page.locator('a[href]').evaluateAll((as) =>
    (as as HTMLAnchorElement[]).map((a) => a.href.split('#')[0]));
  for (const link of new Set(links.filter((l) => l.startsWith(origin)))) {
    const status = (await page.request.get(link)).status();
    if (status >= 400) problems.push(`dead link (${status}): ${link}`);
  }
  return problems;
}

/** Text outline of the page (roles, names, headings, links), with the host removed. */
export async function structure(page: Page): Promise<string> {
  const text = await page.locator('body').ariaSnapshot();
  return text.replaceAll(new URL(page.url()).origin, '');
}
```

### compare.ts

Recent `pixelmatch` versions are ESM only. In a CommonJS repo, use version 5.

```ts
import pixelmatch from 'pixelmatch';
import { PNG } from 'pngjs';

/** Pixel diff of two screenshots. Pads the smaller one, so a height difference counts as a difference. */
export function comparePng(a: Buffer, b: Buffer): { ratio: number; diff: Buffer } {
  const [imgA, imgB] = [PNG.sync.read(a), PNG.sync.read(b)];
  const width = Math.max(imgA.width, imgB.width);
  const height = Math.max(imgA.height, imgB.height);
  const pad = (src: PNG) => {
    const out = new PNG({ width, height });
    PNG.bitblt(src, out, 0, 0, src.width, src.height, 0, 0);
    return out;
  };
  const diff = new PNG({ width, height });
  const changed = pixelmatch(pad(imgA).data, pad(imgB).data, diff.data, width, height, { threshold: 0.2 });
  return { ratio: changed / (width * height), diff: PNG.sync.write(diff) };
}
```

### regression.spec.ts

```ts
import { test, expect } from '@playwright/test';
import { findProblems, openPage, structure } from './checks';
import { pages } from './pages';

const BASE_URL = process.env.BASE_URL!;

for (const spec of pages) {
  const url = new URL(spec.path, BASE_URL).href;

  test(`REG ${spec.id}: components render and nothing is broken`, async ({ page }) => {
    const loadProblems = await openPage(page, url);
    expect([...loadProblems, ...(await findProblems(page, spec))]).toEqual([]);
  });

  // Scenario 1, last line: break the page on purpose and prove the checks notice.
  test.describe(`DETECT ${spec.id}`, () => {
    test('removed component is caught', async ({ page }) => {
      await openPage(page, url);
      const selector = Object.keys(spec.components)[0];
      await page.locator(selector).first().evaluate((el) => el.remove());
      expect(await findProblems(page, spec)).toContainEqual(expect.stringContaining(selector));
    });

    test('broken image is caught', async ({ page }) => {
      await page.route('**/*', (r) => (r.request().resourceType() === 'image' ? r.abort() : r.continue()));
      await openPage(page, url);
      expect(await findProblems(page, spec)).toContainEqual(expect.stringContaining('broken image'));
    });

    test('dead link is caught', async ({ page }) => {
      await openPage(page, url);
      await page.locator('a[href]').first().evaluate((a) => a.setAttribute('href', '/no-such-page-404.html'));
      expect(await findProblems(page, spec)).toContainEqual(expect.stringContaining('dead link'));
    });

    test('changed heading is caught by the structure outline', async ({ page }) => {
      await openPage(page, url);
      const before = await structure(page);
      await page.getByRole('heading').first().evaluate((h) => { h.textContent = 'Changed on purpose'; });
      expect(await structure(page)).not.toBe(before);
    });
  });
}
```

### visual.spec.ts

```ts
import fs from 'node:fs';
import { test, expect } from '@playwright/test';
import { openPage } from './checks';
import { pages } from './pages';

const BASE_URL = process.env.BASE_URL!;

for (const spec of pages) {
  const url = new URL(spec.path, BASE_URL).href;
  const file = `${spec.id}.png`;

  test(`VIS ${spec.id}: page matches its baseline`, async ({ page }) => {
    await openPage(page, url);
    // DEMO_BREAK=1 makes this test fail on purpose, to show what the report looks like.
    if (process.env.DEMO_BREAK) await page.addStyleTag({ content: 'h1, h2 { color: red; font-size: 3em; }' });
    await expect(page).toHaveScreenshot(file, {
      fullPage: true,
      animations: 'disabled',
      mask: (spec.mask ?? []).map((s) => page.locator(s)),
      maxDiffPixelRatio: 0.001,
    });
  });
}

for (const spec of pages) {
  test(`VIS-DETECT ${spec.id}: a component style change is caught`, async ({ page }, testInfo) => {
    // With no baseline, or while updating baselines, this test would prove nothing.
    const baseline = testInfo.snapshotPath(`${spec.id}.png`, { kind: 'screenshot' });
    test.skip(!fs.existsSync(baseline) || ['all', 'changed'].includes(testInfo.config.updateSnapshots), 'needs an existing baseline');
    await openPage(page, new URL(spec.path, BASE_URL).href);
    await page.addStyleTag({ content: `${Object.keys(spec.components)[0]} { padding: 24px; background: #ffd; }` });
    const check = expect(page).toHaveScreenshot(`${spec.id}.png`, {
      fullPage: true,
      animations: 'disabled',
      mask: (spec.mask ?? []).map((s) => page.locator(s)),
      maxDiffPixelRatio: 0.001,
    });
    await expect(check).rejects.toThrow();
  });
}
```

### env-compare.spec.ts

```ts
import { test, expect } from '@playwright/test';
import { openPage, structure } from './checks';
import { comparePng } from './compare';
import { pages } from './pages';

const { BASE_URL, COMPARE_URL } = process.env;

for (const spec of pages) {
  test(`ENV ${spec.id}: same page in two environments`, async ({ browser }, testInfo) => {
    test.skip(!COMPARE_URL, 'COMPARE_URL is not set');

    const capture = async (base: string) => {
      const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
      const page = await context.newPage();
      await openPage(page, new URL(spec.path, base).href);
      const result = {
        outline: await structure(page),
        image: await page.screenshot({
          fullPage: true, animations: 'disabled', mask: (spec.mask ?? []).map((s) => page.locator(s)),
        }),
      };
      await context.close();
      return result;
    };

    const a = await capture(BASE_URL!);
    const b = await capture(COMPARE_URL!);
    const { ratio, diff } = comparePng(a.image, b.image);

    await testInfo.attach('environment-a', { body: a.image, contentType: 'image/png' });
    await testInfo.attach('environment-b', { body: b.image, contentType: 'image/png' });
    await testInfo.attach('diff', { body: diff, contentType: 'image/png' });

    // Soft: report both kinds of difference in one run.
    expect.soft(b.outline, 'structure differs').toBe(a.outline);
    expect.soft(ratio, 'share of pixels that differ').toBeLessThan(0.001);
  });
}
```

---

## 7. Build order

| # | Step | Done when |
|---|---|---|
| 1 | Confirm pages, URLs, login and network access | Both environments open from the machine that runs the tests |
| 2 | Page list and "open and stabilize" | Each page opens in both environments |
| 3 | REG checks | Passing on every page, or real problems written down |
| 4 | DET-1 to DET-4 and DET-6 | Caught / missed table filled in |
| 5 | VIS-1 baseline, then DET-5 and VIS-2 | Baseline reviewed by a person; forced-failure report saved |
| 6 | ENV-1, then ENV-2 and ENV-3 | Noise level known, differences explained |
| 7 | Full suite three times with no changes | Number of false failures recorded |
| 8 | Findings document | All six topics in section 10 filled in |

### Commands

```bash
# Regression and detection
BASE_URL=https://env-a npx playwright test regression

# Create the baseline: the first run writes the image and fails by design, the second should pass
BASE_URL=https://env-a npx playwright test visual

# Force a visual failure to show the report
DEMO_BREAK=1 BASE_URL=https://env-a npx playwright test visual -g "VIS " --reporter=html

# Compare an environment with itself, then with the other one
BASE_URL=https://env-a COMPARE_URL=https://env-a npx playwright test env-compare
BASE_URL=https://env-a COMPARE_URL=https://env-b npx playwright test env-compare --reporter=html
```

On Windows PowerShell, set variables first: `$env:BASE_URL="https://env-a"`.

---

## 8. Known limitations to confirm or correct

| Area | Issue | Handling in the spike |
|---|---|---|
| Small changes | A full-page tolerance can hide a tiny change. In the mock run, a one-letter heading change was caught by the structure outline but not by the pixel check | Use both checks. Add component-level screenshots if needed |
| Operating system | Fonts render differently on Mac, Windows and Linux, so baselines do not transfer | Create and check baselines on one machine type |
| Content drift | Environments often hold different content | Choose content-synced pages; label each difference as content or component |
| Dynamic regions | Dates, carousels, personalization, cookie banner | `mask` for visuals; dismiss the banner while opening the page. Masks do not affect the structure outline |
| Login | Environments may use basic auth or SSO | Reuse this repo's login. `env-compare` creates its own browser contexts, so pass credentials there too |
| Caching | Dispatcher or CDN may serve an old page after a deployment | Note the time of the last deployment; retest after cache clears |
| Third-party scripts | Analytics or chat can log console errors | Record them, then agree on an explicit ignore list |
| Detection by simulation | Breaks are made in the browser, not by a real AEM change | If possible, repeat once with a real component change in a lower environment |

---

## 9. Open questions

1. Which 3 to 5 pages, and why are they representative?
2. Which two environments, and is their content in sync?
3. How does each environment authenticate?
4. Can CI reach both, or does the spike run on a laptop?
5. Which component changes have caused problems before? Add one of those as a detection case.
6. May page screenshots be stored in this repository?

---

## 10. Findings template

Fill in from actual results. Write "not measured" where something was not tested.

**1. Regression testing capabilities demonstrated**

| Break | Caught? | By which check | Notes |
|---|---|---|---|
| DET-1 to DET-6 | | | |

**2. Visual comparison capabilities and limitations:** tolerance used, masks needed, smallest change caught, changes missed.

**3. Feasibility of comparing environments:** ENV-1 noise level, real differences found, setup required, limitations.

**4. Maintaining baselines:** recommended starting point is to create them in one fixed environment, change them only through a reviewed pull request, and never update them automatically. Confirm or change this.

**5. Integration with existing Playwright tests and CI/CD:** what was reused, what was added, whether CI can reach the environments, run time per page.

**6. Recommendation:** adopt, adopt with conditions, or do not adopt.

| Measure | Result |
|---|---|
| Breaks caught, out of 6 | |
| False failures in three unchanged runs | |
| Run time per page | |
| Pages and component types covered | |
| Component types not covered | |

**Suggested decision rule (agree on it before running):** recommend adoption if DET-1 to DET-5 are all caught and three unchanged runs give no false failures. Recommend adoption with conditions if the failures have a known fix, such as masks, synced content or CI access.
