import os from "os";
import path from "path";
import fs from "fs";

const tempDbPath = path.join(
  os.tmpdir(),
  `gonoifc-premerge-blockers-${process.pid}-${Date.now()}.sqlite`
);
process.env.USE_LOCAL_SQLITE = "true";
process.env.SQLITE_DB_PATH = tempDbPath;

import { describe, it, expect, beforeAll, beforeEach, afterAll } from "vitest";
import { NextRequest } from "next/server";
import * as XLSX from "xlsx";
import { GET as teamGet } from "@/app/api/team/route";
import { POST as importPost } from "@/app/api/import/route";
import { getAsyncDb, ensureAuditLogsReady, ensureFeedbackTableReady, recordAuditLog } from "@/lib/db";
import {
  createSessionToken,
  hashPassword,
  isDefaultPassword,
  SESSION_COOKIE_NAME,
} from "@/lib/auth";
import type { Player } from "@/types/app";

function buildTeamGetRequest(token?: string): NextRequest {
  return new NextRequest("http://localhost:3000/api/team", {
    method: "GET",
    headers: token
      ? {
          cookie: `${SESSION_COOKIE_NAME}=${token}`,
        }
      : {},
  });
}

function buildImportRequest(
  wb: XLSX.WorkBook,
  managerToken: string,
  filename = "phase35c1-import.xlsx"
): NextRequest {
  const buf = new Uint8Array(
    XLSX.write(wb, { type: "buffer", bookType: "xlsx" }) as Buffer
  );
  const form = new FormData();
  form.append(
    "file",
    new File([buf], filename, {
      type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
    })
  );
  return new NextRequest("http://localhost:3000/api/import", {
    method: "POST",
    headers: {
      host: "localhost:3000",
      origin: "http://localhost:3000",
      cookie: `${SESSION_COOKIE_NAME}=${managerToken}`,
    },
    body: form,
  });
}

function buildSyntheticWorkbook(options?: {
  players?: Array<[number, string, string, number, string, string]>;
  includeExtraMustChangeColumn?: boolean;
}): XLSX.WorkBook {
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(
    wb,
    XLSX.utils.aoa_to_sheet([["", "DASHBOARD"]]),
    "1. Dashboard"
  );

  const header = options?.includeExtraMustChangeColumn
    ? ["", "STT", "Họ và Tên", "Vị Trí", "Số Áo", "SĐT", "Ghi Chú", "must_change_pin"]
    : ["", "STT", "Họ và Tên", "Vị Trí", "Số Áo", "SĐT", "Ghi Chú"];

  const rows = options?.players ?? [
    [1, "Nguyễn Thế Tiếng", "MF", 10, "0900000001", "Quản lý chính"],
    [2, "Trần Văn Bình", "FW", 9, "0900000002", "Cầu thủ giữ cờ"],
    [3, "Lê Minh Cường", "DF", 4, "0900000003", "Cầu thủ bình thường"],
  ];

  const sheetRows = [
    ["Phiên bản UAT"],
    ["", "DANH SÁCH THÀNH VIÊN ĐỘI BÓNG"],
    [],
    header,
    ...rows.map((r) =>
      options?.includeExtraMustChangeColumn ? ["", ...r, 0] : ["", ...r]
    ),
  ];

  XLSX.utils.book_append_sheet(
    wb,
    XLSX.utils.aoa_to_sheet(sheetRows),
    "2. Danh sách"
  );
  XLSX.utils.book_append_sheet(
    wb,
    XLSX.utils.aoa_to_sheet([
      ["", "THEO DÕI THU TIỀN TRẬN HẰNG TUẦN"],
      [],
      [],
      [],
      ["", "", "Ngày/Tháng:", "", "", "Trận 1 - 01/04"],
      ["", "", "Số tiền/Trận:", "", "", 100000],
      ["", "STT", "Họ và Tên", "Tên", "Tổng Đã Nộp", "Tích chọn"],
      ["", "TỔNG TIỀN THU ĐƯỢC:", "", "", 100000, 100000],
      ["", 1, rows[0][1], "Tiếng", 100000, true],
    ]),
    "3. Thu Trận (Tích chọn)"
  );
  XLSX.utils.book_append_sheet(
    wb,
    XLSX.utils.aoa_to_sheet([
      [],
      ["", "CÁC KHOẢN THU NGOÀI & TÀI TRỢ"],
      [],
      ["", "STT", "Ngày", "Người Ủng Hộ / Nguồn Thu", "Số Tiền (VND)", "Ghi Chú / Mục Đích"],
      ["", "", "", "TỔNG THU KHÁC:", 500000, ""],
      ["", 1, "2026-12-01", "Mạnh Thường Quân A", 500000, "Tài trợ nước"],
    ]),
    "4. Thu Khác"
  );
  XLSX.utils.book_append_sheet(
    wb,
    XLSX.utils.aoa_to_sheet([
      [],
      ["", "SỔ CHI TIÊU QUỸ ĐỘI BÓNG"],
      [],
      ["", "STT", "Ngày", "Hạng Mục Luỹ Kế", "Nội Dung Chi Tiết", "Số Tiền (VND)", "Người Chi / Xác Nhận"],
      ["", "", "", "", "TỔNG CHI TIÊU:", 700000, ""],
      ["", 1, "2026-12-01", "Tiền sân", "Thuê sân tuần 1", 700000, "Tiếng"],
    ]),
    "5. Chi"
  );

  return wb;
}

