# P1-03 Independent Review Remediation Report

## 1. Base SHA & Branch
- **Worktree**: `D:\Test1\QuanLyDoiBong-worktrees\p103-independent-review-remediation`
- **Branch**: `fix/p103-independent-review-remediation`
- **Base / Current HEAD**: `eeeb0e8ee3bc7ce1dcc3b218bc550638daa07125` (unchanged; no commits created)

---

## 2. Files Changed (Staged / Uncommitted)
1. `src/lib/media/clientUploadCallback.ts` — Removed `expiresAt` rejection on verified Vercel Blob `blob.upload-completed` callbacks.
2. `src/app/api/media/client-upload/route.ts` — Replaced stateless `getAuthSession(req)` with DB-first `requirePlayerSession(req)` and enforced `auth.player.access_role` from DB.
3. `scripts/lib/backup-format.mjs` — Added `parseCreateTableColumns()` DDL parser, strict v3 row/column/DDL/BLOB validation, and `Object.fromEntries()` in `encodeRow()`/`decodeRow()` to preserve `__proto__` own properties.
4. `scripts/p103-cutover-restore.mjs` — Replaced sequential `client.execute()` + `PRAGMA foreign_keys` with atomic `client.migrate(stmts)` transaction plan.
5. `src/lib/cutoverFreeze.test.ts` — Updated F-01 late-callback test and added 7 DB-first `requirePlayerSession` regression tests.
6. `src/lib/p103CutoverRestore.test.ts` — Extended SQLite adapter with transactional `migrate(stmts)`, added 14 malformed v3 row/DDL/BLOB negative tests (including `constructor` and `toString`), empty-table restore test, `__proto__` round-trip & DDL restore tests, and atomic rollback/missing-`migrate` tests.
7. `docs/p103-cutover-security-qa-report.md` — Synchronized CI Run #81 baseline vs Run #82 (`46148639995`), Independent Review #1 `F-01..F-04`, and pending remediation commit/CI status.
8. `docs/p103-independent-review-remediation-report.md` — This remediation report.

---

## 3. Findings `F-01..F-04` & Inherited Stale-Session Authorization

| Finding | Root Cause | Fix Implementation |
| :--- | :--- | :--- |
| **`F-01` — Callback Expiration** | `handleClientUploadCompletedCallback()` rejected `blob.upload-completed` when `Date.now() > parsed.expiresAt`, conflating upload-token `validUntil` with async webhook delivery. | Removed `Date.now() > parsed.expiresAt` check in `src/lib/media/clientUploadCallback.ts`; preserved Vercel `handleUpload()` HMAC-SHA256 `x-vercel-signature` verification, `ON CONFLICT(blob_url) DO NOTHING` idempotency, legacy `{ entity, uploadedByPlayerId }` compatibility, and `403` token-gen block. |
| **Inherited Stale-Session Auth** | `POST /api/media/client-upload` used stateless `getAuthSession(req)`, trusting cookie `accessRole` after demotion/deactivation/PIN reset/must_change_pin. | Switched to DB-first `requirePlayerSession(req)` in `src/app/api/media/client-upload/route.ts`, checking `auth.player.access_role` from DB while preserving CSRF origin validation and the Vercel callback flow. |
| **`F-02` / `F-02.1` / `F-02.2` / `F-02.3` — Strict v3 Row, Prototype-Key, Empty-Table & `__proto__` Preservation** | `validateBackupPayload()` did not validate row shapes, DDL columns, or own-property ownership (`in` matched `Object.prototype` keys like `constructor`/`toString`), `decodedRows[0]` needed an explicit empty guard, and `encodeRow()`/`decodeRow()` used `out[k] = ...` which dropped/mutated `__proto__`. | Added `parseCreateTableColumns()`, `Object.hasOwn(row, ddlCol)` check, `Object.fromEntries()` in `encodeRow()`/`decodeRow()`, and strict per-row/per-column/DDL/BLOB checks in `scripts/lib/backup-format.mjs` (v2 compatibility preserved); `runCutoverRestore()` calls `validateBackupPayload(backup, { requireSchemaMap: true })` before `assertEmptyTargetDatabase()` and guards `decodedRows.length === 0` before `decodedRows[0]` in `scripts/p103-cutover-restore.mjs`. |
| **`F-03` — Remote Turso Restore Atomicity** | `runCutoverRestore()` issued sequential `client.execute()` calls assuming `PRAGMA foreign_keys = OFF/ON` persisted across remote HTTP requests. | Replaced sequential execution with a single ordered `stmts` plan executed via `await client.migrate(stmts)` in `scripts/p103-cutover-restore.mjs`. Verified `@libsql/client@0.18.0` in `package-lock.json` and runtime `HttpClient.migrate` (`typeof === "function"`, Hrana `executeHranaBatch` with `disableForeignKeys = true` supporting `string` & `{ sql, args }`). Realistic-scale Turso target rehearsal remains an Owner gate. |
| **`F-04` — QA Report Synchronization** | `docs/p103-cutover-security-qa-report.md` needed CI Run #82 (`46148639995`, SHA `eeeb0e8ee3bc7ce1dcc3b218bc550638daa07125`, 5 non-blocking warnings) and Independent Review #1 tracking. | Updated Section 5 in `docs/p103-cutover-security-qa-report.md`; explicitly separated Run #81/#82 from pending remediation commit and pending fresh CI run. |

