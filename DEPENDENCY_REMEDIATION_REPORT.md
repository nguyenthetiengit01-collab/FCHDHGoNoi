# Dependency Remediation Report — December 2026

## 1. Project Information
- **Project**: Hệ Thống Quản Lý Đội Bóng FC HĐH Gò Nổi tại TP.HCM
- **Repository**: `nguyenthetiengit01-collab/FCHDHGoNoI`
- **Framework**: Next.js `15.5.29` (App Router), React `19.1.0`, TypeScript `5.8.3`
- **Package Manager / Validation Runtime**: `npm 10.9.9` on Node.js `v22.23.5` (portable local runtime; project `engines.node: "22.x"`).
- **Date**: `2026-12-03`

## 2. Base Branch & Base SHA
- **Base Branch**: `origin/main`
- **Base SHA**: `c37dfd3200547210e8c6308b34c44db4fe18c04e`

## 3. Target Branch
- **Target Branch**: `fix/dependency-audit-security-2026-12`

## 4. Dependency Audit Before Remediation
- **`npm audit` (Full tree)**: **12 vulnerabilities** (`6 moderate`, `5 high`, `1 critical`)
- **`npm audit --omit=dev` (Production tree)**: **6 vulnerabilities** (`0 moderate`, `5 high`, `1 critical`)

## 5. Dependency Audit After Remediation
- **`npm audit` (Full tree)**: **0 vulnerabilities** (`0 critical`, `0 high`, `0 moderate`, `0 low`)
- **`npm audit --omit=dev` (Production tree)**: **0 vulnerabilities** (`0 critical`, `0 high`, `0 moderate`, `0 low`)

## 6. Vulnerabilities Remediated
| Root Package | Severity | Advisory | Affected Range | Resolved Version |
|---|---|---|---|---|
| `cross-spawn` | Critical | `GHSA-ghv9-86vm-4v8m` | `>=7.0.0, <7.1.0` | `7.1.2` |
| `ws` | High | `GHSA-37g9-w4hg-h9qr` | `>=8.0.0, <8.23.0` | `8.23.1` |
| `zod` | High | `GHSA-mrhx-c7xc-m3w5` | `<4.6.6` | `4.6.7` |
| `minimatch` | Moderate | `GHSA-g3hv-75wg-m249` | `>=7.0.0, <11.0.1` (pre-remediation lockfile: `10.2.6`) | `11.0.10` |
| `minimatch` | Moderate | `GHSA-c859-jr93-m5j4` | `>=7.4.0, <=11.0.7` | `11.0.10` |

## 7. Dependency Paths (Before → After)
- **Production — `ws`**:
  - Before: `@libsql/client@0.18.0` → `@libsql/hrana-client@0.10.0` → `@libsql/isomorphic-ws@0.1.5` → `ws@8.22.1`
  - After: `@libsql/client@0.18.0` → `@libsql/hrana-client@0.10.0` → `@libsql/isomorphic-ws@0.1.5` → `ws@8.23.1` (`overridden`)
- **Production — `zod`**:
  - Before: `@vercel/blob@2.9.0` → `@vercel/oidc@3.8.10` → `@vercel/cli-config@0.3.1` → `zod@4.1.11`
  - After: `@vercel/blob@2.9.0` → `@vercel/oidc@3.8.10` → `@vercel/cli-config@0.3.1` → `zod@4.6.7` (`overridden`, `@vercel/blob` & `@vercel/oidc` majors preserved)
- **Production & Dev — `cross-spawn`**:
  - Before: `@vercel/blob@2.9.0` → `@vercel/oidc@3.8.10` → `@vercel/cli-exec@1.0.1` → `execa@5.1.1` → `cross-spawn@7.0.6` (and `eslint@9.39.5` → `cross-spawn@7.0.6`)
  - After: `cross-spawn@7.1.2` (`overridden` / `deduped`)
- **Dev — `@typescript-eslint/*` & nested `minimatch`**:
  - Before: `eslint-config-next@15.5.29` → `@typescript-eslint/eslint-plugin@8.72.1` / `@typescript-eslint/parser@8.72.1` → `@typescript-eslint/typescript-estree@8.72.1` → `minimatch@10.2.6`
  - After: `eslint-config-next@15.5.29` → `@typescript-eslint/eslint-plugin@8.74.0` / `@typescript-eslint/parser@8.74.0` (`overridden`, patched `minimatch` tree)

## 8. Packages Changed
- `package.json`: Preserved existing `overrides.next.postcss: "8.5.32"` and added scoped overrides:
  - `"cross-spawn": "7.1.2"`
  - `"ws": "8.23.1"`
  - `"@vercel/oidc": { "@vercel/cli-config": { "zod": "4.6.7" } }`
  - `"@typescript-eslint/eslint-plugin": "8.74.0"`
  - `"@typescript-eslint/parser": "8.74.0"`
