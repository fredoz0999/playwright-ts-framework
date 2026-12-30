# Test plan

## 1. Objective

Show whether Playwright can detect component, visual and cross-environment
regressions on AEM Knowledge Hub pages, and recommend whether to adopt it.

## 2. Scope

In scope:

- One small Knowledge Hub page for the POC, on two environments.
- Publish tier, Chromium, desktop (1440×900) and mobile (390×844).
- A design that extends to 500+ pages without new specs.

Out of scope:

- Author tier and authoring dialogs.
- Performance, security, cross-browser.
- Content correctness (wording, translations).

## 3. Approach

| Stage | Activity | Output |
|-------|----------|--------|
| 1 | Capture the page structure (codegen, ARIA snapshot or PageSnap) | Capture in `snapshots/` |
| 2 | Write the manifest row and component rules | `src/data/aem-*.ts` |
| 3 | Build smoke and component tests | AC1 |
| 4 | Create baselines and visual tests | AC2 |
| 5 | Build environment comparison | AC3 |
| 6 | Run seeded defects | Detection results |
| 7 | Write findings | AC4 |

## 4. How test cases are derived

1. **From the page.** List every component on the page (ARIA snapshot, PageSnap YAML or
   `.model.json`). Each component type gets the same four questions: is it
   there, does it have its required content, does its interaction work, does it
   look the same.
2. **From failure modes.** List what can go wrong after a component change:
   component missing, content empty, image broken, link dead, script error,
   style changed. Each failure mode maps to one check.
3. **From the acceptance criteria.** Each clause in the ticket maps to at least
   one case (see the coverage table in the README).

The cases below are written per component type, so they apply to every page in
the manifest.

## 5. Test cases

### Regression (AC1)

| ID | Tag | Check | Pass when |
|----|-----|-------|-----------|
| REG-01 | `@aem-smoke` | Page loads | Main document responds 200 and the main landmark has content |
| REG-02 | `@aem-smoke` | No script errors | No console errors or uncaught page errors |
| REG-03 | `@aem-smoke` | No failed requests | No same-origin response is 4xx or 5xx |
| REG-04 | `@aem-smoke` | Component inventory | Count of each component type equals the manifest |
| REG-05 | `@aem-deep` | Required content | Each required part of each component has text, `src` or `href` |
| REG-06 | `@aem-deep` | Structure | Component matches its ARIA snapshot |
| REG-07 | `@aem-deep` | Interaction | Accordion expands, tabs switch, carousel advances |
| REG-08 | `@aem-smoke` | Images | Every image has loaded (`naturalWidth > 0`) |
| REG-09 | `@aem-deep` | Links | Every internal link responds below 400 |

### Visual (AC2)

| ID | Tag | Check | Pass when |
|----|-----|-------|-----------|
| VIS-01 | `@aem-visual` | Full page | Matches the baseline within tolerance, both viewports |
| VIS-02 | `@aem-visual` | Component | Each component type matches its own baseline |
| VIS-03 | `@aem-visual` | Masking | Dynamic regions do not cause a failure across three consecutive runs |
| VIS-04 | `@aem-visual` | Investigation | A failure shows expected, actual and diff images (slider and Blink views) plus a trace |

### Environment comparison (AC3)

| ID | Tag | Check | Pass when |
|----|-----|-------|-----------|
| ENV-01 | `@aem-env` | Both load | The page loads in both environments |
| ENV-02 | `@aem-env` | Visual diff | Pixel difference is under tolerance; diff image attached otherwise |
| ENV-03 | `@aem-env` | Structure diff | Component inventories and ARIA trees (`ariaSnapshotJSON`) are equal; differences listed otherwise |
| ENV-04 | `@aem-env` | Same vs same | Comparing an environment with itself reports no difference (noise floor) |

### Detection (seeded defects)

Each defect is injected at run time with request interception or injected
CSS, so the real environment is never changed. The case passes when the named
check reports the problem.

| ID | Seeded defect | Must be caught by |
|----|---------------|-------------------|
| DET-01 | Component removed from the DOM | REG-04, REG-06, VIS-01 |
| DET-02 | Image request returns 404 | REG-03, REG-08 |
| DET-03 | CSS changed (spacing, color, font size) | VIS-01, VIS-02 |
| DET-04 | Component text changed | REG-06, VIS-02 |
| DET-05 | Component script blocked | REG-02, REG-07 |
| DET-06 | Link `href` broken | REG-09 |

## 6. Environments and data

| Item | Value |
|------|-------|
| Environment A | `BASE_URL` (to be confirmed) |
| Environment B | `COMPARE_URL` (to be confirmed) |
| Authentication | To be confirmed per environment |
| Test data | None; pages are read only |

## 7. Entry and exit criteria

Entry:

- Page URL available in both environments and reachable from CI.
- Credentials or network access arranged.

Exit:

- All REG, VIS and ENV cases executed on the POC page.
- All DET cases executed, with caught / not caught recorded.
- Three consecutive green runs with no code change (stability).
- Findings document reviewed.

## 8. Risks

| Risk | Effect | Mitigation |
|------|--------|-----------|
| Environments differ in content | False differences in AC3 | Structure diff, masks, content-synced page |
| Flaky visuals | Loss of trust in results | Stabilization, CI-only baselines, VIS-03 |
| Access to lower environments from CI | Tests cannot run | Confirm network path early |
| Page not representative | POC result does not generalize | Record which component types were and were not covered |

## 9. Metrics to record

- Run time per page, per tier.
- Seeded defects caught out of six.
- False positives over ten runs.
- Baseline count and size.
- Estimated run time for 500 pages at four shards.

## 10. Findings document outline (AC4)

To be written as `docs/aem-poc/findings.md`:

1. Regression testing capabilities demonstrated
2. Visual comparison capabilities and limitations
3. Feasibility of comparing different environments
4. Recommended approach for maintaining test baselines
5. Potential integration with existing Playwright tests and CI/CD workflows
6. Recommendation on adopting Playwright for ongoing AEM regression testing
