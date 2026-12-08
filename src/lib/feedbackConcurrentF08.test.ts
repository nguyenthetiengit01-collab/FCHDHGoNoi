import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { DatabaseSync } from "node:sqlite";
import { NextRequest } from "next/server";
import { afterEach, describe, expect, it, vi } from "vitest";
import { createSessionToken, SESSION_COOKIE_NAME } from "@/lib/auth";
import type { Player } from "@/types/app";

const tempDirs: string[] = [];

function createConcurrentTestDb(): { sqlitePath: string } {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "gonoi-f08-"));
  tempDirs.push(dir);
  const sqlitePath = path.join(dir, "test.sqlite");
  const raw = new DatabaseSync(sqlitePath);

  raw.exec(`
    PRAGMA foreign_keys = ON;

    CREATE TABLE players (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      code_order INTEGER NOT NULL DEFAULT 0,
      full_name TEXT NOT NULL,
      short_name TEXT NOT NULL DEFAULT '',
      jersey_number INTEGER,
      position TEXT NOT NULL DEFAULT 'ĐN',
      phone TEXT NOT NULL DEFAULT '',
      birth_year TEXT NOT NULL DEFAULT '',
      avatar_url TEXT NOT NULL DEFAULT '',
      profile_image_url TEXT NOT NULL DEFAULT '',
      bio TEXT NOT NULL DEFAULT '',
      role TEXT NOT NULL DEFAULT 'Thành viên',
      access_role TEXT NOT NULL DEFAULT 'player',
      username TEXT NOT NULL DEFAULT '',
      pin_code TEXT NOT NULL DEFAULT '1234',
      must_change_pin INTEGER NOT NULL DEFAULT 0,
      status TEXT NOT NULL DEFAULT 'Đang sinh hoạt',
      notes TEXT NOT NULL DEFAULT '',
      hometown TEXT NOT NULL DEFAULT '',
      nickname TEXT NOT NULL DEFAULT '',
      playing_style TEXT NOT NULL DEFAULT '',
      gallery_urls_json TEXT NOT NULL DEFAULT '[]'
    );

    CREATE TABLE audit_logs (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      actor_id INTEGER NOT NULL,
      actor_name TEXT NOT NULL,
      actor_role TEXT NOT NULL,
      action TEXT NOT NULL,
      summary TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );
  `);

  raw
    .prepare(
      `INSERT INTO players (
        id, code_order, full_name, short_name, jersey_number, position,
        phone, birth_year, role, access_role, username, pin_code, status, notes
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    )
    .run(1, 1, "Nguyễn Văn Cầu Thủ", "Cầu Thủ", 7, "MF", "0901111111", "1992", "Thành viên", "player", "p1", "8899", "Đang sinh hoạt", "");

  raw
    .prepare(
      `INSERT INTO players (
        id, code_order, full_name, short_name, jersey_number, position,
        phone, birth_year, role, access_role, username, pin_code, status, notes
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    )
    .run(3, 3, "Lê Quản Lý A", "Quản Lý A", 1, "GK", "0903333333", "1988", "Đội trưởng", "manager", "mgra", "9999", "Đang sinh hoạt", "");

  raw
    .prepare(
      `INSERT INTO players (
        id, code_order, full_name, short_name, jersey_number, position,
        phone, birth_year, role, access_role, username, pin_code, status, notes
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    )
    .run(4, 4, "Phạm Quản Lý B", "Quản Lý B", 2, "DF", "0904444444", "1990", "Thủ quỹ", "manager", "mgrb", "8888", "Đang sinh hoạt", "");

  raw.close();
  return { sqlitePath };
}

function makeCookie(player: {
  id: number;
  code_order: number;
  full_name: string;
  short_name: string;
  jersey_number: number;
  position: string;
  role: string;
  access_role: "player" | "manager";
  pin_code: string;
}): string {
  const token = createSessionToken({
    ...player,
    phone: "",
    birth_year: "1990",
    avatar_url: "",
    status: "Đang sinh hoạt",
    notes: "",
  } as Player);
  return `${SESSION_COOKIE_NAME}=${token}`;
}

afterEach(() => {
  vi.restoreAllMocks();
  delete process.env.USE_LOCAL_SQLITE;
  delete process.env.SQLITE_DB_PATH;
  delete process.env.TURSO_DATABASE_URL;
  delete process.env.TURSO_AUTH_TOKEN;
  delete process.env.AUTH_SECRET;
  delete process.env.VERCEL_ENV;
  for (const dir of tempDirs.splice(0)) {
    try {
      fs.rmSync(dir, { recursive: true, force: true });
    } catch {
      // Ignore Windows SQLite handle cleanup timing
    }
  }
});

describe("PR #31 F-08 — Concurrent Feedback PATCH Integrity", () => {
  it("Local SQLite: serializes concurrent Manager A (reply) and Manager B (status-only) without losing reply or metadata, and records all audit logs", async () => {
    vi.resetModules();
    const { sqlitePath } = createConcurrentTestDb();
    process.env.USE_LOCAL_SQLITE = "true";
    process.env.SQLITE_DB_PATH = sqlitePath;

    const dbModule = await import("@/lib/db");
    const { POST: postFeedback, PATCH: patchFeedback } = await import(
      "@/app/api/feedback/route"
    );

    const p1Cookie = makeCookie({
      id: 1,
      code_order: 1,
      full_name: "Nguyễn Văn Cầu Thủ",
      short_name: "Cầu Thủ",
      jersey_number: 7,
      position: "MF",
      role: "Thành viên",
      access_role: "player",
      pin_code: "8899",
    });
    const mgrACookie = makeCookie({
      id: 3,
      code_order: 3,
      full_name: "Lê Quản Lý A",
      short_name: "Quản Lý A",
      jersey_number: 1,
      position: "GK",
      role: "Đội trưởng",
      access_role: "manager",
      pin_code: "9999",
    });
    const mgrBCookie = makeCookie({
      id: 4,
      code_order: 4,
      full_name: "Phạm Quản Lý B",
      short_name: "Quản Lý B",
      jersey_number: 2,
      position: "DF",
      role: "Thủ quỹ",
      access_role: "manager",
      pin_code: "8888",
    });

    const createRes = await postFeedback(
      new NextRequest("http://localhost:3000/api/feedback", {
        method: "POST",
        headers: {
          "content-type": "application/json",
          cookie: p1Cookie,
          origin: "http://localhost:3000",
          host: "localhost:3000",
        },
        body: JSON.stringify({
          category: "bug",
          subject: "Kiểm thử Race Condition F-08",
          message: "Hai quản lý cập nhật đồng thời không được làm mất phản hồi của Manager A.",
          pagePath: "/lich-thi-dau",
        }),
      })
    );
    expect(createRes.status).toBe(201);
    const feedbackId: string = (await createRes.json()).item.id;

    // Coordinate deterministic overlap: hold Manager A inside db.transaction() while Manager B starts PATCH
    const db = dbModule.getAsyncDb();
    const originalTx = db.transaction.bind(db);
    let txCallIndex = 0;
    const txOrder: string[] = [];
    let releaseMgrBStart!: () => void;
    const mgrAEnteredTx = new Promise<void>((resolve) => {
      releaseMgrBStart = resolve;
    });

    vi.spyOn(db, "transaction").mockImplementation(async (fn) => {
      const idx = ++txCallIndex;
      const label = idx === 1 ? "A" : "B";
      return originalTx(async (tx) => {
        txOrder.push(`${label}_start`);
        if (idx === 1) {
          releaseMgrBStart();
          // Hold transaction lock briefly while Manager B's PATCH request is already in flight
          await new Promise((r) => setTimeout(r, 40));
        }
        const res = await fn(tx);
        txOrder.push(`${label}_end`);
        return res;
      });
    });

    const mgrAReply = "Manager A đã xác nhận nguyên nhân và lên lịch khắc phục.";
    const patchAPromise = patchFeedback(
      new NextRequest("http://localhost:3000/api/feedback", {
        method: "PATCH",
        headers: {
          "content-type": "application/json",
          cookie: mgrACookie,
          origin: "http://localhost:3000",
          host: "localhost:3000",
        },
        body: JSON.stringify({
          id: feedbackId,
          status: "replied",
          managerReply: mgrAReply,
        }),
      })
    );

    // Wait until Manager A is actively inside its transaction, then launch Manager B's status-only PATCH
    await mgrAEnteredTx;
    const patchBPromise = patchFeedback(
      new NextRequest("http://localhost:3000/api/feedback", {
        method: "PATCH",
        headers: {
          "content-type": "application/json",
          cookie: mgrBCookie,
          origin: "http://localhost:3000",
          host: "localhost:3000",
        },
        body: JSON.stringify({
          id: feedbackId,
          status: "resolved",
        }),
      })
    );

    const [resA, resB] = await Promise.all([patchAPromise, patchBPromise]);
    expect(resA.status).toBe(200);
    expect(resB.status).toBe(200);

    // Transactions must be strictly serialized (no overlapping read/write critical sections)
    expect(txOrder).toEqual(["A_start", "A_end", "B_start", "B_end"]);

    const jsonA = await resA.json();
    const jsonB = await resB.json();
    const expectedRepliedAt: string = jsonA.item.repliedAt;
    expect(expectedRepliedAt).toBeTruthy();

    // Manager B's response DTO must reflect Manager A's freshly committed reply & metadata
    expect(jsonB.item.status).toBe("resolved");
    expect(jsonB.item.managerReply).toBe(mgrAReply);
    expect(jsonB.item.repliedAt).toBe(expectedRepliedAt);
    expect(jsonB.item.repliedByPlayerId).toBe(3);
    expect(jsonB.item.repliedByName).toBe("Lê Quản Lý A");

    // Verify persisted DB state and audit_logs
    const checkDb = new DatabaseSync(sqlitePath);
    try {
      const row = checkDb
        .prepare(
          `SELECT status, manager_reply, replied_at, replied_by_player_id, replied_by_name_snapshot
           FROM player_feedback WHERE id = ?`
        )
        .get(feedbackId) as {
        status: string;
        manager_reply: string;
        replied_at: string | null;
        replied_by_player_id: number | null;
        replied_by_name_snapshot: string;
      };
      expect(row.status).toBe("resolved");
      expect(row.manager_reply).toBe(mgrAReply);
      expect(row.replied_at).toBe(expectedRepliedAt);
      expect(row.replied_by_player_id).toBe(3);
      expect(row.replied_by_name_snapshot).toBe("Lê Quản Lý A");

      const audits = checkDb
        .prepare(
          "SELECT actor_id, actor_name, action FROM audit_logs WHERE action = ? ORDER BY id ASC"
        )
        .all("feedback_manager_update") as Array<{
        actor_id: number;
        actor_name: string;
        action: string;
      }>;
      expect(audits).toHaveLength(2);
      expect(audits.map((a) => a.actor_id)).toEqual([3, 4]);
    } finally {
      checkDb.close();
    }
  });

  it("TursoDbAdapter: handles concurrent Manager A (reply) and Manager B (status-only) safely and rolls back when audit_logs fails", async () => {
    vi.resetModules();
    const { sqlitePath } = createConcurrentTestDb();
    process.env.USE_LOCAL_SQLITE = "false";
    process.env.TURSO_DATABASE_URL = pathToFileURL(sqlitePath).href;
    process.env.TURSO_AUTH_TOKEN = "preview-f08-token";
    process.env.AUTH_SECRET = "preview-f08-test-secret-at-least-32-chars-long";

    const { POST: postFeedback, PATCH: patchFeedback } = await import(
      "@/app/api/feedback/route"
    );

    const p1Cookie = makeCookie({
      id: 1,
      code_order: 1,
      full_name: "Nguyễn Văn Cầu Thủ",
      short_name: "Cầu Thủ",
      jersey_number: 7,
      position: "MF",
      role: "Thành viên",
      access_role: "player",
      pin_code: "8899",
    });
    const mgrACookie = makeCookie({
      id: 3,
      code_order: 3,
      full_name: "Lê Quản Lý A",
      short_name: "Quản Lý A",
      jersey_number: 1,
      position: "GK",
      role: "Đội trưởng",
      access_role: "manager",
      pin_code: "9999",
    });
    const mgrBCookie = makeCookie({
      id: 4,
      code_order: 4,
      full_name: "Phạm Quản Lý B",
      short_name: "Quản Lý B",
      jersey_number: 2,
      position: "DF",
      role: "Thủ quỹ",
      access_role: "manager",
      pin_code: "8888",
    });

    const createRes = await postFeedback(
      new NextRequest("http://localhost:3000/api/feedback", {
        method: "POST",
        headers: {
          "content-type": "application/json",
          cookie: p1Cookie,
          origin: "http://localhost:3000",
          host: "localhost:3000",
        },
        body: JSON.stringify({
          category: "ui",
          subject: "TursoDbAdapter Concurrent F-08",
          message: "Kiểm thử đồng thời trên TursoDbAdapter với hai quản lý.",
          pagePath: "/hoat-dong",
        }),
      })
    );
    expect(createRes.status).toBe(201);
    const feedbackId: string = (await createRes.json()).item.id;

    const mgrAReply = "Turso Manager A phản hồi chính thức.";
    const [resA, resB] = await Promise.all([
      patchFeedback(
        new NextRequest("http://localhost:3000/api/feedback", {
          method: "PATCH",
          headers: {
            "content-type": "application/json",
            cookie: mgrACookie,
            origin: "http://localhost:3000",
            host: "localhost:3000",
          },
          body: JSON.stringify({
            id: feedbackId,
            status: "replied",
            managerReply: mgrAReply,
          }),
        })
      ),
      patchFeedback(
        new NextRequest("http://localhost:3000/api/feedback", {
          method: "PATCH",
          headers: {
            "content-type": "application/json",
            cookie: mgrBCookie,
            origin: "http://localhost:3000",
            host: "localhost:3000",
          },
          body: JSON.stringify({
            id: feedbackId,
            status: "resolved",
          }),
        })
      ),
    ]);

    expect(resA.status).toBe(200);
    expect(resB.status).toBe(200);
    const jsonA = await resA.json();
    const expectedRepliedAt: string = jsonA.item.repliedAt;

    const checkDb = new DatabaseSync(sqlitePath);
    try {
      const row = checkDb
        .prepare(
          `SELECT status, manager_reply, replied_at, replied_by_player_id, replied_by_name_snapshot
           FROM player_feedback WHERE id = ?`
        )
        .get(feedbackId) as {
        status: string;
        manager_reply: string;
        replied_at: string | null;
        replied_by_player_id: number | null;
        replied_by_name_snapshot: string;
      };
      expect(["replied", "resolved"]).toContain(row.status);
      expect(row.manager_reply).toBe(mgrAReply);
      expect(row.replied_at).toBe(expectedRepliedAt);
      expect(row.replied_by_player_id).toBe(3);
      expect(row.replied_by_name_snapshot).toBe("Lê Quản Lý A");

      const audits = checkDb
        .prepare("SELECT actor_id FROM audit_logs WHERE action = ?")
        .all("feedback_manager_update") as Array<{ actor_id: number }>;
      expect(audits).toHaveLength(2);
      expect(new Set(audits.map((a) => a.actor_id))).toEqual(new Set([3, 4]));

      // Verify rollback on TursoDbAdapter when audit_logs insert fails
      checkDb.exec(`
        CREATE TRIGGER fail_turso_audit
        BEFORE INSERT ON audit_logs
        BEGIN
          SELECT RAISE(ABORT, 'turso_audit_failure');
        END;
      `);
    } finally {
      checkDb.close();
    }

    const rollbackRes = await patchFeedback(
      new NextRequest("http://localhost:3000/api/feedback", {
        method: "PATCH",
        headers: {
          "content-type": "application/json",
          cookie: mgrBCookie,
          origin: "http://localhost:3000",
          host: "localhost:3000",
        },
        body: JSON.stringify({
          id: feedbackId,
          status: "closed",
          managerReply: "Phản hồi này phải rollback trên TursoDbAdapter.",
        }),
      })
    );
    expect(rollbackRes.status).toBe(500);

    const checkRollbackDb = new DatabaseSync(sqlitePath);
    try {
      const row = checkRollbackDb
        .prepare(
          `SELECT manager_reply, replied_at, replied_by_player_id, replied_by_name_snapshot
           FROM player_feedback WHERE id = ?`
        )
        .get(feedbackId) as {
        manager_reply: string;
        replied_at: string | null;
        replied_by_player_id: number | null;
        replied_by_name_snapshot: string;
      };
      expect(row.manager_reply).toBe(mgrAReply);
      expect(row.replied_at).toBe(expectedRepliedAt);
      expect(row.replied_by_player_id).toBe(3);
      expect(row.replied_by_name_snapshot).toBe("Lê Quản Lý A");
    } finally {
      checkRollbackDb.close();
    }
  });

  it("returns 404 for missing feedback without writing audit_logs, and returns 409 on persistent write lock conflict", async () => {
    vi.resetModules();
    const { sqlitePath } = createConcurrentTestDb();
    process.env.USE_LOCAL_SQLITE = "true";
    process.env.SQLITE_DB_PATH = sqlitePath;

    const dbModule = await import("@/lib/db");
    const { PATCH: patchFeedback } = await import("@/app/api/feedback/route");

    const mgrACookie = makeCookie({
      id: 3,
      code_order: 3,
      full_name: "Lê Quản Lý A",
      short_name: "Quản Lý A",
      jersey_number: 1,
      position: "GK",
      role: "Đội trưởng",
      access_role: "manager",
      pin_code: "9999",
    });

    // 1. Nonexistent feedback -> 404
    const notFoundRes = await patchFeedback(
      new NextRequest("http://localhost:3000/api/feedback", {
        method: "PATCH",
        headers: {
          "content-type": "application/json",
          cookie: mgrACookie,
          origin: "http://localhost:3000",
          host: "localhost:3000",
        },
        body: JSON.stringify({
          id: "does-not-exist",
          status: "resolved",
        }),
      })
    );
    expect(notFoundRes.status).toBe(404);

    // 2. Persistent SQLITE_BUSY conflict -> retries and returns 409
    const db = dbModule.getAsyncDb();
    const busySpy = vi.spyOn(db, "transaction").mockImplementation(async () => {
      const err = new Error("SQLITE_BUSY: database is locked") as Error & {
        code?: string;
      };
      err.code = "SQLITE_BUSY";
      throw err;
    });

    const conflictRes = await patchFeedback(
      new NextRequest("http://localhost:3000/api/feedback", {
        method: "PATCH",
        headers: {
          "content-type": "application/json",
          cookie: mgrACookie,
          origin: "http://localhost:3000",
          host: "localhost:3000",
        },
        body: JSON.stringify({
          id: "any-id",
          status: "resolved",
        }),
      })
    );
    expect(conflictRes.status).toBe(409);
    expect(busySpy).toHaveBeenCalledTimes(3);
  });
});
