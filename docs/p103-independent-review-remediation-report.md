# P1-03 Independent Review Remediation Report

## 1. Base SHA & Branch
- **Worktree**: `D:\Test1\QuanLyDoiBong-worktrees\p103-final-review-remediation-round2`
- **Branch**: `fix/p103-final-review-remediation-round2`
- **Base / Current HEAD**: `c11b2469e434d0eb6fbdd5ead61bccff567aaa50` (CI Run #85 `46245410082`, `success`; **Round 2 `F-21-FR-01..04` fixes are uncommitted/unstaged on top of `c11b246`**)

---

## 2. Files Changed (Round 2 Remediation — Unstaged / Uncommitted on `c11b246`)
1. `src/lib/cutoverPreflight.ts` & `src/app/api/audit-logs/route.ts` — Added read-only Source DB schema preflight (`runCutoverSourceSchemaPreflight`, `GO`/`NO-GO` using only `SELECT`/`PRAGMA`) and controlled `503 AUDIT_LOGS_SCHEMA_REQUIRED` when `audit_logs` is missing during Write Freeze (`F-21-FR-04`).
2. `src/lib/db.ts`, `src/lib/media/clientUploadCallback.ts`, `scripts/p103-source-preflight.mjs`, & `src/lib/cutoverFreeze.test.ts` — Added test-only `setAsyncDbOverrideForTest` (guarded by `NODE_ENV === "test" || VITEST === "true"`), read-only Source DB preflight CLI with identity verification (`scripts/p103-source-preflight.mjs`), Stage 1 callback DDL guard (`503 MEDIA_UPLOAD_RECORDS_SCHEMA_REQUIRED`), `body.type` bypass tests (`F-21-FR-01`), and isolated SQLite tests for all 5 GET routes + missing `media_upload_records`/lazy-init tables/columns with 0 DDL/DML writes (`15/15` passed locally in Round 2.2, `F-21-FR-04`).
3. `docs/p103-production-cutover-plan.md`, `docs/p103-production-cutover-checklist.md`, `docs/operations-runbook.md` — Synchronized **F-21-FR-01** (Bootstrap vs Stage 1 Freeze Deployment, fail-closed WAF ordering, 8-condition `T_drain-start`, Source Schema Preflight gate) and **F-21-FR-02** (new RW token on Turso Control Plane during rollback, never reuse revoked RW token, redeploy + `Ready` + smoke test before unfreezing).
4. `docs/p103-cutover-security-qa-report.md`, `docs/p103-independent-review-remediation-report.md`, `docs/p103-final-review-round2-pr-description-draft.md`, `docs/p103-final-review-round2-remediation-report.md` — Synchronized **F-21-FR-03** with accurate baseline `c11b2469e434d0eb6fbdd5ead61bccff567aaa50` + CI Run #85 (`46245410082`) and Round 2 local Quality Gate evidence.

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
- **`src/lib/cutoverFreeze.test.ts` (Historical Round 1 baseline `c11b246`: 10/10 passed; Round 2.2 local: 15/15 passed)**:
  - Callback before `expiresAt` (`200`), late valid signed callback **after** `expiresAt` persisting to `media_upload_records` (`200`, `COUNT(*) === 1`), invalid signature (`401`), duplicate callback idempotency (`COUNT(*) === 1`), legacy payload without `expiresAt` (`200`), Stage 2 block (`503`).
  - 7 DB-first auth cases on `POST /api/media/client-upload`: active manager (`200`), player `post`/`sponsor` (`403`), player other profile (`403`) vs self (`200`), demoted manager stale cookie (`403`), inactive account (`401`), invalid/revoked session (`401`), `must_change_pin=1` (`403 PIN_CHANGE_REQUIRED`).
- **`src/lib/p103CutoverRestore.test.ts` (28/28 passed)**:
  - 14 malformed v3 row/DDL/BLOB cases (including `null`, `string`, `number`, `array`, `{}`, missing/extra/unsafe column, mismatched column sets, DDL table name mismatch, DDL missing column, malformed BLOB, and prototype-named columns `constructor` & `toString`) verified with `client.executedSql` empty (`0` DB calls).
  - Valid v3 backup with an empty table (`empty_notes`, `0` rows) creates table, emits `0` `INSERT`s, and verifies `rowCounts = 0`.
  - `encodeRow()`/`decodeRow()` round-trip preserves own property `__proto__` without mutating prototype, and v3 restore with DDL column `__proto__` preserves exact restored value (not `NULL` or dropped).
  - Transactional `migrate(stmts)` in SQLite test adapter verifying mid-batch rollback leaves `0` tables and `0` rows, missing `migrate()` fails closed, `dry-run` performs zero writes, non-empty target rejected, `integrity_check` and `foreign_key_check` enforced.
  - **Post-CI `sqlite_sequence` & `pin_code` tests**: verified no duplicate `sqlite_sequence` rows across populated, higher-seq, lower-seq (`>= MAX(rowid)`), empty AUTOINCREMENT, and multi-table backups; next auto-generated IDs (`26 > 25`, `43 > 42`) exceed historical sequences; `migrate()` failure on `sqlite_sequence` rolls back completely; `players.pin_code` rejects `NULL` default, `'1234'`, and `'0000'`, and passes on `DEFAULT ''` with valid `must_change_pin`.

  - **F-21-REV-01 strict DDL tests**: 12 malformed/mismatched/unsafe/multi-statement DDL cases across `CREATE TABLE`, `CREATE INDEX`, `CREATE VIEW`, and `CREATE TRIGGER` rejected with 0 DB calls; legitimate SQLite DDL (`STRICT`, `WITHOUT ROWID`, comments, partial index, CTE view, trigger with `CASE ... END`) restored cleanly.

---

## 5. Local Quality Gate Results (Distinct from GitHub CI Run #85 on `c11b246`)
- *(Historical Round 1 baseline `007d0a7`/`c11b246` before Round 2 additions: `45/45` files, `400/400` tests passed; see `docs/p103-final-review-round2.2-remediation-report.md` for latest Round 2.2 `405/405` local results.)*
- `npm test -- --maxWorkers=1`: **EXIT 0** (`45/45` test files, `405/405` tests passed in Round 2.2 local validation)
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
- **RTO vs. Planned Maintenance / Drain Window**: The `<= 45 minutes` Post-Drain Execution RTO design target (starts at `Stage 2 close`; ends at `Unfreeze` + post-unfreeze smoke test pass on cutover success, or at rollback completion: env vars restored + new RW token if needed + Vercel deployment `Ready` + rollback smoke test pass) **excludes** the mandatory `>= 3,900s (65-minute)` Stage 1 Legacy Token Expiry + Callback Drain window. Total planned write-freeze maintenance (`T_drain-start` to `Unfreeze`) is strictly **`> 65 minutes`**. All RPO/RTO figures are design targets, not Owner-approved SLAs.
- **CI for Remediation**: Prior baseline `c11b2469e434d0eb6fbdd5ead61bccff567aaa50` (including `F-21-REV-01..04`) is pushed and verified by **CI #85** (Run ID `46245410082`: `Quality Gates (Node 22.23.5)`, `Playwright Visual & Accessibility QA (Linux)`, and `Playwright Visual & Accessibility QA (Windows)` all `completed / success`). Earlier baseline `007d0a77c2727274dc5131bd4a176413f3dbefd8` was verified by **CI #84** (`46228150530`). The new **Round 2 (`F-21-FR-01..04`)** fixes on `fix/p103-final-review-remediation-round2` are uncommitted/unstaged and have **not** run in GitHub Actions CI yet; separate Owner authorization is required before stage, commit, and push.

---

## 7. Commit / Push Status
- **Staged**: None (`0` files staged)
- **Committed**: None (`HEAD` remains `c11b2469e434d0eb6fbdd5ead61bccff567aaa50`)
- **Pushed / PR / Deploy**: None (PR #21 and PR #19 remain untouched; zero Production/Turso/Vercel/WAF changes).
