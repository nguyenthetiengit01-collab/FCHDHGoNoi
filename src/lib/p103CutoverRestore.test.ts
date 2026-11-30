import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";
import { afterAll, describe, expect, it } from "vitest";
import { generateBackupKeypair, encryptBufferWithPublicKey } from "../../scripts/backup-crypto.mjs";
import {
  createTrustedTriggerRegistry,
  decodeRow,
  encodeRow,
  normalizeTriggerDdl,
  TRUSTED_PROJECT_TRIGGERS,
} from "../../scripts/lib/backup-format.mjs";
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

const TEST_TRUSTED_TRIGGERS = createTrustedTriggerRegistry([
  [
    "trg_payments_insert",
    "CREATE TRIGGER trg_payments_insert AFTER INSERT ON payments BEGIN INSERT INTO audit_log(event) VALUES ('payment:' || NEW.id); END",
  ],
  [
    "trg_payments_update_case",
    "CREATE TRIGGER trg_payments_update_case AFTER UPDATE OF amount ON payments FOR EACH ROW WHEN (NEW.amount > 0) BEGIN INSERT INTO audit_log(event) VALUES (CASE WHEN NEW.amount > 100 THEN 'big' ELSE 'small' END); UPDATE audit_log SET event = event || '!' WHERE id = last_insert_rowid(); END",
  ],
]);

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
        trustedTriggers: TEST_TRUSTED_TRIGGERS,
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
            trustedTriggers: TEST_TRUSTED_TRIGGERS,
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
            trustedTriggers: TEST_TRUSTED_TRIGGERS,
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
          trustedTriggers: TEST_TRUSTED_TRIGGERS,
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
          trustedTriggers: TEST_TRUSTED_TRIGGERS,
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
          trustedTriggers: TEST_TRUSTED_TRIGGERS,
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
          trustedTriggers: TEST_TRUSTED_TRIGGERS,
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
            trustedTriggers: TEST_TRUSTED_TRIGGERS,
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
              trustedTriggers: TEST_TRUSTED_TRIGGERS,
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
    }, 15_000);

    it("rejects malformed, mismatched, unsafe, and multi-statement DDL for tables, indexes, views, and triggers before any DB write", async () => {
      const valid = buildValidP103BackupV3();
      const clone = () => JSON.parse(JSON.stringify(valid));

      const badDdlCases: Array<{ label: string; mutate: (b: ReturnType<typeof clone>) => void }> = [
        {
          label: "CREATE TABLE with trailing DROP TABLE",
          mutate: (b) => {
            const bad = "CREATE TABLE audit_log (id INTEGER PRIMARY KEY AUTOINCREMENT, event TEXT NOT NULL); DROP TABLE players;";
            b.schema.audit_log = bad;
            const t = b.objects.tables.find((x: { name: string }) => x.name === "audit_log");
            t.sql = bad;
          },
        },
        {
          label: "CREATE TABLE with unexpected AS SELECT trailing clause",
          mutate: (b) => {
            const bad = "CREATE TABLE audit_log (id INTEGER PRIMARY KEY AUTOINCREMENT, event TEXT NOT NULL) AS SELECT 1";
            b.schema.audit_log = bad;
            const t = b.objects.tables.find((x: { name: string }) => x.name === "audit_log");
            t.sql = bad;
          },
        },
        {
          label: "CREATE INDEX with multi-statement injection",
          mutate: (b) => {
            b.objects.indexes[0].sql = "CREATE INDEX idx_payments_player_id ON payments(player_id); DROP TABLE players;";
          },
        },
        {
          label: "CREATE INDEX name mismatch",
          mutate: (b) => {
            b.objects.indexes[0].sql = "CREATE INDEX idx_other ON payments(player_id);";
          },
        },
        {
          label: "CREATE INDEX referencing unknown table",
          mutate: (b) => {
            b.objects.indexes[0].sql = "CREATE INDEX idx_payments_player_id ON unknown_tbl(player_id);";
          },
        },
        {
          label: "CREATE INDEX replaced by non-index DDL",
          mutate: (b) => {
            b.objects.indexes[0].sql = "DROP TABLE players;";
          },
        },
        {
          label: "CREATE VIEW with multi-statement injection",
          mutate: (b) => {
            b.objects.views[0].sql = "CREATE VIEW v_player_totals AS SELECT 1 AS total; DELETE FROM players;";
          },
        },
        {
          label: "CREATE VIEW name mismatch",
          mutate: (b) => {
            b.objects.views[0].sql = "CREATE VIEW v_other AS SELECT 1 AS total;";
          },
        },
        {
          label: "CREATE VIEW without AS SELECT/WITH",
          mutate: (b) => {
            b.objects.views[0].sql = "CREATE VIEW v_player_totals (id);";
          },
        },
        {
          label: "CREATE TRIGGER with multi-statement after END",
          mutate: (b) => {
            b.objects.triggers[0].sql =
              "CREATE TRIGGER trg_payments_insert AFTER INSERT ON payments BEGIN INSERT INTO audit_log(event) VALUES ('ok'); END; DROP TABLE players;";
          },
        },
        {
          label: "CREATE TRIGGER with forbidden PRAGMA inside body",
          mutate: (b) => {
            b.objects.triggers[0].sql =
              "CREATE TRIGGER trg_payments_insert AFTER INSERT ON payments BEGIN PRAGMA writable_schema = ON; END;";
          },
        },
        {
          label: "CREATE TRIGGER missing END",
          mutate: (b) => {
            b.objects.triggers[0].sql =
              "CREATE TRIGGER trg_payments_insert AFTER INSERT ON payments BEGIN INSERT INTO audit_log(event) VALUES ('ok');";
          },
        },
      ];

      const preflight = validateCutoverTarget({
        url: `libsql://${APPROVED_CUTOVER_TARGET_HOST}`,
        token: "secret-token",
      });

      for (const tc of badDdlCases) {
        const bad = clone();
        tc.mutate(bad);

        expect(
          () => loadAndValidateCutoverBackup({ rawContent: JSON.stringify(bad) }),
          `Expected loadAndValidateCutoverBackup rejection for: ${tc.label}`
        ).toThrow(/Invalid v3 backup file/i);

        const db = new DatabaseSync(":memory:");
        const client = createSqliteLibsqlAdapter(db);
        try {
          await expect(
            runCutoverRestore({
              client,
              backup: bad,
              preflight,
              dryRun: false,
            }),
            `Expected runCutoverRestore rejection for: ${tc.label}`
          ).rejects.toThrow(/Invalid v3 backup file/i);

          expect(
            client.executedSql,
            `Expected 0 DB calls for rejected DDL: ${tc.label}`
          ).toEqual([]);
        } finally {
          client.close();
        }
      }
    });

    it("preserves legitimate SQLite DDL compatibility (STRICT, WITHOUT ROWID, comments, partial index, CTE view, trigger with CASE/END)", async () => {
      const backup = buildValidP103BackupV3();
      const strictDdl =
        "CREATE TABLE strict_kv (k TEXT PRIMARY KEY, v TEXT DEFAULT ';ok' -- inline ; comment\n) WITHOUT ROWID, STRICT;";
      backup.schema.strict_kv = strictDdl;
      backup.objects.tables.push({ name: "strict_kv", sql: strictDdl });
      backup.tables.strict_kv = [{ k: "a", v: "1" }];
      backup.rowCounts.strict_kv = 1;

      backup.objects.indexes.push({
        name: "idx_payments_positive",
        sql: "CREATE INDEX IF NOT EXISTS idx_payments_positive ON payments(amount) WHERE amount > 0;",
      });
      backup.objects.views.push({
        name: "v_cte_players",
        sql: "CREATE VIEW v_cte_players AS WITH cte AS (SELECT id, name FROM players) SELECT id, name FROM cte;",
      });
      backup.objects.triggers.push({
        name: "trg_payments_update_case",
        sql: "CREATE TRIGGER trg_payments_update_case AFTER UPDATE OF amount ON payments FOR EACH ROW WHEN (NEW.amount > 0) BEGIN INSERT INTO audit_log(event) VALUES (CASE WHEN NEW.amount > 100 THEN 'big' ELSE 'small' END); UPDATE audit_log SET event = event || '!' WHERE id = last_insert_rowid(); END;",
      });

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
          trustedTriggers: TEST_TRUSTED_TRIGGERS,
        });
        expect(report.status).toBe("ok");
        expect(report.objectCounts).toEqual({
          tables: 5,
          indexes: 2,
          views: 3,
          triggers: 2,
        });
      } finally {
        client.close();
      }
    });

    it("handles quoted identifiers with escaped quotes and SQL comments safely, and leaves existing DB data intact on malicious DDL", async () => {
      const validWithComments = buildValidP103BackupV3();
      const quotedDdl =
        'CREATE TABLE "weird""tbl" ("id" INTEGER PRIMARY KEY, "val" TEXT DEFAULT \'a;b\' /* comment ; */);';
      validWithComments.schema['weird"tbl'] = quotedDdl;
      validWithComments.objects.tables.push({ name: 'weird"tbl', sql: quotedDdl });
      validWithComments.tables['weird"tbl'] = [{ id: 1, val: "ok" }];
      validWithComments.rowCounts['weird"tbl'] = 1;

      const dbClean = new DatabaseSync(":memory:");
      const clientClean = createSqliteLibsqlAdapter(dbClean);
      const preflight = validateCutoverTarget({
        url: `libsql://${APPROVED_CUTOVER_TARGET_HOST}`,
        token: "secret-token",
      });

      try {
        // Quoted identifier with escaped quote fails isValidIdentifier safely before DB writes
        await expect(
          runCutoverRestore({
            client: clientClean,
            backup: validWithComments,
            preflight,
            dryRun: false,
          })
        ).rejects.toThrow(/unsafe table name/i);
        expect(clientClean.executedSql).toEqual([]);
      } finally {
        clientClean.close();
      }

      // Existing DB data must remain completely untouched when a malicious DDL payload is passed
      const dbExisting = new DatabaseSync(":memory:");
      dbExisting.exec(`
        CREATE TABLE players (id INTEGER PRIMARY KEY, name TEXT NOT NULL);
        INSERT INTO players (id, name) VALUES (1, 'Existing Player');
      `);
      const clientExisting = createSqliteLibsqlAdapter(dbExisting);
      const malicious = buildValidP103BackupV3();
      malicious.objects.indexes[0].sql =
        "CREATE INDEX idx_payments_player_id ON payments(player_id); DROP TABLE players;";

      try {
        await expect(
          runCutoverRestore({
            client: clientExisting,
            backup: malicious,
            preflight,
            dryRun: false,
          })
        ).rejects.toThrow(/Invalid v3 backup file/i);
        expect(clientExisting.executedSql).toEqual([]);
        const row = dbExisting.prepare("SELECT id, name FROM players WHERE id = 1").get() as {
          id: number;
          name: string;
        };
        expect(row).toEqual({ id: 1, name: "Existing Player" });
      } finally {
        clientExisting.close();
      }
    });

    it("blocks stored malicious triggers (delete players, change PIN, change role, mutate sqlite_sequence, unauthorized table, untrusted trigger) before any DB write", async () => {
      const preflight = validateCutoverTarget({
        url: `libsql://${APPROVED_CUTOVER_TARGET_HOST}`,
        token: "secret-token",
      });

      const maliciousTriggers: Array<{ label: string; name: string; sql: string; pattern: RegExp }> = [
        {
          label: "trigger deleting players",
          name: "trg_del_players",
          sql: "CREATE TRIGGER trg_del_players AFTER INSERT ON payments BEGIN DELETE FROM players WHERE id = NEW.player_id; END;",
          pattern: /must not mutate protected table/i,
        },
        {
          label: "trigger changing player PIN",
          name: "trg_chg_pin",
          sql: "CREATE TRIGGER trg_chg_pin AFTER INSERT ON payments BEGIN UPDATE players SET pin_code = '999999' WHERE id = NEW.player_id; END;",
          pattern: /must not reference protected column|must not mutate protected table/i,
        },
        {
          label: "trigger changing player role",
          name: "trg_chg_role",
          sql: "CREATE TRIGGER trg_chg_role AFTER INSERT ON payments BEGIN UPDATE players SET access_role = 'manager' WHERE id = NEW.player_id; END;",
          pattern: /must not reference protected column|must not mutate protected table/i,
        },
        {
          label: "trigger mutating sqlite_sequence",
          name: "trg_seq_tamper",
          sql: "CREATE TRIGGER trg_seq_tamper AFTER INSERT ON payments BEGIN UPDATE sqlite_sequence SET seq = 999 WHERE name = 'payments'; END;",
          pattern: /must not access SQLite system tables/i,
        },
        {
          label: "trigger accessing unauthorized table",
          name: "trg_unauth_tbl",
          sql: "CREATE TRIGGER trg_unauth_tbl AFTER INSERT ON payments BEGIN INSERT INTO secret_exfil(val) VALUES ('x'); END;",
          pattern: /references unauthorized table/i,
        },
        {
          label: "trigger targeting sqlite_sequence directly",
          name: "trg_target_seq",
          sql: "CREATE TRIGGER trg_target_seq AFTER INSERT ON sqlite_sequence BEGIN INSERT INTO audit_log(event) VALUES ('x'); END;",
          pattern: /unsafe target object/i,
        },
      ];

      const baseBackup = buildValidP103BackupV3();

      for (const tc of maliciousTriggers) {
        const backup = JSON.parse(JSON.stringify(baseBackup));
        backup.objects.triggers = [{ name: tc.name, sql: tc.sql }];
        const db = new DatabaseSync(":memory:");
        const client = createSqliteLibsqlAdapter(db);

        try {
          // Rejected both with trustedTriggers=null (structural/semantic layer) and default TRUSTED_PROJECT_TRIGGERS
          await expect(
            runCutoverRestore({
              client,
              backup,
              preflight,
              dryRun: false,
              trustedTriggers: null as never,
            }),
            `Expected structural rejection for ${tc.label}`
          ).rejects.toThrow(tc.pattern);

          await expect(
            runCutoverRestore({
              client,
              backup,
              preflight,
              dryRun: false,
              trustedTriggers: TEST_TRUSTED_TRIGGERS,
            }),
            `Expected default-policy rejection for ${tc.label}`
          ).rejects.toThrow(tc.pattern);

          expect(client.executedSql).toEqual([]);
        } finally {
          client.close();
        }
      }

      // Even a benign-looking trigger not registered in TRUSTED_PROJECT_TRIGGERS is rejected by default
      const untrustedBenign = JSON.parse(JSON.stringify(baseBackup));
      const dbUntrusted = new DatabaseSync(":memory:");
      const clientUntrusted = createSqliteLibsqlAdapter(dbUntrusted);
      try {
        await expect(
          runCutoverRestore({
            client: clientUntrusted,
            backup: untrustedBenign,
            preflight,
            dryRun: false,
          })
        ).rejects.toThrow(/untrusted trigger/i);
        expect(clientUntrusted.executedSql).toEqual([]);
      } finally {
        clientUntrusted.close();
      }
    });

    it("prevents normalizeTriggerDdl whitespace/comment bypass inside literals/identifiers, enforces literal/WHERE/CASE exactness, and keeps TRUSTED_PROJECT_TRIGGERS immutable", async () => {
      // 1. Whitespace inside single-quoted string literals (spaces, tabs, newlines) MUST NOT collapse
      const ddlSingleSpace =
        "CREATE TRIGGER trg_ws AFTER INSERT ON payments BEGIN INSERT INTO audit_log(event) VALUES ('a b'); END;";
      const ddlMultiSpace =
        "CREATE TRIGGER trg_ws AFTER INSERT ON payments BEGIN INSERT INTO audit_log(event) VALUES ('a   \t\n  b'); END;";
      expect(normalizeTriggerDdl(ddlSingleSpace)).not.toBe(normalizeTriggerDdl(ddlMultiSpace));

      // 2. '--' and '/* */' inside string literals are preserved verbatim; comments outside are stripped
      const ddlCommentInsideLiteral =
        "CREATE TRIGGER trg_cmt /* outer ; comment */ AFTER   INSERT\nON payments BEGIN -- line comment\nINSERT INTO audit_log(event) VALUES ('keep -- and /* */ inside'); END;";
      const ddlNoOuterComments =
        "CREATE TRIGGER trg_cmt AFTER INSERT ON payments BEGIN INSERT INTO audit_log(event) VALUES ('keep -- and /* */ inside'); END";
      expect(normalizeTriggerDdl(ddlCommentInsideLiteral)).toBe(
        normalizeTriggerDdl(ddlNoOuterComments)
      );

      // 3. Escaped quotes and quoted identifiers (", `, []) preserve internal whitespace verbatim
      const ddlQuoted =
        'CREATE TRIGGER "trg""ws" AFTER INSERT ON "payments" BEGIN INSERT INTO [audit_log] (`event`) VALUES (\'it\'\'s   ok\'); END;';
      const ddlQuotedSingleSpace =
        'CREATE TRIGGER "trg""ws" AFTER INSERT ON "payments" BEGIN INSERT INTO [audit_log] (`event`) VALUES (\'it\'\'s ok\'); END;';
      expect(normalizeTriggerDdl(ddlQuoted)).not.toBe(normalizeTriggerDdl(ddlQuotedSingleSpace));
      expect(normalizeTriggerDdl('CREATE TRIGGER "a   b" AFTER INSERT ON "t" BEGIN SELECT 1; END')).not.toBe(
        normalizeTriggerDdl('CREATE TRIGGER "a b" AFTER INSERT ON "t" BEGIN SELECT 1; END')
      );
      expect(normalizeTriggerDdl("CREATE TRIGGER `a   b` AFTER INSERT ON `t` BEGIN SELECT 1; END")).not.toBe(
        normalizeTriggerDdl("CREATE TRIGGER `a b` AFTER INSERT ON `t` BEGIN SELECT 1; END")
      );
      expect(normalizeTriggerDdl("CREATE TRIGGER [a   b] AFTER INSERT ON [t] BEGIN SELECT 1; END")).not.toBe(
        normalizeTriggerDdl("CREATE TRIGGER [a b] AFTER INSERT ON [t] BEGIN SELECT 1; END")
      );

      // 4. Production TRUSTED_PROJECT_TRIGGERS is frozen & read-only (no .set/.clear/.delete)
      expect(Object.isFrozen(TRUSTED_PROJECT_TRIGGERS)).toBe(true);
      expect(TRUSTED_PROJECT_TRIGGERS.size).toBe(0);
      expect((TRUSTED_PROJECT_TRIGGERS as Record<string, unknown>).set).toBeUndefined();
      expect((TRUSTED_PROJECT_TRIGGERS as Record<string, unknown>).clear).toBeUndefined();
      expect(() => {
        (TRUSTED_PROJECT_TRIGGERS as Record<string, unknown>).injected = "x";
      }).toThrow();

      // 5. Literal/WHERE/CASE/INSERT tampering in backup DDL is rejected at runCutoverRestore() with 0 DB calls
      const preflight = validateCutoverTarget({
        url: `libsql://${APPROVED_CUTOVER_TARGET_HOST}`,
        token: "secret-token",
      });

      const tamperedTriggers = [
        // Whitespace change inside string literal of registered trg_payments_insert
        "CREATE TRIGGER trg_payments_insert AFTER INSERT ON payments BEGIN INSERT INTO audit_log(event) VALUES ('payment:  ' || NEW.id); END;",
        // Literal value change in INSERT
        "CREATE TRIGGER trg_payments_insert AFTER INSERT ON payments BEGIN INSERT INTO audit_log(event) VALUES ('pay:' || NEW.id); END;",
      ];

      for (const badSql of tamperedTriggers) {
        const backup = buildValidP103BackupV3();
        backup.objects.triggers = [{ name: "trg_payments_insert", sql: badSql }];
        const db = new DatabaseSync(":memory:");
        const client = createSqliteLibsqlAdapter(db);
        try {
          await expect(
            runCutoverRestore({
              client,
              backup,
              preflight,
              dryRun: false,
              trustedTriggers: TEST_TRUSTED_TRIGGERS,
            })
          ).rejects.toThrow(/untrusted trigger/i);
          expect(client.executedSql).toEqual([]);
        } finally {
          client.close();
        }
      }

      // Literal/WHEN/CASE tampering on trg_payments_update_case
      const caseTampered = [
        // Changed WHEN threshold (10 vs 0)
        "CREATE TRIGGER trg_payments_update_case AFTER UPDATE OF amount ON payments FOR EACH ROW WHEN (NEW.amount > 10) BEGIN INSERT INTO audit_log(event) VALUES (CASE WHEN NEW.amount > 100 THEN 'big' ELSE 'small' END); UPDATE audit_log SET event = event || '!' WHERE id = last_insert_rowid(); END;",
        // Changed CASE literal ('huge' vs 'big')
        "CREATE TRIGGER trg_payments_update_case AFTER UPDATE OF amount ON payments FOR EACH ROW WHEN (NEW.amount > 0) BEGIN INSERT INTO audit_log(event) VALUES (CASE WHEN NEW.amount > 100 THEN 'huge' ELSE 'small' END); UPDATE audit_log SET event = event || '!' WHERE id = last_insert_rowid(); END;",
      ];

      for (const badSql of caseTampered) {
        const backup = buildValidP103BackupV3();
        backup.objects.triggers = [{ name: "trg_payments_update_case", sql: badSql }];
        const db = new DatabaseSync(":memory:");
        const client = createSqliteLibsqlAdapter(db);
        try {
          await expect(
            runCutoverRestore({
              client,
              backup,
              preflight,
              dryRun: false,
              trustedTriggers: TEST_TRUSTED_TRIGGERS,
            })
          ).rejects.toThrow(/untrusted trigger/i);
          expect(client.executedSql).toEqual([]);
        } finally {
          client.close();
        }
      }
    }, 15_000);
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
          trustedTriggers: TEST_TRUSTED_TRIGGERS,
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
          trustedTriggers: TEST_TRUSTED_TRIGGERS,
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
          trustedTriggers: TEST_TRUSTED_TRIGGERS,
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
          trustedTriggers: TEST_TRUSTED_TRIGGERS,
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
