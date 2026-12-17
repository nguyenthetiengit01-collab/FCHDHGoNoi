import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";
import { NextRequest } from "next/server";
import { afterEach, describe, expect, it, vi } from "vitest";
import { GET as getAuthRoute, POST as postAuthRoute } from "@/app/api/auth/route";
import { GET as getTeamRoute, POST as postTeamRoute } from "@/app/api/team/route";
import { GET as getExportRoute } from "@/app/api/export/route";
import { GET as getAuditLogsRoute } from "@/app/api/audit-logs/route";
import { GET as getFeedbackRoute, PATCH as patchFeedbackRoute } from "@/app/api/feedback/route";
import { POST as postImportRoute } from "@/app/api/import/route";
import {
  createSessionToken,
  hashPassword,
  PIN_CHANGE_REQUIRED_ERROR_CODE,
  requiresMandatoryPinChange,
  SESSION_COOKIE_NAME,
  verifyCredentials,
  verifyPassword,
} from "./auth";
import * as dbModule from "./db";
import type { AsyncDb, AsyncDbTx } from "./db";
import type { Player } from "@/types/app";

const TEST_SECRET = "force-must-change-pin-test-secret-at-least-32-chars!";
const tempDirs: string[] = [];
const openRawDbs: DatabaseSync[] = [];

