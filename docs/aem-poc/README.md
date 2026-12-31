# AEM Knowledge Hub regression POC

Proof of concept to decide whether Playwright should be adopted for ongoing AEM
regression testing. It starts with one small page and is designed so the same
code runs against 500+ pages by adding rows to a manifest, not by writing more
specs.

> **Doing the feasibility spike?** Start with
> [../aem-poc-spike.md](../aem-poc-spike.md): a smaller, self-contained design and
> Copilot brief that works in any repo. The documents below describe the larger
> build for this repo, for use if Playwright is adopted.

| Document | What it answers |
|----------|-----------------|
| [runbook.md](runbook.md) | Start here: what to do first, then next; how the agent takes a URL |
| [design.md](design.md) | Architecture, folder layout, how it scales to 500+ pages |
| [test-plan.md](test-plan.md) | Scope, test cases, seeded defects, entry/exit criteria, findings outline |
| [copilot-implementation.md](copilot-implementation.md) | Step-by-step build order with one Copilot prompt per step |

Copilot rules for this work are in
[`.github/instructions/aem.instructions.md`](../../.github/instructions/aem.instructions.md).
The page-onboarding agent is
[`.github/agents/aem-regression.agent.md`](../../.github/agents/aem-regression.agent.md),
started with the `/aem-onboard-page` prompt.

## Requirement coverage

Every clause of the ticket's acceptance criteria, and where it is covered.

| AC | Clause | Covered by | Test cases |
|----|--------|-----------|------------|
| 1 | Representative set of Knowledge Hub pages | Page manifest, one page per template (design §3) | n/a |
| 1 | Playwright regression tests are executed | `tests/aem/smoke.spec.ts`, `tests/aem/components.spec.ts` | REG-01..09 |
| 1 | Key components render correctly | Component rules + ARIA snapshot | REG-04..07 |
| 1 | Tests identify missing or broken elements | Inventory check + health checks | REG-01..03, REG-08, REG-09 |
| 1 | POC demonstrates whether regressions can be detected | Seeded-defect spec | DET-01..06 |
| 2 | Established visual baseline | `toHaveScreenshot()` baselines generated in CI | VIS-01, VIS-02 |
| 2 | Component change affects appearance | Seeded CSS and content changes | DET-03, DET-04 |
| 2 | Playwright identifies visual differences | Page and component screenshot assertions | VIS-01..03 |
| 2 | Results give enough information to investigate | HTML report (expected / actual / diff), trace, page snapshot | VIS-04 |
| 3 | Same page in two environments | `BASE_URL` and `COMPARE_URL` | ENV-01 |
| 3 | Playwright compares the pages | `tests/aem/env-compare.spec.ts` | ENV-01..03 |
| 3 | Visual or structural differences detected | pixelmatch diff + structure diff | ENV-02, ENV-03 |
| 3 | Limitations and configuration documented | Design §8, findings §3; noise floor measured by ENV-04 | ENV-04 |
| 4 | Regression capabilities demonstrated | Findings §1 | n/a |
| 4 | Visual comparison capabilities and limitations | Findings §2 | n/a |
| 4 | Feasibility of comparing environments | Findings §3 | n/a |
| 4 | Recommended approach for maintaining baselines | Design §6, findings §4 | n/a |
| 4 | Integration with existing Playwright tests and CI/CD | Design §7, findings §5 | n/a |
| 4 | Recommendation on adoption | Findings §6 | n/a |

## Not in the ticket, but needed

- **Scale.** The ticket covers a small page set. The design assumes 500+ pages
  and uses tiers so run time and baseline count stay manageable (design §4).
- **Proof of detection.** "Demonstrates whether regressions can be detected"
  needs deliberately broken pages, so the plan includes seeded defects.
- **Noise control.** Visual and environment comparisons produce false
  differences from dynamic content; stabilization and masking are part of the
  design, and the tuned values are a POC output.

## Inputs still needed

- URL(s) of the POC page in both environments.
- How each environment is authenticated (none, basic auth, SSO).
- Whether `.model.json` is exposed on publish (decides how the manifest is built).
