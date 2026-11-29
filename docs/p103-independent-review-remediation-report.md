# P1-03 Independent Review Remediation Report

## 1. Base SHA & Branch
- **Worktree**: `D:\Test1\QuanLyDoiBong-worktrees\p103-independent-review-remediation`
- **Branch**: `fix/p103-independent-review-remediation`
- **Base / Current HEAD**: `4995dd7999e0e93910201171227e89c99782f81e` (Post-CI Review remediation uncommitted/unstaged on top of `4995dd7`; prior Independent Review #1 commit was `4995dd7`, verified by CI Run #83)

---

## 2. Files Changed (Post-CI Review Remediation — Unstaged / Uncommitted on `4995dd7`)
1. `scripts/p103-cutover-restore.mjs` — Fixed **P1 `sqlite_sequence`** (replaced direct `INSERT` with `UPDATE sqlite_sequence` + conditional `INSERT ... WHERE NOT EXISTS` inside `client.migrate(stmts)`, preserving `MAX(seq, backup.seq, MAX(rowid))`) and **P2 `players.pin_code` schema verifier** (strictly requires `DEFAULT ''` instead of only checking `!= '1234'`).
2. `src/lib/p103CutoverRestore.test.ts` — Updated `buildValidP103BackupV3()` and `players` test fixtures to `DEFAULT ''`, added `sqlite_sequence` regression tests (populated + higher backup seq + lower backup seq + empty AUTOINCREMENT table + multi-table + no duplicate rows + next auto-generated ID + atomic rollback + strict non-coerced `seq` validation), and added `players.pin_code` `NULL` / wrong default / valid `''` tests (`23/23` passed).
3. `docs/p103-cutover-security-qa-report.md` — Synchronized commit `4995dd7`, CI Run #83, Post-CI Review fixes, read-only token scope, RW token/rollback caveats, and 65-minute drain window vs RTO.
4. `docs/p103-independent-review-remediation-report.md` — This remediation report.

*(Prior `F-01..F-04` and `F-02.1..F-02.3` fixes from `eeeb0e8` were committed in `4995dd7` and passed CI Run #83.)*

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
- **`src/lib/p103CutoverRestore.test.ts` (23/23 passed)**:
  - 14 malformed v3 row/DDL/BLOB cases (including `null`, `string`, `number`, `array`, `{}`, missing/extra/unsafe column, mismatched column sets, DDL table name mismatch, DDL missing column, malformed BLOB, and prototype-named columns `constructor` & `toString`) verified with `client.executedSql` empty (`0` DB calls).
  - Valid v3 backup with an empty table (`empty_notes`, `0` rows) creates table, emits `0` `INSERT`s, and verifies `rowCounts = 0`.
  - `encodeRow()`/`decodeRow()` round-trip preserves own property `__proto__` without mutating prototype, and v3 restore with DDL column `__proto__` preserves exact restored value (not `NULL` or dropped).
  - Transactional `migrate(stmts)` in SQLite test adapter verifying mid-batch rollback leaves `0` tables and `0` rows, missing `migrate()` fails closed, `dry-run` performs zero writes, non-empty target rejected, `integrity_check` and `foreign_key_check` enforced.
  - **Post-CI `sqlite_sequence` & `pin_code` tests**: verified no duplicate `sqlite_sequence` rows across populated, higher-seq, lower-seq (`>= MAX(rowid)`), empty AUTOINCREMENT, and multi-table backups; next auto-generated IDs (`26 > 25`, `43 > 42`) exceed historical sequences; `migrate()` failure on `sqlite_sequence` rolls back completely; `players.pin_code` rejects `NULL` default, `'1234'`, and `'0000'`, and passes on `DEFAULT ''` with valid `must_change_pin`.

---

## 5. Local Quality Gate Results (Distinct from GitHub CI)
- `npm test -- --maxWorkers=1`: **EXIT 0** (`45/45` test files, `395/395` tests passed)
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
- **RTO vs. Planned Maintenance / Drain Window**: The `<= 45 minutes` execution/cutover RTO design target (from Stage 2 close / read-only cutover start to `Unfreeze` + smoke test pass or rollback completion) **excludes** the mandatory `>= 3,900s (65-minute)` Stage 1 Legacy Token Expiry + Callback Drain window. Total planned write-freeze maintenance (`T_drain-start` to `Unfreeze`) is strictly **`> 65 minutes`**. All RPO/RTO figures are design targets, not Owner-approved SLAs.
- **CI for Remediation**: CI Run #83 covered commit `4995dd7` (`F-01..F-04`, `F-02.1..F-02.3`). GitHub Actions CI for the new Post-CI Review fixes (`sqlite_sequence` & `players.pin_code` `DEFAULT ''`) has **not** run yet; separate Owner authorization is required before stage, commit, and push.

---

## 7. Commit / Push Status
- **Staged**: None (`0` files staged for the Post-CI Review remediation)
- **Committed**: None (`HEAD` remains `4995dd7999e0e93910201171227e89c99782f81e`)
- **Pushed / PR / Deploy**: None (PR #21 and PR #19 remain untouched; zero Production/Turso/Vercel/WAF changes).
