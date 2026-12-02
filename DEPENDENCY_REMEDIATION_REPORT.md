# Dependency Remediation Report — December 2026

## 1. Project Information
- **Project**: Hệ Thống Quản Lý Đội Bóng FC HĐH Gò Nổi tại TP.HCM
- **Repository**: `nguyenthetiengit01-collab/FCHDHGoNoI`
- **Framework**: Next.js `15.5.29` (App Router), React `19.1.0`, TypeScript `5.8.3`
- **Package Manager**: `npm` (`11.6.2`, Node local `v24.12.0`, project `engines.node: "22.x"`)
- **Date**: `2026-12-02`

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
| `cross-spawn` | Critical | `GHSA-ghv9-86vm-4v8m` | `7.0.0 - 7.0.6` | `7.1.2` |
| `ws` | High | `GHSA-37g9-w4hg-h9qr` | `8.0.0 - 8.22.2` | `8.23.1` |
| `zod` | High | `GHSA-mrhx-c7xc-m3w5` | `<4.6.6` | `4.6.7` |
| `minimatch` (via `@typescript-eslint/*`) | Moderate | `GHSA-g3hv-75wg-m249`, `GHSA-c859-jr93-m5j4` | `7.0.0 - 11.0.7` | Patched via `@typescript-eslint/*@8.74.0` |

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

## 16. Remaining Issues
- Local workstation ran Node `v24.12.0` (`npm 11.6.2`); CI on GitHub Actions will verify the exact target runtime Node `22.23.5` on the Pull Request.
- Non-blocking `eslint@9.39.5` deprecation warning remains unchanged (out of scope for this security override remediation).

## 17. Risk Assessment
- **Low**: Changes are strictly limited to `package.json` scoped `overrides` and `package-lock.json` plus this report. No application source code, business logic, database schema, authentication/CSRF, environment variables, or framework major versions (`next@15.5.29`, `react@19.1.0`, `@vercel/blob@2.9.0`, `@vercel/oidc@3.8.10`) were modified.

## 18. Acceptance Conclusion
- **PASS**: All security audits (`npm audit` and `npm audit --omit=dev` = 0 vulnerabilities), clean install (`npm ci`), unit/integration tests (`41/41` files, `336/336` tests), ESLint, TypeScript typecheck, Next.js production build, and `git diff --check` succeeded. Ready for Pull Request review.
