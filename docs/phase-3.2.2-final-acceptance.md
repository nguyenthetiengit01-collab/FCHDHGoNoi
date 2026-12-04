# Phase 3.2.2 — Final Acceptance Remediation

**Target branch:** `integration/phase-3-premium-uiux`
**Working branch:** `feat/phase-3.2.2-final-acceptance-remediation`
**Scope:** Final browser evidence for the three public routes changed in Phase 3.2 but not covered by the existing Phase 6.5 visual/accessibility suite.

## 1. Routes and test coverage

| Route | Required API | Viewports | Checks |
| --- | --- | --- | --- |
| `/bao-cao-tai-chinh` | `GET /api/public/financial-report` | 390×844, 1440×900 | HTTP 200, main/H1, skip link, no horizontal overflow, axe WCAG 2.2 AA, screenshot |
| `/nha-tai-tro` | `GET /api/team` | 390×844, 1440×900 | HTTP 200, main/H1, skip link, no horizontal overflow, axe WCAG 2.2 AA, screenshot |
| `/cau-chuyen-go-noi` | Static page | 390×844, 1440×900 | HTTP 200, main/H1, skip link, no horizontal overflow, axe WCAG 2.2 AA, screenshot |

The new test is isolated in `tests/e2e/phase322-final-acceptance.spec.ts`; it does not change or weaken the existing Phase 6.5 checks. `npm run test:e2e` automatically discovers the new `*.spec.ts` file.

## 2. Evidence artifacts

The test writes six full-page screenshots into the existing `SCREENSHOT_DIR`, which is already included in the CI `playwright-qa-*` artifact upload:

- `phase322-financial-report-mobile-390.png`
- `phase322-financial-report-desktop-1440.png`
- `phase322-sponsors-mobile-390.png`
- `phase322-sponsors-desktop-1440.png`
- `phase322-go-noi-story-mobile-390.png`
- `phase322-go-noi-story-desktop-1440.png`

For data-backed pages, the test waits for the expected public API request and requires HTTP 200 before checking the rendered page and saving screenshots. This prevents a visually valid loading shell from being mistaken for final content evidence.

## 3. Execution and acceptance gates

Run from the repository root on the working branch:

```bash
npm run test:e2e
npm test -- --maxWorkers=1
npm run lint
npx tsc --noEmit
npm run build
```

Acceptance requires:

1. All existing E2E tests and the three new route tests pass.
2. Each of the six route/viewport combinations has zero horizontal overflow.
3. Axe reports zero violations for tags `wcag2a`, `wcag2aa`, and `wcag22aa` on all six combinations.
4. The data endpoints return HTTP 200 and the page is no longer showing its loading status before evidence is captured.
5. No uncaught page errors occur during the route checks.
6. CI Quality Gates and Playwright Linux/Windows jobs pass; the CI artifact contains all six screenshots.

## 4. QA data and release guardrails

- Use only the existing isolated synthetic SQLite fixture managed by `tests/e2e/global-setup.ts` and `tests/e2e/qaPaths.ts`.
- Do not copy, read, or modify the bundled database or Production/Turso data.
- Do not change authentication/RBAC, database schema, APIs/DTOs, finance calculations, attendance/match-fee logic, or Excel import/export.
- Keep all changes on the remediation branch until review and CI pass.
- Do not merge into `main` or deploy Production as part of this remediation.

## 5. Manual acceptance still required

Automated browser checks do not replace a final authenticated human review of the protected Vercel Preview. Before closing Phase 3.2, visually inspect all six screenshots and review the three routes in the integration Preview using an authorized browser session. Native browser UI zoom at 200% and real iOS/Android device behavior remain separate manual checks; the existing 720×450 CSS reflow test applies to the homepage only.
