import { readFileSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
import { NextRequest } from "next/server";
import { expect, it, vi } from "vitest";
import { LocalSqliteAdapter, initQaDatabaseSchema } from "./db";
import { buildPublicFinancialReport, getPublicFinancialReportData } from "./publicFinancialReport";
import { GET as activities } from "@/app/api/public/activities/route";
import { GET } from "@/app/api/public/financial-report/route";

const context = vi.hoisted(() => ({ db: null as LocalSqliteAdapter | null }));
vi.mock("@/lib/db", async importOriginal => ({
  ...await importOriginal<typeof import("@/lib/db")>(),
  getAsyncDb: () => context.db,
}));

it("returns the same public totals as individual payments for every filter", async () => {
  const db = new DatabaseSync(":memory:");
  context.db = new LocalSqliteAdapter(db);
  try {
    initQaDatabaseSchema(db);
    const count = process.env.QA_SCALE === "large" ? 1000 : 24;
    db.exec(`
      WITH RECURSIVE n(i) AS (VALUES(1) UNION ALL SELECT i+1 FROM n WHERE i<60)
      INSERT INTO players(id,code_order,full_name,short_name,username)
      SELECT i,i,'QA'||i,'QA'||i,'qa'||i FROM n;
      WITH RECURSIVE n(i) AS (VALUES(1) UNION ALL SELECT i+1 FROM n WHERE i<${count})
      INSERT INTO matches(id,match_number,label,match_date,opponent)
      SELECT i,i,'QA',date('2025-01-01','+'||i||' days'),'QA' FROM n;
      WITH RECURSIVE n(i) AS (VALUES(1) UNION ALL SELECT i+1 FROM n WHERE i<60)
      INSERT INTO match_attendances(match_id,player_id,paid,attended,amount)
      SELECT m.id,i,i%3<>0,i%2,CASE WHEN i=1 THEN 0 ELSE 50000+i END FROM matches m CROSS JOIN n;
    `);
    const raw = await context.db.query<{match_id:number;paid:number;attended:number;amount:number}>(
      "SELECT match_id, paid, attended, amount FROM match_attendances"
    );
    const data = await getPublicFinancialReportData();
    expect(data.attendances).toHaveLength(count * 2);
    const migration = readFileSync("scripts/migrations/phase33-query-indexes.sql", "utf8");
    const indexes = db.prepare("SELECT name, sql FROM sqlite_master WHERE type='index' ORDER BY name");
    const before = indexes.all();
    for (const [, name] of migration.matchAll(/IF NOT EXISTS (idx_\w+)/g)) {
      db.exec("DROP INDEX " + name);
    }
    db.exec(migration);
    db.exec(migration);
    expect(indexes.all()).toEqual(before);
    expect(db.prepare("SELECT count(*) AS n FROM match_attendances").get()?.n).toBe(raw.length);
    const plan = db.prepare(
      "EXPLAIN QUERY PLAN SELECT match_id, paid, attended, SUM(amount) FROM match_attendances WHERE paid <> 0 GROUP BY match_id, paid, attended"
    ).all();
    expect(plan.map(row => row.detail).join(" ")).toContain("idx_attendance_receipts");
    const now = new Date("2026-06-01T00:00:00Z");
    for (const filter of [{}, {year:"2025"}, {month:"2025-01"}, {month:"2024-12"}]) {
      expect(buildPublicFinancialReport(data, { ...filter, now })).toEqual(
        buildPublicFinancialReport({ ...data, attendances:raw }, { ...filter, now })
      );
    }
    if (count === 1000) {
      const times = [];
      const req = new NextRequest("http://localhost/api/public/financial-report?year=2025");
      for (let i = 0; i < 12; i++) {
        const start = performance.now();
        const response = await GET(req);
        expect(response.status).toBe(200);
        await response.json();
        if (i > 0) times.push(performance.now() - start);
      }
      console.log("REPORT_BENCH", {rows:data.attendances.length, medianMs:times.sort((a,b)=>a-b)[5]});
    }
  } finally {
    context.db = null;
    db.close();
  }
}, 30000);

it("paginates posts with tied dates without an extra empty page", async () => {
  const db = new DatabaseSync(":memory:");
  context.db = new LocalSqliteAdapter(db);
  try {
    initQaDatabaseSchema(db);
    db.exec(`INSERT INTO club_posts(id,title,slug,published_date,featured_image)
      VALUES ('a','A','a','2025-01-01',''), ('b','B','b','2025-01-01','')`);
    for (const [offset, id, more] of [[0, "b", true], [1, "a", false]] as const) {
      const response = await activities(new NextRequest(
        "http://localhost/api/public/activities?archive=1&limit=1&offset=" + offset
      ));
      expect(await response.json()).toMatchObject({ posts: [{ id }], more });
    }
  } finally {
    context.db = null;
    db.close();
  }
});