function createIsolatedDb() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "fc-must-pin-"));
  tempDirs.push(dir);
  const sqlitePath = path.join(dir, "test.sqlite");
  const raw = new DatabaseSync(sqlitePath);
  openRawDbs.push(raw);
  raw.exec(`
    CREATE TABLE team_settings (
      id INTEGER PRIMARY KEY CHECK (id = 1),
      team_name TEXT NOT NULL DEFAULT 'FC HĐH Gò Nổi tại TP.HCM',
      short_name TEXT NOT NULL DEFAULT 'Gò Nổi FC',
      default_match_fee INTEGER NOT NULL DEFAULT 100000,
      bank_bin TEXT NOT NULL DEFAULT '970422',
      bank_name TEXT NOT NULL DEFAULT 'MB Bank',
      bank_account_no TEXT NOT NULL DEFAULT '',
      bank_account_name TEXT NOT NULL DEFAULT 'NGUYEN THE TIENG',
      tournament_fund_reserve INTEGER NOT NULL DEFAULT 0,
      tournament_fund_note TEXT NOT NULL DEFAULT '',
      fanpage_url TEXT NOT NULL DEFAULT ''
    );
    INSERT INTO team_settings (id) VALUES (1);

    CREATE TABLE players (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      code_order INTEGER NOT NULL,
      full_name TEXT NOT NULL,
      short_name TEXT NOT NULL,
      jersey_number INTEGER,
      position TEXT NOT NULL DEFAULT 'Đa năng',
      phone TEXT NOT NULL DEFAULT '',
      birth_year TEXT NOT NULL DEFAULT '',
      avatar_url TEXT NOT NULL DEFAULT '',
      profile_image_url TEXT NOT NULL DEFAULT '',
      bio TEXT NOT NULL DEFAULT '',
      hometown TEXT NOT NULL DEFAULT '',
      nickname TEXT NOT NULL DEFAULT '',
      playing_style TEXT NOT NULL DEFAULT '',
      gallery_urls_json TEXT NOT NULL DEFAULT '[]',
      role TEXT NOT NULL DEFAULT 'Thành viên',
      access_role TEXT NOT NULL DEFAULT 'player',
      username TEXT NOT NULL DEFAULT '',
      pin_code TEXT NOT NULL DEFAULT '1234',
      must_change_pin INTEGER NOT NULL DEFAULT 0,
      status TEXT NOT NULL DEFAULT 'active',
      notes TEXT NOT NULL DEFAULT ''
    );

    CREATE TABLE matches (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      match_number INTEGER NOT NULL DEFAULT 1,
      label TEXT NOT NULL DEFAULT 'Trận 1',
      match_date TEXT NOT NULL DEFAULT '2026-12-08',
      kickoff_time TEXT NOT NULL DEFAULT '19:00',
      venue TEXT NOT NULL DEFAULT 'Sân Vĩnh Lộc',
      opponent TEXT NOT NULL DEFAULT 'Nội bộ',
      fee_per_player INTEGER NOT NULL DEFAULT 100000,
      pitch_cost INTEGER NOT NULL DEFAULT 500000,
      payer_name TEXT NOT NULL DEFAULT '',
      team_score INTEGER,
      opponent_score INTEGER,
      status TEXT NOT NULL DEFAULT 'scheduled',
      notes TEXT NOT NULL DEFAULT ''
    );

    CREATE TABLE match_attendances (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      match_id INTEGER NOT NULL,
      player_id INTEGER NOT NULL,
      rsvp_status TEXT NOT NULL DEFAULT 'pending',
      played INTEGER NOT NULL DEFAULT 0,
      paid INTEGER NOT NULL DEFAULT 0,
      amount INTEGER NOT NULL DEFAULT 0,
      paid_at TEXT NOT NULL DEFAULT '',
      note TEXT NOT NULL DEFAULT ''
    );

    CREATE TABLE expenses (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      expense_date TEXT NOT NULL DEFAULT '2026-12-08',
      category TEXT NOT NULL DEFAULT 'Tiền sân',
      description TEXT NOT NULL DEFAULT '',
      amount INTEGER NOT NULL DEFAULT 0,
      payer_name TEXT NOT NULL DEFAULT '',
      note TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL DEFAULT ''
    );

    CREATE TABLE other_incomes (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      income_date TEXT NOT NULL DEFAULT '2026-12-08',
      source TEXT NOT NULL DEFAULT '',
      description TEXT NOT NULL DEFAULT '',
      amount INTEGER NOT NULL DEFAULT 0,
      note TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL DEFAULT ''
    );

    CREATE TABLE club_posts (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      title TEXT NOT NULL DEFAULT '',
      category TEXT NOT NULL DEFAULT '',
      summary TEXT NOT NULL DEFAULT '',
      content TEXT NOT NULL DEFAULT '',
      image_url TEXT NOT NULL DEFAULT '',
      gallery_urls_json TEXT NOT NULL DEFAULT '[]',
      published_date TEXT NOT NULL DEFAULT '',
      author_name TEXT NOT NULL DEFAULT '',
      is_pinned INTEGER NOT NULL DEFAULT 0,
      is_published INTEGER NOT NULL DEFAULT 1,
      created_at TEXT NOT NULL DEFAULT ''
    );

    CREATE TABLE sponsors (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL DEFAULT '',
      tier TEXT NOT NULL DEFAULT '',
      logo_url TEXT NOT NULL DEFAULT '',
      website_url TEXT NOT NULL DEFAULT '',
      contribution_amount INTEGER NOT NULL DEFAULT 0,
      contribution_note TEXT NOT NULL DEFAULT '',
      start_date TEXT NOT NULL DEFAULT '',
      end_date TEXT NOT NULL DEFAULT '',
      display_positions_json TEXT NOT NULL DEFAULT '[]',
      is_active INTEGER NOT NULL DEFAULT 1,
      sort_order INTEGER NOT NULL DEFAULT 0,
      note TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL DEFAULT ''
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

  const txWrapper: AsyncDbTx = {
    async query<T>(sql: string, params: unknown[] = []): Promise<T[]> {
      return raw.prepare(sql).all(...(params as never[])) as T[];
    },
    async queryOne<T>(sql: string, params: unknown[] = []): Promise<T | null> {
      return (raw.prepare(sql).get(...(params as never[])) as T | undefined) ?? null;
    },
    async run(sql: string, params: unknown[] = []) {
      const info = raw.prepare(sql).run(...(params as never[]));
      return {
        lastInsertRowid: Number(info.lastInsertRowid || 0),
        changes: Number(info.changes || 0),
      };
    },
    async exec(sql: string) {
      raw.exec(sql);
    },
  };

  const db: AsyncDb = {
    ...txWrapper,
    async batch(statements) {
      for (const s of statements) {
        await txWrapper.run(s.sql, s.params);
      }
    },
    async transaction<T>(fn: (tx: AsyncDbTx) => Promise<T>): Promise<T> {
      raw.exec("BEGIN IMMEDIATE");
      try {
        const res = await fn(txWrapper);
        raw.exec("COMMIT");
        return res;
      } catch (err) {
        raw.exec("ROLLBACK");
        throw err;
      }
    },
  };

  return { raw, db };
}

function seedPlayer(
  raw: DatabaseSync,
  overrides: Partial<{
    id: number;
    username: string;
    pin_code: string;
    must_change_pin: number;
    access_role: "manager" | "player";
    status: string;
  }> = {}
) {
  const id = overrides.id ?? 1;
  const username = overrides.username ?? "QA_MANAGER_363B";
  const pinCode = overrides.pin_code ?? hashPassword("849201736455");
  const mustChangePin = overrides.must_change_pin ?? 1;
  const accessRole = overrides.access_role ?? "manager";
  const status = overrides.status ?? "active";

  raw
    .prepare(
      `INSERT INTO players (
        id, code_order, full_name, short_name, jersey_number,
        position, phone, role, access_role, username, pin_code, must_change_pin, status
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    )
    .run(
      id,
      id,
      "QA Manager",
      "QA Mgr",
      1,
      "MF",
      "0900000001",
      "Ban Quản Lý",
      accessRole,
      username,
      pinCode,
      mustChangePin,
      status
    );
}

