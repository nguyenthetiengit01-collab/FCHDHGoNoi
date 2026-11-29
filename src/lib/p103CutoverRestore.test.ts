import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";
import { afterAll, describe, expect, it } from "vitest";
import { generateBackupKeypair, encryptBufferWithPublicKey } from "../../scripts/backup-crypto.mjs";
import { decodeRow, encodeRow } from "../../scripts/lib/backup-format.mjs";
import {
  APPROVED_CUTOVER_TARGET_HOST,
  assertEmptyTargetDatabase,
  loadAndValidateCutoverBackup,
  parseCutoverCliArgs,
  runCutoverRestore,
  validateCutoverTarget,
  verifyCutoverTargetDatabase,
} from "../../scripts/p103-cutover-restore.mjs";

const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "gonoi-p103-cutover-"));

function createSqliteLibsqlAdapter(db: DatabaseSync) {
  const executedSql: string[] = [];
  const runStmt = (stmt: string | { sql: string; args?: unknown[] }) => {
    const sql = typeof stmt === "string" ? stmt : stmt.sql;
    const args = typeof stmt === "string" ? [] : stmt.args || [];
    executedSql.push(sql);

    const trimmed = sql.trim().toUpperCase();
    if (
      trimmed.startsWith("SELECT") ||
      trimmed.startsWith("PRAGMA TABLE_INFO") ||
      trimmed.startsWith("PRAGMA INTEGRITY_CHECK") ||
      trimmed.startsWith("PRAGMA FOREIGN_KEY_CHECK")
    ) {
      const rows = db.prepare(sql).all(...(args as never[]));
      return { rows };
    }

    if (args.length > 0) {
      db.prepare(sql).run(...(args as never[]));
    } else {
      db.exec(sql);
    }
    return { rows: [] };
  };

  return {
    executedSql,
    async execute(stmt: string | { sql: string; args?: unknown[] }) {
      return runStmt(stmt);
    },
    async migrate(stmts: Array<string | { sql: string; args?: unknown[] }>) {
      db.exec("PRAGMA foreign_keys = OFF;");
      db.exec("BEGIN;");
      const results = [];
      try {
        for (const stmt of stmts) {
          results.push(runStmt(stmt));
        }
        db.exec("COMMIT;");
        return results;
      } catch (err) {
        try {
          db.exec("ROLLBACK;");
        } catch {
          // Ignore rollback error
        }
        throw err;
      } finally {
        try {
          db.exec("PRAGMA foreign_keys = ON;");
        } catch {
          // Ignore pragma restore error
        }
      }
    },
    close() {
      db.close();
    },
  };
}

function buildValidP103BackupV3() {
  const srcPath = path.join(tmpDir, `src-${Date.now()}-${Math.random().toString(16).slice(2)}.sqlite`);
  const backupPath = path.join(tmpDir, `backup-${Date.now()}-${Math.random().toString(16).slice(2)}.json`);
  const db = new DatabaseSync(srcPath);
  try {
    db.exec(`
      PRAGMA foreign_keys = ON;
      CREATE TABLE schema_migrations (
        version TEXT PRIMARY KEY,
        applied_at TEXT NOT NULL,
        summary TEXT
      );
      CREATE TABLE players (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        name TEXT NOT NULL,
        pin_code TEXT NOT NULL DEFAULT '',
        must_change_pin INTEGER NOT NULL DEFAULT 0,
        avatar BLOB
      );
      CREATE TABLE payments (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        player_id INTEGER NOT NULL REFERENCES players(id),
        amount INTEGER NOT NULL
      );
      CREATE TABLE audit_log (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        event TEXT NOT NULL
      );

      CREATE INDEX idx_payments_player_id ON payments(player_id);
      CREATE VIEW v_player_totals AS
        SELECT p.id, p.name, COALESCE(SUM(v.amount), 0) AS total
        FROM players p
        LEFT JOIN v_valid_payments v ON v.player_id = p.id
        GROUP BY p.id;
      CREATE VIEW v_valid_payments AS
        SELECT id, player_id, amount FROM payments WHERE amount > 0;
      CREATE TRIGGER trg_payments_insert
      AFTER INSERT ON payments
      BEGIN
        INSERT INTO audit_log(event) VALUES ('payment:' || NEW.id);
      END;
    `);

    db.prepare("INSERT INTO schema_migrations (version, applied_at, summary) VALUES (?, ?, ?)").run(
      "phase7-p103-pin-default-v1",
      "2026-04-01T00:00:00.000Z",
      "Remove default 1234"
    );
    db.prepare("INSERT INTO schema_migrations (version, applied_at, summary) VALUES (?, ?, ?)").run(
      "phase7-p103-must-change-pin-v1",
      "2026-04-01T00:01:00.000Z",
      "Add must_change_pin"
    );
    db.prepare("INSERT INTO players (id, name, pin_code, must_change_pin, avatar) VALUES (?, ?, ?, ?, ?)").run(
      1,
      "Nguyen Van A",
      "$2b$10$hashedsecretpin",
      0,
      new Uint8Array([0x89, 0x50, 0x4e, 0x47])
    );
    db.prepare("INSERT INTO payments (id, player_id, amount) VALUES (?, ?, ?)").run(10, 1, 50000);
  } finally {
    db.close();
  }

  const res = spawnSync(
    process.execPath,
    ["scripts/db-backup.mjs", "--sqlite", srcPath, "--out", backupPath],
    { cwd: process.cwd(), encoding: "utf8" }
  );
  if (res.status !== 0) {
    throw new Error(`Failed to generate v3 backup fixture: ${res.stderr}`);
  }
  return JSON.parse(fs.readFileSync(backupPath, "utf8"));
}

