#!/usr/bin/env node
/**
 * Read-only Source DB Schema & Constraint Preflight CLI for P1-03 Cutover (F-21-FR-04).
 * Uses SELECT and PRAGMA (table_info, index_list, index_info) ONLY — never executes DDL/DML.
 *
 * Identity Semantics:
 * - Pins exact Turso hostname via --expected-source-host (from Owner's trusted Source DB inventory).
 * - Checks optional --expected-source-host-label against the first hostname label; this is a
 *   hostname-derived label check, NOT an independent server-reported database-ID lookup.
 * - Never prints credentials or auth tokens; never falls back to local SQLite or Target DB.
 *
 * Usage (Turso Source DB — MUST use a dedicated Source --read-only token, NEVER Production RW):
 *   TURSO_DATABASE_URL="libsql://..." TURSO_AUTH_TOKEN="<dedicated-source-readonly-token>" \
 *     node scripts/p103-source-preflight.mjs \
 *       --expected-source-host <trusted-source-hostname> \
 *       [--expected-source-host-label <first-hostname-label>]
 *
 * Usage (Explicit Local SQLite file for rehearsal/testing only):
 *   node scripts/p103-source-preflight.mjs \
 *     --sqlite <absolute-path-to-sqlite> \
 *     --expected-sqlite-name <expected-filename-stem>
 */
import fs from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { createClient } from "@libsql/client";
import { evaluateSourceSchemaPreflight } from "./lib/source-schema.mjs";

export function parsePreflightArgs(argv) {
  let expectedSourceHost = "";
  let expectedSourceHostLabel = "";
  let expectedSqliteName = "";
  let sqlitePath = "";

  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === "--expected-source-host" && i + 1 < argv.length) {
      expectedSourceHost = argv[++i].trim();
    } else if (
      (arg === "--expected-source-host-label" || arg === "--expected-source-db") &&
      i + 1 < argv.length
    ) {
      const val = argv[++i].trim();
      expectedSourceHostLabel = val;
      if (!expectedSqliteName) expectedSqliteName = val;
    } else if (arg === "--expected-sqlite-name" && i + 1 < argv.length) {
      expectedSqliteName = argv[++i].trim();
    } else if (arg === "--sqlite" && i + 1 < argv.length) {
      sqlitePath = argv[++i].trim();
    } else if (arg === "--help" || arg === "-h") {
      return { help: true };
    } else {
      throw new Error(`Unsupported argument: ${arg}`);
    }
  }

  return {
    help: false,
    expectedSourceHost,
    expectedSourceHostLabel,
    expectedSqliteName,
    sqlitePath,
  };
}

