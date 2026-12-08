import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { DatabaseSync } from "node:sqlite";
import { NextRequest } from "next/server";
import { afterEach, describe, expect, it, vi } from "vitest";
import * as XLSX from "xlsx";
import { createSessionToken, SESSION_COOKIE_NAME } from "@/lib/auth";
import type { Player } from "@/types/app";

const tempDirs: string[] = [];

function createFullSchemaTestDb(options?: { withLegacyCascade?: boolean }): {
  sqlitePath: string;
} {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "gonoi-f05-f07-"));
  tempDirs.push(dir);
  const sqlitePath = path.join(dir, "test.sqlite");
  const raw = new DatabaseSync(sqlitePath);

  raw.exec(`
    PRAGMA foreign_keys = ON;

    CREATE TABLE team_settings (
      id INTEGER PRIMARY KEY CHECK (id = 1),
      team_name TEXT NOT NULL DEFAULT 'FC HĐH Gò Nổi tại TP.HCM',
      subtitle TEXT NOT NULL DEFAULT '',
      default_fee INTEGER NOT NULL DEFAULT 100000,
      bank_name TEXT NOT NULL DEFAULT '',
      bank_account TEXT NOT NULL DEFAULT '',
      bank_owner TEXT NOT NULL DEFAULT '',
      captain_name TEXT NOT NULL DEFAULT '',
      treasurer_name TEXT NOT NULL DEFAULT '',
      monthly_goal TEXT NOT NULL DEFAULT '',
      announcement TEXT NOT NULL DEFAULT '',
      logo_url TEXT NOT NULL DEFAULT '',
      banner_url TEXT NOT NULL DEFAULT ''
    );

    INSERT INTO team_settings (id, team_name) VALUES (1, 'FC HĐH Gò Nổi tại TP.HCM');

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

    CREATE TABLE matches (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      match_number INTEGER NOT NULL DEFAULT 1,
      label TEXT NOT NULL DEFAULT '',
      match_date TEXT NOT NULL DEFAULT '',
      kickoff_time TEXT NOT NULL DEFAULT '19:00',
      venue TEXT NOT NULL DEFAULT '',
      opponent TEXT NOT NULL DEFAULT '',
      fee_per_player INTEGER NOT NULL DEFAULT 100000,
      pitch_cost INTEGER NOT NULL DEFAULT 0,
      payer_name TEXT NOT NULL DEFAULT '',
      team_score INTEGER,
      opponent_score INTEGER,
      status TEXT NOT NULL DEFAULT 'Sắp diễn ra',
      notes TEXT NOT NULL DEFAULT ''
    );

    CREATE TABLE match_attendances (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      match_id INTEGER NOT NULL REFERENCES matches(id) ON DELETE CASCADE,
      player_id INTEGER NOT NULL REFERENCES players(id) ON DELETE CASCADE,
      rsvp_status TEXT NOT NULL DEFAULT 'none',
      walk_in INTEGER NOT NULL DEFAULT 0,
      attended INTEGER NOT NULL DEFAULT 0,
      paid INTEGER NOT NULL DEFAULT 0,
      amount INTEGER NOT NULL DEFAULT 0,
      collected_by TEXT NOT NULL DEFAULT '',
      note TEXT NOT NULL DEFAULT '',
      UNIQUE(match_id, player_id)
    );

    CREATE TABLE other_incomes (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      income_date TEXT NOT NULL DEFAULT '',
      contributor TEXT NOT NULL DEFAULT '',
      amount INTEGER NOT NULL DEFAULT 0,
      fund_type TEXT NOT NULL DEFAULT '',
      note TEXT NOT NULL DEFAULT ''
    );

    CREATE TABLE expenses (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      expense_date TEXT NOT NULL DEFAULT '',
      category TEXT NOT NULL DEFAULT '',
      description TEXT NOT NULL DEFAULT '',
      amount INTEGER NOT NULL DEFAULT 0,
      payer TEXT NOT NULL DEFAULT '',
      match_id INTEGER REFERENCES matches(id) ON DELETE SET NULL
    );

    CREATE TABLE club_posts (
      id TEXT PRIMARY KEY,
      title TEXT NOT NULL,
      content TEXT NOT NULL DEFAULT '',
      category TEXT NOT NULL DEFAULT 'Tin tức',
      image_url TEXT NOT NULL DEFAULT '',
      gallery_urls_json TEXT NOT NULL DEFAULT '[]',
      author_name TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE sponsors (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      tier TEXT NOT NULL DEFAULT 'Đồng hành',
      logo_url TEXT NOT NULL DEFAULT '',
      description TEXT NOT NULL DEFAULT '',
      contribution TEXT NOT NULL DEFAULT '',
      is_active INTEGER NOT NULL DEFAULT 1,
      display_order INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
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

    CREATE TABLE player_lifecycle_events (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      player_id INTEGER,
      event_type TEXT NOT NULL,
      from_status TEXT,
      to_status TEXT,
      actor_id INTEGER,
      source TEXT NOT NULL DEFAULT 'app',
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );
  `);

  if (options?.withLegacyCascade) {
    raw.exec(`
      CREATE TABLE player_feedback (
        id TEXT PRIMARY KEY,
        player_id INTEGER NOT NULL REFERENCES players(id) ON DELETE CASCADE,
        category TEXT NOT NULL,
        subject TEXT NOT NULL,
        message TEXT NOT NULL,
        page_path TEXT NOT NULL DEFAULT '/',
        status TEXT NOT NULL DEFAULT 'new',
        manager_reply TEXT NOT NULL DEFAULT '',
        replied_by_player_id INTEGER,
        replied_at TEXT,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );
    `);
  }

  raw
    .prepare(
      `INSERT INTO players (
        code_order, full_name, short_name, jersey_number, position,
        phone, birth_year, role, access_role, username, pin_code, status, notes
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    )
    .run(1, "Nguyễn Văn Một", "Một", 7, "MF", "0901111111", "1992", "Thành viên", "player", "p1", "8899", "Đang sinh hoạt", "");

  raw
    .prepare(
      `INSERT INTO players (
        code_order, full_name, short_name, jersey_number, position,
        phone, birth_year, role, access_role, username, pin_code, status, notes
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    )
    .run(2, "Trần Văn Hai", "Hai", 9, "FW", "0902222222", "1994", "Thành viên", "player", "p2", "5678", "Đang sinh hoạt", "");

  raw
    .prepare(
      `INSERT INTO players (
        code_order, full_name, short_name, jersey_number, position,
        phone, birth_year, role, access_role, username, pin_code, status, notes
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    )
    .run(3, "Lê Quản Lý", "Quản Lý", 1, "GK", "0903333333", "1988", "Đội trưởng", "manager", "mgr1", "9999", "Đang sinh hoạt", "");

  raw.close();
  return { sqlitePath };
}

function makeCookieForPlayer(player: {
  id: number;
  code_order: number;
  full_name: string;
  short_name: string;
  jersey_number: number | null;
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

function buildValidImportWorkbookForPlayers(
  players: Array<{
    stt: number;
    fullName: string;
    shortName: string;
    position: string;
    jersey: number;
    phone: string;
    notes: string;
  }>
): XLSX.WorkBook {
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(
    wb,
    XLSX.utils.aoa_to_sheet([["", "DASHBOARD"]]),
    "1. Dashboard"
  );

  const playerRows: unknown[][] = [
    ["Phn"],
    ["", "DANH SÁCH THÀNH VIÊN ĐỘI BÓNG"],
    [],
    ["", "STT", "Họ và Tên", "Vị Trí", "Số Áo", "SĐT", "Ghi Chú"],
  ];
  for (const p of players) {
    playerRows.push(["", p.stt, p.fullName, p.position, p.jersey, p.phone, p.notes]);
  }
  XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(playerRows), "2. Danh sách");

  const thuTranRows: unknown[][] = [
    ["", "THEO DÕI THU TIỀN TRẬN HẰNG TUẦN"],
    [],
    [],
    [],
    ["", "", "Ngày/Tháng:", "", "", "Trận 1 - 01/04"],
    ["", "", "Số tiền/Trận:", "", "", 100000],
    ["", "STT", "Họ và Tên", "Tên", "Tổng Đã Nộp", "Tích chọn"],
    ["", "TỔNG TIỀN THU ĐƯỢC:", "", "", 100000, 100000],
  ];
  for (const p of players) {
    thuTranRows.push(["", p.stt, p.fullName, p.shortName, 100000, true]);
  }
  XLSX.utils.book_append_sheet(
    wb,
    XLSX.utils.aoa_to_sheet(thuTranRows),
    "3. Thu Trận (Tích chọn)"
  );

  XLSX.utils.book_append_sheet(
    wb,
    XLSX.utils.aoa_to_sheet([
      ["", "THU KHÁC"],
      [],
      ["", "Ngày", "Người đóng", "Số tiền", "Loại quỹ", "Ghi chú"],
    ]),
    "4. Thu Khác (Ủng Hộ)"
  );

  XLSX.utils.book_append_sheet(
    wb,
    XLSX.utils.aoa_to_sheet([
      ["", "CHI TIÊU"],
      [],
      ["", "Ngày", "Hạng mục", "Nội dung", "Số tiền", "Người chi"],
    ]),
    "5. Chi"
  );

  return wb;
}

function buildImportRequest(wb: XLSX.WorkBook, cookie: string): NextRequest {
  const buf = new Uint8Array(
    XLSX.write(wb, { type: "buffer", bookType: "xlsx" }) as Buffer
  );
  const form = new FormData();
  form.append(
    "file",
    new File([buf], "import-f05.xlsx", {
      type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
    })
  );
  return new NextRequest("http://localhost:3000/api/import", {
    method: "POST",
    headers: {
      host: "localhost:3000",
      origin: "http://localhost:3000",
      cookie,
    },
    body: form,
  });
}

afterEach(() => {
  delete process.env.USE_LOCAL_SQLITE;
  delete process.env.SQLITE_DB_PATH;
  delete process.env.TURSO_DATABASE_URL;
  delete process.env.TURSO_AUTH_TOKEN;
  delete process.env.VERCEL_ENV;
  delete process.env.AUTH_SECRET;
  delete process.env.UPSTASH_REDIS_REST_URL;
  delete process.env.UPSTASH_REDIS_REST_TOKEN;
  for (const dir of tempDirs.splice(0)) {
    try {
      fs.rmSync(dir, { recursive: true, force: true });
    } catch {
      // Ignore Windows SQLite handle cleanup timing
    }
  }
});

describe("PR #31 F-05 & F-07 — Feedback History Preservation & Atomic Audit Log", () => {
  it("F-05 (Local SQLite with PRAGMA foreign_keys = ON + legacy ON DELETE CASCADE migration): preserves feedback across full Excel Import and delete_player", async () => {
    vi.resetModules();
    const { sqlitePath } = createFullSchemaTestDb({ withLegacyCascade: true });
    process.env.USE_LOCAL_SQLITE = "true";
    process.env.SQLITE_DB_PATH = sqlitePath;

    const { GET: getFeedback, POST: postFeedback, PATCH: patchFeedback } =
      await import("@/app/api/feedback/route");
    const { POST: importExcel } = await import("@/app/api/import/route");
    const { POST: teamPost } = await import("@/app/api/team/route");

    const p1OldCookie = makeCookieForPlayer({
      id: 1,
      code_order: 1,
      full_name: "Nguyễn Văn Một",
      short_name: "Một",
      jersey_number: 7,
      position: "MF",
      role: "Thành viên",
      access_role: "player",
      pin_code: "8899",
    });
    const mgrOldCookie = makeCookieForPlayer({
      id: 3,
      code_order: 3,
      full_name: "Lê Quản Lý",
      short_name: "Quản Lý",
      jersey_number: 1,
      position: "GK",
      role: "Đội trưởng",
      access_role: "manager",
      pin_code: "9999",
    });

    // 1. Player creates feedback (also triggers legacy ON DELETE CASCADE migration)
    const createRes = await postFeedback(
      new NextRequest("http://localhost:3000/api/feedback", {
        method: "POST",
        headers: {
          "content-type": "application/json",
          cookie: p1OldCookie,
          origin: "http://localhost:3000",
          host: "localhost:3000",
        },
        body: JSON.stringify({
          category: "finance_workflow",
          subject: "Giữ lịch sử góp ý sau Import Excel",
          message: "Khi BQL import lại Excel, góp ý cũ và phản hồi của BQL phải được bảo toàn.",
          pagePath: "/quy-doi",
        }),
      })
    );
    expect(createRes.status).toBe(201);
    const feedbackId: string = (await createRes.json()).item.id;

    // 2. Manager A replies to the feedback
    const mgrReplyText = "BQL đã tiếp nhận và cam kết lưu trữ đầy đủ lịch sử góp ý.";
    const replyRes = await patchFeedback(
      new NextRequest("http://localhost:3000/api/feedback", {
        method: "PATCH",
        headers: {
          "content-type": "application/json",
          cookie: mgrOldCookie,
          origin: "http://localhost:3000",
          host: "localhost:3000",
        },
        body: JSON.stringify({
          id: feedbackId,
          status: "replied",
          managerReply: mgrReplyText,
        }),
      })
    );
    expect(replyRes.status).toBe(200);
    const originalRepliedAt: string = (await replyRes.json()).item.repliedAt;
    expect(originalRepliedAt).toBeTruthy();

    // Verify legacy ON DELETE CASCADE was migrated away
    const verifyMigrationRaw = new DatabaseSync(sqlitePath);
    try {
      const ddlRow = verifyMigrationRaw
        .prepare("SELECT sql FROM sqlite_master WHERE type = 'table' AND name = 'player_feedback'")
        .get() as { sql: string };
      expect(ddlRow.sql).not.toMatch(/ON\s+DELETE\s+CASCADE/i);
    } finally {
      verifyMigrationRaw.close();
    }

    // 3. Full Excel Import (deletes all players and recreates them with brand-new AUTOINCREMENT IDs)
    const wb = buildValidImportWorkbookForPlayers([
      {
        stt: 1,
        fullName: "Nguyễn Văn Một",
        shortName: "Một",
        position: "MF",
        jersey: 7,
        phone: "0901111111",
        notes: "",
      },
      {
        stt: 2,
        fullName: "Trần Văn Hai",
        shortName: "Hai",
        position: "FW",
        jersey: 9,
        phone: "0902222222",
        notes: "",
      },
      {
        stt: 3,
        fullName: "Lê Quản Lý",
        shortName: "Quản Lý",
        position: "GK",
        jersey: 1,
        phone: "0903333333",
        notes: "Đội trưởng",
      },
    ]);

    const importRes = await importExcel(buildImportRequest(wb, mgrOldCookie));
    expect(importRes.status).toBe(200);
    const importedData = (await importRes.json()) as { players: Player[] };

    const remappedP1 = importedData.players.find((p) => p.full_name === "Nguyễn Văn Một");
    const remappedMgr = importedData.players.find((p) => p.full_name === "Lê Quản Lý");
    expect(remappedP1).toBeTruthy();
    expect(remappedMgr).toBeTruthy();
    expect(remappedP1!.id).not.toBe(1);
    expect(remappedMgr!.id).not.toBe(3);

    // 4. Player (with new ID) still reads their own feedback and Manager reply
    const p1NewCookie = makeCookieForPlayer({
      id: remappedP1!.id,
      code_order: remappedP1!.code_order,
      full_name: remappedP1!.full_name,
      short_name: remappedP1!.short_name,
      jersey_number: remappedP1!.jersey_number,
      position: remappedP1!.position,
      role: remappedP1!.role,
      access_role: "player",
      pin_code: "8899",
    });
    const p1AfterImportRes = await getFeedback(
      new NextRequest("http://localhost:3000/api/feedback", {
        headers: { cookie: p1NewCookie },
      })
    );
    expect(p1AfterImportRes.status).toBe(200);
    const p1AfterImportJson = await p1AfterImportRes.json();
    expect(p1AfterImportJson.items).toHaveLength(1);
    expect(p1AfterImportJson.items[0].id).toBe(feedbackId);
    expect(p1AfterImportJson.items[0].playerId).toBe(remappedP1!.id);
    expect(p1AfterImportJson.items[0].managerReply).toBe(mgrReplyText);
    expect(p1AfterImportJson.items[0].repliedAt).toBe(originalRepliedAt);

    // 5. Manager (with new ID) still sees sender, content, reply, repliedAt, and replier
    const mgrNewCookie = makeCookieForPlayer({
      id: remappedMgr!.id,
      code_order: remappedMgr!.code_order,
      full_name: remappedMgr!.full_name,
      short_name: remappedMgr!.short_name,
      jersey_number: remappedMgr!.jersey_number,
      position: remappedMgr!.position,
      role: remappedMgr!.role,
      access_role: "manager",
      pin_code: "9999",
    });
    const mgrAfterImportRes = await getFeedback(
      new NextRequest("http://localhost:3000/api/feedback", {
        headers: { cookie: mgrNewCookie },
      })
    );
    expect(mgrAfterImportRes.status).toBe(200);
    const mgrAfterImportJson = await mgrAfterImportRes.json();
    expect(mgrAfterImportJson.items).toHaveLength(1);
    expect(mgrAfterImportJson.items[0]).toMatchObject({
      id: feedbackId,
      playerId: remappedP1!.id,
      playerName: "Nguyễn Văn Một",
      playerShortName: "Một",
      jerseyNumber: 7,
      position: "MF",
      subject: "Giữ lịch sử góp ý sau Import Excel",
      managerReply: mgrReplyText,
      repliedByPlayerId: remappedMgr!.id,
      repliedByName: "Lê Quản Lý",
      repliedAt: originalRepliedAt,
    });

    // 6. Delete Player 1 via /api/team (delete_player): feedback history and sender identity MUST be archived/preserved
    const delRes = await teamPost(
      new NextRequest("http://localhost:3000/api/team", {
        method: "POST",
        headers: {
          "content-type": "application/json",
          cookie: mgrNewCookie,
          origin: "http://localhost:3000",
          host: "localhost:3000",
        },
        body: JSON.stringify({
          action: "delete_player",
          payload: { id: remappedP1!.id },
        }),
      })
    );
    expect(delRes.status).toBe(200);

    const mgrAfterDeleteRes = await getFeedback(
      new NextRequest("http://localhost:3000/api/feedback", {
        headers: { cookie: mgrNewCookie },
      })
    );
    expect(mgrAfterDeleteRes.status).toBe(200);
    const mgrAfterDeleteJson = await mgrAfterDeleteRes.json();
    expect(mgrAfterDeleteJson.items).toHaveLength(1);
    expect(mgrAfterDeleteJson.items[0]).toMatchObject({
      id: feedbackId,
      playerId: null,
      playerName: "Nguyễn Văn Một",
      playerShortName: "Một",
      jerseyNumber: 7,
      position: "MF",
      managerReply: mgrReplyText,
      repliedByPlayerId: remappedMgr!.id,
      repliedByName: "Lê Quản Lý",
      repliedAt: originalRepliedAt,
    });
  });

  it("F-05 (Turso Preview adapter via @libsql/client): preserves feedback identically across Import and delete_player", async () => {
    vi.resetModules();
    const { sqlitePath } = createFullSchemaTestDb({ withLegacyCascade: true });

    // Point TursoDbAdapter at a real LibSQL file: URL in Preview mode
    process.env.USE_LOCAL_SQLITE = "false";
    process.env.TURSO_DATABASE_URL = pathToFileURL(sqlitePath).href;
    process.env.TURSO_AUTH_TOKEN = "preview-test-token";
    process.env.AUTH_SECRET = "preview-f05-test-secret-at-least-32-chars-long";

    const { GET: getFeedback, POST: postFeedback, PATCH: patchFeedback } =
      await import("@/app/api/feedback/route");
    const { POST: importExcel } = await import("@/app/api/import/route");
    const { POST: teamPost } = await import("@/app/api/team/route");

    const p1OldCookie = makeCookieForPlayer({
      id: 1,
      code_order: 1,
      full_name: "Nguyễn Văn Một",
      short_name: "Một",
      jersey_number: 7,
      position: "MF",
      role: "Thành viên",
      access_role: "player",
      pin_code: "8899",
    });
    const mgrOldCookie = makeCookieForPlayer({
      id: 3,
      code_order: 3,
      full_name: "Lê Quản Lý",
      short_name: "Quản Lý",
      jersey_number: 1,
      position: "GK",
      role: "Đội trưởng",
      access_role: "manager",
      pin_code: "9999",
    });

    const createRes = await postFeedback(
      new NextRequest("http://localhost:3000/api/feedback", {
        method: "POST",
        headers: {
          "content-type": "application/json",
          cookie: p1OldCookie,
          origin: "http://localhost:3000",
          host: "localhost:3000",
        },
        body: JSON.stringify({
          category: "ui",
          subject: "Turso Preview Feedback Preservation",
          message: "Kiểm thử hành vi nhất quán giữa Turso Preview và Local SQLite.",
          pagePath: "/hoat-dong",
        }),
      })
    );
    expect(createRes.status).toBe(201);
    const feedbackId: string = (await createRes.json()).item.id;

    const replyRes = await patchFeedback(
      new NextRequest("http://localhost:3000/api/feedback", {
        method: "PATCH",
        headers: {
          "content-type": "application/json",
          cookie: mgrOldCookie,
          origin: "http://localhost:3000",
          host: "localhost:3000",
        },
        body: JSON.stringify({
          id: feedbackId,
          status: "replied",
          managerReply: "Turso Preview đã xác nhận lưu phản hồi.",
        }),
      })
    );
    expect(replyRes.status).toBe(200);
    const originalRepliedAt: string = (await replyRes.json()).item.repliedAt;

    const wb = buildValidImportWorkbookForPlayers([
      {
        stt: 1,
        fullName: "Nguyễn Văn Một",
        shortName: "Một",
        position: "MF",
        jersey: 7,
        phone: "0901111111",
        notes: "",
      },
      {
        stt: 2,
        fullName: "Lê Quản Lý",
        shortName: "Quản Lý",
        position: "GK",
        jersey: 1,
        phone: "0903333333",
        notes: "Đội trưởng",
      },
    ]);

    const importRes = await importExcel(buildImportRequest(wb, mgrOldCookie));
    expect(importRes.status).toBe(200);
    const importedData = (await importRes.json()) as { players: Player[] };
    const remappedP1 = importedData.players.find((p) => p.full_name === "Nguyễn Văn Một")!;
    const remappedMgr = importedData.players.find((p) => p.full_name === "Lê Quản Lý")!;
    expect(remappedP1.id).not.toBe(1);
    expect(remappedMgr.id).not.toBe(3);

    const mgrNewCookie = makeCookieForPlayer({
      id: remappedMgr.id,
      code_order: remappedMgr.code_order,
      full_name: remappedMgr.full_name,
      short_name: remappedMgr.short_name,
      jersey_number: remappedMgr.jersey_number,
      position: remappedMgr.position,
      role: remappedMgr.role,
      access_role: "manager",
      pin_code: "9999",
    });

    // Delete Player 1 on Turso adapter and verify feedback & snapshot remain intact
    const delRes = await teamPost(
      new NextRequest("http://localhost:3000/api/team", {
        method: "POST",
        headers: {
          "content-type": "application/json",
          cookie: mgrNewCookie,
          origin: "http://localhost:3000",
          host: "localhost:3000",
        },
        body: JSON.stringify({
          action: "delete_player",
          payload: { id: remappedP1.id },
        }),
      })
    );
    expect(delRes.status).toBe(200);

    const afterDeleteRes = await getFeedback(
      new NextRequest("http://localhost:3000/api/feedback", {
        headers: { cookie: mgrNewCookie },
      })
    );
    expect(afterDeleteRes.status).toBe(200);
    const afterDeleteJson = await afterDeleteRes.json();
    expect(afterDeleteJson.items).toHaveLength(1);
    expect(afterDeleteJson.items[0]).toMatchObject({
      id: feedbackId,
      playerId: null,
      playerName: "Nguyễn Văn Một",
      managerReply: "Turso Preview đã xác nhận lưu phản hồi.",
      repliedByPlayerId: remappedMgr.id,
      repliedByName: "Lê Quản Lý",
      repliedAt: originalRepliedAt,
    });
  });

  it("F-07 (Atomic Transaction): rolls back player_feedback update completely if audit_logs insert fails", async () => {
    vi.resetModules();
    const { sqlitePath } = createFullSchemaTestDb();
    process.env.USE_LOCAL_SQLITE = "true";
    process.env.SQLITE_DB_PATH = sqlitePath;

    const { POST: postFeedback, PATCH: patchFeedback } = await import(
      "@/app/api/feedback/route"
    );

    const p1Cookie = makeCookieForPlayer({
      id: 1,
      code_order: 1,
      full_name: "Nguyễn Văn Một",
      short_name: "Một",
      jersey_number: 7,
      position: "MF",
      role: "Thành viên",
      access_role: "player",
      pin_code: "8899",
    });
    const mgrCookie = makeCookieForPlayer({
      id: 3,
      code_order: 3,
      full_name: "Lê Quản Lý",
      short_name: "Quản Lý",
      jersey_number: 1,
      position: "GK",
      role: "Đội trưởng",
      access_role: "manager",
      pin_code: "9999",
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
          subject: "Kiểm thử Rollback Audit Log",
          message: "Nếu ghi audit_logs lỗi thì cập nhật player_feedback phải rollback hoàn toàn.",
          pagePath: "/",
        }),
      })
    );
    expect(createRes.status).toBe(201);
    const feedbackId: string = (await createRes.json()).item.id;

    // Force audit_logs INSERT failure using a real SQLite BEFORE INSERT trigger
    const triggerDb = new DatabaseSync(sqlitePath);
    try {
      triggerDb.exec(`
        CREATE TRIGGER fail_audit_log_insert
        BEFORE INSERT ON audit_logs
        BEGIN
          SELECT RAISE(ABORT, 'simulated_audit_log_failure');
        END;
      `);
    } finally {
      triggerDb.close();
    }

    const failedPatch = await patchFeedback(
      new NextRequest("http://localhost:3000/api/feedback", {
        method: "PATCH",
        headers: {
          "content-type": "application/json",
          cookie: mgrCookie,
          origin: "http://localhost:3000",
          host: "localhost:3000",
        },
        body: JSON.stringify({
          id: feedbackId,
          status: "replied",
          managerReply: "Phản hồi này phải bị rollback vì audit_logs lỗi.",
        }),
      })
    );
    expect(failedPatch.status).toBe(500);

    // Confirm player_feedback was 100% rolled back and 0 audit_logs rows exist
    const verifyRollbackDb = new DatabaseSync(sqlitePath);
    try {
      const fbRow = verifyRollbackDb
        .prepare(
          "SELECT status, manager_reply, replied_by_player_id, replied_by_name_snapshot, replied_at FROM player_feedback WHERE id = ?"
        )
        .get(feedbackId) as {
        status: string;
        manager_reply: string;
        replied_by_player_id: number | null;
        replied_by_name_snapshot: string;
        replied_at: string | null;
      };
      expect(fbRow.status).toBe("new");
      expect(fbRow.manager_reply).toBe("");
      expect(fbRow.replied_by_player_id).toBeNull();
      expect(fbRow.replied_by_name_snapshot).toBe("");
      expect(fbRow.replied_at).toBeNull();

      const auditCount = verifyRollbackDb
        .prepare("SELECT COUNT(*) AS cnt FROM audit_logs WHERE action = ?")
        .get("feedback_manager_update") as { cnt: number };
      expect(auditCount.cnt).toBe(0);

      // Drop trigger so retry succeeds atomically
      verifyRollbackDb.exec("DROP TRIGGER fail_audit_log_insert;");
    } finally {
      verifyRollbackDb.close();
    }

    const successPatch = await patchFeedback(
      new NextRequest("http://localhost:3000/api/feedback", {
        method: "PATCH",
        headers: {
          "content-type": "application/json",
          cookie: mgrCookie,
          origin: "http://localhost:3000",
          host: "localhost:3000",
        },
        body: JSON.stringify({
          id: feedbackId,
          status: "replied",
          managerReply: "Phản hồi thành công sau khi khôi phục audit_logs.",
        }),
      })
    );
    expect(successPatch.status).toBe(200);

    const verifyCommitDb = new DatabaseSync(sqlitePath);
    try {
      const fbRow = verifyCommitDb
        .prepare("SELECT status, manager_reply, replied_by_player_id FROM player_feedback WHERE id = ?")
        .get(feedbackId) as {
        status: string;
        manager_reply: string;
        replied_by_player_id: number | null;
      };
      expect(fbRow.status).toBe("replied");
      expect(fbRow.manager_reply).toBe("Phản hồi thành công sau khi khôi phục audit_logs.");
      expect(fbRow.replied_by_player_id).toBe(3);

      const auditCount = verifyCommitDb
        .prepare("SELECT COUNT(*) AS cnt FROM audit_logs WHERE action = ?")
        .get("feedback_manager_update") as { cnt: number };
      expect(auditCount.cnt).toBe(1);
    } finally {
      verifyCommitDb.close();
    }
  });
});
