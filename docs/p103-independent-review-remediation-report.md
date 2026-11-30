# P1-03 Independent Review Remediation Report

## 1. Base SHA & Branch
- **Worktree**: `D:\Test1\QuanLyDoiBong-worktrees\p103-final-review-remediation-round2`
- **Branch**: `fix/p103-final-review-remediation-round2`
- **Historical Baseline**: `c11b2469e434d0eb6fbdd5ead61bccff567aaa50` (**CI Run #85** `46245410082`, `completed / success`)
- **Current Pushed HEAD (PR #21)**: `1a7106046142251829b16f7a5aad6dd63546b263` (**CI Run #86** `46356040948`, `completed / success`)
- **Local Uncommitted Remediation (on top of `1a71060`)**: Post-Rehearsal Audit findings `F-AUD-CLN-01`, `F-AUD-CLN-02`, `F-AUD-TST-01`, and `F-AUD-DOC-01` (**pending fresh CI run** after Owner commit & push approval).

---

## 2. Files Changed
### Committed & CI-Verified in `1a71060` (CI Run #86 `46356040948`)
1. `src/lib/cutoverPreflight.ts`, `scripts/lib/source-schema.mjs`, `scripts/p103-source-preflight.mjs`, & 5 GET routes (`audit-logs`, `export`, `public/activities`, `public/financial-report`, `team`) — Added read-only Source DB schema preflight (`SELECT`/`PRAGMA` only, 11 tables / 119 required columns / 5 PK-UNIQUE constraints, strict `index_info` / `sameColumnSet` validation, exact hostname pinning) and fail-closed `503` schema errors during Write Freeze (`F-21-FR-04`).
2. `src/lib/db.ts`, `tests/vitest.setup.ts`, `vitest.config.ts`, `src/lib/media/clientUploadCallback.ts`, & 12 test files — Added Stage 1 callback DDL guard (`503 MEDIA_UPLOAD_RECORDS_SCHEMA_REQUIRED`), `VITEST_DB_BASE_ROOT` / `VITEST_DB_ROOT` test isolation with symlink/junction protection, Windows TEMP cleanup, and parallel Vitest stability (`45/45` files, `434/434` tests).
3. `docs/p103-production-cutover-plan.md`, `docs/p103-production-cutover-checklist.md`, `docs/operations-runbook.md`, `docs/p103-cutover-security-qa-report.md`, `docs/p103-independent-review-remediation-report.md` — Synchronized `F-21-FR-01`..`F-21-FR-03`.

### Local Uncommitted Post-Rehearsal Audit Remediation (on top of `1a71060`)
1. `scripts/p103-source-preflight.mjs` — Added `createClientImpl` DI (`F-AUD-TST-01`), removed swallowed `tx.close()` / `client.close()` `catch {}` blocks, tracked `txClosed`/`clientClosed`/`cleanup.errors`, preserved `primaryError` when both query and cleanup fail, and added structured `GO` / `NO-GO` / `BLOCKED` decisions (`F-AUD-CLN-01`, `F-AUD-CLN-02`).
2. `src/lib/cutoverFreeze.test.ts` — Added 6 mocked-`@libsql/client` Turso lifecycle & cleanup unit tests (`F-AUD-TST-01`).
3. `docs/p103-cutover-security-qa-report.md` & `docs/p103-independent-review-remediation-report.md` — Synchronized CI Run #85 (`c11b246`), CI Run #86 (`1a71060`), Owner-attested Remote QA Rehearsal, and pending fresh CI status (`F-AUD-DOC-01`).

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

## 5. Local Quality Gate Results & CI History
- **Historical CI Run #85 (`c11b2469e434d0eb6fbdd5ead61bccff567aaa50`, Run ID `46245410082`)**: `completed / success`.
- **Pushed PR #21 Head CI Run #86 (`1a7106046142251829b16f7a5aad6dd63546b263`, Run ID `46356040948`)**: `completed / success` (`45/45` test files, `434/434` tests).
- **Owner-Attested Remote Turso QA Rehearsal (on `1a71060`)**: Dedicated schema-only QA DB (**11 tables**, **119 required columns**, **5 PK/UNIQUE constraints**, **11 DDL**, **0 DML**, **0 seed**) → Remote Preflight **`GO`**, **`Exit Code 0`**, Bootstrap & RO tokens invalidated.
- **Local Post-Rehearsal Audit Remediation (uncommitted on top of `1a71060` — pending fresh CI run)**:
  - `src/lib/cutoverFreeze.test.ts` expanded to **39/39** (adding 6 mocked-`@libsql/client` Turso lifecycle & cleanup tests), total Vitest suite **45/45 files, 440/440 tests** (verified locally in both parallel `npm test` and serial `npm test -- --maxWorkers=1`).
  - `npx tsc --noEmit`, `npm run lint`, `npm run build`, and `git diff --check` verified locally with `EXIT 0`.

---

## 6. Security Limitations & Outstanding Owner Gates
- **In-test WAF simulation**: `src/lib/cutoverWafPolicy.test.ts` models Edge WAF `403` locally; live Vercel Firewall rule configuration remains an **Owner gate** before Production cutover.
- **Turso remote rehearsal & Production cutover**: `p103CutoverRestore.test.ts` exercises the SQLite `migrate()` adapter locally; Owner-attested schema-only Remote Turso Source Preflight QA Rehearsal passed (`GO`, exit `0`), while live Production Source DB preflight, realistic-scale Turso target restore rehearsal, and Production cutover remain **Owner-controlled gates**.
- **RTO vs. Planned Maintenance / Drain Window**: The `<= 45 minutes` Post-Drain Execution RTO design target (starts at `Stage 2 close`; ends at `Unfreeze` + post-unfreeze smoke test pass on cutover success, or at rollback completion: env vars restored + new RW token if needed + Vercel deployment `Ready` + rollback smoke test pass) **excludes** the mandatory `>= 3,900s (65-minute)` Stage 1 Legacy Token Expiry + Callback Drain window. Total planned write-freeze maintenance (`T_drain-start` to `Unfreeze`) is strictly **`> 65 minutes`**. All RPO/RTO figures are design targets, not Owner-approved SLAs.
- **Fresh CI for Post-Rehearsal Audit Remediation**: Local uncommitted fixes (`F-AUD-CLN-01`, `F-AUD-CLN-02`, `F-AUD-TST-01`, `F-AUD-DOC-01`) on `fix/p103-final-review-remediation-round2` over `1a7106046142251829b16f7a5aad6dd63546b263` have **not** run in GitHub Actions CI yet; separate Owner authorization is required before stage, commit, push, and PR #21 description update.

---

## 7. Commit / Push Status
- **Staged**: None (`0` files staged)
- **Committed**: None for post-rehearsal audit remediation (`HEAD` remains `1a7106046142251829b16f7a5aad6dd63546b263`)
- **Pushed / PR / Deploy**: None for post-rehearsal audit remediation (PR #21 description and PR #19 remain untouched; zero Production/Turso/Vercel/WAF changes).