export function validateSourceIdentity({
  url,
  token,
  expectedSourceHost,
  expectedSourceHostLabel,
  expectedSqliteName,
  sqlitePath,
}) {
  if (sqlitePath) {
    if (!path.isAbsolute(sqlitePath)) {
      throw new Error("--sqlite path must be absolute.");
    }
    if (!fs.existsSync(sqlitePath)) {
      throw new Error("Specified --sqlite database file does not exist.");
    }
    if (!expectedSqliteName) {
      throw new Error("--expected-sqlite-name is required in --sqlite mode.");
    }
    const baseStem = path.basename(sqlitePath, path.extname(sqlitePath));
    if (baseStem !== expectedSqliteName) {
      throw new Error(
        `Source SQLite filename mismatch: expected "${expectedSqliteName}", got "${baseStem}".`
      );
    }
    return {
      mode: "sqlite",
      safeIdentity: {
        type: "sqlite",
        fileStem: baseStem,
        path: sqlitePath,
        identitySemantics: "Local SQLite file stem check (non-production test/rehearsal only).",
      },
    };
  }

  const cleanUrl = typeof url === "string" ? url.trim() : "";
  const cleanToken = typeof token === "string" ? token.trim() : "";
  if (!cleanUrl || !cleanToken) {
    throw new Error(
      "Explicit TURSO_DATABASE_URL and TURSO_AUTH_TOKEN are required (no silent fallback)."
    );
  }
  if (!expectedSourceHost) {
    throw new Error(
      "--expected-source-host (from Owner's trusted Source DB inventory) is required for Turso preflight."
    );
  }

  let parsed;
  try {
    parsed = new URL(cleanUrl);
  } catch {
    throw new Error("Invalid TURSO_DATABASE_URL format.");
  }

  if (parsed.protocol !== "libsql:" && parsed.protocol !== "https:") {
    throw new Error(`Unsupported Turso protocol "${parsed.protocol}". Expected libsql: or https:.`);
  }
  if (parsed.username || parsed.password) {
    throw new Error("TURSO_DATABASE_URL must not embed credentials.");
  }
  if (parsed.search || parsed.hash || (parsed.pathname && parsed.pathname !== "/")) {
    throw new Error("TURSO_DATABASE_URL must not contain paths, query params, or fragments.");
  }
  if (parsed.port) {
    throw new Error("TURSO_DATABASE_URL must not specify an explicit port.");
  }

  const actualHost = parsed.hostname.toLowerCase();
  if (actualHost !== expectedSourceHost.toLowerCase()) {
    throw new Error(
      `Source DB host mismatch: expected "${expectedSourceHost.toLowerCase()}", got "${actualHost}".`
    );
  }
  const hostFirstLabel = actualHost.split(".")[0] || "";
  if (
    expectedSourceHostLabel &&
    hostFirstLabel !== expectedSourceHostLabel.toLowerCase()
  ) {
    throw new Error(
      `Source DB hostname first-label mismatch: expected "${expectedSourceHostLabel.toLowerCase()}", got "${hostFirstLabel}".`
    );
  }

  return {
    mode: "turso",
    url: `${parsed.protocol}//${actualHost}`,
    token: cleanToken,
    safeIdentity: {
      type: "turso",
      pinnedHost: actualHost,
      hostFirstLabel,
      identitySemantics:
        "Exact TLS/libsql hostname pinning and first hostname label check; not an independent server-reported database-ID lookup.",
    },
  };
}

function toErrorMessage(err) {
  return err instanceof Error ? err.message : String(err);
}