- `package-lock.json`: Updated lockfile entries for the overridden packages and their transitive updates (`@isaacs/nonrecursive-glob-match`, `brace-expansion`), while preserving cross-platform optional `@emnapi/runtime` for `npm ci` compatibility.

## 9. `npm audit` Result
- **PASS**: `found 0 vulnerabilities` (exit code `0`)

## 10. `npm audit --omit=dev` Result
- **PASS**: `found 0 vulnerabilities` (exit code `0`)

## 11. `npm test -- --maxWorkers=1` Result
- **PASS**: `41 passed (41)` test files, `336 passed (336)` tests (covering auth/CSRF, RBAC, financial reconciliation, Excel round-trip, backup/restore, public DTO privacy, accessibility, and mobile UX).

## 12. `npm run lint` Result
- **PASS**: `eslint src` exited with code `0` (0 errors).

## 13. `npx tsc --noEmit` Result
- **PASS**: exited with code `0` (0 TypeScript errors).

## 14. `npm run build` Result
- **PASS**: Next.js `15.5.29` production build succeeded, `16/16` static pages generated.

## 15. `git diff --check` Result
- **PASS**: exited with code `0` (no whitespace/conflict marker issues).

## 16. Remaining Issues & Environment Notes
- **Validation Runtime**: Local remediation validation was performed using Node.js `v22.23.5` and npm `10.9.9`.
- **Lockfile Regeneration**: Restored `package-lock.json` from `origin/main`, then regenerated it using `npm install --package-lock-only --ignore-scripts --no-audit` with npm `10.9.9`.
- **Clean Install**: `npm ci` succeeded; 396 packages added and 403 packages audited.
- **Full Dependency Tree**: `npm ls --all` exited with code `0`; no `invalid` dependencies or `ELSPROBLEMS`. Two packages were reported as `extraneous` in the Windows installation: `@emnapi/runtime@1.11.3` and `@img/sharp-wasm32@0.35.5`. They were not manually removed.
- **Prebuild Notice**: `scripts/process-webp.mjs` reports `No hinhanh directory found.` when the optional input directory is absent. The script exits safely and Next.js production build succeeds.
- **Non-blocking Warnings**: Existing `eslint@9.39.5` deprecation warning remains out of scope. Vite native config-loader and Node experimental API warnings appeared during tests without causing failures.
- **GitHub Actions CI — PASS**: Run #97 completed successfully on `2026-12-03`, against commit `5475901931a677a575f07332df696a99aa9d1b8b`. Runtime: Node.js `v22.23.5`.
  - Quality Gates: `npm ci` passed; 412 packages audited, 0 vulnerabilities; 41/41 test files and 336/336 tests passed; ESLint, TypeScript typecheck, and Next.js production build passed; 16/16 static pages generated.
  - Playwright Linux: 10/10 E2E tests passed; Visual, overflow, and axe-core WCAG 2.2 AA checks passed.
  - Playwright Windows: 10/10 E2E tests passed; Visual, overflow, and axe-core WCAG 2.2 AA checks passed.
  - Both Playwright QA artifact uploads completed successfully.
- **CI Workflow**: https://github.com/nguyenthetiengit01-collab/FCHDHGoNoI/actions/runs/47012746077
- **Lockfile Metadata Diff vs Previous PR Commit**: Regeneration with npm `10.9.9` changed only npm-generated `peer: true` metadata entries (22 insertions, 15 deletions); no resolved package versions, package tarball URLs, or integrity hashes changed in this follow-up regeneration.

## 17. Risk Assessment
- **Low**: Changes are strictly limited to `package.json` scoped `overrides` and `package-lock.json` plus this report. No application source code, business logic, database schema, authentication/CSRF, environment variables, or framework major versions (`next@15.5.29`, `react@19.1.0`, `@vercel/blob@2.9.0`, `@vercel/oidc@3.8.10`) were modified.

## 18. Acceptance Conclusion

- **Local Validation: PASS** — both npm security audits reported 0 vulnerabilities; `npm ci`, targeted dependency checks, `npm ls --all`, 41/41 test files (336/336 tests), ESLint, TypeScript typecheck, Next.js production build (16/16 static pages), and `git diff --check` succeeded using Node.js `v22.23.5` and npm `10.9.9`.
- **GitHub Actions CI: PASS** — Run #97 on commit `5475901931a677a575f07332df696a99aa9d1b8b`; all three jobs passed, including Quality Gates and Playwright Visual & Accessibility QA on Linux and Windows.
- **Independent Security Review: PENDING** — final independent review and reviewer sign-off are required before approval and merge.
- **PR Status: DRAFT** — no merge or Production deployment has been performed.
