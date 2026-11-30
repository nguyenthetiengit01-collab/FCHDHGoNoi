import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterAll } from "vitest";

const baseTempRoot =
  process.env.VITEST_DB_BASE_ROOT?.trim() || path.join(os.tmpdir(), "fcgonoi-vitest-db");
const workerId = process.env.VITEST_POOL_ID || `${process.pid}`;
const workerDbDir = path.join(
  baseTempRoot,
  `worker-${workerId}-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`
);

fs.mkdirSync(workerDbDir, { recursive: true });

const isolatedDbPath = path.join(workerDbDir, "vitest-isolated.sqlite");
process.env.VITEST_DB_BASE_ROOT = baseTempRoot;
process.env.VITEST_DB_ROOT = workerDbDir;
process.env.USE_LOCAL_SQLITE = "true";
process.env.SQLITE_DB_PATH = isolatedDbPath;

afterAll(async () => {
  try {
    const dbMod = await import("../src/lib/db");
    if (typeof dbMod.closeDb === "function") {
      dbMod.closeDb();
    }
  } catch {
    // ignore if db module was not loaded
  }
  try {
    fs.rmSync(workerDbDir, { recursive: true, force: true });
  } catch {
    // best-effort temp cleanup
  }
});