export async function runSourcePreflightCli(
  argv = process.argv.slice(2),
  env = process.env,
  deps = {}
) {
  const createClientImpl =
    typeof deps.createClientImpl === "function" ? deps.createClientImpl : createClient;
  const args = parsePreflightArgs(argv);
  if (args.help) {
    return {
      exitCode: 0,
      output: {
        usage:
          "TURSO_DATABASE_URL=... TURSO_AUTH_TOKEN=... node scripts/p103-source-preflight.mjs --expected-source-host <host> [--expected-source-host-label <label>]",
      },
    };
  }

  const target = validateSourceIdentity({
    url: env.TURSO_DATABASE_URL,
    token: env.TURSO_AUTH_TOKEN,
    expectedSourceHost: args.expectedSourceHost,
    expectedSourceHostLabel: args.expectedSourceHostLabel,
    expectedSqliteName: args.expectedSqliteName,
    sqlitePath: args.sqlitePath,
  });

  if (target.mode === "sqlite") {
    const { DatabaseSync } = await import("node:sqlite");
    const db = new DatabaseSync(target.safeIdentity.path, { readOnly: true });
    let result = null;
    let primaryError = null;
    let clientClosed = false;
    const cleanupErrors = [];
    try {
      result = await evaluateSourceSchemaPreflight(async (sql) => db.prepare(sql).all());
    } catch (err) {
      primaryError = {
        category: "QUERY_EXECUTION_ERROR",
        message: toErrorMessage(err),
      };
    } finally {
      try {
        db.close();
        clientClosed = true;
      } catch (err) {
        clientClosed = false;
        cleanupErrors.push({
          resource: "client",
          message: toErrorMessage(err),
        });
      }
    }

    const cleanup = {
      txClosed: false,
      clientClosed,
      errors: cleanupErrors,
    };

    if (primaryError) {
      return {
        exitCode: 1,
        output: {
          ok: false,
          decision: "BLOCKED",
          errorCategory: primaryError.category,
          identity: target.safeIdentity,
          primaryError,
          error: primaryError.message,
          cleanup,
        },
      };
    }

    if (cleanupErrors.length > 0) {
      return {
        exitCode: 1,
        output: {
          ok: false,
          decision: "BLOCKED",
          errorCategory: "CLEANUP_ERROR",
          identity: target.safeIdentity,
          schemaResult: result,
          error: `Resource cleanup failed (${cleanupErrors.map((e) => `${e.resource}: ${e.message}`).join("; ")}).`,
          cleanup,
        },
      };
    }

    return {
      exitCode: result.ok ? 0 : 1,
      output: {
        identity: target.safeIdentity,
        ...result,
        ...(result.ok ? {} : { errorCategory: "SCHEMA_INCOMPLETE" }),
        cleanup,
      },
    };
  }

  const client = createClientImpl({ url: target.url, authToken: target.token });
  let tx = null;
  let result = null;
  let primaryError = null;
  let txClosed = false;
  let clientClosed = false;
  const cleanupErrors = [];

  try {
    try {
      tx = await client.transaction("read");
    } catch (err) {
      primaryError = {
        category: "TRANSACTION_OPEN_ERROR",
        message: toErrorMessage(err),
      };
    }

    if (!primaryError && tx) {
      try {
        result = await evaluateSourceSchemaPreflight(async (sql) => {
          const res = await tx.execute(sql);
          return res.rows;
        });
      } catch (err) {
        primaryError = {
          category: "QUERY_EXECUTION_ERROR",
          message: toErrorMessage(err),
        };
      }
    }
  } finally {
    if (tx) {
      try {
        await Promise.resolve(tx.close());
        txClosed = true;
      } catch (err) {
        txClosed = false;
        cleanupErrors.push({
          resource: "tx",
          message: toErrorMessage(err),
        });
      }
    }

    if (client && typeof client.close === "function") {
      try {
        await Promise.resolve(client.close());
        clientClosed = true;
      } catch (err) {
        clientClosed = false;
        cleanupErrors.push({
          resource: "client",
          message: toErrorMessage(err),
        });
      }
    } else {
      cleanupErrors.push({
        resource: "client",
        message: "LibSQL client does not expose a close() method.",
      });
    }
  }

  const cleanup = {
    txClosed,
    clientClosed,
    errors: cleanupErrors,
  };

  if (primaryError) {
    return {
      exitCode: 1,
      output: {
        ok: false,
        decision: "BLOCKED",
        errorCategory: primaryError.category,
        identity: target.safeIdentity,
        primaryError,
        error: primaryError.message,
        cleanup,
      },
    };
  }

  if (cleanupErrors.length > 0) {
    return {
      exitCode: 1,
      output: {
        ok: false,
        decision: "BLOCKED",
        errorCategory: "CLEANUP_ERROR",
        identity: target.safeIdentity,
        schemaResult: result,
        error: `Resource cleanup failed (${cleanupErrors.map((e) => `${e.resource}: ${e.message}`).join("; ")}).`,
        cleanup,
      },
    };
  }

  return {
    exitCode: result.ok ? 0 : 1,
    output: {
      identity: target.safeIdentity,
      ...result,
      ...(result.ok ? {} : { errorCategory: "SCHEMA_INCOMPLETE" }),
      cleanup,
    },
  };
}

const isMain =
  process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href;

if (isMain) {
  runSourcePreflightCli()
    .then(({ exitCode, output }) => {
      console.log(JSON.stringify(output, null, 2));
      process.exit(exitCode);
    })
    .catch((err) => {
      console.error(
        JSON.stringify(
          {
            ok: false,
            decision: "BLOCKED",
            errorCategory: "IDENTITY_OR_CONFIG_ERROR",
            error: toErrorMessage(err),
          },
          null,
          2
        )
      );
      process.exit(1);
    });
}