describe("P103 Production Cutover Restore Tooling", () => {
  afterAll(() => {
    if (fs.existsSync(tmpDir)) {
      try {
        fs.rmSync(tmpDir, { recursive: true, force: true });
      } catch {
        // Ignore Windows file lock cleanup warnings
      }
    }
  });

  describe("1. Target Preflight & Allowlist Validation", () => {
    const validToken = "cutover-full-access-token-secret";

    it("rejects missing TURSO_CUTOVER_TARGET_DATABASE_URL or TURSO_CUTOVER_TARGET_AUTH_TOKEN", () => {
      expect(() => validateCutoverTarget({ env: {} })).toThrow(/missing TURSO_CUTOVER_TARGET_DATABASE_URL/i);
      expect(() =>
        validateCutoverTarget({
          url: "libsql://fchdhgonoi-prod-cutover-nguyenthetiengit01.turso.io",
          token: "",
        })
      ).toThrow(/missing TURSO_CUTOVER_TARGET_DATABASE_URL/i);
    });

    it("rejects non-libsql protocols, embedded credentials, query params, fragments, and paths", () => {
      expect(() =>
        validateCutoverTarget({
          url: "https://fchdhgonoi-prod-cutover-nguyenthetiengit01.turso.io",
          token: validToken,
        })
      ).toThrow(/libsql:\/\//i);

      expect(() =>
        validateCutoverTarget({
          url: "libsql://user:pass@fchdhgonoi-prod-cutover-nguyenthetiengit01.turso.io",
          token: validToken,
        })
      ).toThrow(/embedded credentials/i);

      expect(() =>
        validateCutoverTarget({
          url: "libsql://fchdhgonoi-prod-cutover-nguyenthetiengit01.turso.io?authToken=abc",
          token: validToken,
        })
      ).toThrow(/query parameters or fragments/i);

      expect(() =>
        validateCutoverTarget({
          url: "libsql://fchdhgonoi-prod-cutover-nguyenthetiengit01.turso.io#frag",
          token: validToken,
        })
      ).toThrow(/query parameters or fragments/i);

      expect(() =>
        validateCutoverTarget({
          url: "libsql://fchdhgonoi-prod-cutover-nguyenthetiengit01.turso.io/extra",
          token: validToken,
        })
      ).toThrow(/URL path/i);

      expect(() =>
        validateCutoverTarget({
          url: `libsql://${APPROVED_CUTOVER_TARGET_HOST}:8443`,
          token: validToken,
        })
      ).toThrow(/must not contain an explicit port/i);

      const backupFile = path.join(tmpDir, "port-preflight-test.json");
      fs.writeFileSync(backupFile, JSON.stringify(buildValidP103BackupV3()), "utf8");
      const cliPortRes = spawnSync(
        process.execPath,
        [
          "scripts/p103-cutover-restore.mjs",
          "--in",
          backupFile,
          "--apply",
          "--confirm-production-cutover",
        ],
        {
          cwd: process.cwd(),
          encoding: "utf8",
          env: {
            ...process.env,
            TURSO_CUTOVER_TARGET_DATABASE_URL: `libsql://${APPROVED_CUTOVER_TARGET_HOST}:8443`,
            TURSO_CUTOVER_TARGET_AUTH_TOKEN: validToken,
          },
        }
      );
      expect(cliPortRes.status).toBe(1);
      expect(cliPortRes.stderr).toMatch(/must not contain an explicit port/i);
      expect(cliPortRes.stdout.trim()).toBe("");
    });

    it("rejects staging, syn15d, restore-staging, and source Production hostnames", () => {
      for (const badHost of [
        "libsql://fchdhgonoi-staging-nguyenthetiengit01.turso.io",
        "libsql://fchdhgonoi-staging-restore-nguyenthetiengit01.turso.io",
        "libsql://fchdhgonoi-syn15d-cutover.turso.io",
        "libsql://fchdhgonoi-restore-staging.turso.io",
        "libsql://fchdhgonoi.nguyenthetiengit01.turso.io",
        "libsql://fchdhgonoi-nguyenthetiengit01.turso.io",
      ]) {
        expect(() =>
          validateCutoverTarget({
            url: badHost,
            token: validToken,
            expectedTargetHost: new URL(badHost).hostname,
          })
        ).toThrow(/Preflight blocked/i);
      }
    });

    it("rejects overlap with TURSO_DATABASE_URL, TURSO_STAGING_DATABASE_URL, or TURSO_STAGING_RESTORE_DATABASE_URL", () => {
      const targetUrl = `libsql://${APPROVED_CUTOVER_TARGET_HOST}`;
      expect(() =>
        validateCutoverTarget({
          url: targetUrl,
          token: validToken,
          env: {
            TURSO_DATABASE_URL: targetUrl,
          },
        })
      ).toThrow(/overlaps with disallowed source\/staging/i);

      expect(() =>
        validateCutoverTarget({
          url: targetUrl,
          token: validToken,
          env: {
            TURSO_STAGING_RESTORE_DATABASE_URL: `https://${APPROVED_CUTOVER_TARGET_HOST}`,
          },
        })
      ).toThrow(/overlaps with disallowed source\/staging/i);
    });

    it("enforces exact Owner-approved target host (no prefix wildcard) and --expected-target-host confirmation", () => {
      for (const deceptiveUrl of [
        "libsql://random-db-name.turso.io",
        "libsql://fchdhgonoi-prod-cutover.turso.io",
        "libsql://fchdhgonoi-prod-cutover-2026.turso.io",
        "libsql://fchdhgonoi-prod-cutover-extra.aws-ap-northeast-1.turso.io",
        "libsql://evil-fchdhgonoi-prod-cutover.turso.io",
        "libsql://fchdhgonoi-prod-cutover.evil.example",
        "libsql://fchdhgonoi-prod-cutover.turso.io.evil.com",
        "libsql://custom-gonoi-cutover-db.turso.io",
      ]) {
        expect(() =>
          validateCutoverTarget({
            url: deceptiveUrl,
            token: validToken,
            expectedTargetHost: new URL(deceptiveUrl).hostname,
          })
        ).toThrow(/Preflight blocked/i);
      }

      expect(() =>
        validateCutoverTarget({
          url: `libsql://${APPROVED_CUTOVER_TARGET_HOST}`,
          token: validToken,
          expectedTargetHost: "other-host.turso.io",
        })
      ).toThrow(/does not match --expected-target-host/i);

      const okDefault = validateCutoverTarget({
        url: `libsql://${APPROVED_CUTOVER_TARGET_HOST}`,
        token: validToken,
        expectedTargetHost: APPROVED_CUTOVER_TARGET_HOST,
      });
      expect(okDefault.safeHost).toBe(`libsql://${APPROVED_CUTOVER_TARGET_HOST}`);
      expect(okDefault.dbName).toBe("fchdhgonoi-prod-cutover-nguyenthetiengit01-collab");
    });
  });

  describe("2. CLI Flag Enforcement", () => {
    it("rejects --env staging, missing --confirm-production-cutover, and conflicting --apply + --dry-run", () => {
      expect(() =>
        parseCutoverCliArgs(["node", "script", "--env", "staging", "--in", "b.json"])
      ).toThrow(/never uses --env staging/i);

      expect(() =>
        parseCutoverCliArgs(["node", "script", "--in", "b.json", "--apply"])
      ).toThrow(/--confirm-production-cutover/i);

      expect(() =>
        parseCutoverCliArgs(["node", "script", "--in", "b.json", "--apply", "--dry-run"])
      ).toThrow(/cannot combine --apply with --dry-run/i);

      const defaultDryRun = parseCutoverCliArgs(["node", "script", "--in", "b.json"]);
      expect(defaultDryRun.dryRun).toBe(true);

      const applyConfirmed = parseCutoverCliArgs([
        "node",
        "script",
        "--in",
        "b.json",
        "--apply",
        "--confirm-production-cutover",
      ]);
      expect(applyConfirmed.dryRun).toBe(false);
      expect(applyConfirmed.confirmed).toBe(true);
    });
  });

  describe("3. Backup v3 Validation (Plaintext & Encrypted)", () => {
    it("rejects v2 backups and malformed payloads before touching DB", () => {
      expect(() =>
        loadAndValidateCutoverBackup({
          rawContent: JSON.stringify({ version: 2, tables: { players: [] } }),
        })
      ).toThrow(/requires backup version 3/i);

      expect(() =>
        loadAndValidateCutoverBackup({
          rawContent: JSON.stringify({ version: 3, tables: {} }),
        })
      ).toThrow(/missing 'objects' metadata/i);

      expect(() =>
        loadAndValidateCutoverBackup({ rawContent: "not-json" })
      ).toThrow(/not valid JSON/i);
    });

    it("enforces strict v3 completeness across schema, objects.tables, tables, and rowCounts, and rejects malformed input before any DB call", async () => {
      const valid = buildValidP103BackupV3();
      const clone = () => JSON.parse(JSON.stringify(valid));

      // 1. Missing data table for a schema table (e.g., expenses)
      const missingData = clone();
      missingData.schema.expenses = "CREATE TABLE expenses (id INTEGER PRIMARY KEY, amount INTEGER NOT NULL)";
      missingData.objects.tables.push({ name: "expenses", sql: missingData.schema.expenses });
      missingData.rowCounts.expenses = 0;
      expect(() =>
        loadAndValidateCutoverBackup({ rawContent: JSON.stringify(missingData) })
      ).toThrow(/missing data array in 'tables'.*"expenses"/i);

      // 2. Missing rowCounts entry
      const missingRowCount = clone();
      delete missingRowCount.rowCounts.payments;
      expect(() =>
        loadAndValidateCutoverBackup({ rawContent: JSON.stringify(missingRowCount) })
      ).toThrow(/missing 'rowCounts' entry.*"payments"/i);

      // 3. Data table with no DDL/schema entry
      const missingDdl = clone();
      missingDdl.tables.audit_logs = [];
      expect(() =>
        loadAndValidateCutoverBackup({ rawContent: JSON.stringify(missingDdl) })
      ).toThrow(/data table "audit_logs" has no matching DDL/i);

      // 4. Extra rowCounts key with no DDL
      const extraRowCount = clone();
      extraRowCount.rowCounts.matches = 0;
      expect(() =>
        loadAndValidateCutoverBackup({ rawContent: JSON.stringify(extraRowCount) })
      ).toThrow(/orphan 'rowCounts' key "matches"/i);

      // 5. Negative row count
      const negativeCount = clone();
      negativeCount.rowCounts.payments = -1;
      expect(() =>
        loadAndValidateCutoverBackup({ rawContent: JSON.stringify(negativeCount) })
      ).toThrow(/non-negative safe integer/i);

      // 6. Fractional row count
      const fractionalCount = clone();
      fractionalCount.rowCounts.payments = 1.5;
      expect(() =>
        loadAndValidateCutoverBackup({ rawContent: JSON.stringify(fractionalCount) })
      ).toThrow(/non-negative safe integer/i);

      // 7. Row count not equal to rows.length
      const mismatchCount = clone();
      mismatchCount.rowCounts.payments = 99;
      expect(() =>
        loadAndValidateCutoverBackup({ rawContent: JSON.stringify(mismatchCount) })
      ).toThrow(/rowCount mismatch.*"payments"/i);

      // 8. Duplicate objects.tables entry
      const dupObj = clone();
      dupObj.objects.tables.push({ ...dupObj.objects.tables[0] });
      expect(() =>
        loadAndValidateCutoverBackup({ rawContent: JSON.stringify(dupObj) })
      ).toThrow(/duplicate table/i);

      // 9. Conflicting schema[name] and objects.tables[].sql
      const conflictDdl = clone();
      conflictDdl.schema.players = "CREATE TABLE players (id INTEGER PRIMARY KEY)";
      expect(() =>
        loadAndValidateCutoverBackup({ rawContent: JSON.stringify(conflictDdl) })
      ).toThrow(/conflicting DDL/i);

      // 10. runCutoverRestore() rejects malformed backup before ANY target DB query
      const db = new DatabaseSync(":memory:");
      const client = createSqliteLibsqlAdapter(db);
      const preflight = validateCutoverTarget({
        url: `libsql://${APPROVED_CUTOVER_TARGET_HOST}`,
        token: "secret-token",
      });
      try {
        await expect(
          runCutoverRestore({
            client,
            backup: missingDdl,
            preflight,
            dryRun: false,
          })
        ).rejects.toThrow(/has no matching DDL/i);
        expect(client.executedSql).toEqual([]);
      } finally {
        client.close();
      }
    });

    it("rejects all 14 malformed v3 row/DDL/BLOB payloads before any DB call (executedSql empty)", async () => {
      const valid = buildValidP103BackupV3();
      const clone = () => JSON.parse(JSON.stringify(valid));

      const malformedCases: Array<{ label: string; mutate: (b: ReturnType<typeof clone>) => void }> = [
        { label: "row null", mutate: (b) => { b.tables.payments[0] = null; } },
        { label: "row string", mutate: (b) => { b.tables.payments[0] = "not-an-object"; } },
        { label: "row number", mutate: (b) => { b.tables.payments[0] = 42; } },
        { label: "row array", mutate: (b) => { b.tables.payments[0] = [10, 1, 50000]; } },
        { label: "empty object row", mutate: (b) => { b.tables.payments[0] = {}; } },
        {
          label: "missing column",
          mutate: (b) => {
            delete b.tables.payments[0].amount;
          },
        },
        {
          label: "extra column",
          mutate: (b) => {
            b.tables.payments[0].extra_col = "unexpected";
          },
        },
        {
          label: "unsafe column name",
          mutate: (b) => {
            b.tables.payments[0]["bad-col; DROP TABLE players"] = 1;
          },
        },
        {
          label: "two rows with different column sets",
          mutate: (b) => {
            const row1 = { ...b.tables.payments[0], id: 11 };
            delete row1.amount;
            b.tables.payments.push(row1);
            b.rowCounts.payments = 2;
          },
        },
        {
          label: "DDL table name mismatch vs objects.tables[].name",
          mutate: (b) => {
            const badDdl = "CREATE TABLE other_table (id INTEGER PRIMARY KEY, player_id INTEGER, amount INTEGER)";
            b.schema.payments = badDdl;
            const obj = b.objects.tables.find((t: { name: string }) => t.name === "payments");
            obj.sql = badDdl;
          },
        },
        {
          label: "DDL missing column present in row",
          mutate: (b) => {
            const badDdl = "CREATE TABLE payments (id INTEGER PRIMARY KEY AUTOINCREMENT, player_id INTEGER NOT NULL)";
            b.schema.payments = badDdl;
            const obj = b.objects.tables.find((t: { name: string }) => t.name === "payments");
            obj.sql = badDdl;
          },
        },
        {
          label: "malformed BLOB payload",
          mutate: (b) => {
            b.tables.players[0].avatar = { __type: "blob", encoding: "hex", data: "deadbeef" };
          },
        },
        {
          label: "missing prototype-named column constructor",
          mutate: (b) => {
            const ddl = "CREATE TABLE proto_ctor (id INTEGER PRIMARY KEY, constructor TEXT)";
            b.schema.proto_ctor = ddl;
            b.objects.tables.push({ name: "proto_ctor", sql: ddl });
            b.tables.proto_ctor = [{ id: 1 }];
            b.rowCounts.proto_ctor = 1;
          },
        },
        {
          label: "missing prototype-named column toString",
          mutate: (b) => {
            const ddl = "CREATE TABLE proto_tostr (id INTEGER PRIMARY KEY, toString TEXT)";
            b.schema.proto_tostr = ddl;
            b.objects.tables.push({ name: "proto_tostr", sql: ddl });
            b.tables.proto_tostr = [{ id: 1 }];
            b.rowCounts.proto_tostr = 1;
          },
        },
      ];

      const preflight = validateCutoverTarget({
        url: `libsql://${APPROVED_CUTOVER_TARGET_HOST}`,
        token: "secret-token",
      });

      for (const tc of malformedCases) {
        const bad = clone();
        tc.mutate(bad);

        expect(
          () => loadAndValidateCutoverBackup({ rawContent: JSON.stringify(bad) }),
          `loadAndValidateCutoverBackup should reject: ${tc.label}`
        ).toThrow(/Invalid v3 backup file/i);

        const db = new DatabaseSync(":memory:");
        const client = createSqliteLibsqlAdapter(db);
        try {
          await expect(
            runCutoverRestore({ client, backup: bad, preflight, dryRun: false }),
            `runCutoverRestore should reject: ${tc.label}`
          ).rejects.toThrow(/Invalid v3 backup file/i);
          expect(client.executedSql).toEqual([]);
        } finally {
          client.close();
        }
      }
    });

    it("decrypts and validates an encrypted v3 backup, and rejects missing private key", () => {
      const backup = buildValidP103BackupV3();
      const { publicKey, privateKey } = generateBackupKeypair();
      const encryptedEnvelope = encryptBufferWithPublicKey(
        Buffer.from(JSON.stringify(backup), "utf8"),
        publicKey
      );

      expect(() =>
        loadAndValidateCutoverBackup({ rawContent: encryptedEnvelope, privateKey: "" })
      ).toThrow(/BACKUP_DECRYPTION_PRIVATE_KEY/i);

      const loaded = loadAndValidateCutoverBackup({
        rawContent: encryptedEnvelope,
        privateKey,
      });
      expect(loaded.version).toBe(3);
      expect(loaded.encrypted).toBe(true);
      expect(loaded.backup.rowCounts.players).toBe(1);
    });
  });

  describe("4. Empty-Target Guard & Mid-Restore Fail-Closed", () => {
    it("aborts immediately if target DB has any non-system table (never DELETE/DROP)", async () => {
      const db = new DatabaseSync(":memory:");
      db.exec("CREATE TABLE existing_data (id INTEGER PRIMARY KEY);");
      const client = createSqliteLibsqlAdapter(db);

      try {
        await expect(assertEmptyTargetDatabase(client)).rejects.toThrow(
          /Empty-target guard blocked/i
        );
        expect(
          client.executedSql.some((s) => /\b(DELETE|DROP)\b/i.test(s))
        ).toBe(false);
      } finally {
        client.close();
      }
    });

    it("fails closed on mid-restore error via atomic migrate() rollback (0 tables, 0 rows, no auto-retry)", async () => {
      const backup = buildValidP103BackupV3();
      const db = new DatabaseSync(":memory:");
      const baseClient = createSqliteLibsqlAdapter(db);
      let migrateAttempts = 0;

      const failingClient = {
        async execute(stmt: string | { sql: string; args?: unknown[] }) {
          return baseClient.execute(stmt);
        },
        async migrate(stmts: Array<string | { sql: string; args?: unknown[] }>) {
          migrateAttempts += 1;
          const badStmts = stmts.map((s) => {
            const sql = typeof s === "string" ? s : s.sql;
            if (/INSERT INTO "payments"/i.test(sql)) {
              return "INSERT INTO nonexistent_table_force_rollback VALUES (1);";
            }
            return s;
          });
          return baseClient.migrate(badStmts);
        },
        close() {
          baseClient.close();
        },
      };

      const preflight = validateCutoverTarget({
        url: `libsql://${APPROVED_CUTOVER_TARGET_HOST}`,
        token: "secret-token",
      });

      try {
        await expect(
          runCutoverRestore({
            client: failingClient,
            backup,
            preflight,
            dryRun: false,
          })
        ).rejects.toThrow(/Atomic migrate failed and rolled back/i);
        expect(migrateAttempts).toBe(1);

        // Transaction rollback must leave zero tables and zero rows on target
        const remaining = db
          .prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%'")
          .all();
        expect(remaining).toEqual([]);
      } finally {
        failingClient.close();
      }
    });

    it("fails closed when target client does not support atomic migrate()", async () => {
      const backup = buildValidP103BackupV3();
      const db = new DatabaseSync(":memory:");
      const baseClient = createSqliteLibsqlAdapter(db);
      const clientWithoutMigrate = {
        execute: baseClient.execute,
        close: baseClient.close,
      };
      const preflight = validateCutoverTarget({
        url: `libsql://${APPROVED_CUTOVER_TARGET_HOST}`,
        token: "secret-token",
      });

      try {
        await expect(
          runCutoverRestore({
            client: clientWithoutMigrate as never,
            backup,
            preflight,
            dryRun: false,
          })
        ).rejects.toThrow(/does not support atomic migrate/i);
      } finally {
        clientWithoutMigrate.close();
      }
    });

    it("restores valid v3 backup containing an empty table (table created, 0 INSERTs, row count 0)", async () => {
      const backup = buildValidP103BackupV3();
      const emptyDdl = "CREATE TABLE empty_notes (id INTEGER PRIMARY KEY, note TEXT)";
      backup.schema.empty_notes = emptyDdl;
      backup.objects.tables.push({ name: "empty_notes", sql: emptyDdl });
      backup.tables.empty_notes = [];
      backup.rowCounts.empty_notes = 0;

      const db = new DatabaseSync(":memory:");
      const client = createSqliteLibsqlAdapter(db);
      const preflight = validateCutoverTarget({
        url: `libsql://${APPROVED_CUTOVER_TARGET_HOST}`,
        token: "secret-token",
      });

      try {
        const report = await runCutoverRestore({
          client,
          backup,
          preflight,
          dryRun: false,
        });
        expect(report.status).toBe("ok");
        expect((report.restoredCounts as Record<string, number> | undefined)?.empty_notes).toBe(0);
        expect(
          (report.verification?.rowCounts as Record<string, number> | undefined)?.empty_notes
        ).toBe(0);

        const tbl = db
          .prepare("SELECT 1 AS ok FROM sqlite_master WHERE type = 'table' AND name = 'empty_notes'")
          .get() as { ok?: number } | undefined;
        expect(tbl?.ok).toBe(1);
        const cnt = db.prepare("SELECT COUNT(*) AS cnt FROM empty_notes").get() as { cnt: number };
        expect(cnt.cnt).toBe(0);
      } finally {
        client.close();
      }
    });

    it("preserves own property __proto__ across encodeRow/decodeRow round-trip", () => {
      const sourceRow = JSON.parse('{"id":1,"__proto__":"proto-val","note":null}') as Record<
        string,
        unknown
      >;
      const encoded = encodeRow(sourceRow) as Record<string, unknown>;
      expect(Object.hasOwn(encoded, "__proto__")).toBe(true);
      expect(Object.getPrototypeOf(encoded)).toBe(Object.prototype);
      expect(encoded.__proto__).toBe("proto-val");

      const decoded = decodeRow(
        JSON.parse(JSON.stringify(encoded)) as Record<string, unknown>
      ) as Record<string, unknown>;
      expect(Object.hasOwn(decoded, "__proto__")).toBe(true);
      expect(Object.getPrototypeOf(decoded)).toBe(Object.prototype);
      expect(decoded.__proto__).toBe("proto-val");
      expect(decoded.note).toBeNull();
    });

    it("restores valid v3 backup with DDL column __proto__ and preserves exact value", async () => {
      const backup = buildValidP103BackupV3();
      const ddl = 'CREATE TABLE proto_col_table (id INTEGER PRIMARY KEY, "__proto__" TEXT)';
      backup.schema.proto_col_table = ddl;
      backup.objects.tables.push({ name: "proto_col_table", sql: ddl });
      backup.tables.proto_col_table = [
        JSON.parse('{"id":1,"__proto__":"kept-proto-value"}') as Record<string, unknown>,
      ];
      backup.rowCounts.proto_col_table = 1;

      const db = new DatabaseSync(":memory:");
      const client = createSqliteLibsqlAdapter(db);
      const preflight = validateCutoverTarget({
        url: `libsql://${APPROVED_CUTOVER_TARGET_HOST}`,
        token: "secret-token",
      });

      try {
        const report = await runCutoverRestore({
          client,
          backup,
          preflight,
          dryRun: false,
        });
        expect(report.status).toBe("ok");
        expect((report.restoredCounts as Record<string, number> | undefined)?.proto_col_table).toBe(
          1
        );

        const row = db
          .prepare('SELECT id, "__proto__" AS proto_val FROM proto_col_table WHERE id = 1')
          .get() as { id: number; proto_val: string | null } | undefined;
        expect(row).toBeDefined();
        expect(row?.proto_val).toBe("kept-proto-value");
      } finally {
        client.close();
      }
    });

    it("restores AUTOINCREMENT sqlite_sequence without duplicates across populated, higher-seq, lower-seq, and empty tables", async () => {
      const backup = buildValidP103BackupV3();
      // payments has row id=10; audit_log is empty (0 rows)
      // Also test backup seq > MAX(rowid) on payments (25 > 10) and empty table audit_log (42 > 0)
      backup.sequences = [
        { name: "payments", seq: 25 },
        { name: "audit_log", seq: 42 },
      ];

      const db = new DatabaseSync(":memory:");
      const client = createSqliteLibsqlAdapter(db);
      const preflight = validateCutoverTarget({
        url: `libsql://${APPROVED_CUTOVER_TARGET_HOST}`,
        token: "secret-token",
      });

      try {
        const report = await runCutoverRestore({
          client,
          backup,
          preflight,
          dryRun: false,
        });
        expect(report.status).toBe("ok");

        const seqRows = db
          .prepare("SELECT name, seq FROM sqlite_sequence WHERE name IN ('payments', 'audit_log') ORDER BY name")
          .all() as Array<{ name: string; seq: number }>;
        expect(seqRows).toEqual([
          { name: "audit_log", seq: 42 },
          { name: "payments", seq: 25 },
        ]);

        // Next auto-generated IDs must be strictly greater than historical sequence
        db.exec("INSERT INTO audit_log (event) VALUES ('post-restore');");
        const nextAudit = db
          .prepare("SELECT MAX(id) AS next_id FROM audit_log")
          .get() as { next_id: number };
        expect(nextAudit.next_id).toBe(43);

        db.exec("INSERT INTO payments (player_id, amount) VALUES (1, 15000);");
        const nextPayment = db
          .prepare("SELECT MAX(id) AS next_id FROM payments")
          .get() as { next_id: number };
        expect(nextPayment.next_id).toBe(26);
      } finally {
        client.close();
      }
    });

    it("clamps sqlite_sequence to MAX(rowid) when backup sequence is lower and rolls back on sequence failure", async () => {
      const backupLow = buildValidP103BackupV3();
      // payments has row id=10, backup seq=3 -> final seq must be >= MAX(rowid) = 10
      backupLow.sequences = [{ name: "payments", seq: 3 }];

      const dbLow = new DatabaseSync(":memory:");
      const clientLow = createSqliteLibsqlAdapter(dbLow);
      const preflight = validateCutoverTarget({
        url: `libsql://${APPROVED_CUTOVER_TARGET_HOST}`,
        token: "secret-token",
      });

      try {
        await runCutoverRestore({
          client: clientLow,
          backup: backupLow,
          preflight,
          dryRun: false,
        });
        const seqRows = dbLow
          .prepare("SELECT name, seq FROM sqlite_sequence WHERE name = 'payments'")
          .all() as Array<{ name: string; seq: number }>;
        expect(seqRows).toHaveLength(1);
        expect(seqRows[0].seq).toBe(10);
      } finally {
        clientLow.close();
      }

      // Rollback when migrate() fails during sqlite_sequence step
      const backupFail = buildValidP103BackupV3();
      backupFail.sequences = [{ name: "payments", seq: 50 }];
      const dbFail = new DatabaseSync(":memory:");
      const baseClient = createSqliteLibsqlAdapter(dbFail);
      const failingSeqClient = {
        execute: baseClient.execute,
        async migrate(stmts: Array<string | { sql: string; args?: unknown[] }>) {
          const badStmts = stmts.map((s) => {
            const sql = typeof s === "string" ? s : s.sql;
            if (/UPDATE\s+sqlite_sequence/i.test(sql)) {
              return "UPDATE nonexistent_sequence_table SET seq = 1;";
            }
            return s;
          });
          return baseClient.migrate(badStmts);
        },
        close: baseClient.close,
      };

      try {
        await expect(
          runCutoverRestore({
            client: failingSeqClient,
            backup: backupFail,
            preflight,
            dryRun: false,
          })
        ).rejects.toThrow(/Atomic migrate failed and rolled back/i);

        const remaining = dbFail
          .prepare("SELECT name FROM sqlite_master WHERE name NOT LIKE 'sqlite_%'")
          .all();
        expect(remaining).toEqual([]);
      } finally {
        failingSeqClient.close();
      }
    });

    it("rejects non-safe-integer or non-number sqlite_sequence seq values before any DB write", async () => {
      const invalidSeqValues: Array<{ label: string; seq: unknown }> = [
        { label: "null", seq: null },
        { label: "empty string", seq: "" },
        { label: "numeric string", seq: "25" },
        { label: "boolean false", seq: false },
        { label: "negative integer", seq: -1 },
        { label: "fractional number", seq: 1.5 },
        { label: "above MAX_SAFE_INTEGER", seq: Number.MAX_SAFE_INTEGER + 1 },
      ];

      const preflight = validateCutoverTarget({
        url: `libsql://${APPROVED_CUTOVER_TARGET_HOST}`,
        token: "secret-token",
      });

      for (const tc of invalidSeqValues) {
        const backup = buildValidP103BackupV3();
        backup.sequences = [{ name: "payments", seq: tc.seq }];
        const db = new DatabaseSync(":memory:");
        const client = createSqliteLibsqlAdapter(db);

        try {
          await expect(
            runCutoverRestore({
              client,
              backup,
              preflight,
              dryRun: false,
            }),
            `Expected rejection for seq (${tc.label})`
          ).rejects.toThrow(/(?:invalid sqlite_sequence seq|malformed sqlite_sequence entry)/i);

          expect(
            client.executedSql.every((sql) => /^\s*SELECT\b/i.test(sql)),
            `Expected zero DB writes for seq (${tc.label})`
          ).toBe(true);
          const tables = db
            .prepare("SELECT name FROM sqlite_master WHERE name NOT LIKE 'sqlite_%'")
            .all();
          expect(tables).toEqual([]);
        } finally {
          client.close();
        }
      }
    });
  });

  describe("5. Post-Restore Verification Failures", () => {
    it("fails on row count mismatch, missing migrations, default 1234 PIN, bad must_change_pin, or FK violations", async () => {
      const backup = buildValidP103BackupV3();

      // 5a. Row count mismatch
      const dbRowMismatch = new DatabaseSync(":memory:");
      const clientRowMismatch = createSqliteLibsqlAdapter(dbRowMismatch);
      try {
        await runCutoverRestore({
          client: clientRowMismatch,
          backup,
          preflight: { safeHost: "libsql://fchdhgonoi-prod-cutover-t.turso.io", dbName: "fchdhgonoi-prod-cutover-t" },
          dryRun: false,
        });
        dbRowMismatch.exec("DELETE FROM payments;");
        await expect(verifyCutoverTargetDatabase(clientRowMismatch, backup)).rejects.toThrow(
          /row count mismatch/i
        );
      } finally {
        clientRowMismatch.close();
      }

      // 5b. Missing required migration
      const dbMissingMig = new DatabaseSync(":memory:");
      const clientMissingMig = createSqliteLibsqlAdapter(dbMissingMig);
      try {
        await runCutoverRestore({
          client: clientMissingMig,
          backup,
          preflight: { safeHost: "libsql://fchdhgonoi-prod-cutover-t.turso.io", dbName: "fchdhgonoi-prod-cutover-t" },
          dryRun: false,
        });
        dbMissingMig.exec("UPDATE schema_migrations SET version = 'other-v1' WHERE version = 'phase7-p103-must-change-pin-v1';");
        await expect(verifyCutoverTargetDatabase(clientMissingMig, backup)).rejects.toThrow(
          /missing required migration/i
        );
      } finally {
        clientMissingMig.close();
      }

      // 5c. Legacy pin_code DEFAULT '1234', NULL default, wrong default, and valid DEFAULT ''
      const dbLegacyPin = new DatabaseSync(":memory:");
      dbLegacyPin.exec(`
        CREATE TABLE schema_migrations (version TEXT PRIMARY KEY, applied_at TEXT NOT NULL, summary TEXT);
        INSERT INTO schema_migrations VALUES ('phase7-p103-pin-default-v1', '2026-04-01', 'ok');
        INSERT INTO schema_migrations VALUES ('phase7-p103-must-change-pin-v1', '2026-04-01', 'ok');
        CREATE TABLE players (id INTEGER PRIMARY KEY, pin_code TEXT NOT NULL DEFAULT '1234', must_change_pin INTEGER NOT NULL DEFAULT 0);
      `);
      const clientLegacyPin = createSqliteLibsqlAdapter(dbLegacyPin);
      try {
        await expect(
          verifyCutoverTargetDatabase(clientLegacyPin, { rowCounts: { players: 0 } })
        ).rejects.toThrow(/pin_code default must be ''/i);
      } finally {
        clientLegacyPin.close();
      }

      const dbNullPinDefault = new DatabaseSync(":memory:");
      dbNullPinDefault.exec(`
        CREATE TABLE schema_migrations (version TEXT PRIMARY KEY, applied_at TEXT NOT NULL, summary TEXT);
        INSERT INTO schema_migrations VALUES ('phase7-p103-pin-default-v1', '2026-04-01', 'ok');
        INSERT INTO schema_migrations VALUES ('phase7-p103-must-change-pin-v1', '2026-04-01', 'ok');
        CREATE TABLE players (id INTEGER PRIMARY KEY, pin_code TEXT NOT NULL, must_change_pin INTEGER NOT NULL DEFAULT 0);
      `);
      const clientNullPinDefault = createSqliteLibsqlAdapter(dbNullPinDefault);
      try {
        await expect(
          verifyCutoverTargetDatabase(clientNullPinDefault, { rowCounts: { players: 0 } })
        ).rejects.toThrow(/pin_code default must be ''/i);
      } finally {
        clientNullPinDefault.close();
      }

      const dbWrongPinDefault = new DatabaseSync(":memory:");
      dbWrongPinDefault.exec(`
        CREATE TABLE schema_migrations (version TEXT PRIMARY KEY, applied_at TEXT NOT NULL, summary TEXT);
        INSERT INTO schema_migrations VALUES ('phase7-p103-pin-default-v1', '2026-04-01', 'ok');
        INSERT INTO schema_migrations VALUES ('phase7-p103-must-change-pin-v1', '2026-04-01', 'ok');
        CREATE TABLE players (id INTEGER PRIMARY KEY, pin_code TEXT NOT NULL DEFAULT '0000', must_change_pin INTEGER NOT NULL DEFAULT 0);
      `);
      const clientWrongPinDefault = createSqliteLibsqlAdapter(dbWrongPinDefault);
      try {
        await expect(
          verifyCutoverTargetDatabase(clientWrongPinDefault, { rowCounts: { players: 0 } })
        ).rejects.toThrow(/pin_code default must be ''/i);
      } finally {
        clientWrongPinDefault.close();
      }

      const dbValidPinDefault = new DatabaseSync(":memory:");
      dbValidPinDefault.exec(`
        CREATE TABLE schema_migrations (version TEXT PRIMARY KEY, applied_at TEXT NOT NULL, summary TEXT);
        INSERT INTO schema_migrations VALUES ('phase7-p103-pin-default-v1', '2026-04-01', 'ok');
        INSERT INTO schema_migrations VALUES ('phase7-p103-must-change-pin-v1', '2026-04-01', 'ok');
        CREATE TABLE players (id INTEGER PRIMARY KEY, pin_code TEXT NOT NULL DEFAULT '', must_change_pin INTEGER NOT NULL DEFAULT 0);
      `);
      const clientValidPinDefault = createSqliteLibsqlAdapter(dbValidPinDefault);
      try {
        const verified = await verifyCutoverTargetDatabase(clientValidPinDefault, {
          rowCounts: { players: 0 },
        });
        expect(verified.playersSchemaVerified).toBe(true);
      } finally {
        clientValidPinDefault.close();
      }

      // 5d. Bad must_change_pin schema (nullable or wrong default)
      const dbBadMustChange = new DatabaseSync(":memory:");
      dbBadMustChange.exec(`
        CREATE TABLE schema_migrations (version TEXT PRIMARY KEY, applied_at TEXT NOT NULL, summary TEXT);
        INSERT INTO schema_migrations VALUES ('phase7-p103-pin-default-v1', '2026-04-01', 'ok');
        INSERT INTO schema_migrations VALUES ('phase7-p103-must-change-pin-v1', '2026-04-01', 'ok');
        CREATE TABLE players (id INTEGER PRIMARY KEY, pin_code TEXT NOT NULL DEFAULT '', must_change_pin TEXT DEFAULT '1');
      `);
      const clientBadMustChange = createSqliteLibsqlAdapter(dbBadMustChange);
      try {
        await expect(
          verifyCutoverTargetDatabase(clientBadMustChange, { rowCounts: { players: 0 } })
        ).rejects.toThrow(/must_change_pin type must be INTEGER/i);
      } finally {
        clientBadMustChange.close();
      }

      // 5e. Foreign key violation
      const dbFk = new DatabaseSync(":memory:");
      dbFk.exec(`
        PRAGMA foreign_keys = OFF;
        CREATE TABLE schema_migrations (version TEXT PRIMARY KEY, applied_at TEXT NOT NULL, summary TEXT);
        INSERT INTO schema_migrations VALUES ('phase7-p103-pin-default-v1', '2026-04-01', 'ok');
        INSERT INTO schema_migrations VALUES ('phase7-p103-must-change-pin-v1', '2026-04-01', 'ok');
        CREATE TABLE players (id INTEGER PRIMARY KEY, pin_code TEXT NOT NULL DEFAULT '', must_change_pin INTEGER NOT NULL DEFAULT 0);
        CREATE TABLE payments (id INTEGER PRIMARY KEY, player_id INTEGER NOT NULL REFERENCES players(id));
        INSERT INTO payments VALUES (1, 999);
      `);
      const clientFk = createSqliteLibsqlAdapter(dbFk);
      try {
        await expect(
          verifyCutoverTargetDatabase(clientFk, { rowCounts: { players: 0, payments: 1 } })
        ).rejects.toThrow(/foreign_key_check reported 1 violation/i);
      } finally {
        clientFk.close();
      }
    });
  });

  describe("6. Success Branches (Dry-Run & Apply)", () => {
    it("performs zero writes in --dry-run mode on an empty target", async () => {
      const backup = buildValidP103BackupV3();
      const db = new DatabaseSync(":memory:");
      const client = createSqliteLibsqlAdapter(db);
      const preflight = validateCutoverTarget({
        url: `libsql://${APPROVED_CUTOVER_TARGET_HOST}`,
        token: "super-secret-token-never-logged",
      });

      try {
        const report = await runCutoverRestore({
          client,
          backup,
          preflight,
          dryRun: true,
          encrypted: true,
        });

        expect(report.status).toBe("dry_run_ok");
        expect(report.dryRun).toBe(true);
        expect(report.targetEmpty).toBe(true);
        expect(client.executedSql).toHaveLength(1); // Only SELECT from sqlite_master
        expect(JSON.stringify(report)).not.toContain("super-secret-token-never-logged");
      } finally {
        client.close();
      }
    });

    it("restores full v3 backup in --apply mode, verifies all checks, and leaks no secrets or PII", async () => {
      const backup = buildValidP103BackupV3();
      const targetPath = path.join(tmpDir, "target-cutover.sqlite");
      const db = new DatabaseSync(targetPath);
      const client = createSqliteLibsqlAdapter(db);
      const preflight = validateCutoverTarget({
        url: `libsql://${APPROVED_CUTOVER_TARGET_HOST}`,
        token: "super-secret-token-never-logged",
      });

      try {
        const report = await runCutoverRestore({
          client,
          backup,
          preflight,
          dryRun: false,
          encrypted: false,
        });

        expect(report.status).toBe("ok");
        expect(report.dryRun).toBe(false);
        expect(report.objectCounts).toEqual({
          tables: 4,
          indexes: 1,
          views: 2,
          triggers: 1,
        });
        expect(report.verification?.integrityCheck).toBe("ok");
        expect(report.verification?.foreignKeyViolations).toBe(0);
        expect(report.verification?.playersSchemaVerified).toBe(true);

        const serialized = JSON.stringify(report);
        expect(serialized).not.toContain("super-secret-token-never-logged");
        expect(serialized).not.toContain("$2b$10$hashedsecretpin");
        expect(serialized).not.toContain("Nguyen Van A");
      } finally {
        client.close();
      }
    });

    it("blocks CLI --env staging and missing --confirm-production-cutover via subprocess", () => {
      const resStaging = spawnSync(
        process.execPath,
        ["scripts/p103-cutover-restore.mjs", "--env", "staging", "--in", "x.json"],
        { cwd: process.cwd(), encoding: "utf8" }
      );
      expect(resStaging.status).not.toBe(0);
      expect(resStaging.stderr).toMatch(/never uses --env staging/i);

      const resNoConfirm = spawnSync(
        process.execPath,
        ["scripts/p103-cutover-restore.mjs", "--in", "x.json", "--apply"],
        { cwd: process.cwd(), encoding: "utf8" }
      );
      expect(resNoConfirm.status).not.toBe(0);
      expect(resNoConfirm.stderr).toMatch(/--confirm-production-cutover/i);
    });
  });
});
