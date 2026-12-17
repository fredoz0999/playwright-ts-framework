# playwright-ts-framework

Playwright + TypeScript UI tests. **This repo is where tests live and run.**

Capture (YAML session packs) is a sibling tool: [pagesnap-playwright](https://github.com/fredoz0999/pagesnap-playwright).

Written for SDETs coming from **Selenium Java**. Short mapping: [docs/from-selenium.md](docs/from-selenium.md).

## Setup (local Chrome, no browser download)

Node 20+.

1. Clone this repo and change into `playwright-ts-framework`.
2. Install with env `PLAYWRIGHT_SKIP_BROWSER_DOWNLOAD=1` so postinstall does not fetch browsers.
3. Run tests. Local config uses `channel: "chrome"` (Google Chrome already on the machine).

A laptop does not need a Playwright browser download. CI downloads Chromium because `CI=true` unsets `channel`.

### Scripts

| script | what it runs |
|--------|----------------|
| test | playwright test |
| test:headed | playwright test --headed |
| test:ui | playwright test --ui |
| report | playwright show-report |
| typecheck | tsc --noEmit |

Default `baseURL` is `https://www.saucedemo.com` (Swag Labs). Override with `BASE_URL` if you point at another host.


## Smoke spec

Sauce Demo login against the public demo. Accounts are printed on the login page (not secrets).

- `standard_user` / `secret_sauce` — inventory list is visible (`data-test=inventory-container` or `.inventory_list`)
- `locked_out_user` / `secret_sauce` — locked-out error banner

Sauce Demo uses **`data-test`**, not `data-testid`. Page objects use `page.locator("[data-test=username]")` and friends. Config also sets `testIdAttribute: "data-test"` so `getByTestId("username")` maps to the same attribute.

Credentials live in `src/data/users.ts`. Page objects: `src/pages/login.page.ts`, `src/pages/inventory.page.ts`.

## Layout

- `playwright.config.ts` — timeouts, baseURL, Chrome vs CI Chromium
- `tests/` — specs (`*.spec.ts`)
- `src/pages/` — page objects (Locator fields)
- `src/fixtures/test.ts` — extend the base test with PO fixtures
- `src/fixtures/evidence.ts` — page snapshot on failure, optional step screenshots
- `.github/` — CI workflow plus AI assistant rules and prompt files
- `src/data/` — test data files
- `snapshots/` — drop PageSnap `session-*` folders here
- `docs/from-selenium.md` — Selenium Java cheat sheet

Specs import `{ test, expect }` from `src/fixtures/test`, not from `@playwright/test`, so page objects are injected. That file replaces a Selenium `BaseTest` that constructed every page object in `@BeforeMethod`.

## AI assistant rules

Rules for Copilot, Claude Code and similar tools are checked in, so generated code follows this repo's conventions without repeating them in every prompt.

| File | Loaded | What it holds |
|------|--------|---------------|
| `.github/copilot-instructions.md` | every Copilot request | the ten rules that always apply; kept short because it costs tokens each time |
| `.github/instructions/playwright.instructions.md` | only when working on specs, page objects or fixtures | detailed spec, page object and locator rules |
| `.github/prompts/spec-from-snapshot.prompt.md` | on demand: `/spec-from-snapshot` in Copilot Chat | the PageSnap session to spec workflow as one command |
| `CLAUDE.md` | Claude Code | imports the two rule files above, so there is one source |

## Playwright Test Agents (trial)

Playwright's own planner, generator and healer agents are set up for Copilot in VS Code (generated with `npx playwright init-agents --loop=vscode --prompts`; re-run that after upgrading Playwright).

| Piece | Where |
|-------|-------|
| Agent definitions | `.github/agents/playwright-test-{planner,generator,healer}.agent.md` |
| Ready-made prompts | `/playwright-test-plan`, `/playwright-test-generate`, `/playwright-test-heal`, `/playwright-test-coverage` in Copilot Chat |
| Browser tools for the agents | `.vscode/mcp.json` (starts `npx playwright run-test-mcp-server`) |
| Starting point | `tests/seed.spec.ts`: signs in and lands on the inventory page, using this repo's fixtures |
| Test plans the planner writes | `specs/` |

These run in agent mode and drive a real browser through MCP, so they use far more Copilot credits per task than the `qa heal` step in qa-agent lite, which sends one small prompt. Use them for exploring a new area; check the healer's diffs before keeping them, since it is allowed to change assertions.

## Failure evidence

- **Page snapshot on failure.** Every failed test attaches `page-snapshot`: the `data-test` values on the page and its ARIA tree at the moment of failure. It shows at a glance whether a locator stopped matching or the element is really gone, and it is small enough to hand to an assistant.
- **Step screenshots.** Run with `STEP_SHOTS=1` and every `test.step()` attaches a screenshot when it completes. Off by default to keep CI fast.
- **CTRF report.** Each run writes `ctrf/ctrf-report.json` in the [Common Test Report Format](https://ctrf.io), the same JSON shape whatever the framework. CI publishes it as a summary on the workflow run.
- **JSON report.** Each run also writes `test-results/report.json`, which the lite pipeline in [qa-agent](https://github.com/fredoz0999/qa-agent) reads for locator repair (triage accepts either report):

```bash
npx playwright test
node ../qa-agent/lite/bin/qa.mjs heal PROJ-123 --results test-results/report.json
```

The code is in `src/fixtures/evidence.ts` and is wired in through `src/fixtures/test.ts`.

## From a PageSnap capture to a spec

1. In [pagesnap-playwright](https://github.com/fredoz0999/pagesnap-playwright), capture a walkthrough (`Ctrl+M` snapshot, `Ctrl+Shift+M` with a note, `Ctrl+Q` end). Output: `pageSnapshots/session-<ts>/`.
2. Copy `pageSnapshots/session-*` into this repo's `snapshots/` folder.
3. Prompt an LLM with that folder's `PROMPT.md` (plus `Reading-Snapshots.md`, `flow.md`, and the YAML). Ask it to generate specs into `tests/`, page objects into `src/pages/`, and a fixture entry in `src/fixtures/test.ts`.

Honor `action:` / `assert:` / `data:` notes. Do not invent elements. Web-first `expect()`, never `page.waitForTimeout`.

Details: [snapshots/README.md](snapshots/README.md). Cookie / `storageState` files are secrets and gitignored.

## Locators (Selenium to Playwright)

| Selenium Java | Playwright TS |
|---------------|---------------|
| `By.id("user")` | `page.locator("#user")` |
| `By.name("email")` | `page.locator("[name=email]")` |
| `By.cssSelector(".btn")` | `page.locator(".btn")` |
| `By.xpath("//h1")` | `page.locator("xpath=//h1")` |
| `By.linkText("Home")` | `page.getByRole("link", { name: "Home" })` |
| testid | `page.getByTestId("...")` |
| label | `page.getByLabel("Email")` |
| `WebDriverWait` | `expect(locator).toBeVisible()` (auto-wait) |
| `sendKeys("x")` | `locator.fill("x")` |
| `Select.selectByVisibleText("A")` | `locator.selectOption({ label: "A" })` |
| `Thread.sleep` | **Never** |

Full table: [docs/from-selenium.md](docs/from-selenium.md).

## CI

`.github/workflows/test.yml` runs on push and pull request: Node 20, package install, Chromium with OS dependencies, then the test runner.

GitHub Actions sets `CI=true`, which **unsets** `channel` so tests use bundled Chromium — not `channel: chrome`.

## Email & SMS (Mailosaur)

A `mail` fixture for email/SMS flows: wait for a message, read links, codes and attachments, check BCC, unsubscribe, templates, spam and SPF/DKIM/DMARC. See [docs/mailosaur.md](docs/mailosaur.md).