---

## 4. New Regression Tests
- **`src/lib/cutoverFreeze.test.ts` (10/10 passed)**:
  - Callback before `expiresAt` (`200`), late valid signed callback **after** `expiresAt` persisting to `media_upload_records` (`200`, `COUNT(*) === 1`), invalid signature (`401`), duplicate callback idempotency (`COUNT(*) === 1`), legacy payload without `expiresAt` (`200`), Stage 2 block (`503`).
  - 7 DB-first auth cases on `POST /api/media/client-upload`: active manager (`200`), player `post`/`sponsor` (`403`), player other profile (`403`) vs self (`200`), demoted manager stale cookie (`403`), inactive account (`401`), invalid/revoked session (`401`), `must_change_pin=1` (`403 PIN_CHANGE_REQUIRED`).
- **`src/lib/p103CutoverRestore.test.ts` (20/20 passed)**:
  - 14 malformed v3 row/DDL/BLOB cases (including `null`, `string`, `number`, `array`, `{}`, missing/extra/unsafe column, mismatched column sets, DDL table name mismatch, DDL missing column, malformed BLOB, and prototype-named columns `constructor` & `toString`) verified with `client.executedSql` empty (`0` DB calls).
  - Valid v3 backup with an empty table (`empty_notes`, `0` rows) creates table, emits `0` `INSERT`s, and verifies `rowCounts = 0`.
  - `encodeRow()`/`decodeRow()` round-trip preserves own property `__proto__` without mutating prototype, and v3 restore with DDL column `__proto__` preserves exact restored value (not `NULL` or dropped).
  - Transactional `migrate(stmts)` in SQLite test adapter verifying mid-batch rollback leaves `0` tables and `0` rows, missing `migrate()` fails closed, `dry-run` performs zero writes, non-empty target rejected, `integrity_check` and `foreign_key_check` enforced.

---

## 5. Local Quality Gate Results (Distinct from GitHub CI)
- `npm test -- --maxWorkers=1`: **EXIT 0** (`45/45` test files, `392/392` tests passed)
- `npx tsc --noEmit`: **EXIT 0**
- `npm run lint`: **EXIT 0** (`0` errors, `2` pre-existing warnings in `src/app/api/auth/route.ts:4` and `src/components/TeamManagerApp.tsx:259`)
- `npm run build`: **EXIT 0** (`16/16` static pages)
- `npm.cmd run test:e2e`: **EXIT 0** (`11/11` passed in isolated `QA_ROOT`)
- `npm audit --omit=dev`: **EXIT 0** (`found 0 vulnerabilities`)
- `git diff --check`: **EXIT 0**

---

## 6. Security Limitations & Outstanding Owner Gates
- **In-test WAF simulation**: `src/lib/cutoverWafPolicy.test.ts` models Edge WAF `403` locally; live Vercel Firewall rule configuration remains an **Owner gate** before Production cutover.
- **Turso remote rehearsal & Production cutover**: `p103CutoverRestore.test.ts` exercises the SQLite `migrate()` adapter locally; live Turso target rehearsal and Production cutover remain **Owner-controlled gates**.
- **CI for Remediation**: GitHub Actions CI for these staged but uncommitted remediation changes has not run yet. Separate Owner authorization is still required before commit and push.

---

## 7. Commit / Push Status
- **Staged**: 8 files (`7` modified + `1` added; exact paths listed in Section 2).
- **Committed**: None (`HEAD` remains `eeeb0e8ee3bc7ce1dcc3b218bc550638daa07125`).
- **Pushed / PR / Deploy**: None (PR #21 and PR #19 remain untouched; zero Production/Turso/Vercel/WAF changes).
