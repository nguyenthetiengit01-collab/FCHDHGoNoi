import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";
import { NextRequest } from "next/server";
import { afterEach, describe, expect, it, vi } from "vitest";
import { createSessionToken, SESSION_COOKIE_NAME } from "@/lib/auth";
import {
  buildManagerUpdatePayload,
  FEEDBACK_CATEGORIES,
  FEEDBACK_STATUSES,
  resolveManagerReplyUpdate,
  sanitizePagePath,
  validateCreateFeedbackInput,
  validateManagerUpdateInput,
} from "@/lib/feedback";
import { GET as getFeedbackRoute, PATCH as patchFeedbackRoute, POST as postFeedbackRoute } from "@/app/api/feedback/route";

const tempDirs: string[] = [];

function createTempFeedbackDb(): { sqlitePath: string } {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "gonoi-p35-fb-"));
  tempDirs.push(dir);
  const sqlitePath = path.join(dir, "test.sqlite");
  const raw = new DatabaseSync(sqlitePath);

  raw.exec(`
    CREATE TABLE players (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      code_order INTEGER,
      full_name TEXT,
      short_name TEXT,
      jersey_number INTEGER,
      position TEXT,
      phone TEXT,
      birth_year TEXT,
      avatar_url TEXT,
      profile_image_url TEXT,
      bio TEXT,
      role TEXT,
      access_role TEXT,
      pin_code TEXT,
      must_change_pin INTEGER NOT NULL DEFAULT 0,
      status TEXT,
      notes TEXT,
      hometown TEXT,
      nickname TEXT,
      playing_style TEXT,
      gallery_urls_json TEXT
    );
    CREATE TABLE audit_logs (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      actor_id INTEGER,
      actor_name TEXT,
      actor_role TEXT,
      action TEXT,
      summary TEXT,
      created_at TEXT
    );
  `);

  raw
    .prepare(
      `INSERT INTO players (
        code_order, full_name, short_name, jersey_number, position,
        phone, birth_year, avatar_url, role, access_role, pin_code, status, notes
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    )
    .run(1, "Nguyễn Văn Một", "Một", 7, "MF", "0901111111", "1992", "", "Thành viên", "player", "8899", "Đang sinh hoạt", "Ghi chú nội bộ 1");

  raw
    .prepare(
      `INSERT INTO players (
        code_order, full_name, short_name, jersey_number, position,
        phone, birth_year, avatar_url, role, access_role, pin_code, status, notes
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    )
    .run(2, "Trần Văn Hai", "Hai", 9, "FW", "0902222222", "1994", "", "Thành viên", "player", "5678", "Đang sinh hoạt", "Ghi chú nội bộ 2");

  raw
    .prepare(
      `INSERT INTO players (
        code_order, full_name, short_name, jersey_number, position,
        phone, birth_year, avatar_url, role, access_role, pin_code, status, notes
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    )
    .run(3, "Lê Quản Lý", "Quản Lý", 1, "GK", "0903333333", "1988", "", "Đội trưởng", "manager", "9999", "Đang sinh hoạt", "Ghi chú BQL");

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
  });
  return `${SESSION_COOKIE_NAME}=${token}`;
}

afterEach(() => {
  delete process.env.USE_LOCAL_SQLITE;
  delete process.env.SQLITE_DB_PATH;
  for (const dir of tempDirs.splice(0)) {
    try {
      fs.rmSync(dir, { recursive: true, force: true });
    } catch {
      // Ignore Windows SQLite handle cleanup timing
    }
  }
});

describe("Phase 3.5 — Feedback Validation & Sanitization", () => {
  it("sanitizePagePath strips origin/query/hash, rejects dangerous schemes, and caps at 120 chars", () => {
    expect(sanitizePagePath("https://fchdhgonoi.vn/lich-thi-dau?match=12#rsvp")).toBe("/lich-thi-dau");
    expect(sanitizePagePath("//evil.com/steal?x=1")).toBe("/steal");
    expect(sanitizePagePath("/quy-doi?tab=income#top")).toBe("/quy-doi");
    expect(sanitizePagePath("profile")).toBe("/profile");
    expect(sanitizePagePath("javascript:alert(1)")).toBe("/");
    expect(sanitizePagePath("  JaVaScRiPt:alert(1)")).toBe("/");
    expect(sanitizePagePath("data:text/html,<script>alert(1)</script>")).toBe("/");
    expect(sanitizePagePath("vbscript:msgbox(1)")).toBe("/");
    expect(sanitizePagePath(null)).toBe("/");
    expect(sanitizePagePath("")).toBe("/");

    const longPath = "/" + "a".repeat(200);
    const sanitizedLong = sanitizePagePath(longPath);
    expect(sanitizedLong.length).toBe(120);
    expect(sanitizedLong.startsWith("/")).toBe(true);
  });

  it("validateCreateFeedbackInput accepts all 6 categories and rejects invalid fields", () => {
    for (const category of FEEDBACK_CATEGORIES) {
      const res = validateCreateFeedbackInput({
        category,
        subject: "Tiêu đề hợp lệ",
        message: "Nội dung góp ý đủ dài trên 10 ký tự.",
        pagePath: "https://example.com/cau-thu?id=1#bio",
      });
      expect(res.ok).toBe(true);
      if (res.ok) {
        expect(res.data.category).toBe(category);
        expect(res.data.pagePath).toBe("/cau-thu");
      }
    }

    expect(
      validateCreateFeedbackInput({
        category: "invalid_cat",
        subject: "Tiêu đề hợp lệ",
        message: "Nội dung góp ý đủ dài trên 10 ký tự.",
      }).ok
    ).toBe(false);

    expect(
      validateCreateFeedbackInput({
        category: "bug",
        subject: "Ab",
        message: "Nội dung góp ý đủ dài trên 10 ký tự.",
      }).ok
    ).toBe(false);

    expect(
      validateCreateFeedbackInput({
        category: "bug",
        subject: "Tiêu đề hợp lệ",
        message: "Ngắn quá",
      }).ok
    ).toBe(false);

    expect(
      validateCreateFeedbackInput({
        category: "bug",
        subject: "x".repeat(121),
        message: "Nội dung góp ý đủ dài trên 10 ký tự.",
      }).ok
    ).toBe(false);

    expect(
      validateCreateFeedbackInput({
        category: "bug",
        subject: "Tiêu đề hợp lệ",
        message: "x".repeat(2001),
      }).ok
    ).toBe(false);
  });

  it("validateManagerUpdateInput accepts all 5 statuses and rejects invalid status or missing id", () => {
    for (const status of FEEDBACK_STATUSES) {
      const res = validateManagerUpdateInput({
        id: "fb-123",
        status,
        managerReply: "Đã ghi nhận ý kiến của bạn.",
      });
      expect(res.ok).toBe(true);
      if (res.ok) {
        expect(res.data.status).toBe(status);
      }
    }

    expect(
      validateManagerUpdateInput({
        id: "",
        status: "replied",
        managerReply: "Ok",
      }).ok
    ).toBe(false);

    expect(
      validateManagerUpdateInput({
        status: "replied",
        managerReply: "Ok",
      }).ok
    ).toBe(false);

    expect(
      validateManagerUpdateInput({
        id: "fb-123",
        status: "archived",
        managerReply: "Ok",
      }).ok
    ).toBe(false);
  });

  it("validateManagerUpdateInput requires non-empty managerReply for replied and preserves omitted reply for other statuses", () => {
    expect(
      validateManagerUpdateInput({
        id: "fb-123",
        status: "replied",
      }).ok
    ).toBe(false);

    expect(
      validateManagerUpdateInput({
        id: "fb-123",
        status: "replied",
        managerReply: "",
      }).ok
    ).toBe(false);

    expect(
      validateManagerUpdateInput({
        id: "fb-123",
        status: "replied",
        managerReply: "   \n\t  ",
      }).ok
    ).toBe(false);

    expect(
      validateManagerUpdateInput({
        id: "fb-123",
        status: "replied",
        managerReply: null,
      }).ok
    ).toBe(false);

    const validReplied = validateManagerUpdateInput({
      id: "fb-123",
      status: "replied",
      managerReply: "  Đã tiếp nhận và xử lý.  ",
    });
    expect(validReplied.ok).toBe(true);
    if (validReplied.ok) {
      expect(validReplied.data.managerReply).toBe("Đã tiếp nhận và xử lý.");
    }

    for (const status of ["new", "reviewing", "resolved", "closed"] as const) {
      const omitted = validateManagerUpdateInput({ id: "fb-123", status });
      expect(omitted.ok).toBe(true);
      if (omitted.ok) {
        expect(omitted.data.managerReply).toBeUndefined();
      }

      const nullReply = validateManagerUpdateInput({
        id: "fb-123",
        status,
        managerReply: null,
      });
      expect(nullReply.ok).toBe(true);
      if (nullReply.ok) {
        expect(nullReply.data.managerReply).toBeUndefined();
      }

      const emptyReply = validateManagerUpdateInput({
        id: "fb-123",
        status,
        managerReply: "",
      });
      expect(emptyReply.ok).toBe(true);
      if (emptyReply.ok) {
        expect(emptyReply.data.managerReply).toBeUndefined();
      }

      const blankReply = validateManagerUpdateInput({
        id: "fb-123",
        status,
        managerReply: "   \n\t  ",
      });
      expect(blankReply.ok).toBe(true);
      if (blankReply.ok) {
        expect(blankReply.data.managerReply).toBeUndefined();
      }

      const populatedReply = validateManagerUpdateInput({
        id: "fb-123",
        status,
        managerReply: "  Ghi chú xử lý  ",
      });
      expect(populatedReply.ok).toBe(true);
      if (populatedReply.ok) {
        expect(populatedReply.data.managerReply).toBe("Ghi chú xử lý");
      }
    }

    expect(
      validateManagerUpdateInput({
        id: "fb-123",
        status: "resolved",
        managerReply: 12345,
      }).ok
    ).toBe(false);

    expect(
      validateManagerUpdateInput({
        id: "fb-123",
        status: "resolved",
        managerReply: "x".repeat(2001),
      }).ok
    ).toBe(false);
  });

  it("buildManagerUpdatePayload separates status-only updates from reply edits, and resolveManagerReplyUpdate is idempotent", () => {
    // Status-only change on already-replied item omits managerReply
    expect(
      buildManagerUpdatePayload({
        id: "fb-1",
        status: "resolved",
        replyText: "  BQL đã tiếp nhận.  ",
        existingManagerReply: "BQL đã tiếp nhận.",
      })
    ).toEqual({
      id: "fb-1",
      status: "resolved",
    });

    // Status change with genuinely modified reply includes trimmed managerReply
    expect(
      buildManagerUpdatePayload({
        id: "fb-1",
        status: "resolved",
        replyText: "  BQL đã xử lý xong.  ",
        existingManagerReply: "BQL đã tiếp nhận.",
      })
    ).toEqual({
      id: "fb-1",
      status: "resolved",
      managerReply: "BQL đã xử lý xong.",
    });

    // Status=replied always sends trimmed reply for server validation
    expect(
      buildManagerUpdatePayload({
        id: "fb-1",
        status: "replied",
        replyText: "  BQL đã tiếp nhận.  ",
        existingManagerReply: "BQL đã tiếp nhận.",
      })
    ).toEqual({
      id: "fb-1",
      status: "replied",
      managerReply: "BQL đã tiếp nhận.",
    });

    // resolveManagerReplyUpdate: idempotent when incoming reply equals existing reply
    const unchanged = resolveManagerReplyUpdate({
      incomingReply: "  BQL đã tiếp nhận.  ",
      existingReply: "BQL đã tiếp nhận.",
      existingRepliedAt: "2026-12-07T01:00:00.000Z",
      existingRepliedByPlayerId: 3,
      actorPlayerId: 4,
      nowIso: "2026-12-07T02:00:00.000Z",
    });
    expect(unchanged).toEqual({
      managerReply: "BQL đã tiếp nhận.",
      repliedAt: "2026-12-07T01:00:00.000Z",
      repliedByPlayerId: 3,
      replyChanged: false,
    });

    // resolveManagerReplyUpdate: updates metadata only when reply content truly changes
    const changed = resolveManagerReplyUpdate({
      incomingReply: "  BQL đã hoàn tất sửa lỗi.  ",
      existingReply: "BQL đã tiếp nhận.",
      existingRepliedAt: "2026-12-07T01:00:00.000Z",
      existingRepliedByPlayerId: 3,
      actorPlayerId: 4,
      nowIso: "2026-12-07T02:00:00.000Z",
    });
    expect(changed).toEqual({
      managerReply: "BQL đã hoàn tất sửa lỗi.",
      repliedAt: "2026-12-07T02:00:00.000Z",
      repliedByPlayerId: 4,
      replyChanged: true,
    });
  });
});

describe("Phase 3.5 — /api/feedback Integration Tests", () => {
  it("enforces auth, RBAC, IDOR protection, CSRF, DTO privacy, audit logging, and rate limiting", async () => {
    const { sqlitePath } = createTempFeedbackDb();
    process.env.USE_LOCAL_SQLITE = "true";
    process.env.SQLITE_DB_PATH = sqlitePath;

    const p1Cookie = makeCookie({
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

    const p2Cookie = makeCookie({
      id: 2,
      code_order: 2,
      full_name: "Trần Văn Hai",
      short_name: "Hai",
      jersey_number: 9,
      position: "FW",
      role: "Thành viên",
      access_role: "player",
      pin_code: "5678",
    });

    const mgrCookie = makeCookie({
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

    // 1. Guest GET/POST/PATCH -> 401 with Cache-Control: no-store
    const guestGet = await getFeedbackRoute(new NextRequest("http://localhost/api/feedback"));
    expect(guestGet.status).toBe(401);
    expect(guestGet.headers.get("cache-control")).toContain("no-store");

    const guestPost = await postFeedbackRoute(
      new NextRequest("http://localhost/api/feedback", {
        method: "POST",
        headers: {
          "content-type": "application/json",
          origin: "http://localhost",
          host: "localhost",
        },
        body: JSON.stringify({
          category: "bug",
          subject: "Lỗi điểm danh",
          message: "Không bấm được nút điểm danh trên điện thoại.",
        }),
      })
    );
    expect(guestPost.status).toBe(401);
    expect(guestPost.headers.get("cache-control")).toContain("no-store");

    const guestPatch = await patchFeedbackRoute(
      new NextRequest("http://localhost/api/feedback", {
        method: "PATCH",
        headers: {
          "content-type": "application/json",
          origin: "http://localhost",
          host: "localhost",
        },
        body: JSON.stringify({
          id: "any-id",
          status: "replied",
          managerReply: "Đã xử lý",
        }),
      })
    );
    expect(guestPatch.status).toBe(401);
    expect(guestPatch.headers.get("cache-control")).toContain("no-store");

    // 2. Invalid Origin header on POST & PATCH -> 403 CSRF rejection
    const csrfPost = await postFeedbackRoute(
      new NextRequest("http://localhost/api/feedback", {
        method: "POST",
        headers: {
          "content-type": "application/json",
          cookie: p1Cookie,
          origin: "https://evil.example.com",
          host: "localhost",
        },
        body: JSON.stringify({
          category: "bug",
          subject: "Lỗi CSRF",
          message: "Thử gửi từ origin lạ xem có bị chặn không.",
        }),
      })
    );
    expect(csrfPost.status).toBe(403);

    const csrfPatch = await patchFeedbackRoute(
      new NextRequest("http://localhost/api/feedback", {
        method: "PATCH",
        headers: {
          "content-type": "application/json",
          cookie: mgrCookie,
          origin: "https://evil.example.com",
          host: "localhost",
        },
        body: JSON.stringify({
          id: "any-id",
          status: "resolved",
          managerReply: "Done",
        }),
      })
    );
    expect(csrfPatch.status).toBe(403);

    // 3. Invalid POST/PATCH payload -> 400
    const badPost = await postFeedbackRoute(
      new NextRequest("http://localhost/api/feedback", {
        method: "POST",
        headers: {
          "content-type": "application/json",
          cookie: p1Cookie,
          origin: "http://localhost",
          host: "localhost",
        },
        body: JSON.stringify({
          category: "bug",
          subject: "ab",
          message: "short",
        }),
      })
    );
    expect(badPost.status).toBe(400);

    const badPatch = await patchFeedbackRoute(
      new NextRequest("http://localhost/api/feedback", {
        method: "PATCH",
        headers: {
          "content-type": "application/json",
          cookie: mgrCookie,
          origin: "http://localhost",
          host: "localhost",
        },
        body: JSON.stringify({
          id: "fb-1",
          status: "not_a_status",
          managerReply: "Test",
        }),
      })
    );
    expect(badPatch.status).toBe(400);

    // 4. Player1 POST creates feedback (201), ignores spoofed playerId, sanitizes pagePath
    const p1CreateRes = await postFeedbackRoute(
      new NextRequest("http://localhost/api/feedback", {
        method: "POST",
        headers: {
          "content-type": "application/json",
          cookie: p1Cookie,
          origin: "http://localhost",
          host: "localhost",
        },
        body: JSON.stringify({
          playerId: 999,
          category: "ui",
          subject: "Nút điểm danh hơi nhỏ",
          message: "Trên màn hình điện thoại nút xác nhận tham gia hơi sát lề.",
          pagePath: "https://fchdhgonoi.vn/lich-thi-dau?match=5#section-rsvp",
        }),
      })
    );
    expect(p1CreateRes.status).toBe(201);
    const p1CreateJson = await p1CreateRes.json();
    expect(p1CreateJson.item.playerId).toBe(1);
    expect(p1CreateJson.item.pagePath).toBe("/lich-thi-dau");
    expect(p1CreateJson.item.status).toBe("new");
    const p1FeedbackId: string = p1CreateJson.item.id;

    // 5. Player1 GET returns only Player1's feedback
    const p1GetRes = await getFeedbackRoute(
      new NextRequest("http://localhost/api/feedback", {
        headers: { cookie: p1Cookie },
      })
    );
    expect(p1GetRes.status).toBe(200);
    const p1GetJson = await p1GetRes.json();
    expect(p1GetJson.items).toHaveLength(1);
    expect(p1GetJson.items[0].id).toBe(p1FeedbackId);

    // 6. Player2 GET returns empty array; ?playerId=1 or ?id=<p1Id> -> 403
    const p2GetRes = await getFeedbackRoute(
      new NextRequest("http://localhost/api/feedback", {
        headers: { cookie: p2Cookie },
      })
    );
    expect(p2GetRes.status).toBe(200);
    const p2GetJson = await p2GetRes.json();
    expect(p2GetJson.items).toHaveLength(0);

    const p2IdorPlayer = await getFeedbackRoute(
      new NextRequest("http://localhost/api/feedback?playerId=1", {
        headers: { cookie: p2Cookie },
      })
    );
    expect(p2IdorPlayer.status).toBe(403);

    const p2IdorId = await getFeedbackRoute(
      new NextRequest(`http://localhost/api/feedback?id=${encodeURIComponent(p1FeedbackId)}`, {
        headers: { cookie: p2Cookie },
      })
    );
    expect(p2IdorId.status).toBe(403);

    // 7. Player1 PATCH (attempting Manager reply/status change with valid Origin) -> 403
    const p1PatchRes = await patchFeedbackRoute(
      new NextRequest("http://localhost/api/feedback", {
        method: "PATCH",
        headers: {
          "content-type": "application/json",
          cookie: p1Cookie,
          origin: "http://localhost",
          host: "localhost",
        },
        body: JSON.stringify({
          id: p1FeedbackId,
          status: "resolved",
          managerReply: "Tự duyệt luôn",
        }),
      })
    );
    expect(p1PatchRes.status).toBe(403);

    // Create a second feedback item from Player2 so Manager tests filtering & summary
    const p2CreateRes = await postFeedbackRoute(
      new NextRequest("http://localhost/api/feedback", {
        method: "POST",
        headers: {
          "content-type": "application/json",
          cookie: p2Cookie,
          origin: "http://localhost",
          host: "localhost",
        },
        body: JSON.stringify({
          category: "finance_workflow",
          subject: "Hiển thị QR thu quỹ",
          message: "Nên thêm nút sao chép số tài khoản ngay cạnh mã QR.",
          pagePath: "/quy-doi",
        }),
      })
    );
    expect(p2CreateRes.status).toBe(201);
    const p2FeedbackId: string = (await p2CreateRes.json()).item.id;

    // 8. Manager PATCH updates status (replied/resolved) & managerReply, sets repliedAt, records audit_logs
    const mgrPatchReplied = await patchFeedbackRoute(
      new NextRequest("http://localhost/api/feedback", {
        method: "PATCH",
        headers: {
          "content-type": "application/json",
          cookie: mgrCookie,
          origin: "http://localhost",
          host: "localhost",
        },
        body: JSON.stringify({
          id: p1FeedbackId,
          status: "replied",
          managerReply: "BQL đã ghi nhận và sẽ tăng kích thước nút.",
        }),
      })
    );
    expect(mgrPatchReplied.status).toBe(200);
    const mgrPatchRepliedJson = await mgrPatchReplied.json();
    expect(mgrPatchRepliedJson.item.status).toBe("replied");
    expect(mgrPatchRepliedJson.item.managerReply).toBe("BQL đã ghi nhận và sẽ tăng kích thước nút.");
    expect(mgrPatchRepliedJson.item.repliedAt).toBeTruthy();

    const mgrPatchResolved = await patchFeedbackRoute(
      new NextRequest("http://localhost/api/feedback", {
        method: "PATCH",
        headers: {
          "content-type": "application/json",
          cookie: mgrCookie,
          origin: "http://localhost",
          host: "localhost",
        },
        body: JSON.stringify({
          id: p2FeedbackId,
          status: "resolved",
          managerReply: "Đã bổ sung nút sao chép STK.",
        }),
      })
    );
    expect(mgrPatchResolved.status).toBe(200);

    // Verify audit_logs entry
    const verifyRaw = new DatabaseSync(sqlitePath);
    try {
      const auditRows = verifyRaw
        .prepare("SELECT actor_id, actor_role, action, summary FROM audit_logs WHERE action = ?")
        .all("feedback_manager_update") as Array<{
        actor_id: number;
        actor_role: string;
        action: string;
        summary: string;
      }>;
      expect(auditRows.length).toBe(2);
      expect(auditRows[0].actor_id).toBe(3);
      expect(auditRows[0].actor_role).toBe("manager");
    } finally {
      verifyRaw.close();
    }

    // 9. Manager GET returns all feedback + summary, supports category & status filtering, DTO never leaks PII
    const mgrGetAll = await getFeedbackRoute(
      new NextRequest("http://localhost/api/feedback", {
        headers: { cookie: mgrCookie },
      })
    );
    expect(mgrGetAll.status).toBe(200);
    const mgrAllJson = await mgrGetAll.json();
    expect(mgrAllJson.items).toHaveLength(2);
    expect(mgrAllJson.summary).toEqual({
      total: 2,
      unresolved: 1,
      completed: 1,
    });

    for (const dto of mgrAllJson.items as Array<Record<string, unknown>>) {
      expect(dto).not.toHaveProperty("phone");
      expect(dto).not.toHaveProperty("pin_code");
      expect(dto).not.toHaveProperty("notes");
      expect(dto).not.toHaveProperty("username");
      expect(dto).not.toHaveProperty("ip");
      expect(dto).not.toHaveProperty("userAgent");
      expect(dto).not.toHaveProperty("user_agent");
    }

    const mgrFilterCat = await getFeedbackRoute(
      new NextRequest("http://localhost/api/feedback?category=ui", {
        headers: { cookie: mgrCookie },
      })
    );
    expect(mgrFilterCat.status).toBe(200);
    const mgrFilterCatJson = await mgrFilterCat.json();
    expect(mgrFilterCatJson.items).toHaveLength(1);
    expect(mgrFilterCatJson.items[0].id).toBe(p1FeedbackId);

    const mgrFilterStatus = await getFeedbackRoute(
      new NextRequest("http://localhost/api/feedback?status=resolved", {
        headers: { cookie: mgrCookie },
      })
    );
    expect(mgrFilterStatus.status).toBe(200);
    const mgrFilterStatusJson = await mgrFilterStatus.json();
    expect(mgrFilterStatusJson.items).toHaveLength(1);
    expect(mgrFilterStatusJson.items[0].id).toBe(p2FeedbackId);

    // 10. Rate limit exceeded on POST returns 429 (LOCAL_RATE_LIMIT_MAX = 20)
    // Player2 already made 1 POST above; 19 more succeed, 21st returns 429.
    for (let i = 0; i < 19; i++) {
      const res = await postFeedbackRoute(
        new NextRequest("http://localhost/api/feedback", {
          method: "POST",
          headers: {
            "content-type": "application/json",
            cookie: p2Cookie,
            origin: "http://localhost",
            host: "localhost",
          },
          body: JSON.stringify({
            category: "feature",
            subject: `Đề xuất ${i}`,
            message: "Nội dung đề xuất hợp lệ để kiểm tra giới hạn tần suất.",
          }),
        })
      );
      expect(res.status).toBe(201);
    }

    const rateLimitedRes = await postFeedbackRoute(
      new NextRequest("http://localhost/api/feedback", {
        method: "POST",
        headers: {
          "content-type": "application/json",
          cookie: p2Cookie,
          origin: "http://localhost",
          host: "localhost",
        },
        body: JSON.stringify({
          category: "feature",
          subject: "Đề xuất vượt ngưỡng",
          message: "Yêu cầu thứ 21 trong 1 phút phải trả về mã 429.",
        }),
      })
    );
    expect(rateLimitedRes.status).toBe(429);
  });

  it("rejects empty/missing managerReply when status=replied without mutating DB, and preserves existing reply when managerReply is omitted", async () => {
    vi.resetModules();
    const { sqlitePath } = createTempFeedbackDb();
    process.env.USE_LOCAL_SQLITE = "true";
    process.env.SQLITE_DB_PATH = sqlitePath;

    const {
      PATCH: isolatedPatchFeedbackRoute,
      POST: isolatedPostFeedbackRoute,
    } = await import("@/app/api/feedback/route");

    const p1Cookie = makeCookie({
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

    const mgrCookie = makeCookie({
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

    // Player creates feedback
    const createRes = await isolatedPostFeedbackRoute(
      new NextRequest("http://localhost/api/feedback", {
        method: "POST",
        headers: {
          "content-type": "application/json",
          cookie: p1Cookie,
          origin: "http://localhost",
          host: "localhost",
        },
        body: JSON.stringify({
          category: "bug",
          subject: "Kiểm tra phản hồi BQL",
          message: "Đảm bảo câu trả lời cũ không bị xóa khi cập nhật trạng thái.",
          pagePath: "/lich-thi-dau",
        }),
      })
    );
    expect(createRes.status).toBe(201);
    const feedbackId: string = (await createRes.json()).item.id;

    // 1. Failed validation: status=replied with missing managerReply -> 400 & no DB mutation
    const missingReplyRes = await isolatedPatchFeedbackRoute(
      new NextRequest("http://localhost/api/feedback", {
        method: "PATCH",
        headers: {
          "content-type": "application/json",
          cookie: mgrCookie,
          origin: "http://localhost",
          host: "localhost",
        },
        body: JSON.stringify({
          id: feedbackId,
          status: "replied",
        }),
      })
    );
    expect(missingReplyRes.status).toBe(400);

    // 2. Failed validation: status=replied with whitespace managerReply -> 400 & no DB mutation
    const blankReplyRes = await isolatedPatchFeedbackRoute(
      new NextRequest("http://localhost/api/feedback", {
        method: "PATCH",
        headers: {
          "content-type": "application/json",
          cookie: mgrCookie,
          origin: "http://localhost",
          host: "localhost",
        },
        body: JSON.stringify({
          id: feedbackId,
          status: "replied",
          managerReply: "   ",
        }),
      })
    );
    expect(blankReplyRes.status).toBe(400);

    // Confirm row remained untouched in DB and no audit_logs written
    const checkBeforeRaw = new DatabaseSync(sqlitePath);
    try {
      const row = checkBeforeRaw
        .prepare("SELECT status, manager_reply, replied_at FROM player_feedback WHERE id = ?")
        .get(feedbackId) as { status: string; manager_reply: string; replied_at: string | null };
      expect(row.status).toBe("new");
      expect(row.manager_reply).toBe("");
      expect(row.replied_at).toBeNull();

      const auditCount = checkBeforeRaw
        .prepare("SELECT COUNT(*) AS cnt FROM audit_logs WHERE action = ?")
        .get("feedback_manager_update") as { cnt: number };
      expect(auditCount.cnt).toBe(0);
    } finally {
      checkBeforeRaw.close();
    }

    // 3. Valid reply sets managerReply and repliedAt
    const originalReply = "BQL đã tiếp nhận và sẽ xử lý trong tuần này.";
    const validReplyRes = await isolatedPatchFeedbackRoute(
      new NextRequest("http://localhost/api/feedback", {
        method: "PATCH",
        headers: {
          "content-type": "application/json",
          cookie: mgrCookie,
          origin: "http://localhost",
          host: "localhost",
        },
        body: JSON.stringify({
          id: feedbackId,
          status: "replied",
          managerReply: originalReply,
        }),
      })
    );
    expect(validReplyRes.status).toBe(200);
    const validReplyJson = await validReplyRes.json();
    const originalRepliedAt = validReplyJson.item.repliedAt;
    expect(validReplyJson.item.managerReply).toBe(originalReply);
    expect(originalRepliedAt).toBeTruthy();

    // 4. Another failed validation (status=replied, empty managerReply) must NOT alter existing reply/status
    const failedOverExistingRes = await isolatedPatchFeedbackRoute(
      new NextRequest("http://localhost/api/feedback", {
        method: "PATCH",
        headers: {
          "content-type": "application/json",
          cookie: mgrCookie,
          origin: "http://localhost",
          host: "localhost",
        },
        body: JSON.stringify({
          id: feedbackId,
          status: "replied",
          managerReply: "",
        }),
      })
    );
    expect(failedOverExistingRes.status).toBe(400);

    // 5. Add a second Manager (id=4) to verify replied_by_player_id=3 is also preserved on status-only transitions
    const seedMgr2Raw = new DatabaseSync(sqlitePath);
    try {
      seedMgr2Raw
        .prepare(
          `INSERT INTO players (
            id, code_order, full_name, short_name, jersey_number, position,
            phone, birth_year, avatar_url, role, access_role, pin_code, status, notes
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
        )
        .run(
          4,
          4,
          "Phạm Phó Quản Lý",
          "Phó QL",
          2,
          "DF",
          "0904444444",
          "1990",
          "",
          "Thủ quỹ",
          "manager",
          "8888",
          "Đang sinh hoạt",
          "Ghi chú BQL 2"
        );
    } finally {
      seedMgr2Raw.close();
    }

    const mgr2Cookie = makeCookie({
      id: 4,
      code_order: 4,
      full_name: "Phạm Phó Quản Lý",
      short_name: "Phó QL",
      jersey_number: 2,
      position: "DF",
      role: "Thủ quỹ",
      access_role: "manager",
      pin_code: "8888",
    });

    // Status transitions with omitted, null, empty string, and whitespace-only managerReply
    // must preserve existing manager_reply, replied_at, and replied_by_player_id (3).
    const statusPreservationCases: Array<{
      label: string;
      body: Record<string, unknown>;
      expectedStatus: string;
    }> = [
      {
        label: "omitted managerReply",
        body: { id: feedbackId, status: "resolved" },
        expectedStatus: "resolved",
      },
      {
        label: "null managerReply",
        body: { id: feedbackId, status: "reviewing", managerReply: null },
        expectedStatus: "reviewing",
      },
      {
        label: "empty string managerReply",
        body: { id: feedbackId, status: "resolved", managerReply: "" },
        expectedStatus: "resolved",
      },
      {
        label: "whitespace-only managerReply",
        body: { id: feedbackId, status: "closed", managerReply: "   \n\t  " },
        expectedStatus: "closed",
      },
      {
        label: "idempotent identical managerReply on status=resolved",
        body: {
          id: feedbackId,
          status: "resolved",
          managerReply: `  ${originalReply}  `,
        },
        expectedStatus: "resolved",
      },
      {
        label: "idempotent identical managerReply on status=replied",
        body: {
          id: feedbackId,
          status: "replied",
          managerReply: originalReply,
        },
        expectedStatus: "replied",
      },
    ];

    for (const testCase of statusPreservationCases) {
      const res = await isolatedPatchFeedbackRoute(
        new NextRequest("http://localhost/api/feedback", {
          method: "PATCH",
          headers: {
            "content-type": "application/json",
            cookie: mgr2Cookie,
            origin: "http://localhost",
            host: "localhost",
          },
          body: JSON.stringify(testCase.body),
        })
      );
      expect(res.status, testCase.label).toBe(200);
      const json = await res.json();
      expect(json.item.status, testCase.label).toBe(testCase.expectedStatus);
      expect(json.item.managerReply, testCase.label).toBe(originalReply);
      expect(json.item.repliedAt, testCase.label).toBe(originalRepliedAt);

      const verifyCaseRaw = new DatabaseSync(sqlitePath);
      try {
        const row = verifyCaseRaw
          .prepare(
            "SELECT status, manager_reply, replied_at, replied_by_player_id FROM player_feedback WHERE id = ?"
          )
          .get(feedbackId) as {
          status: string;
          manager_reply: string;
          replied_at: string | null;
          replied_by_player_id: number | null;
        };
        expect(row.status, testCase.label).toBe(testCase.expectedStatus);
        expect(row.manager_reply, testCase.label).toBe(originalReply);
        expect(row.replied_at, testCase.label).toBe(originalRepliedAt);
        expect(row.replied_by_player_id, testCase.label).toBe(3);
      } finally {
        verifyCaseRaw.close();
      }
    }

    // 6. When Manager B genuinely edits the reply text, manager_reply, replied_at, and replied_by_player_id update to Manager B (4)
    const updatedReplyByMgr2 = "Phó Quản Lý xác nhận đã khắc phục triệt để.";
    const realEditRes = await isolatedPatchFeedbackRoute(
      new NextRequest("http://localhost/api/feedback", {
        method: "PATCH",
        headers: {
          "content-type": "application/json",
          cookie: mgr2Cookie,
          origin: "http://localhost",
          host: "localhost",
        },
        body: JSON.stringify({
          id: feedbackId,
          status: "resolved",
          managerReply: updatedReplyByMgr2,
        }),
      })
    );
    expect(realEditRes.status).toBe(200);
    const realEditJson = await realEditRes.json();
    expect(realEditJson.item.status).toBe("resolved");
    expect(realEditJson.item.managerReply).toBe(updatedReplyByMgr2);

    const checkAfterRaw = new DatabaseSync(sqlitePath);
    try {
      const finalRow = checkAfterRaw
        .prepare(
          "SELECT status, manager_reply, replied_at, replied_by_player_id FROM player_feedback WHERE id = ?"
        )
        .get(feedbackId) as {
        status: string;
        manager_reply: string;
        replied_at: string | null;
        replied_by_player_id: number | null;
      };
      expect(finalRow.status).toBe("resolved");
      expect(finalRow.manager_reply).toBe(updatedReplyByMgr2);
      expect(finalRow.replied_by_player_id).toBe(4);
      expect(finalRow.replied_at).toBeTruthy();

      // Exact audit_logs count: 1 reply by Mgr1 + 6 preservation/idempotent updates by Mgr2 + 1 real reply edit by Mgr2 = 8
      const auditCount = checkAfterRaw
        .prepare("SELECT COUNT(*) AS cnt FROM audit_logs WHERE action = ?")
        .get("feedback_manager_update") as { cnt: number };
      expect(auditCount.cnt).toBe(8);
    } finally {
      checkAfterRaw.close();
    }
  });
});
