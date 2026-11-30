import fs from "node:fs";
import path from "node:path";
import os from "node:os";
import { describe, it, expect, afterEach, vi } from "vitest";
import {
  closeDb,
  getAsyncDb,
  getDb,
  resolveDatabaseMode,
  resolveLocalSqliteQaPath,
  resolveTursoConfig,
} from "./db";

const REPO_ROOT = path.resolve(process.cwd());
const OUTSIDE_QA_DB = path.resolve(
  os.tmpdir(),
  "FCHDHGoNoi-QA-Test",
  "gonoifc.qa.sqlite"
);

const ORIGINAL_ENV = { ...process.env };

afterEach(() => {
  for (const key of Object.keys(process.env)) {
    if (!(key in ORIGINAL_ENV)) {
      delete process.env[key];
    }
  }
  Object.assign(process.env, ORIGINAL_ENV);
});

describe("Phase 3.6.3A.1 – Safe Local SQLite QA Mode", () => {
  it("TEST 1: selects Local SQLite QA adapter in development when USE_LOCAL_SQLITE=true and SQLITE_DB_PATH is valid outside repo", () => {
    const env: NodeJS.ProcessEnv = {
      NODE_ENV: "development",
      USE_LOCAL_SQLITE: "true",
      SQLITE_DB_PATH: OUTSIDE_QA_DB,
    };

    expect(resolveLocalSqliteQaPath(env, REPO_ROOT)).toBe(OUTSIDE_QA_DB);
    expect(resolveTursoConfig(env)).toBeNull();
    expect(resolveDatabaseMode(env, REPO_ROOT)).toEqual({
      adapter: "local-sqlite-qa",
      dbPath: OUTSIDE_QA_DB,
    });
  });

  it("TEST 2: Local QA Mode takes precedence over TURSO_DATABASE_URL and TURSO_AUTH_TOKEN (.env.local simulation)", () => {
    const env: NodeJS.ProcessEnv = {
      NODE_ENV: "development",
      USE_LOCAL_SQLITE: "true",
      SQLITE_DB_PATH: OUTSIDE_QA_DB,
      TURSO_DATABASE_URL: "libsql://example-dummy-db.turso.io",
      TURSO_AUTH_TOKEN: "dummy-token-not-real",
    };

    expect(resolveTursoConfig(env)).toBeNull();
    expect(resolveDatabaseMode(env, REPO_ROOT)).toEqual({
      adapter: "local-sqlite-qa",
      dbPath: OUTSIDE_QA_DB,
    });
  });

  it("TEST 3: rejects USE_LOCAL_SQLITE=true in production", () => {
    const env: NodeJS.ProcessEnv = {
      NODE_ENV: "production",
      USE_LOCAL_SQLITE: "true",
      SQLITE_DB_PATH: OUTSIDE_QA_DB,
    };

    expect(() => resolveLocalSqliteQaPath(env, REPO_ROOT)).toThrow(
      /forbidden in production/i
    );
    expect(() => resolveTursoConfig(env)).toThrow(/forbidden in production/i);
    expect(() => resolveDatabaseMode(env, REPO_ROOT)).toThrow(
      /forbidden in production/i
    );
  });

  it("TEST 4: rejects USE_LOCAL_SQLITE=true on Vercel", () => {
    const env: NodeJS.ProcessEnv = {
      NODE_ENV: "development",
      VERCEL: "1",
      USE_LOCAL_SQLITE: "true",
      SQLITE_DB_PATH: OUTSIDE_QA_DB,
    };

    expect(() => resolveLocalSqliteQaPath(env, REPO_ROOT)).toThrow(
      /forbidden on Vercel/i
    );
    expect(() => resolveDatabaseMode(env, REPO_ROOT)).toThrow(
      /forbidden on Vercel/i
    );
  });

  it("TEST 5: rejects USE_LOCAL_SQLITE=true when SQLITE_DB_PATH is missing without falling back", () => {
    const env: NodeJS.ProcessEnv = {
      NODE_ENV: "development",
      USE_LOCAL_SQLITE: "true",
      TURSO_DATABASE_URL: "libsql://example-dummy-db.turso.io",
      TURSO_AUTH_TOKEN: "dummy-token-not-real",
    };

    expect(() => resolveLocalSqliteQaPath(env, REPO_ROOT)).toThrow(
      /SQLITE_DB_PATH is required/i
    );
    expect(() => resolveTursoConfig(env)).toThrow(/SQLITE_DB_PATH is required/i);
    expect(() => resolveDatabaseMode(env, REPO_ROOT)).toThrow(
      /SQLITE_DB_PATH is required/i
    );
  });

  it("TEST 6: rejects relative SQLITE_DB_PATH", () => {
    const env: NodeJS.ProcessEnv = {
      NODE_ENV: "development",
      USE_LOCAL_SQLITE: "true",
      SQLITE_DB_PATH: "qa-db/gonoifc.qa.sqlite",
    };

    expect(() => resolveLocalSqliteQaPath(env, REPO_ROOT)).toThrow(
      /must be an absolute path/i
    );
    expect(() => resolveDatabaseMode(env, REPO_ROOT)).toThrow(
      /must be an absolute path/i
    );
  });

  it("TEST 7: rejects SQLITE_DB_PATH pointing to default data/gonoifc.sqlite", () => {
    const defaultDb = path.resolve(REPO_ROOT, "data", "gonoifc.sqlite");
    const env: NodeJS.ProcessEnv = {
      NODE_ENV: "development",
      USE_LOCAL_SQLITE: "true",
      SQLITE_DB_PATH: defaultDb,
    };

    expect(() => resolveLocalSqliteQaPath(env, REPO_ROOT)).toThrow(
      /must not point to the default local database/i
    );
    expect(() => resolveDatabaseMode(env, REPO_ROOT)).toThrow(
      /must not point to the default local database/i
    );
  });

  it("TEST 8: rejects SQLITE_DB_PATH located inside the repository directory", () => {
    const insideRepoPath = path.resolve(REPO_ROOT, "data", "gonoifc.qa.sqlite");
    const env: NodeJS.ProcessEnv = {
      NODE_ENV: "development",
      USE_LOCAL_SQLITE: "true",
      SQLITE_DB_PATH: insideRepoPath,
    };

    expect(() => resolveLocalSqliteQaPath(env, REPO_ROOT)).toThrow(
      /must be outside the repository directory/i
    );
    expect(() => resolveDatabaseMode(env, REPO_ROOT)).toThrow(
      /must be outside the repository directory/i
    );
  });

  it("TEST 9: preserves Turso selection when QA Mode is not enabled and Turso credentials are configured", () => {
    const env: NodeJS.ProcessEnv = {
      NODE_ENV: "development",
      TURSO_DATABASE_URL: "libsql://example-dummy-db.turso.io",
      TURSO_AUTH_TOKEN: "dummy-token-not-real",
    };

    expect(resolveLocalSqliteQaPath(env, REPO_ROOT)).toBeNull();
    expect(resolveTursoConfig(env)).toEqual({
      url: "libsql://example-dummy-db.turso.io",
      authToken: "dummy-token-not-real",
    });
    expect(resolveDatabaseMode(env, REPO_ROOT)).toEqual({
      adapter: "turso",
      url: "libsql://example-dummy-db.turso.io",
      authToken: "dummy-token-not-real",
    });
  });

  it("TEST 10: preserves default Local SQLite behavior and path when QA Mode is not enabled and no Turso credentials exist", () => {
    const env: NodeJS.ProcessEnv = {
      NODE_ENV: "development",
    };

    expect(resolveLocalSqliteQaPath(env, REPO_ROOT)).toBeNull();
    expect(resolveTursoConfig(env)).toBeNull();
    expect(resolveDatabaseMode(env, REPO_ROOT)).toEqual({
      adapter: "local-sqlite-default",
      dbPath: path.join(REPO_ROOT, "data", "gonoifc.sqlite"),
    });
  });

  it("TEST 11 (Isolation D.1): NODE_ENV=test without SQLITE_DB_PATH fails closed and never selects DB_PATH", () => {
    const env: NodeJS.ProcessEnv = {
      NODE_ENV: "test",
    };
    expect(() => resolveDatabaseMode(env, REPO_ROOT)).toThrow(/Test isolation error/i);
  });

  it("TEST 12 (Isolation D.2): NODE_ENV=test with USE_LOCAL_SQLITE=true and SQLITE_DB_PATH in TEMP VITEST_DB_ROOT selects isolated test DB", () => {
    const env: NodeJS.ProcessEnv = {
      NODE_ENV: "test",
      USE_LOCAL_SQLITE: "true",
      VITEST_DB_ROOT: path.resolve(os.tmpdir(), "FCHDHGoNoi-QA-Test"),
      SQLITE_DB_PATH: OUTSIDE_QA_DB,
    };
    expect(resolveDatabaseMode(env, REPO_ROOT)).toEqual({
      adapter: "local-sqlite-qa",
      dbPath: OUTSIDE_QA_DB,
    });
  });

  it("TEST 13 (Isolation D.3): NODE_ENV=test refuses to open data/gonoifc.sqlite via getDb()", () => {
    const defaultRepoDb = path.resolve(REPO_ROOT, "data", "gonoifc.sqlite");
    closeDb();
    expect(() => getDb(defaultRepoDb)).toThrow(/refusing to open repository database path/i);
  });

  it("TEST 14 (Isolation D.4): internal getDb() uses isolated TEMP database from vitest.setup.ts, never data/gonoifc.sqlite", () => {
    closeDb();
    const db = getDb();
    const rows = db.prepare("PRAGMA database_list").all() as Array<{ name: string; file: string }>;
    const mainFile = path.resolve(rows.find((r) => r.name === "main")?.file || "");
    const defaultRepoDb = path.resolve(REPO_ROOT, "data", "gonoifc.sqlite");
    expect(mainFile).not.toBe(defaultRepoDb);
    expect(mainFile.startsWith(path.resolve(os.tmpdir()))).toBe(true);
    closeDb();
  });

  it("TEST 15 (Isolation D.5): isolation remains intact across vi.resetModules() and fresh dynamic imports", async () => {
    closeDb();
    vi.resetModules();
    const freshDbMod = await import("./db");
    const db = freshDbMod.getDb();
    const rows = db.prepare("PRAGMA database_list").all() as Array<{ name: string; file: string }>;
    const mainFile = path.resolve(rows.find((r) => r.name === "main")?.file || "");
    const defaultRepoDb = path.resolve(REPO_ROOT, "data", "gonoifc.sqlite");
    expect(mainFile).not.toBe(defaultRepoDb);
    expect(mainFile.startsWith(path.resolve(os.tmpdir()))).toBe(true);
    freshDbMod.closeDb();
  });

  it("TEST 16 (Hardening 2.4.4 D.1): rejects customDbPath outside VITEST_DB_ROOT even when outside repository", () => {
    closeDb();
    const outsideVitestRootDb = path.resolve(
      os.tmpdir(),
      `outside-vitest-root-${Date.now()}.sqlite`
    );
    expect(() => getDb(outsideVitestRootDb)).toThrow(/must be inside VITEST_DB_ROOT/i);
  });

  it("TEST 17 (Hardening 2.4.4 D.2): accepts customDbPath inside VITEST_DB_ROOT", () => {
    closeDb();
    const vitestRoot = process.env.VITEST_DB_ROOT!;
    const validCustomDb = path.join(vitestRoot, `custom-valid-${Date.now()}.sqlite`);
    try {
      const db = getDb(validCustomDb);
      const rows = db.prepare("PRAGMA database_list").all() as Array<{ name: string; file: string }>;
      const mainFile = path.resolve(rows.find((r) => r.name === "main")?.file || "");
      expect(mainFile.toLowerCase()).toBe(path.resolve(validCustomDb).toLowerCase());
    } finally {
      closeDb();
      fs.rmSync(validCustomDb, { force: true });
    }
  });

  it("TEST 18 (Hardening 2.4.4 D.3): rejects symlink/junction inside VITEST_DB_ROOT pointing into repository DB", () => {
    closeDb();
    const vitestRoot = process.env.VITEST_DB_ROOT!;
    const junctionDir = path.join(vitestRoot, `repo-junction-${Date.now()}`);
    const repoDataDir = path.resolve(REPO_ROOT, "data");
    let linkCreated = false;
    try {
      fs.symlinkSync(repoDataDir, junctionDir, process.platform === "win32" ? "junction" : "dir");
      linkCreated = true;
    } catch {
      // Skip assertion only if OS policy blocks symlink/junction creation
    }
    if (linkCreated) {
      try {
        const sneakyPath = path.join(junctionDir, "gonoifc.sqlite");
        expect(() => getDb(sneakyPath)).toThrow(/refusing to open repository database path/i);
      } finally {
        fs.rmSync(junctionDir, { recursive: true, force: true });
      }
    }
  });

  it("TEST 19 (Hardening 2.4.4 D.4): opening valid DB then calling getDb(repo DB) rejects even when singleton exists", () => {
    closeDb();
    const validDb = getDb();
    expect(validDb).toBeTruthy();
    const defaultRepoDb = path.resolve(REPO_ROOT, "data", "gonoifc.sqlite");
    expect(() => getDb(defaultRepoDb)).toThrow(/refusing to open repository database path/i);
    closeDb();
  });

  it("TEST 20 (Hardening 2.4.4 D.5): open DB A -> closeDb() -> switch to DB B -> getAsyncDb() connects to DB B", async () => {
    closeDb();
    const vitestRoot = process.env.VITEST_DB_ROOT!;
    const dbPathA = path.join(vitestRoot, `switch-a-${Date.now()}.sqlite`);
    const dbPathB = path.join(vitestRoot, `switch-b-${Date.now()}.sqlite`);
    try {
      process.env.USE_LOCAL_SQLITE = "true";
      process.env.SQLITE_DB_PATH = dbPathA;
      const asyncA = getAsyncDb();
      const rowsA = await asyncA.query<{ name: string; file: string }>("PRAGMA database_list");
      const fileA = path.resolve(rowsA.find((r) => r.name === "main")?.file || "");
      expect(fileA.toLowerCase()).toBe(path.resolve(dbPathA).toLowerCase());

      closeDb();

      process.env.SQLITE_DB_PATH = dbPathB;
      const asyncB = getAsyncDb();
      const rowsB = await asyncB.query<{ name: string; file: string }>("PRAGMA database_list");
      const fileB = path.resolve(rowsB.find((r) => r.name === "main")?.file || "");
      expect(fileB.toLowerCase()).toBe(path.resolve(dbPathB).toLowerCase());
      expect(fileB.toLowerCase()).not.toBe(fileA.toLowerCase());
    } finally {
      closeDb();
      fs.rmSync(dbPathA, { force: true });
      fs.rmSync(dbPathB, { force: true });
    }
  });

  it("TEST 21 (Hardening 2.4.4 D.6): VITEST=true with NODE_ENV=development still fails closed when SQLITE_DB_PATH is missing", () => {
    const env: NodeJS.ProcessEnv = {
      NODE_ENV: "development",
      VITEST: "true",
    };
    expect(() => resolveDatabaseMode(env, REPO_ROOT)).toThrow(/Test isolation error/i);
  });
});

