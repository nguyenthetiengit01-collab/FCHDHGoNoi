import { NextResponse } from "next/server";
import type { AsyncDb } from "./db";
import { isCutoverWriteFrozen } from "./cutoverFreeze";
import {
  CUTOVER_REQUIRED_SOURCE_SCHEMA,
  CUTOVER_REQUIRED_UNIQUE_CONSTRAINTS,
  evaluateSourceSchemaPreflight,
} from "../../scripts/lib/source-schema.mjs";

export interface SourceSchemaPreflightResult {
  ok: boolean;
  decision: "GO" | "NO-GO";
  checkedTables: string[];
  missingTables: string[];
  missingColumns: Record<string, string[]>;
  missingConstraints: Record<string, string[][]>;
  reason?: string;
}

export { CUTOVER_REQUIRED_SOURCE_SCHEMA, CUTOVER_REQUIRED_UNIQUE_CONSTRAINTS };

/**
 * Read-only Source DB schema & constraint preflight prior to Stage 1 Write Freeze.
 * Uses only SELECT / PRAGMA (table_info, index_list, index_info) — never DDL/DML.
 */
export async function runCutoverSourceSchemaPreflight(
  db: Pick<AsyncDb, "query">
): Promise<SourceSchemaPreflightResult> {
  return evaluateSourceSchemaPreflight((sql: string) =>
    db.query(sql)
  ) as Promise<SourceSchemaPreflightResult>;
}

export function isMissingSchemaError(error: unknown): boolean {
  const msg = error instanceof Error ? error.message : String(error ?? "");
  return /no such (table|column):/i.test(msg);
}

export function createCutoverSchemaErrorResponse(
  error: unknown,
  code = "SOURCE_SCHEMA_REQUIRED",
  message = "Schema cơ sở dữ liệu chưa đầy đủ trong chế độ khóa ghi; từ chối trả dữ liệu giả."
): NextResponse | null {
  if (!isCutoverWriteFrozen() || !isMissingSchemaError(error)) {
    return null;
  }
  return NextResponse.json(
    { error: message, code },
    {
      status: 503,
      headers: {
        "Cache-Control": "no-store, no-cache, must-revalidate",
      },
    }
  );
}