describe("Force must_change_pin Enforcement & Atomic PIN Change", () => {
  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllEnvs();
    while (openRawDbs.length > 0) {
      const raw = openRawDbs.pop();
      try {
        raw?.close();
      } catch {
        // ignore
      }
    }
    while (tempDirs.length > 0) {
      const dir = tempDirs.pop();
      if (dir) fs.rmSync(dir, { recursive: true, force: true });
    }
  });

  it("1-3. requiresMandatoryPinChange enforces must_change_pin=1, allows must_change_pin=0 non-default, and enforces legacy default PIN", () => {
    const nonDefaultHash = hashPassword("849201736455");
    expect(
      requiresMandatoryPinChange({ pin_code: nonDefaultHash, must_change_pin: 1 })
    ).toBe(true);
    expect(
      requiresMandatoryPinChange({ pin_code: nonDefaultHash, must_change_pin: 0 })
    ).toBe(false);
    expect(
      requiresMandatoryPinChange({ pin_code: "1234", must_change_pin: 0 })
    ).toBe(true);
    expect(
      requiresMandatoryPinChange({
        pin_code: hashPassword("1234"),
        must_change_pin: 0,
      })
    ).toBe(true);
  });

  it("rejects shared PINs and requires a private temporary PIN after a manager reset", async () => {
    vi.stubEnv("AUTH_SECRET", TEST_SECRET);
    const { raw, db } = createIsolatedDb();
    seedPlayer(raw, { must_change_pin: 0 });
    seedPlayer(raw, { id: 2, username: "member37", access_role: "player", pin_code: "1234", must_change_pin: 0 });
    vi.spyOn(dbModule, "getAsyncDb").mockReturnValue(db);
    const token = (id: number) => createSessionToken(raw.prepare("SELECT * FROM players WHERE id = ?").get(id) as unknown as Player);
    const manager = token(1);
    const stale = token(2);
    const post = (cookie: string, action: string, payload: object) => postTeamRoute(new NextRequest("http://localhost:3000/api/team", {
      method: "POST",
      headers: { "content-type": "application/json", origin: "http://localhost:3000", host: "localhost:3000", cookie: SESSION_COOKIE_NAME + "=" + cookie },
      body: JSON.stringify({ action, payload }),
    }));
    expect((await post(stale, "change_own_password", { player_id: 2, old_pin: "1234", new_pin: "TestOnly!37" })).status).toBe(401);
    for (const new_pin of ["", "1234", "123456", hashPassword("1234")]) {
      expect((await post(manager, "reset_player_password", { player_id: 2, new_pin })).status).toBe(400);
    }
    const temporary = "Private!37";
    const response = await post(manager, "reset_player_password", { player_id: 2, new_pin: temporary });
    expect(response.status).toBe(200);
    const body = await response.text();
    expect(body).not.toContain(temporary);
    expect(body).not.toContain("scrypt$");
    const row = raw.prepare("SELECT * FROM players WHERE id = 2").get() as unknown as Player;
    expect(row.must_change_pin).toBe(1);
    expect(row.pin_code).toMatch(/^scrypt\$/);
    expect(verifyPassword(temporary, row.pin_code)).toBe(true);
    expect((await verifyCredentials("member37", temporary, "127.0.0.37")).mustChangePassword).toBe(true);
    expect((await post(stale, "change_own_password", { player_id: 2, old_pin: temporary, new_pin: "NewPrivate!37" })).status).toBe(401);
  }, 15000);

  it("4-5. Login API and GET /api/auth propagate mustChangePassword=true without clearing must_change_pin or exposing pin_code", async () => {
    vi.stubEnv("AUTH_SECRET", TEST_SECRET);
    const { raw, db } = createIsolatedDb();
    const tempPin = "739104825619";
    seedPlayer(raw, {
      id: 1,
      username: "QA_MANAGER_363B",
      pin_code: hashPassword(tempPin),
      must_change_pin: 1,
    });
    vi.spyOn(dbModule, "getAsyncDb").mockReturnValue(db);

    const verifyRes = await verifyCredentials("QA_MANAGER_363B", tempPin, "127.0.0.1");
    expect(verifyRes.success).toBe(true);
    expect(verifyRes.mustChangePassword).toBe(true);

    const loginReq = new NextRequest("http://localhost:3000/api/auth", {
      method: "POST",
      headers: {
        "content-type": "application/json",
        origin: "http://localhost:3000",
        host: "localhost:3000",
      },
      body: JSON.stringify({
        action: "login",
        username: "QA_MANAGER_363B",
        pin: tempPin,
      }),
    });
    const loginRes = await postAuthRoute(loginReq);
    expect(loginRes.status).toBe(200);
    const loginJson = await loginRes.json();
    expect(loginJson.success).toBe(true);
    expect(loginJson.mustChangePassword).toBe(true);
    expect(loginJson.player.pin_code).toBe("");

    // DB flag must remain 1 after login
    const dbRow = raw
      .prepare("SELECT must_change_pin FROM players WHERE id = 1")
      .get() as { must_change_pin: number };
    expect(dbRow.must_change_pin).toBe(1);

    // GET /api/auth with session cookie must also report mustChangePassword: true
    const setCookie = loginRes.headers.get("set-cookie") || "";
    const cookieMatch = setCookie.match(new RegExp(`${SESSION_COOKIE_NAME}=([^;]+)`));
    expect(cookieMatch).not.toBeNull();

    const getReq = new NextRequest("http://localhost:3000/api/auth", {
      method: "GET",
      headers: {
        cookie: `${SESSION_COOKIE_NAME}=${cookieMatch![1]}`,
      },
    });
    const getRes = await getAuthRoute(getReq);
    expect(getRes.status).toBe(200);
    const getJson = await getRes.json();
    expect(getJson.authenticated).toBe(true);
    expect(getJson.mustChangePassword).toBe(true);
    expect(getJson.player.pin_code).toBe("");
  });

  it("7-8. Successful change_own_password clears must_change_pin=0 & records audit; failed change preserves must_change_pin=1", async () => {
    vi.stubEnv("AUTH_SECRET", TEST_SECRET);
    const { raw, db } = createIsolatedDb();
    const tempPin = "739104825619";
    seedPlayer(raw, {
      id: 1,
      username: "QA_MANAGER_363B",
      pin_code: hashPassword(tempPin),
      must_change_pin: 1,
    });
    vi.spyOn(dbModule, "getAsyncDb").mockReturnValue(db);

    const playerRow = raw
      .prepare("SELECT * FROM players WHERE id = 1")
      .get() as unknown as Player;
    const sessionToken = createSessionToken(playerRow, 24);

    // Failed attempt: wrong current PIN
    const badOldReq = new NextRequest("http://localhost:3000/api/team", {
      method: "POST",
      headers: {
        "content-type": "application/json",
        origin: "http://localhost:3000",
        host: "localhost:3000",
        cookie: `${SESSION_COOKIE_NAME}=${sessionToken}`,
      },
      body: JSON.stringify({
        action: "change_own_password",
        payload: {
          player_id: 1,
          old_pin: "999999",
          new_pin: "GoNoi2026!Secure",
        },
      }),
    });
    const badOldRes = await postTeamRoute(badOldReq);
    expect(badOldRes.status).toBe(400);
    const afterFail = raw
      .prepare("SELECT must_change_pin, pin_code FROM players WHERE id = 1")
      .get() as { must_change_pin: number; pin_code: string };
    expect(afterFail.must_change_pin).toBe(1);
    expect(verifyPassword(tempPin, afterFail.pin_code)).toBe(true);

    // Reusing the temporary PIN must leave the account locked even without client validation.
    const reused = await postTeamRoute(new NextRequest(badOldReq.url, {
      method: "POST",
      headers: badOldReq.headers,
      body: JSON.stringify({
        action: "change_own_password",
        payload: { player_id: 1, old_pin: tempPin, new_pin: tempPin },
      }),
    }));
    expect(reused.status).toBe(400);
    expect((await reused.json()).error).toContain("khác mã hiện tại");
    expect(raw.prepare("SELECT must_change_pin, pin_code FROM players WHERE id = 1").get())
      .toMatchObject({ must_change_pin: 1, pin_code: playerRow.pin_code });

    // Failed attempt: weak new PIN
    const weakNewReq = new NextRequest("http://localhost:3000/api/team", {
      method: "POST",
      headers: {
        "content-type": "application/json",
        origin: "http://localhost:3000",
        host: "localhost:3000",
        cookie: `${SESSION_COOKIE_NAME}=${sessionToken}`,
      },
      body: JSON.stringify({
        action: "change_own_password",
        payload: {
          player_id: 1,
          old_pin: tempPin,
          new_pin: "1234",
        },
      }),
    });
    const weakNewRes = await postTeamRoute(weakNewReq);
    expect(weakNewRes.status).toBe(400);
    const afterWeak = raw
      .prepare("SELECT must_change_pin FROM players WHERE id = 1")
      .get() as { must_change_pin: number };
    expect(afterWeak.must_change_pin).toBe(1);

    // Successful change
    const newStrongPin = "GoNoi2026#9988";
    const okReq = new NextRequest("http://localhost:3000/api/team", {
      method: "POST",
      headers: {
        "content-type": "application/json",
        origin: "http://localhost:3000",
        host: "localhost:3000",
        cookie: `${SESSION_COOKIE_NAME}=${sessionToken}`,
      },
      body: JSON.stringify({
        action: "change_own_password",
        payload: {
          player_id: 1,
          old_pin: tempPin,
          new_pin: newStrongPin,
        },
      }),
    });
    const okRes = await postTeamRoute(okReq);
    expect(okRes.status).toBe(200);

    const afterOk = raw
      .prepare("SELECT must_change_pin, pin_code FROM players WHERE id = 1")
      .get() as { must_change_pin: number; pin_code: string };
    expect(afterOk.must_change_pin).toBe(0);
    expect(verifyPassword(newStrongPin, afterOk.pin_code)).toBe(true);

    const audits = raw
      .prepare("SELECT action, summary FROM audit_logs WHERE action = 'change_own_password'")
      .all() as Array<{ action: string; summary: string }>;
    expect(audits).toHaveLength(1);
    expect(audits[0].summary).not.toContain(newStrongPin);
    expect(audits[0].summary).not.toContain(tempPin);
    expect(audits[0].summary).not.toContain("scrypt$");

    // GET /api/auth with re-issued cookie must now report mustChangePassword: false
    const okCookie = okRes.headers.get("set-cookie") || "";
    const okMatch = okCookie.match(new RegExp(`${SESSION_COOKIE_NAME}=([^;]+)`));
    expect(okMatch).not.toBeNull();
    const getAfterReq = new NextRequest("http://localhost:3000/api/auth", {
      method: "GET",
      headers: { cookie: `${SESSION_COOKIE_NAME}=${okMatch![1]}` },
    });
    const getAfterRes = await getAuthRoute(getAfterReq);
    const getAfterJson = await getAfterRes.json();
    expect(getAfterJson.authenticated).toBe(true);
    expect(getAfterJson.mustChangePassword).toBe(false);
  });

  it("9. Rolls back both pin_code/must_change_pin and audit_logs if audit write fails atomically", async () => {
    vi.stubEnv("AUTH_SECRET", TEST_SECRET);
    const { raw, db } = createIsolatedDb();
    const tempPin = "739104825619";
    const initialHash = hashPassword(tempPin);
    seedPlayer(raw, {
      id: 1,
      username: "QA_MANAGER_363B",
      pin_code: initialHash,
      must_change_pin: 1,
    });
    vi.spyOn(dbModule, "getAsyncDb").mockReturnValue(db);
    vi.spyOn(dbModule, "recordAuditLog").mockRejectedValueOnce(
      new Error("Simulated audit log failure")
    );

    const playerRow = raw
      .prepare("SELECT * FROM players WHERE id = 1")
      .get() as unknown as Player;
    const sessionToken = createSessionToken(playerRow, 24);

    const req = new NextRequest("http://localhost:3000/api/team", {
      method: "POST",
      headers: {
        "content-type": "application/json",
        origin: "http://localhost:3000",
        host: "localhost:3000",
        cookie: `${SESSION_COOKIE_NAME}=${sessionToken}`,
      },
      body: JSON.stringify({
        action: "change_own_password",
        payload: {
          player_id: 1,
          old_pin: tempPin,
          new_pin: "GoNoi2026#Rollback",
        },
      }),
    });

    const res = await postTeamRoute(req);
    expect(res.status).toBe(500);

    const afterRollback = raw
      .prepare("SELECT must_change_pin, pin_code FROM players WHERE id = 1")
      .get() as { must_change_pin: number; pin_code: string };
    expect(afterRollback.must_change_pin).toBe(1);
    expect(afterRollback.pin_code).toBe(initialHash);

    const audits = raw.prepare("SELECT COUNT(*) AS cnt FROM audit_logs").get() as {
      cnt: number;
    };
    expect(audits.cnt).toBe(0);
  });

  it("1-7, 11-12. Blocks all protected APIs for Manager with must_change_pin=1, allows GET /api/auth, logout, and own-PIN change, then restores normal session", async () => {
    vi.stubEnv("AUTH_SECRET", TEST_SECRET);
    const { raw, db } = createIsolatedDb();
    const tempPin = "739104825619";
    seedPlayer(raw, {
      id: 1,
      username: "QA_MANAGER_363B",
      pin_code: hashPassword(tempPin),
      must_change_pin: 1,
      access_role: "manager",
      status: "active",
    });
    seedPlayer(raw, {
      id: 2,
      username: "PLAYER_TWO",
      pin_code: hashPassword("PlayerTwo#2026"),
      must_change_pin: 0,
      access_role: "player",
      status: "active",
    });
    vi.spyOn(dbModule, "getAsyncDb").mockReturnValue(db);

    const mgrRow = raw.prepare("SELECT * FROM players WHERE id = 1").get() as unknown as Player;
    const sessionToken = createSessionToken(mgrRow, 24);
    const authHeaders = {
      "content-type": "application/json",
      origin: "http://localhost:3000",
      host: "localhost:3000",
      cookie: `${SESSION_COOKIE_NAME}=${sessionToken}`,
    };

    // 1. Finance API blocked
    const financeRes = await postTeamRoute(
      new NextRequest("http://localhost:3000/api/team", {
        method: "POST",
        headers: authHeaders,
        body: JSON.stringify({
          action: "upsert_expense",
          payload: { category: "Tiền sân", description: "Bypass", amount: 100000 },
        }),
      })
    );
    expect(financeRes.status).toBe(403);
    expect((await financeRes.json()).code).toBe(PIN_CHANGE_REQUIRED_ERROR_CODE);

    // 2. Player management API blocked
    const playerRes = await postTeamRoute(
      new NextRequest("http://localhost:3000/api/team", {
        method: "POST",
        headers: authHeaders,
        body: JSON.stringify({
          action: "upsert_player",
          payload: { full_name: "Bypass Player", short_name: "BP" },
        }),
      })
    );
    expect(playerRes.status).toBe(403);
    expect((await playerRes.json()).code).toBe(PIN_CHANGE_REQUIRED_ERROR_CODE);

    // 3. Export API blocked
    const exportRes = await getExportRoute(
      new NextRequest("http://localhost:3000/api/export", {
        method: "GET",
        headers: { cookie: authHeaders.cookie },
      })
    );
    expect(exportRes.status).toBe(403);
    expect((await exportRes.json()).code).toBe(PIN_CHANGE_REQUIRED_ERROR_CODE);

    // 4. Match management API blocked
    const matchRes = await postTeamRoute(
      new NextRequest("http://localhost:3000/api/team", {
        method: "POST",
        headers: authHeaders,
        body: JSON.stringify({
          action: "upsert_match",
          payload: { label: "Bypass Match", match_date: "2026-12-09" },
        }),
      })
    );
    expect(matchRes.status).toBe(403);
    expect((await matchRes.json()).code).toBe(PIN_CHANGE_REQUIRED_ERROR_CODE);

    // 5a. Feedback management APIs blocked
    const fbGetRes = await getFeedbackRoute(
      new NextRequest("http://localhost:3000/api/feedback", {
        method: "GET",
        headers: { cookie: authHeaders.cookie },
      })
    );
    expect(fbGetRes.status).toBe(403);

    const fbPatchRes = await patchFeedbackRoute(
      new NextRequest("http://localhost:3000/api/feedback", {
        method: "PATCH",
        headers: authHeaders,
        body: JSON.stringify({ id: "fb-1", status: "reviewed" }),
      })
    );
    expect(fbPatchRes.status).toBe(403);

    // 5b. Audit logs, Import, GET /api/team, and update_own_profile blocked
    const auditRes = await getAuditLogsRoute(
      new NextRequest("http://localhost:3000/api/audit-logs", {
        method: "GET",
        headers: { cookie: authHeaders.cookie },
      })
    );
    expect(auditRes.status).toBe(403);
    expect((await auditRes.json()).code).toBe(PIN_CHANGE_REQUIRED_ERROR_CODE);

    const importRes = await postImportRoute(
      new NextRequest("http://localhost:3000/api/import", {
        method: "POST",
        headers: {
          origin: "http://localhost:3000",
          host: "localhost:3000",
          cookie: authHeaders.cookie,
        },
      })
    );
    expect(importRes.status).toBe(403);

    const getTeamRes = await getTeamRoute(
      new NextRequest("http://localhost:3000/api/team", {
        method: "GET",
        headers: { cookie: authHeaders.cookie },
      })
    );
    expect(getTeamRes.status).toBe(403);
    expect((await getTeamRes.json()).code).toBe(PIN_CHANGE_REQUIRED_ERROR_CODE);

    // 11. Manager with must_change_pin=1 cannot change another player's PIN via change_own_password
    const otherPinRes = await postTeamRoute(
      new NextRequest("http://localhost:3000/api/team", {
        method: "POST",
        headers: authHeaders,
        body: JSON.stringify({
          action: "change_own_password",
          payload: { player_id: 2, old_pin: tempPin, new_pin: "GoNoi2026#Other" },
        }),
      })
    );
    expect(otherPinRes.status).toBe(403);

    // 6. GET /api/auth still reports mandatory change
    const authStatusRes = await getAuthRoute(
      new NextRequest("http://localhost:3000/api/auth", {
        method: "GET",
        headers: { cookie: authHeaders.cookie },
      })
    );
    expect(authStatusRes.status).toBe(200);
    expect((await authStatusRes.json()).mustChangePassword).toBe(true);

    // 7. Logout remains available
    const logoutRes = await postAuthRoute(
      new NextRequest("http://localhost:3000/api/auth", {
        method: "POST",
        headers: authHeaders,
        body: JSON.stringify({ action: "logout" }),
      })
    );
    expect(logoutRes.status).toBe(200);

    // 8 & 12. Own-PIN change succeeds and unlocks all protected APIs with new session cookie
    const newStrongPin = "GoNoi2026#Unlocked";
    const changeRes = await postTeamRoute(
      new NextRequest("http://localhost:3000/api/team", {
        method: "POST",
        headers: authHeaders,
        body: JSON.stringify({
          action: "change_own_password",
          payload: { player_id: 1, old_pin: tempPin, new_pin: newStrongPin },
        }),
      })
    );
    expect(changeRes.status).toBe(200);
    const setCookie = changeRes.headers.get("set-cookie") || "";
    const match = setCookie.match(new RegExp(`${SESSION_COOKIE_NAME}=([^;]+)`));
    expect(match).not.toBeNull();
    const unlockedCookie = `${SESSION_COOKIE_NAME}=${match![1]}`;

    const unlockedTeamRes = await getTeamRoute(
      new NextRequest("http://localhost:3000/api/team", {
        method: "GET",
        headers: { cookie: unlockedCookie },
      })
    );
    expect(unlockedTeamRes.status).toBe(200);

    const unlockedAuditRes = await getAuditLogsRoute(
      new NextRequest("http://localhost:3000/api/audit-logs", {
        method: "GET",
        headers: { cookie: unlockedCookie },
      })
    );
    expect(unlockedAuditRes.status).toBe(200);

    const unlockedExportRes = await getExportRoute(
      new NextRequest("http://localhost:3000/api/export", {
        method: "GET",
        headers: { cookie: unlockedCookie },
      })
    );
    expect(unlockedExportRes.status).toBe(200);
  });

  it("2. Blocks protected APIs with 403 PIN_CHANGE_REQUIRED when account has default PIN 1234 even if must_change_pin=0", async () => {
    vi.stubEnv("AUTH_SECRET", TEST_SECRET);
    const { raw, db } = createIsolatedDb();
    seedPlayer(raw, {
      id: 1,
      username: "LEGACY_DEFAULT_MGR",
      pin_code: hashPassword("1234"),
      must_change_pin: 0,
      access_role: "manager",
      status: "active",
    });
    vi.spyOn(dbModule, "getAsyncDb").mockReturnValue(db);

    const mgrRow = raw.prepare("SELECT * FROM players WHERE id = 1").get() as unknown as Player;
    const sessionToken = createSessionToken(mgrRow, 24);
    const headers = {
      "content-type": "application/json",
      origin: "http://localhost:3000",
      host: "localhost:3000",
      cookie: `${SESSION_COOKIE_NAME}=${sessionToken}`,
    };

    const teamGet = await getTeamRoute(
      new NextRequest("http://localhost:3000/api/team", {
        method: "GET",
        headers: { cookie: headers.cookie },
      })
    );
    expect(teamGet.status).toBe(403);
    expect((await teamGet.json()).code).toBe(PIN_CHANGE_REQUIRED_ERROR_CODE);

    const financePost = await postTeamRoute(
      new NextRequest("http://localhost:3000/api/team", {
        method: "POST",
        headers,
        body: JSON.stringify({
          action: "upsert_expense",
          payload: { category: "Tiền sân", description: "Legacy bypass", amount: 50000 },
        }),
      })
    );
    expect(financePost.status).toBe(403);
    expect((await financePost.json()).code).toBe(PIN_CHANGE_REQUIRED_ERROR_CODE);

    const exportGet = await getExportRoute(
      new NextRequest("http://localhost:3000/api/export", {
        method: "GET",
        headers: { cookie: headers.cookie },
      })
    );
    expect(exportGet.status).toBe(403);

    // GET /api/auth and logout remain permitted
    const authGet = await getAuthRoute(
      new NextRequest("http://localhost:3000/api/auth", {
        method: "GET",
        headers: { cookie: headers.cookie },
      })
    );
    expect(authGet.status).toBe(200);
    expect(await authGet.json()).toMatchObject({ authenticated: false, player: null });

    const logoutPost = await postAuthRoute(
      new NextRequest("http://localhost:3000/api/auth", {
        method: "POST",
        headers,
        body: JSON.stringify({ action: "logout" }),
      })
    );
    expect(logoutPost.status).toBe(200);
  });
});