describe("Phase 3.5C.1 Pre-Merge Blockers Remediation", () => {
  beforeAll(async () => {
    const db = getAsyncDb();
    await db.query("SELECT 1");
    await ensureAuditLogsReady();
    await ensureFeedbackTableReady();
  });

  beforeEach(async () => {
    const db = getAsyncDb();
    await db.exec(`
      DELETE FROM player_feedback;
      DELETE FROM audit_logs;
      DELETE FROM match_attendances;
      DELETE FROM expenses;
      DELETE FROM other_incomes;
      DELETE FROM matches;
      DELETE FROM players;
    `);
  });

  afterAll(() => {
    for (const suffix of ["", "-wal", "-shm"]) {
      const target = `${tempDbPath}${suffix}`;
      if (fs.existsSync(target)) {
        try {
          fs.unlinkSync(target);
        } catch {
          // ignore cleanup lock
        }
      }
    }
  });

  describe("Blocker 01: GET /api/team live DB session & role revalidation", () => {
    it("allows Guest to receive only sanitized public data without private fields", async () => {
      const db = getAsyncDb();
      await db.run(
        `INSERT INTO players (
          id, code_order, full_name, short_name, jersey_number, position,
          phone, birth_year, role, access_role, pin_code, must_change_pin, status, notes
        ) VALUES
          (1, 1, 'Nguyễn Thế Tiếng', 'Tiếng', 10, 'MF', '0901111111', 1990, 'Đội trưởng', 'manager', ?, 0, 'Đang sinh hoạt', 'Ghi chú nội bộ'),
          (2, 2, 'Trần Văn Bình', 'Bình', 9, 'FW', '0902222222', 1994, 'Thành viên', 'player', ?, 0, 'Đang sinh hoạt', 'Ghi chú riêng tư')`,
        [hashPassword("998877"), hashPassword("665544")]
      );
      await db.run(
        `INSERT INTO expenses (id, expense_date, category, description, amount) VALUES (1, '2026-12-01', 'Tiền sân', 'Sân tuần 1', 700000)`
      );

      const res = await teamGet(buildTeamGetRequest());
      expect(res.status).toBe(200);
      const body = await res.json();

      expect(body.players).toHaveLength(2);
      for (const p of body.players) {
        expect(p.phone).toBe("");
        expect(p.notes).toBe("");
        expect(p.access_role).toBe("player");
        expect(p.pin_code).toBeUndefined();
      }
      expect(body.expenses).toEqual([]);
    });

    it("returns Player-safe data for a valid Player session and full Manager data for a valid Manager session", async () => {
      const db = getAsyncDb();
      const mgrHash = hashPassword("998877");
      const plrHash = hashPassword("665544");
      await db.run(
        `INSERT INTO players (
          id, code_order, full_name, short_name, jersey_number, position,
          phone, birth_year, role, access_role, pin_code, must_change_pin, status, notes
        ) VALUES
          (1, 1, 'Nguyễn Thế Tiếng', 'Tiếng', 10, 'MF', '0901111111', 1990, 'Đội trưởng', 'manager', ?, 0, 'Đang sinh hoạt', 'Ghi chú MGR'),
          (2, 2, 'Trần Văn Bình', 'Bình', 9, 'FW', '0902222222', 1994, 'Thành viên', 'player', ?, 0, 'Đang sinh hoạt', 'Ghi chú PLR')`,
        [mgrHash, plrHash]
      );
      await db.run(
        `INSERT INTO expenses (id, expense_date, category, description, amount) VALUES (1, '2026-12-01', 'Tiền sân', 'Sân tuần 1', 700000)`
      );

      const players = await db.query<Player>("SELECT * FROM players ORDER BY id ASC");
      const managerToken = createSessionToken(players[0]);
      const playerToken = createSessionToken(players[1]);

      const playerRes = await teamGet(buildTeamGetRequest(playerToken));
      expect(playerRes.status).toBe(200);
      const playerBody = await playerRes.json();
      expect(playerBody.players[0].phone).toBe("");
      expect(playerBody.players[0].notes).toBe("");
      expect(playerBody.players[1].phone).toBe("0902222222");
      expect(playerBody.players[0].pin_code).toBeUndefined();

      const managerRes = await teamGet(buildTeamGetRequest(managerToken));
      expect(managerRes.status).toBe(200);
      const managerBody = await managerRes.json();
      expect(managerBody.players[0].phone).toBe("0901111111");
      expect(managerBody.players[0].notes).toBe("Ghi chú MGR");
      expect(managerBody.players[1].phone).toBe("0902222222");
      expect(managerBody.players[0].pin_code).toBeUndefined();
      expect(managerBody.expenses).toHaveLength(1);
    });

    it("denies deleted or inactive accounts holding an old valid token with 401 and Cache-Control: no-store", async () => {
      const db = getAsyncDb();
      await db.run(
        `INSERT INTO players (
          id, code_order, full_name, short_name, jersey_number, position,
          phone, birth_year, role, access_role, pin_code, must_change_pin, status, notes
        ) VALUES
          (1, 1, 'Manager Active', 'Mgr', 10, 'MF', '0901111111', 1990, 'Đội trưởng', 'manager', ?, 0, 'Đang sinh hoạt', ''),
          (2, 2, 'Player Deleted', 'Del', 9, 'FW', '0902222222', 1994, 'Thành viên', 'player', ?, 0, 'Đang sinh hoạt', '')`,
        [hashPassword("998877"), hashPassword("665544")]
      );
      const players = await db.query<Player>("SELECT * FROM players ORDER BY id ASC");
      const mgrToken = createSessionToken(players[0]);
      const delToken = createSessionToken(players[1]);

      await db.run("UPDATE players SET status = 'inactive' WHERE id = 1");
      await db.run("DELETE FROM players WHERE id = 2");

      const inactiveRes = await teamGet(buildTeamGetRequest(mgrToken));
      expect(inactiveRes.status).toBe(401);
      expect(inactiveRes.headers.get("cache-control")).toContain("no-store");

      const deletedRes = await teamGet(buildTeamGetRequest(delToken));
      expect(deletedRes.status).toBe(401);
      expect(deletedRes.headers.get("cache-control")).toContain("no-store");
    });

    it("fails closed when Manager is downgraded to Player, and prevents old Player token from gaining Manager data on promotion", async () => {
      const db = getAsyncDb();
      await db.run(
        `INSERT INTO players (
          id, code_order, full_name, short_name, jersey_number, position,
          phone, birth_year, role, access_role, pin_code, must_change_pin, status, notes
        ) VALUES
          (1, 1, 'Demoted Manager', 'Mgr', 10, 'MF', '0901111111', 1990, 'Đội trưởng', 'manager', ?, 0, 'Đang sinh hoạt', ''),
          (2, 2, 'Promoted Player', 'Plr', 9, 'FW', '0902222222', 1994, 'Thành viên', 'player', ?, 0, 'Đang sinh hoạt', '')`,
        [hashPassword("998877"), hashPassword("665544")]
      );
      await db.run(
        `INSERT INTO expenses (id, expense_date, category, description, amount) VALUES (1, '2026-12-01', 'Tiền sân', 'Sân tuần 1', 700000)`
      );

      const players = await db.query<Player>("SELECT * FROM players ORDER BY id ASC");
      const oldMgrToken = createSessionToken(players[0]);
      const oldPlrToken = createSessionToken(players[1]);

      // Downgrade manager -> player, promote player -> manager
      await db.run("UPDATE players SET access_role = 'player' WHERE id = 1");
      await db.run("UPDATE players SET access_role = 'manager' WHERE id = 2");

      const downgradedRes = await teamGet(buildTeamGetRequest(oldMgrToken));
      expect(downgradedRes.status).toBe(401);
      expect(downgradedRes.headers.get("cache-control")).toContain("no-store");

      const promotedOldTokenRes = await teamGet(buildTeamGetRequest(oldPlrToken));
      expect(promotedOldTokenRes.status).toBe(200);
      const promotedBody = await promotedOldTokenRes.json();
      expect(promotedBody.players[0].phone).toBe("");
      expect(promotedBody.players[1].access_role).toBe("manager");
      // Dữ liệu nhạy cảm của thành viên khác (đối chiếu quyền Manager) vẫn bị ẩn với token Player cũ
      expect(promotedBody.players[0].access_role).toBe("player");
    });

    it("denies old token after PIN rotation and blocks must_change_pin=1 or legacy PIN 1234 with 403 PIN_CHANGE_REQUIRED", async () => {
      const db = getAsyncDb();
      await db.run(
        `INSERT INTO players (
          id, code_order, full_name, short_name, jersey_number, position,
          phone, birth_year, role, access_role, pin_code, must_change_pin, status, notes
        ) VALUES
          (1, 1, 'Pin Rotated', 'Rot', 10, 'MF', '0901111111', 1990, 'Đội trưởng', 'manager', ?, 0, 'Đang sinh hoạt', ''),
          (2, 2, 'Must Change', 'Mc', 9, 'FW', '0902222222', 1994, 'Thành viên', 'player', ?, 1, 'Đang sinh hoạt', ''),
          (3, 3, 'Legacy 1234', 'Leg', 8, 'DF', '0903333333', 1995, 'Thành viên', 'player', '1234', 0, 'Đang sinh hoạt', '')`,
        [hashPassword("998877"), hashPassword("665544")]
      );
      const players = await db.query<Player>("SELECT * FROM players ORDER BY id ASC");
      const rotatedToken = createSessionToken(players[0]);
      const mustChangeToken = createSessionToken(players[1]);
      const legacyToken = createSessionToken(players[2]);

      await db.run("UPDATE players SET pin_code = ? WHERE id = 1", [hashPassword("776655")]);
      const rotatedRes = await teamGet(buildTeamGetRequest(rotatedToken));
      expect(rotatedRes.status).toBe(401);
      expect(rotatedRes.headers.get("cache-control")).toContain("no-store");

      const mcRes = await teamGet(buildTeamGetRequest(mustChangeToken));
      expect(mcRes.status).toBe(403);
      expect(mcRes.headers.get("cache-control")).toContain("no-store");
      expect(await mcRes.json()).toMatchObject({ code: "PIN_CHANGE_REQUIRED" });

      const legRes = await teamGet(buildTeamGetRequest(legacyToken));
      expect(legRes.status).toBe(403);
      expect(legRes.headers.get("cache-control")).toContain("no-store");
      expect(await legRes.json()).toMatchObject({ code: "PIN_CHANGE_REQUIRED" });
    });
  });

  describe("Blocker 02: Preserve must_change_pin and enforce new-player default PIN flag on Excel Replace-All", () => {
    it("preserves must_change_pin=1/0, enforces default PIN flag, sets 1 for new players, ignores workbook overrides, and remaps feedback", async () => {
      const db = getAsyncDb();
      const mgrPinHash = hashPassword("998877");
      const forcedPinHash = hashPassword("665544");
      const clearedPinHash = hashPassword("554433");
      const legacyDefaultHash = hashPassword("1234");

      await db.run(
        `INSERT INTO players (
          id, code_order, full_name, short_name, jersey_number, position,
          phone, birth_year, role, access_role, pin_code, must_change_pin, status, notes
        ) VALUES
          (1, 1, 'Nguyễn Thế Tiếng', 'Tiếng', 10, 'MF', '0900000001', 1990, 'Đội trưởng', 'manager', ?, 0, 'Đang sinh hoạt', ''),
          (2, 2, 'Trần Văn Bình', 'Bình', 9, 'FW', '0900000002', 1994, 'Thành viên', 'player', ?, 1, 'Đang sinh hoạt', ''),
          (3, 3, 'Lê Minh Cường', 'Cường', 4, 'DF', '0900000003', 1995, 'Thành viên', 'player', ?, 0, 'Đang sinh hoạt', ''),
          (4, 4, 'Phạm Hoàng Dũng', 'Dũng', 7, 'MF', '0900000004', 1996, 'Thành viên', 'player', ?, 0, 'Đang sinh hoạt', '')`,
        [mgrPinHash, forcedPinHash, clearedPinHash, legacyDefaultHash]
      );

      await db.run(
        `INSERT INTO player_feedback (
          id, player_id, category, subject, message, page_path, status,
          manager_reply, replied_by_player_id, replied_at, created_at, updated_at,
          player_name_snapshot, player_short_name_snapshot, jersey_number_snapshot, position_snapshot, replied_by_name_snapshot
        ) VALUES (
          'fb-import-1', 2, 'bug', 'Kiểm thử snapshot', 'Nội dung góp ý', '/', 'replied',
          'Đã ghi nhận', 1, '2026-12-08T00:00:00Z', '2026-12-08T00:00:00Z', '2026-12-08T00:00:00Z',
          'Trần Văn Bình', 'Bình', 9, 'FW', 'Nguyễn Thế Tiếng'
        )`
      );

      const manager = (await db.query<Player>("SELECT * FROM players WHERE id = 1"))[0];
      const mgrToken = createSessionToken(manager);

      const wb = buildSyntheticWorkbook({
        includeExtraMustChangeColumn: true,
        players: [
          [1, "Nguyễn Thế Tiếng", "MF", 10, "0900000001", "Mgr"],
          [2, "Trần Văn Bình", "FW", 9, "0900000002", "Giữ must_change_pin=1"],
          [3, "Lê Minh Cường", "DF", 4, "0900000003", "Giữ must_change_pin=0"],
          [4, "Phạm Hoàng Dũng", "MF", 7, "0900000004", "PIN mặc định 1234"],
          [5, "Võ Thành Em", "GK", 1, "0900000005", "Thành viên mới"],
        ],
      });

      const res = await importPost(buildImportRequest(wb, mgrToken));
      expect(res.status).toBe(200);

      const imported = await db.query<Player>("SELECT * FROM players ORDER BY code_order ASC");
      expect(imported).toHaveLength(5);

      const byName = new Map(imported.map((p) => [p.full_name, p]));
      expect(byName.get("Nguyễn Thế Tiếng")?.pin_code).toBe(mgrPinHash);
      expect(byName.get("Nguyễn Thế Tiếng")?.must_change_pin).toBe(0);

      expect(byName.get("Trần Văn Bình")?.pin_code).toBe(forcedPinHash);
      expect(byName.get("Trần Văn Bình")?.must_change_pin).toBe(1);

      expect(byName.get("Lê Minh Cường")?.pin_code).toBe(clearedPinHash);
      expect(byName.get("Lê Minh Cường")?.must_change_pin).toBe(0);

      expect(byName.get("Phạm Hoàng Dũng")?.pin_code).toBe(legacyDefaultHash);
      expect(byName.get("Phạm Hoàng Dũng")?.must_change_pin).toBe(1);

      const newPlayer = byName.get("Võ Thành Em")!;
      expect(newPlayer.pin_code).toMatch(/^scrypt\$/);
      expect(isDefaultPassword(newPlayer.pin_code)).toBe(false);
      expect(newPlayer.must_change_pin).toBe(1);

      const fb = (await db.query<{ player_id: number | null; player_name_snapshot: string; replied_by_player_id: number | null }>(
        "SELECT player_id, player_name_snapshot, replied_by_player_id FROM player_feedback WHERE id = 'fb-import-1'"
      ))[0];
      expect(fb.player_id).toBe(byName.get("Trần Văn Bình")?.id);
      expect(fb.replied_by_player_id).toBe(byName.get("Nguyễn Thế Tiếng")?.id);
      expect(fb.player_name_snapshot).toBe("Trần Văn Bình");
    });

    it("rolls back all player, PIN, must_change_pin, feedback, finance, and audit state if transaction fails", async () => {
      const db = getAsyncDb();
      const mgrHash = hashPassword("998877");
      const plrHash = hashPassword("665544");

      await db.run(
        `INSERT INTO players (
          id, code_order, full_name, short_name, jersey_number, position,
          phone, birth_year, role, access_role, pin_code, must_change_pin, status, notes
        ) VALUES
          (1, 1, 'Nguyễn Thế Tiếng', 'Tiếng', 10, 'MF', '0900000001', 1990, 'Đội trưởng', 'manager', ?, 0, 'Đang sinh hoạt', ''),
          (2, 2, 'Trần Văn Bình', 'Bình', 9, 'FW', '0900000002', 1994, 'Thành viên', 'player', ?, 1, 'Đang sinh hoạt', '')`,
        [mgrHash, plrHash]
      );
      await recordAuditLog({
        actorId: 1,
        actorName: "Nguyễn Thế Tiếng",
        actorRole: "manager",
        action: "baseline",
        summary: "Baseline audit",
      });
      await db.run(
        `INSERT INTO expenses (id, expense_date, category, description, amount)
         VALUES (1, '2026-12-01', 'Tiền sân', 'Sân baseline', 500000)`
      );

      // Tạo trigger ép lỗi ngay khi chèn cầu thủ thứ 2 để kiểm tra rollback nguyên tử của Replace-All
      await db.exec(`
        CREATE TRIGGER fail_second_import_player
        BEFORE INSERT ON players
        WHEN NEW.code_order = 2
        BEGIN
          SELECT RAISE(ABORT, 'simulated import failure');
        END;
      `);

      const manager = (await db.query<Player>("SELECT * FROM players WHERE id = 1"))[0];
      const mgrToken = createSessionToken(manager);
      const wb = buildSyntheticWorkbook();

      const res = await importPost(buildImportRequest(wb, mgrToken));
      expect(res.status).toBe(500);

      await db.exec(`DROP TRIGGER IF EXISTS fail_second_import_player;`);

      const playersAfter = await db.query<Player>("SELECT * FROM players ORDER BY id ASC");
      expect(playersAfter).toHaveLength(2);
      expect(playersAfter[0].pin_code).toBe(mgrHash);
      expect(playersAfter[1].pin_code).toBe(plrHash);
      expect(playersAfter[1].must_change_pin).toBe(1);

      const expensesAfter = await db.query<{ description: string }>("SELECT description FROM expenses");
      expect(expensesAfter).toEqual([{ description: "Sân baseline" }]);

      const auditsAfter = await db.query<{ id: number }>("SELECT id FROM audit_logs");
      expect(auditsAfter).toHaveLength(1);
    });
  });
});
