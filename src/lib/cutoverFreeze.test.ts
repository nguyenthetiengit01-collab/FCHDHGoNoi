import { NextRequest } from "next/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  CLIENT_UPLOAD_TOKEN_TTL_MS,
  CUTOVER_FREEZE_ERROR_CODE,
  CUTOVER_FREEZE_ERROR_MESSAGE,
  CUTOVER_FREEZE_RETRY_AFTER_SECONDS,
  createCutoverFreezeResponse,
  guardCutoverCallbackWrite,
  guardCutoverWrite,
  isCutoverCallbackFrozen,
  isCutoverWriteFrozen,
} from "./cutoverFreeze";
import crypto from "node:crypto";
import { DatabaseSync } from "node:sqlite";
import * as dbModule from "./db";
import * as authModule from "./auth";
import * as mediaStorageModule from "./media/storage";
import { POST as postTeamRoute, GET as getTeamRoute } from "@/app/api/team/route";
import { POST as postAuthRoute, GET as getAuthRoute } from "@/app/api/auth/route";
import { POST as postImportRoute } from "@/app/api/import/route";
import { POST as postMediaUploadRoute } from "@/app/api/media/upload/route";
import { POST as postMediaClientUploadRoute } from "@/app/api/media/client-upload/route";
import { POST as postMediaClientUploadCallbackRoute } from "@/app/api/media/client-upload/callback/route";
import { getPayloadFromClientToken } from "@vercel/blob/client";
import { POST as postWebpRoute } from "@/app/api/webp/route";
import { POST as postAnalyticsEventsRoute } from "@/app/api/analytics/events/route";
import { GET as getCronAnalyticsCleanupRoute } from "@/app/api/cron/analytics-cleanup/route";
import { GET as getHealthRoute } from "@/app/api/health/route";
import { GET as getPublicActivitiesRoute } from "@/app/api/public/activities/route";
import { GET as getPublicFinancialReportRoute } from "@/app/api/public/financial-report/route";
import { GET as getExportRoute } from "@/app/api/export/route";
import { GET as getAuditLogsRoute } from "@/app/api/audit-logs/route";
import { GET as getAnalyticsRoute } from "@/app/api/analytics/route";
import {
  CUTOVER_REQUIRED_SOURCE_SCHEMA,
  runCutoverSourceSchemaPreflight,
} from "./cutoverPreflight";
import type { FullAppData } from "@/types/app";

const TEST_AUTH_SECRET = "cutover-freeze-test-auth-secret-32-chars-min!";

function makeMinimalFullAppData(): FullAppData {
  return {
    settings: {
      id: 1,
      team_name: "FC HĐH Gò Nổi tại TP.HCM",
      short_name: "GÒ NỔI FC",
      default_match_fee: 100000,
      bank_bin: "970422",
      bank_name: "MB Bank",
      bank_account_no: "0000",
      bank_account_name: "FC GO NOI",
      tournament_fund_reserve: 0,
      tournament_fund_note: "",
      fanpage_url: "",
    },
    players: [],
    matches: [],
    attendances: [],
    otherIncomes: [],
    expenses: [],
    posts: [],
    sponsors: [],
    summary: {
      totalMatchIncome: 0,
      totalOtherIncome: 0,
      totalIncome: 0,
      totalExpense: 0,
      currentBalance: 0,
      totalUnpaidAmount: 0,
      categoryBreakdown: [],
    },
  };
}

function makeRequest(
  url: string,
  init?: { method?: string; headers?: Record<string, string>; body?: string }
): NextRequest {
  return new NextRequest(url, {
    method: init?.method ?? "GET",
    headers: {
      origin: "http://localhost:3000",
      host: "localhost:3000",
      ...(init?.headers ?? {}),
    },
    body: init?.body,
  });
}

async function expectFrozen503(res: Response) {
  expect(res.status).toBe(503);
  expect(res.headers.get("Cache-Control")).toBe("no-store");
  expect(res.headers.get("Retry-After")).toBe(
    String(CUTOVER_FREEZE_RETRY_AFTER_SECONDS)
  );
  const json = await res.json();
  expect(json).toEqual({
    error: CUTOVER_FREEZE_ERROR_MESSAGE,
    code: CUTOVER_FREEZE_ERROR_CODE,
    retryAfterSeconds: CUTOVER_FREEZE_RETRY_AFTER_SECONDS,
  });
}

describe("cutoverFreeze (P1-03 write freeze & cutover safety)", () => {
  const originalFreezeEnv = process.env.P103_CUTOVER_FREEZE_WRITES;
  const originalAuthSecret = process.env.AUTH_SECRET;
  const originalCronSecret = process.env.CRON_SECRET;
  const originalAnalyticsEnabled = process.env.ANALYTICS_ENABLED;

  beforeEach(() => {
    delete process.env.P103_CUTOVER_FREEZE_WRITES;
    process.env.AUTH_SECRET = TEST_AUTH_SECRET;
  });

  afterEach(() => {
    vi.restoreAllMocks();
    if (originalFreezeEnv === undefined) {
      delete process.env.P103_CUTOVER_FREEZE_WRITES;
    } else {
      process.env.P103_CUTOVER_FREEZE_WRITES = originalFreezeEnv;
    }
    if (originalAuthSecret === undefined) {
      delete process.env.AUTH_SECRET;
    } else {
      process.env.AUTH_SECRET = originalAuthSecret;
    }
    if (originalCronSecret === undefined) {
      delete process.env.CRON_SECRET;
    } else {
      process.env.CRON_SECRET = originalCronSecret;
    }
    if (originalAnalyticsEnabled === undefined) {
      delete process.env.ANALYTICS_ENABLED;
    } else {
      process.env.ANALYTICS_ENABLED = originalAnalyticsEnabled;
    }
  });

  describe("helper functions", () => {
    it("isCutoverWriteFrozen returns true only when P103_CUTOVER_FREEZE_WRITES trims to 'true'", () => {
      expect(isCutoverWriteFrozen({})).toBe(false);
      expect(isCutoverWriteFrozen({ P103_CUTOVER_FREEZE_WRITES: "false" })).toBe(false);
      expect(isCutoverWriteFrozen({ P103_CUTOVER_FREEZE_WRITES: "1" })).toBe(false);
      expect(isCutoverWriteFrozen({ P103_CUTOVER_FREEZE_WRITES: "" })).toBe(false);
      expect(isCutoverWriteFrozen({ P103_CUTOVER_FREEZE_WRITES: "true" })).toBe(true);
      expect(isCutoverWriteFrozen({ P103_CUTOVER_FREEZE_WRITES: "  true  " })).toBe(true);
    });

    it("createCutoverFreezeResponse returns 503 with required JSON and headers", async () => {
      const res = createCutoverFreezeResponse("POST /api/team");
      await expectFrozen503(res);
    });

    it("guardCutoverWrite returns null when unfrozen and 503 NextResponse when frozen", async () => {
      expect(
        guardCutoverWrite("POST /api/team", {
          P103_CUTOVER_FREEZE_WRITES: "false",
        })
      ).toBeNull();

      const frozen = guardCutoverWrite("POST /api/team", {
        P103_CUTOVER_FREEZE_WRITES: "true",
      });
      expect(frozen).not.toBeNull();
      await expectFrozen503(frozen!);
    });
  });

  describe("when P103_CUTOVER_FREEZE_WRITES=true", () => {
    beforeEach(() => {
      process.env.P103_CUTOVER_FREEZE_WRITES = "true";
    });

    it("blocks all mutating/side-effect routes with 503 CUTOVER_WRITE_FROZEN and zero DB/blob writes", async () => {
      const getAsyncDbSpy = vi.spyOn(dbModule, "getAsyncDb");
      const recordAuditLogSpy = vi.spyOn(dbModule, "recordAuditLog");
      const verifyCredsSpy = vi.spyOn(authModule, "verifyCredentials");
      const getMediaProviderSpy = vi.spyOn(
        mediaStorageModule,
        "getMediaStorageProvider"
      );

      const postTeamRes = await postTeamRoute(
        makeRequest("http://localhost:3000/api/team", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ action: "upsert_player", payload: {} }),
        })
      );
      await expectFrozen503(postTeamRes);

      const postAuthRes = await postAuthRoute(
        makeRequest("http://localhost:3000/api/auth", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ action: "login", username: "1", pin: "1234" }),
        })
      );
      await expectFrozen503(postAuthRes);

      const postImportRes = await postImportRoute(
        makeRequest("http://localhost:3000/api/import", {
          method: "POST",
        })
      );
      await expectFrozen503(postImportRes);

      const postMediaUploadRes = await postMediaUploadRoute(
        makeRequest("http://localhost:3000/api/media/upload", {
          method: "POST",
        })
      );
      await expectFrozen503(postMediaUploadRes);

      const postMediaClientUploadRes = await postMediaClientUploadRoute(
        makeRequest("http://localhost:3000/api/media/client-upload", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ type: "blob.generate-client-token" }),
        })
      );
      await expectFrozen503(postMediaClientUploadRes);

      const postWebpRes = await postWebpRoute(
        makeRequest("http://localhost:3000/api/webp", {
          method: "POST",
        })
      );
      await expectFrozen503(postWebpRes);

      const postAnalyticsEventsRes = await postAnalyticsEventsRoute(
        makeRequest("http://localhost:3000/api/analytics/events", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ events: [] }),
        })
      );
      await expectFrozen503(postAnalyticsEventsRes);

      const getCronCleanupRes = await getCronAnalyticsCleanupRoute(
        makeRequest("http://localhost:3000/api/cron/analytics-cleanup", {
          method: "GET",
          headers: { authorization: "Bearer test-cron-secret-123456" },
        })
      );
      await expectFrozen503(getCronCleanupRes);

      expect(getAsyncDbSpy).not.toHaveBeenCalled();
      expect(recordAuditLogSpy).not.toHaveBeenCalled();
      expect(verifyCredsSpy).not.toHaveBeenCalled();
      expect(getMediaProviderSpy).not.toHaveBeenCalled();
    });

    it("keeps read-only routes working (GET /api/health, /api/public/financial-report, /api/team, /api/auth, /api/analytics)", async () => {
      vi.spyOn(dbModule, "pingDatabase").mockResolvedValue({
        ok: true,
        latencyMs: 2,
      });
      vi.spyOn(dbModule, "getFullAppData").mockResolvedValue(
        makeMinimalFullAppData()
      );

      const healthRes = await getHealthRoute();
      expect(healthRes.status).toBe(200);
      const healthJson = await healthRes.json();
      expect(healthJson.status).toBe("ok");
      expect(healthJson.db).toBe("connected");

      const reportRes = await getPublicFinancialReportRoute(
        makeRequest("http://localhost:3000/api/public/financial-report")
      );
      expect(reportRes.status).toBe(200);
      const reportJson = await reportRes.json();
      expect(reportJson).toHaveProperty("summary");

      const teamRes = await getTeamRoute(
        makeRequest("http://localhost:3000/api/team")
      );
      expect(teamRes.status).toBe(200);
      const teamJson = await teamRes.json();
      expect(teamJson).toHaveProperty("players");

      const authRes = await getAuthRoute(
        makeRequest("http://localhost:3000/api/auth")
      );
      expect(authRes.status).toBe(200);
      const authJson = await authRes.json();
      expect(authJson).toEqual({ authenticated: false, player: null });

      process.env.ANALYTICS_ENABLED = "false";
      const token = authModule.createSessionToken(
        {
          id: 1,
          code_order: 1,
          full_name: "Manager Test",
          short_name: "Mgr",
          jersey_number: 1,
          position: "MF",
          birth_year: "1995",
          phone: "",
          role: "Đội trưởng",
          status: "active",
          access_role: "manager",
          pin_code: authModule.hashPassword("MgrStrong@2026"),
          notes: "",
          hometown: "Điện Phong",
          nickname: "",
          playing_style: "",
          bio: "",
          avatar_url: "",
          profile_image_url: "",
          gallery_urls: [],
        },
        1
      );
      const analyticsReq = new NextRequest(
        "http://localhost:3000/api/analytics?section=overview",
        {
          method: "GET",
          headers: {
            cookie: `${authModule.SESSION_COOKIE_NAME}=${token}`,
          },
        }
      );
      const analyticsRes = await getAnalyticsRoute(analyticsReq);
      expect(analyticsRes.status).toBe(200);
      const analyticsJson = await analyticsRes.json();
      expect(analyticsJson.enabled).toBe(false);
    });

    it("remains backward-compatible on legacy schema (without must_change_pin) while frozen and skips DDL/audit writes", async () => {
      const { DatabaseSync } = await import("node:sqlite");
      const legacyDb = new DatabaseSync(":memory:");
      try {
        legacyDb.exec(`
          CREATE TABLE team_settings (id INTEGER PRIMARY KEY, team_name TEXT, short_name TEXT, default_match_fee INTEGER, bank_bin TEXT, bank_name TEXT, bank_account_no TEXT, bank_account_name TEXT, tournament_fund_reserve INTEGER, tournament_fund_note TEXT, fanpage_url TEXT);
          INSERT INTO team_settings (id, team_name, short_name, default_match_fee, bank_bin, bank_name, bank_account_no, bank_account_name, tournament_fund_reserve, tournament_fund_note, fanpage_url)
          VALUES (1, 'FC Go Noi', 'GNFC', 100000, '970422', 'MB', '123', 'TEST', 0, '', 'https://example.com');
          CREATE TABLE players (id INTEGER PRIMARY KEY, code_order INTEGER, full_name TEXT, short_name TEXT, jersey_number INTEGER, position TEXT, phone TEXT, birth_year TEXT, avatar_url TEXT, profile_image_url TEXT, bio TEXT, role TEXT, access_role TEXT, username TEXT, pin_code TEXT, status TEXT, notes TEXT, hometown TEXT, nickname TEXT, playing_style TEXT, gallery_urls_json TEXT);
          INSERT INTO players (id, code_order, full_name, short_name, jersey_number, position, phone, birth_year, avatar_url, profile_image_url, bio, role, access_role, username, pin_code, status, notes, hometown, nickname, playing_style, gallery_urls_json)
          VALUES (1, 1, 'Manager Legacy', 'Mgr', 1, 'MF', '0901', '1995', '', '', '', 'Đội trưởng', 'manager', 'mgr1', '${authModule.hashPassword("MgrStrong@2026")}', 'Đang sinh hoạt', '', 'Điện Phong', '', '', '[]');
          CREATE TABLE matches (id INTEGER PRIMARY KEY, match_number INTEGER, label TEXT, match_date TEXT, kickoff_time TEXT, venue TEXT, opponent TEXT, fee_per_player INTEGER, pitch_cost INTEGER, payer_name TEXT, team_score INTEGER, opponent_score INTEGER, status TEXT, notes TEXT);
          CREATE TABLE match_attendances (id INTEGER PRIMARY KEY, match_id INTEGER, player_id INTEGER, rsvp_status TEXT, attended INTEGER, paid INTEGER, amount INTEGER, walk_in INTEGER, collected_by TEXT, note TEXT);
          CREATE TABLE other_incomes (id INTEGER PRIMARY KEY, income_date TEXT, source TEXT, amount INTEGER, note TEXT);
          CREATE TABLE expenses (id INTEGER PRIMARY KEY, expense_date TEXT, category TEXT, description TEXT, amount INTEGER, payer_name TEXT, match_id INTEGER, note TEXT);
          CREATE TABLE club_posts (id TEXT PRIMARY KEY, category TEXT, category_label TEXT, category_badge_class TEXT, title TEXT, slug TEXT, summary TEXT, published_date TEXT, event_year TEXT, author TEXT, featured_image TEXT, gallery_images_json TEXT, reading_time TEXT, paragraphs_json TEXT, quote TEXT, highlights_json TEXT, tagged_players_json TEXT);
          CREATE TABLE sponsors (id INTEGER PRIMARY KEY, name TEXT, tier TEXT, logo_url TEXT, banner_url TEXT, website_url TEXT, description TEXT, start_date TEXT, end_date TEXT, display_positions_json TEXT, is_active INTEGER, sort_order INTEGER, note TEXT, created_at TEXT);
        `);

        const executedSql: string[] = [];
        const adapter = {
          async query<T>(sql: string, params: unknown[] = []) {
            executedSql.push(sql);
            return legacyDb.prepare(sql).all(...(params as Array<string | number | null>)) as T[];
          },
          async queryOne<T>(sql: string, params: unknown[] = []) {
            executedSql.push(sql);
            const row = legacyDb.prepare(sql).get(...(params as Array<string | number | null>));
            return (row as T | undefined) ?? null;
          },
          async run(sql: string, params: unknown[] = []) {
            executedSql.push(sql);
            const res = legacyDb.prepare(sql).run(...(params as Array<string | number | null>));
            return { lastInsertRowid: Number(res.lastInsertRowid), changes: Number(res.changes) };
          },
          async batch(stmts: Array<{ sql: string; params?: unknown[] }>) {
            for (const s of stmts) executedSql.push(s.sql);
          },
          async exec(sql: string) {
            executedSql.push(sql);
            legacyDb.exec(sql);
          },
          async transaction<T>(fn: (tx: ReturnType<typeof dbModule.getAsyncDb>) => Promise<T>) {
            return fn(adapter);
          },
        } as unknown as ReturnType<typeof dbModule.getAsyncDb>;
        vi.spyOn(dbModule, "getAsyncDb").mockReturnValue(adapter);

        // 1. Read-only GET /api/team works on legacy schema without must_change_pin & executes zero DDL/DML
        const teamRes = await getTeamRoute(makeRequest("http://localhost:3000/api/team"));
        expect(teamRes.status).toBe(200);
        const ddlOrDml = executedSql.filter((s) => /\b(CREATE|ALTER|INSERT|UPDATE|DELETE|DROP)\b/i.test(s));
        expect(ddlOrDml).toEqual([]);

        // 2. GET /api/auth works for authenticated legacy session (falls back to must_change_pin=0)
        const legacyPlayer = legacyDb.prepare("SELECT * FROM players WHERE id = 1").get() as unknown as Parameters<typeof authModule.createSessionToken>[0];
        const token = authModule.createSessionToken(legacyPlayer, 1);
        const authRes = await getAuthRoute(
          makeRequest("http://localhost:3000/api/auth", {
            headers: { cookie: `${authModule.SESSION_COOKIE_NAME}=${token}` },
          })
        );
        expect(authRes.status).toBe(200);
        const authJson = (await authRes.json()) as { authenticated: boolean; mustChangePassword?: boolean };
        expect(authJson.authenticated).toBe(true);
        expect(authJson.mustChangePassword).toBe(false);

        // 3. GET /api/media/legacy executes read-only SELECT only
        const { GET: getMediaLegacyRoute } = await import("@/app/api/media/legacy/route");
        const mediaLegacyRes = await getMediaLegacyRoute(
          makeRequest("http://localhost:3000/api/media/legacy?entity=player&field=avatar&id=1")
        );
        expect(mediaLegacyRes.status).toBe(404);
        const postMediaDdlOrDml = executedSql.filter((s) => /\b(CREATE|ALTER|INSERT|UPDATE|DELETE|DROP)\b/i.test(s));
        expect(postMediaDdlOrDml).toEqual([]);

        // 4. Pre-freeze Manager session cookie can read audit-logs and export with 0 DDL/DML and 0 Blob writes
        const { GET: getAuditLogsRoute } = await import("@/app/api/audit-logs/route");
        const { GET: getExportRoute } = await import("@/app/api/export/route");
        legacyDb.exec("CREATE TABLE audit_logs (id INTEGER PRIMARY KEY AUTOINCREMENT, actor_id INTEGER, actor_name TEXT, actor_role TEXT, action TEXT, summary TEXT, created_at TEXT);");
        const auditRes = await getAuditLogsRoute(
          makeRequest("http://localhost:3000/api/audit-logs?limit=10", {
            headers: { cookie: `${authModule.SESSION_COOKIE_NAME}=${token}` },
          })
        );
        expect(auditRes.status).toBe(200);
        const exportRes = await getExportRoute(
          makeRequest("http://localhost:3000/api/export", {
            headers: { cookie: `${authModule.SESSION_COOKIE_NAME}=${token}` },
          })
        );
        expect(exportRes.status).toBe(200);
        expect(executedSql.filter((s) => /\b(CREATE|ALTER|INSERT|UPDATE|DELETE|DROP)\b/i.test(s))).toEqual([]);

        // 5. Mutating routes still fail closed with 503 CUTOVER_WRITE_FROZEN on legacy schema
        await expectFrozen503(
          await postTeamRoute(makeRequest("http://localhost:3000/api/team", { method: "POST", body: JSON.stringify({ action: "set_rsvp" }) }))
        );
        await expectFrozen503(
          await postAuthRoute(makeRequest("http://localhost:3000/api/auth", { method: "POST", body: JSON.stringify({ action: "login" }) }))
        );
      } finally {
        legacyDb.close();
      }
    });
  });

  describe("when P103_CUTOVER_FREEZE_WRITES is unset or 'false'", () => {
    it("preserves normal route behavior (does not return CUTOVER_WRITE_FROZEN)", async () => {
      process.env.P103_CUTOVER_FREEZE_WRITES = "false";

      // POST /api/team without valid origin returns 403 CSRF, not 503 freeze
      const teamRes = await postTeamRoute(
        new NextRequest("http://localhost:3000/api/team", {
          method: "POST",
          headers: {
            origin: "https://evil.example",
            host: "localhost:3000",
          },
          body: JSON.stringify({ action: "upsert_player" }),
        })
      );
      expect(teamRes.status).toBe(403);

      // POST /api/auth logout succeeds normally
      const logoutRes = await postAuthRoute(
        makeRequest("http://localhost:3000/api/auth", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ action: "logout" }),
        })
      );
      expect(logoutRes.status).toBe(200);
      const logoutJson = await logoutRes.json();
      expect(logoutJson.success).toBe(true);

      // GET /api/cron/analytics-cleanup with missing CRON_SECRET returns 503 Cleanup configuration unavailable (not CUTOVER_WRITE_FROZEN)
      delete process.env.CRON_SECRET;
      const cronRes = await getCronAnalyticsCleanupRoute(
        makeRequest("http://localhost:3000/api/cron/analytics-cleanup")
      );
      expect(cronRes.status).toBe(503);
      const cronJson = await cronRes.json();
      expect(cronJson.code).not.toBe(CUTOVER_FREEZE_ERROR_CODE);
    });
  });

  describe("Two-stage Vercel Blob callback & drain closure (P1-03)", () => {
    const originalMediaEnabled = process.env.MEDIA_STORAGE_ENABLED;
    const originalBlobToken = process.env.BLOB_READ_WRITE_TOKEN;
    const originalCallbackUrl = process.env.VERCEL_BLOB_CALLBACK_URL;
    const originalCallbackFreeze = process.env.P103_CUTOVER_FREEZE_CALLBACKS;

    function signVercelBlobCallback(body: unknown, token: string): string {
      return crypto
        .createHmac("sha256", token)
        .update(JSON.stringify(body))
        .digest("hex");
    }

    function createInMemoryMediaDb(sqlite: import("node:sqlite").DatabaseSync) {
      return {
        async query<T>(sql: string, params: unknown[] = []) {
          return sqlite
            .prepare(sql)
            .all(...(params as Array<string | number | null>)) as T[];
        },
        async queryOne<T>(sql: string, params: unknown[] = []) {
          const row = sqlite
            .prepare(sql)
            .get(...(params as Array<string | number | null>));
          return (row as T | undefined) ?? null;
        },
        async run(sql: string, params: unknown[] = []) {
          const res = sqlite
            .prepare(sql)
            .run(...(params as Array<string | number | null>));
          return {
            lastInsertRowid: Number(res.lastInsertRowid),
            changes: Number(res.changes),
          };
        },
        async batch() {},
        async exec(sql: string) {
          sqlite.exec(sql);
        },
        async transaction<T>(
          fn: (tx: ReturnType<typeof dbModule.getAsyncDb>) => Promise<T>
        ) {
          return fn(adapter);
        },
      } as unknown as ReturnType<typeof dbModule.getAsyncDb>;
      // eslint-disable-next-line no-var
      var adapter: ReturnType<typeof dbModule.getAsyncDb>;
    }

    afterEach(() => {
      vi.useRealTimers();
      if (originalMediaEnabled === undefined) {
        delete process.env.MEDIA_STORAGE_ENABLED;
      } else {
        process.env.MEDIA_STORAGE_ENABLED = originalMediaEnabled;
      }
      if (originalBlobToken === undefined) {
        delete process.env.BLOB_READ_WRITE_TOKEN;
      } else {
        process.env.BLOB_READ_WRITE_TOKEN = originalBlobToken;
      }
      if (originalCallbackUrl === undefined) {
        delete process.env.VERCEL_BLOB_CALLBACK_URL;
      } else {
        process.env.VERCEL_BLOB_CALLBACK_URL = originalCallbackUrl;
      }
      if (originalCallbackFreeze === undefined) {
        delete process.env.P103_CUTOVER_FREEZE_CALLBACKS;
      } else {
        process.env.P103_CUTOVER_FREEZE_CALLBACKS = originalCallbackFreeze;
      }
    });

    it("sets deterministic callbackUrl and bounds handleUpload clientToken validUntil <= 60s from issuance", async () => {
      process.env.MEDIA_STORAGE_ENABLED = "true";
      process.env.BLOB_READ_WRITE_TOKEN = "vercel_blob_rw_mockstore123_secret456";
      process.env.VERCEL_BLOB_CALLBACK_URL = "http://localhost:3000";

      const managerPlayer = {
        id: 1,
        code_order: 1,
        full_name: "Manager Test",
        short_name: "Mgr",
        jersey_number: 1,
        position: "MF" as const,
        birth_year: "1995",
        phone: "",
        role: "Đội trưởng",
        status: "Đang sinh hoạt",
        access_role: "manager" as const,
        pin_code: authModule.hashPassword("MgrStrong@2026"),
        must_change_pin: 0,
        notes: "",
        hometown: "Điện Phong",
        nickname: "",
        playing_style: "",
        bio: "",
        avatar_url: "",
        profile_image_url: "",
        gallery_urls: [],
      };
      vi.spyOn(dbModule, "getAsyncDb").mockReturnValue({
        query: vi.fn(async () => [managerPlayer]),
      } as unknown as ReturnType<typeof dbModule.getAsyncDb>);

      const managerCookie = authModule.createSessionToken(managerPlayer, 1);

      const beforeMs = Date.now();
      const res = await postMediaClientUploadRoute(
        makeRequest("http://localhost:3000/api/media/client-upload", {
          method: "POST",
          headers: {
            "content-type": "application/json",
            cookie: `${authModule.SESSION_COOKIE_NAME}=${managerCookie}`,
          },
          body: JSON.stringify({
            type: "blob.generate-client-token",
            payload: {
              pathname:
                "public-media/uploads/post/0123456789abcdef0123456789abcdef.webp",
              multipart: false,
              clientPayload: JSON.stringify({
                entity: "post",
                contentType: "image/webp",
                sizeBytes: 1024,
              }),
            },
          }),
        })
      );
      const afterMs = Date.now();

      expect(res.status).toBe(200);
      const json = (await res.json()) as { type: string; clientToken: string };
      expect(json.type).toBe("blob.generate-client-token");

      const payload = getPayloadFromClientToken(json.clientToken);
      expect(CLIENT_UPLOAD_TOKEN_TTL_MS).toBe(60_000);
      expect(payload.validUntil).toBeTypeOf("number");
      expect(payload.validUntil!).toBeGreaterThanOrEqual(
        beforeMs + CLIENT_UPLOAD_TOKEN_TTL_MS - 1000
      );
      expect(payload.validUntil!).toBeLessThanOrEqual(
        afterMs + CLIENT_UPLOAD_TOKEN_TTL_MS + 1000
      );
      expect(payload.validUntil! - beforeMs).toBeLessThanOrEqual(
        CLIENT_UPLOAD_TOKEN_TTL_MS + 1000
      );
      expect(payload.onUploadCompleted?.callbackUrl).toBe(
        "http://localhost:3000/api/media/client-upload/callback"
      );

      // Verify token is deterministically expired after 60s drain
      expect(beforeMs + 61_000).toBeGreaterThan(payload.validUntil!);
    });

    it("Stage 1 Drain: blocks new token issuance (503) while allowing valid Vercel-signed callback, rejecting bad signatures/expired tokens, and staying idempotent on duplicates", async () => {
      const { DatabaseSync } = await import("node:sqlite");
      const sqlite = new DatabaseSync(":memory:");
      sqlite.exec(`
        CREATE TABLE media_upload_records (
          blob_url TEXT PRIMARY KEY,
          pathname TEXT NOT NULL,
          entity TEXT NOT NULL,
          player_id INTEGER,
          uploaded_by_player_id INTEGER,
          content_type TEXT NOT NULL DEFAULT '',
          status TEXT NOT NULL DEFAULT 'completed',
          created_at TEXT NOT NULL,
          updated_at TEXT NOT NULL
        );
      `);
      const adapter = createInMemoryMediaDb(sqlite);
      vi.spyOn(dbModule, "getAsyncDb").mockReturnValue(adapter);

      const rwToken = "vercel_blob_rw_mockstore123_secret456";
      process.env.MEDIA_STORAGE_ENABLED = "true";
      process.env.BLOB_READ_WRITE_TOKEN = rwToken;
      process.env.P103_CUTOVER_FREEZE_WRITES = "true";
      delete process.env.P103_CUTOVER_FREEZE_CALLBACKS;

      try {
        expect(isCutoverWriteFrozen()).toBe(true);
        expect(isCutoverCallbackFrozen()).toBe(false);
        expect(guardCutoverCallbackWrite("callback")).toBeNull();

        // 1. Token issuance route is blocked (503) in Stage 1
        const tokenRes = await postMediaClientUploadRoute(
          makeRequest("http://localhost:3000/api/media/client-upload", {
            method: "POST",
            headers: { "content-type": "application/json" },
            body: JSON.stringify({ type: "blob.generate-client-token" }),
          })
        );
        await expectFrozen503(tokenRes);

        // 2. Callback route NEVER issues tokens even if requested
        const tokenOnCallbackRes = await postMediaClientUploadCallbackRoute(
          makeRequest("http://localhost:3000/api/media/client-upload/callback", {
            method: "POST",
            headers: { "content-type": "application/json" },
            body: JSON.stringify({ type: "blob.generate-client-token" }),
          })
        );
        expect(tokenOnCallbackRes.status).toBe(403);

        const nowMs = Date.now();
        const validCallbackBody = {
          type: "blob.upload-completed",
          payload: {
            blob: {
              url: "https://mockstore123.public.blob.vercel-storage.com/public-media/uploads/post/abc123.webp",
              downloadUrl:
                "https://mockstore123.public.blob.vercel-storage.com/public-media/uploads/post/abc123.webp?download=1",
              pathname: "public-media/uploads/post/abc123.webp",
              contentType: "image/webp",
              contentDisposition: 'inline; filename="abc123.webp"',
            },
            tokenPayload: JSON.stringify({
              entity: "post",
              playerId: null,
              uploadedByPlayerId: 1,
              issuedAt: nowMs - 5000,
              expiresAt: nowMs + 55_000,
            }),
          },
        };

        // 3. Invalid signature rejected (401), 0 DB rows
        const badSigRes = await postMediaClientUploadCallbackRoute(
          makeRequest("http://localhost:3000/api/media/client-upload/callback", {
            method: "POST",
            headers: {
              "content-type": "application/json",
              "x-vercel-signature": "0".repeat(64),
            },
            body: JSON.stringify(validCallbackBody),
          })
        );
        expect(badSigRes.status).toBe(401);

        // 4. Valid Vercel-signed callback arriving AFTER token expiresAt STILL succeeds (200) and persists metadata
        const lateCallbackBody = {
          type: "blob.upload-completed",
          payload: {
            blob: {
              url: "https://mockstore123.public.blob.vercel-storage.com/public-media/uploads/post/late-after-expiry.webp",
              downloadUrl:
                "https://mockstore123.public.blob.vercel-storage.com/public-media/uploads/post/late-after-expiry.webp?download=1",
              pathname: "public-media/uploads/post/late-after-expiry.webp",
              contentType: "image/webp",
              contentDisposition: 'inline; filename="late-after-expiry.webp"',
            },
            tokenPayload: JSON.stringify({
              entity: "post",
              playerId: null,
              uploadedByPlayerId: 1,
              issuedAt: nowMs - 120_000,
              expiresAt: nowMs - 60_000,
            }),
          },
        };
        const lateRes = await postMediaClientUploadCallbackRoute(
          makeRequest("http://localhost:3000/api/media/client-upload/callback", {
            method: "POST",
            headers: {
              "content-type": "application/json",
              "x-vercel-signature": signVercelBlobCallback(lateCallbackBody, rwToken),
            },
            body: JSON.stringify(lateCallbackBody),
          })
        );
        expect(lateRes.status).toBe(200);
        const lateCount = sqlite
          .prepare("SELECT COUNT(*) as cnt FROM media_upload_records WHERE blob_url = ?")
          .get(lateCallbackBody.payload.blob.url) as { cnt: number };
        expect(lateCount.cnt).toBe(1);

        // 5. Valid Vercel-signed callback succeeds during Stage 1 Drain (new route + legacy route)
        const validSig = signVercelBlobCallback(validCallbackBody, rwToken);
        const okRes = await postMediaClientUploadCallbackRoute(
          makeRequest("http://localhost:3000/api/media/client-upload/callback", {
            method: "POST",
            headers: {
              "content-type": "application/json",
              "x-vercel-signature": validSig,
            },
            body: JSON.stringify(validCallbackBody),
          })
        );
        expect(okRes.status).toBe(200);
        expect(await okRes.json()).toEqual({
          type: "blob.upload-completed",
          response: "ok",
        });

        // 5b. Legacy callback issued BEFORE route split (/api/media/client-upload) with EXACT old tokenPayload
        //     from baseline b9bad43 ({ entity, uploadedByPlayerId } without playerId/issuedAt/expiresAt)
        const preSplitCallbackBody = {
          type: "blob.upload-completed",
          payload: {
            blob: {
              url: "https://mockstore123.public.blob.vercel-storage.com/public-media/uploads/player/legacy-presplit.webp",
              downloadUrl:
                "https://mockstore123.public.blob.vercel-storage.com/public-media/uploads/player/legacy-presplit.webp?download=1",
              pathname: "public-media/uploads/player/legacy-presplit.webp",
              contentType: "image/webp",
              contentDisposition: 'inline; filename="legacy-presplit.webp"',
            },
            tokenPayload: JSON.stringify({
              entity: "player",
              uploadedByPlayerId: 7,
            }),
          },
        };
        const preSplitSig = signVercelBlobCallback(preSplitCallbackBody, rwToken);
        const legacyOkRes = await postMediaClientUploadRoute(
          makeRequest("http://localhost:3000/api/media/client-upload", {
            method: "POST",
            headers: {
              "content-type": "application/json",
              "x-vercel-signature": preSplitSig,
            },
            body: JSON.stringify(preSplitCallbackBody),
          })
        );
        expect(legacyOkRes.status).toBe(200);
        expect(await legacyOkRes.json()).toEqual({
          type: "blob.upload-completed",
          response: "ok",
        });

        // 6. Duplicate delivery / retries across both routes are idempotent (strictly 1 record per blob_url)
        //    and reconciliation query confirms all completed uploads are accounted for without duplicates.
        const dupNewRes = await postMediaClientUploadCallbackRoute(
          makeRequest("http://localhost:3000/api/media/client-upload/callback", {
            method: "POST",
            headers: {
              "content-type": "application/json",
              "x-vercel-signature": validSig,
            },
            body: JSON.stringify(validCallbackBody),
          })
        );
        expect(dupNewRes.status).toBe(200);

        const dupLegacyRes = await postMediaClientUploadRoute(
          makeRequest("http://localhost:3000/api/media/client-upload", {
            method: "POST",
            headers: {
              "content-type": "application/json",
              "x-vercel-signature": preSplitSig,
            },
            body: JSON.stringify(preSplitCallbackBody),
          })
        );
        expect(dupLegacyRes.status).toBe(200);

        const countNew = sqlite
          .prepare("SELECT COUNT(*) as cnt FROM media_upload_records WHERE blob_url = ?")
          .get(validCallbackBody.payload.blob.url) as { cnt: number };
        expect(countNew.cnt).toBe(1);
        const countLegacy = sqlite
          .prepare("SELECT COUNT(*) as cnt FROM media_upload_records WHERE blob_url = ?")
          .get(preSplitCallbackBody.payload.blob.url) as { cnt: number };
        expect(countLegacy.cnt).toBe(1);

        // 7. Stage 2 Closed: once drain completes, P103_CUTOVER_FREEZE_CALLBACKS=true blocks BOTH callback routes
        //    and token generation, with ZERO DB writes and ZERO Blob writes.
        process.env.P103_CUTOVER_FREEZE_CALLBACKS = "true";
        const dbSpyStage2 = vi.spyOn(dbModule, "getAsyncDb");
        dbSpyStage2.mockClear();
        const mediaSpyStage2 = vi.spyOn(
          mediaStorageModule,
          "getMediaStorageProvider"
        );
        mediaSpyStage2.mockClear();

        const stage2NewRes = await postMediaClientUploadCallbackRoute(
          makeRequest("http://localhost:3000/api/media/client-upload/callback", {
            method: "POST",
            headers: {
              "content-type": "application/json",
              "x-vercel-signature": validSig,
            },
            body: JSON.stringify(validCallbackBody),
          })
        );
        await expectFrozen503(stage2NewRes);

        const stage2LegacyCallbackRes = await postMediaClientUploadRoute(
          makeRequest("http://localhost:3000/api/media/client-upload", {
            method: "POST",
            headers: {
              "content-type": "application/json",
              "x-vercel-signature": preSplitSig,
            },
            body: JSON.stringify(preSplitCallbackBody),
          })
        );
        await expectFrozen503(stage2LegacyCallbackRes);

        const stage2LegacyTokenRes = await postMediaClientUploadRoute(
          makeRequest("http://localhost:3000/api/media/client-upload", {
            method: "POST",
            headers: { "content-type": "application/json" },
            body: JSON.stringify({ type: "blob.generate-client-token" }),
          })
        );
        await expectFrozen503(stage2LegacyTokenRes);

        expect(dbSpyStage2).not.toHaveBeenCalled();
        expect(mediaSpyStage2).not.toHaveBeenCalled();
      } finally {
        sqlite.close();
      }
    });

    it("enforces DB-first authorization (requirePlayerSession) on POST /api/media/client-upload and rejects stale/demoted/inactive/revoked/must_change_pin sessions", async () => {
      delete process.env.P103_CUTOVER_FREEZE_WRITES;
      process.env.MEDIA_STORAGE_ENABLED = "true";
      process.env.BLOB_READ_WRITE_TOKEN = "vercel_blob_rw_mockstore123_secret456";
      process.env.VERCEL_BLOB_CALLBACK_URL = "http://localhost:3000";

      const pinHash = authModule.hashPassword("StrongPin@2026");
      const basePlayer = (overrides: Record<string, unknown>) => ({
        id: 1,
        code_order: 1,
        full_name: "Test User",
        short_name: "Test",
        jersey_number: 1,
        position: "MF" as const,
        birth_year: "1995",
        phone: "",
        role: "Thành viên",
        status: "Đang sinh hoạt",
        access_role: "player" as const,
        pin_code: pinHash,
        must_change_pin: 0,
        notes: "",
        hometown: "Điện Phong",
        nickname: "",
        playing_style: "",
        bio: "",
        avatar_url: "",
        profile_image_url: "",
        gallery_urls: [],
        ...overrides,
      });

      let dbRow = basePlayer({ id: 1, access_role: "manager" });
      vi.spyOn(dbModule, "getAsyncDb").mockReturnValue({
        query: vi.fn(async () => [dbRow]),
      } as unknown as ReturnType<typeof dbModule.getAsyncDb>);

      const tokenReq = (
        cookie: string | undefined,
        entity: "post" | "sponsor" | "player",
        playerId?: number
      ) =>
        makeRequest("http://localhost:3000/api/media/client-upload", {
          method: "POST",
          headers: {
            "content-type": "application/json",
            ...(cookie ? { cookie: `${authModule.SESSION_COOKIE_NAME}=${cookie}` } : {}),
          },
          body: JSON.stringify({
            type: "blob.generate-client-token",
            payload: {
              pathname: `public-media/uploads/${entity}/0123456789abcdef0123456789abcdef.webp`,
              multipart: false,
              clientPayload: JSON.stringify({
                entity,
                playerId,
                contentType: "image/webp",
                sizeBytes: 1024,
              }),
            },
          }),
        });

      const mgrCookie = authModule.createSessionToken(dbRow as never, 1);

      // 1. Active manager can issue token for post/sponsor/player
      const mgrOk = await postMediaClientUploadRoute(tokenReq(mgrCookie, "post"));
      expect(mgrOk.status).toBe(200);

      // 2. Player cannot issue token for post or sponsor
      dbRow = basePlayer({ id: 7, access_role: "player" });
      const playerCookie = authModule.createSessionToken(dbRow as never, 1);
      const playerPost = await postMediaClientUploadRoute(tokenReq(playerCookie, "post"));
      expect(playerPost.status).toBe(403);
      const playerSponsor = await postMediaClientUploadRoute(tokenReq(playerCookie, "sponsor"));
      expect(playerSponsor.status).toBe(403);

      // 3. Player cannot issue token for another player's profile, but can for own profile
      const playerOther = await postMediaClientUploadRoute(tokenReq(playerCookie, "player", 99));
      expect(playerOther.status).toBe(403);
      const playerSelf = await postMediaClientUploadRoute(tokenReq(playerCookie, "player", 7));
      expect(playerSelf.status).toBe(200);

      // 4. Stale Manager cookie (accessRole="manager" in cookie) whose DB access_role was demoted to "player" MUST be rejected (403)
      dbRow = basePlayer({ id: 1, access_role: "player" });
      const demotedRes = await postMediaClientUploadRoute(tokenReq(mgrCookie, "post"));
      expect(demotedRes.status).toBe(403);

      // 5. Inactive account rejected (401)
      dbRow = basePlayer({ id: 1, access_role: "manager", status: "inactive" });
      const inactiveRes = await postMediaClientUploadRoute(tokenReq(mgrCookie, "post"));
      expect(inactiveRes.status).toBe(401);

      // 6. Invalid / revoked session rejected (401)
      const invalidRes = await postMediaClientUploadRoute(tokenReq("invalid.token.here", "post"));
      expect(invalidRes.status).toBe(401);
      dbRow = basePlayer({
        id: 1,
        access_role: "manager",
        pin_code: authModule.hashPassword("NewChangedPin@2026"),
      });
      const revokedRes = await postMediaClientUploadRoute(tokenReq(mgrCookie, "post"));
      expect(revokedRes.status).toBe(401);

      // 7. must_change_pin=1 rejected with 403 PIN_CHANGE_REQUIRED
      dbRow = basePlayer({ id: 1, access_role: "manager", must_change_pin: 1 });
      const mustChangeRes = await postMediaClientUploadRoute(tokenReq(mgrCookie, "post"));
      expect(mustChangeRes.status).toBe(403);
      expect(((await mustChangeRes.json()) as { code?: string }).code).toBe("PIN_CHANGE_REQUIRED");
    });

    it("rejects body.type bypass attempts on both media client-upload routes during Stage 1 and Stage 2", async () => {
      process.env.P103_CUTOVER_FREEZE_WRITES = "true";
      delete process.env.P103_CUTOVER_FREEZE_CALLBACKS;

      vi.spyOn(authModule, "requirePlayerSession").mockResolvedValue({
        authorized: true,
        player: { id: 1, full_name: "Manager", access_role: "manager", status: "active" },
      } as never);

      // Unexpected/non-callback body.type on legacy route MUST be blocked with 503
      const unexpectedLegacy = await postMediaClientUploadRoute(
        makeRequest("http://localhost:3000/api/media/client-upload", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ type: "blob.generate-client-token", payload: {} }),
        })
      );
      await expectFrozen503(unexpectedLegacy);

      // Token-gen on callback route MUST be rejected with 403
      const tokenOnCallback = await postMediaClientUploadCallbackRoute(
        makeRequest("http://localhost:3000/api/media/client-upload/callback", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ type: "blob.generate-client-token", payload: {} }),
        })
      );
      expect(tokenOnCallback.status).toBe(403);

      // Stage 2 closes both routes with 503 regardless of body
      process.env.P103_CUTOVER_FREEZE_CALLBACKS = "true";
      const s2Legacy = await postMediaClientUploadRoute(
        makeRequest("http://localhost:3000/api/media/client-upload", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ type: "blob.upload-completed", payload: {} }),
        })
      );
      await expectFrozen503(s2Legacy);

      const s2Callback = await postMediaClientUploadCallbackRoute(
        makeRequest("http://localhost:3000/api/media/client-upload/callback", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ type: "blob.upload-completed", payload: {} }),
        })
      );
      await expectFrozen503(s2Callback);
    });
  });

  describe("F-21-FR-04 — Lazy-initialization tables & read-only preflight during Write Freeze", () => {
    function createIsolatedSqliteAsyncDb(opts?: {
      omitTables?: string[];
      omitColumns?: Record<string, string[]>;
    }) {
      const db = new DatabaseSync(":memory:");
      const omitTables = new Set(opts?.omitTables ?? []);
      const omitCols = opts?.omitColumns ?? {};

      const ddls: Array<[string, string]> = [
        [
          "team_settings",
          "CREATE TABLE team_settings (id INTEGER PRIMARY KEY, team_name TEXT, short_name TEXT, default_match_fee INTEGER, bank_bin TEXT, bank_name TEXT, bank_account_no TEXT, bank_account_name TEXT, tournament_fund_reserve INTEGER, tournament_fund_note TEXT, fanpage_url TEXT);",
        ],
        [
          "players",
          "CREATE TABLE players (id INTEGER PRIMARY KEY, code_order INTEGER DEFAULT 1, full_name TEXT, short_name TEXT DEFAULT 'Mgr', jersey_number INTEGER DEFAULT 10, position TEXT DEFAULT 'MF', phone TEXT DEFAULT '', birth_year TEXT DEFAULT '', avatar_url TEXT DEFAULT '', profile_image_url TEXT DEFAULT '', bio TEXT DEFAULT '', role TEXT DEFAULT 'Thành viên', access_role TEXT, username TEXT DEFAULT '', pin_code TEXT, must_change_pin INTEGER DEFAULT 0, status TEXT DEFAULT 'active', notes TEXT DEFAULT '', hometown TEXT DEFAULT '', nickname TEXT DEFAULT '', playing_style TEXT DEFAULT '', gallery_urls_json TEXT DEFAULT '[]');",
        ],
        [
          "matches",
          "CREATE TABLE matches (id INTEGER PRIMARY KEY, match_number INTEGER, label TEXT DEFAULT 'Trận 1', match_date TEXT, kickoff_time TEXT DEFAULT '19:00', venue TEXT DEFAULT 'Sân Vĩnh Lộc', opponent TEXT DEFAULT '', fee_per_player INTEGER DEFAULT 100000, pitch_cost INTEGER DEFAULT 0, payer_name TEXT DEFAULT 'Tiếng', team_score INTEGER, opponent_score INTEGER, status TEXT DEFAULT 'Đã kết thúc', notes TEXT DEFAULT '');",
        ],
        [
          "match_attendances",
          "CREATE TABLE match_attendances (id INTEGER PRIMARY KEY, match_id INTEGER, player_id INTEGER, rsvp_status TEXT DEFAULT 'none', walk_in INTEGER DEFAULT 0, attended INTEGER DEFAULT 1, paid INTEGER DEFAULT 1, amount INTEGER DEFAULT 0, collected_by TEXT DEFAULT '', note TEXT DEFAULT '', UNIQUE(match_id, player_id));",
        ],
        [
          "other_incomes",
          "CREATE TABLE other_incomes (id INTEGER PRIMARY KEY, income_date TEXT, contributor TEXT DEFAULT '', amount INTEGER, fund_type TEXT DEFAULT 'Quỹ sinh hoạt', note TEXT DEFAULT '');",
        ],
        [
          "expenses",
          "CREATE TABLE expenses (id INTEGER PRIMARY KEY, expense_date TEXT, category TEXT DEFAULT 'San', description TEXT DEFAULT '', amount INTEGER, payer TEXT DEFAULT '', match_id INTEGER);",
        ],
        [
          "schema_migrations",
          "CREATE TABLE schema_migrations (version TEXT PRIMARY KEY, applied_at TEXT NOT NULL);",
        ],
        [
          "club_posts",
          "CREATE TABLE club_posts (id TEXT PRIMARY KEY, category TEXT, category_label TEXT, category_badge_class TEXT, title TEXT, slug TEXT, summary TEXT, published_date TEXT, author TEXT, featured_image TEXT, gallery_images_json TEXT, reading_time TEXT, paragraphs_json TEXT, quote TEXT, highlights_json TEXT, event_year TEXT, tagged_players_json TEXT);",
        ],
        [
          "sponsors",
          "CREATE TABLE sponsors (id INTEGER PRIMARY KEY, name TEXT, tier TEXT, logo_url TEXT, banner_url TEXT, website_url TEXT, description TEXT, start_date TEXT, end_date TEXT, display_positions_json TEXT, is_active INTEGER, sort_order INTEGER, note TEXT, created_at TEXT);",
        ],
        [
          "audit_logs",
          "CREATE TABLE audit_logs (id INTEGER PRIMARY KEY, actor_id INTEGER, actor_name TEXT, actor_role TEXT, action TEXT, summary TEXT, created_at TEXT);",
        ],
        [
          "media_upload_records",
          "CREATE TABLE media_upload_records (blob_url TEXT PRIMARY KEY, pathname TEXT NOT NULL, entity TEXT NOT NULL, player_id INTEGER, uploaded_by_player_id INTEGER, content_type TEXT NOT NULL DEFAULT '', status TEXT NOT NULL DEFAULT 'completed', created_at TEXT NOT NULL, updated_at TEXT NOT NULL);",
        ],
      ];

      for (const [name, ddl] of ddls) {
        if (omitTables.has(name)) continue;
        let finalDdl = ddl;
        for (const col of omitCols[name] ?? []) {
          finalDdl = finalDdl.replace(new RegExp(`,\\s*${col}\\s+[^,)]+`, "i"), "");
        }
        db.exec(finalDdl);
      }

      if (!omitTables.has("team_settings") && !(omitCols.team_settings?.length)) {
        db.exec(
          "INSERT INTO team_settings (id, team_name, short_name, default_match_fee, bank_bin, bank_name, bank_account_no, bank_account_name, tournament_fund_reserve, tournament_fund_note, fanpage_url) VALUES (1, 'FC Go Noi', 'GNFC', 100000, '970422', 'MB', '0000', 'GN', 0, '', '');"
        );
      }
      if (!omitTables.has("players") && !(omitCols.players?.length)) {
        db.exec(
          "INSERT INTO players (id, full_name, access_role, pin_code, status) VALUES (1, 'Mgr', 'manager', 'hash', 'active');"
        );
      }
      if (!omitTables.has("audit_logs") && !(omitCols.audit_logs?.length)) {
        db.exec(
          "INSERT INTO audit_logs (id, actor_id, actor_name, actor_role, action, summary) VALUES (1, 1, 'Mgr', 'manager', 'test', 'ok');"
        );
      }

      const executedSql: string[] = [];
      const asyncDb: dbModule.AsyncDb & { executedSql: string[]; close: () => void } = {
        executedSql,
        async query<T>(sql: string, params: unknown[] = []): Promise<T[]> {
          executedSql.push(sql);
          return db.prepare(sql).all(...(params as never[])) as T[];
        },
        async queryOne<T = Record<string, unknown>>(sql: string, params: unknown[] = []): Promise<T | null> {
          executedSql.push(sql);
          return (db.prepare(sql).get(...(params as never[])) as T | undefined) ?? null;
        },
        async run(sql: string, params: unknown[] = []) {
          executedSql.push(sql);
          const info = db.prepare(sql).run(...(params as never[]));
          return {
            lastInsertRowid: Number(info.lastInsertRowid),
            changes: Number(info.changes),
          };
        },
        async exec(sql: string) {
          executedSql.push(sql);
          db.exec(sql);
        },
        async batch(statements: Array<{ sql: string; params?: unknown[] }>): Promise<void> {
          for (const stmt of statements) {
            executedSql.push(stmt.sql);
            db.prepare(stmt.sql).run(...((stmt.params ?? []) as never[]));
          }
        },
        async transaction<T>(fn: (tx: dbModule.AsyncDbTx) => Promise<T>): Promise<T> {
          return fn(asyncDb);
        },
        close() {
          db.close();
        },
      };
      return asyncDb;
    }

    function hasWriteSql(sqlList: string[]): boolean {
      return sqlList.some((s) => /\b(CREATE|ALTER|INSERT|UPDATE|DELETE|DROP|REPLACE)\b/i.test(s));
    }

    it("Freeze=true with all 3 lazy tables present passes preflight (GO) and all 5 GET routes with 0 DDL/DML", async () => {
      process.env.P103_CUTOVER_FREEZE_WRITES = "true";
      const asyncDb = createIsolatedSqliteAsyncDb();
      dbModule.setAsyncDbOverrideForTest(asyncDb);
      vi.spyOn(authModule, "requireManagerSession").mockResolvedValue({
        authorized: true,
        player: { id: 1, full_name: "Mgr", access_role: "manager", status: "active" },
      } as never);
      vi.spyOn(authModule, "getAuthSession").mockReturnValue(null);

      try {
        const preflight = await runCutoverSourceSchemaPreflight(asyncDb);
        expect(preflight.ok).toBe(true);
        expect(preflight.decision).toBe("GO");
        expect(hasWriteSql(asyncDb.executedSql)).toBe(false);

        const [teamRes, exportRes, auditRes, activitiesRes, financeRes] = await Promise.all([
          getTeamRoute(makeRequest("http://localhost:3000/api/team")),
          getExportRoute(makeRequest("http://localhost:3000/api/export")),
          getAuditLogsRoute(makeRequest("http://localhost:3000/api/audit-logs")),
          getPublicActivitiesRoute(makeRequest("http://localhost:3000/api/public/activities")),
          getPublicFinancialReportRoute(
            makeRequest("http://localhost:3000/api/public/financial-report")
          ),
        ]);

        expect(teamRes.status).toBe(200);
        expect(exportRes.status).toBe(200);
        expect(auditRes.status).toBe(200);
        expect(activitiesRes.status).toBe(200);
        expect(financeRes.status).toBe(200);
        expect(asyncDb.executedSql.length).toBeGreaterThan(5);
        expect(hasWriteSql(asyncDb.executedSql)).toBe(false);
      } finally {
        dbModule.setAsyncDbOverrideForTest(null);
        asyncDb.close();
      }
    });

    it("Freeze=true with missing club_posts, sponsors, audit_logs, or missing column fails preflight (NO-GO) and returns controlled 503 on GET /api/audit-logs with 0 DB writes", async () => {
      process.env.P103_CUTOVER_FREEZE_WRITES = "true";
      vi.spyOn(authModule, "requireManagerSession").mockResolvedValue({
        authorized: true,
        player: { id: 1, full_name: "Mgr", access_role: "manager", status: "active" },
      } as never);

      // Missing club_posts
      const dbNoPosts = createIsolatedSqliteAsyncDb({ omitTables: ["club_posts"] });
      try {
        const pf = await runCutoverSourceSchemaPreflight(dbNoPosts);
        expect(pf.ok).toBe(false);
        expect(pf.decision).toBe("NO-GO");
        expect(pf.missingTables).toContain("club_posts");
        expect(hasWriteSql(dbNoPosts.executedSql)).toBe(false);
      } finally {
        dbNoPosts.close();
      }

      // Missing sponsors
      const dbNoSponsors = createIsolatedSqliteAsyncDb({ omitTables: ["sponsors"] });
      try {
        const pf = await runCutoverSourceSchemaPreflight(dbNoSponsors);
        expect(pf.ok).toBe(false);
        expect(pf.decision).toBe("NO-GO");
        expect(pf.missingTables).toContain("sponsors");
        expect(hasWriteSql(dbNoSponsors.executedSql)).toBe(false);
      } finally {
        dbNoSponsors.close();
      }

      // Missing audit_logs -> preflight NO-GO + GET /api/audit-logs returns controlled 503 (never fake empty 200)
      const dbNoAudit = createIsolatedSqliteAsyncDb({ omitTables: ["audit_logs"] });
      dbModule.setAsyncDbOverrideForTest(dbNoAudit);
      try {
        const pf = await runCutoverSourceSchemaPreflight(dbNoAudit);
        expect(pf.ok).toBe(false);
        expect(pf.decision).toBe("NO-GO");
        expect(pf.missingTables).toContain("audit_logs");

        const auditRes = await getAuditLogsRoute(makeRequest("http://localhost:3000/api/audit-logs"));
        expect(auditRes.status).toBe(503);
        const body = (await auditRes.json()) as { code?: string };
        expect(body.code).toBe("AUDIT_LOGS_SCHEMA_REQUIRED");
        expect(hasWriteSql(dbNoAudit.executedSql)).toBe(false);
      } finally {
        dbModule.setAsyncDbOverrideForTest(null);
        dbNoAudit.close();
      }

      // Missing required column -> preflight NO-GO, never auto-ALTER
      const dbMissingCol = createIsolatedSqliteAsyncDb({
        omitColumns: { club_posts: ["event_year"] },
      });
      try {
        const pf = await runCutoverSourceSchemaPreflight(dbMissingCol);
        expect(pf.ok).toBe(false);
        expect(pf.decision).toBe("NO-GO");
        expect(pf.missingColumns.club_posts).toContain("event_year");
        expect(hasWriteSql(dbMissingCol.executedSql)).toBe(false);
      } finally {
        dbMissingCol.close();
      }
    });

    it("F-21-FR-04 (a/b/d): rejects missing media_upload_records, missing required columns on every table, and fails closed on all 5 GET routes without fake data", async () => {
      process.env.P103_CUTOVER_FREEZE_WRITES = "true";
      process.env.P103_CUTOVER_FREEZE_CALLBACKS = "false";
      process.env.MEDIA_STORAGE_ENABLED = "true";
      process.env.BLOB_READ_WRITE_TOKEN = "vercel_blob_rw_test_token_123456";
      vi.spyOn(authModule, "requireManagerSession").mockResolvedValue({
        authorized: true,
        player: { id: 1, full_name: "Mgr", access_role: "manager", status: "active" },
      } as never);
      vi.spyOn(authModule, "getAuthSession").mockReturnValue(null);

      // (a) Missing media_upload_records -> preflight NO-GO + Stage 1 callback fails closed 503 with 0 DDL/DML
      const dbNoMedia = createIsolatedSqliteAsyncDb({ omitTables: ["media_upload_records"] });
      dbModule.setAsyncDbOverrideForTest(dbNoMedia);
      try {
        const pf = await runCutoverSourceSchemaPreflight(dbNoMedia);
        expect(pf.ok).toBe(false);
        expect(pf.decision).toBe("NO-GO");
        expect(pf.missingTables).toContain("media_upload_records");
        expect(hasWriteSql(dbNoMedia.executedSql)).toBe(false);

        const cbBodyStr = JSON.stringify({
          type: "blob.upload-completed",
          payload: {
            blob: {
              url: "https://example.public.blob.vercel-storage.com/test.webp",
              pathname: "test.webp",
              contentType: "image/webp",
              contentDisposition: 'inline; filename="test.webp"',
            },
            tokenPayload: JSON.stringify({ entity: "player", playerId: 1 }),
          },
        });
        const cbSig = crypto
          .createHmac("sha256", process.env.BLOB_READ_WRITE_TOKEN!)
          .update(cbBodyStr)
          .digest("hex");
        const cbRes = await postMediaClientUploadCallbackRoute(
          makeRequest("http://localhost:3000/api/media/client-upload/callback", {
            method: "POST",
            headers: {
              "content-type": "application/json",
              "x-vercel-signature": cbSig,
            },
            body: cbBodyStr,
          })
        );
        expect(cbRes.status).toBe(503);
        const cbJson = (await cbRes.json()) as { code?: string };
        expect(cbJson.code).toBe("MEDIA_UPLOAD_RECORDS_SCHEMA_REQUIRED");
        expect(hasWriteSql(dbNoMedia.executedSql)).toBe(false);
      } finally {
        dbModule.setAsyncDbOverrideForTest(null);
        dbNoMedia.close();
      }

      // (b) Missing required column on each affected table -> preflight NO-GO with 0 DB writes
      const sampleColByTable: Array<[string, string]> = [
        ["team_settings", "fanpage_url"],
        ["players", "gallery_urls_json"],
        ["matches", "pitch_cost"],
        ["match_attendances", "collected_by"],
        ["other_incomes", "fund_type"],
        ["expenses", "match_id"],
        ["club_posts", "tagged_players_json"],
        ["sponsors", "display_positions_json"],
        ["audit_logs", "summary"],
        ["media_upload_records", "updated_at"],
        ["schema_migrations", "applied_at"],
      ];
      expect(sampleColByTable.map(([t]) => t).sort()).toEqual(
        Object.keys(CUTOVER_REQUIRED_SOURCE_SCHEMA).sort()
      );
      for (const [tableName, colName] of sampleColByTable) {
        const dbMissing = createIsolatedSqliteAsyncDb({
          omitColumns: { [tableName]: [colName] },
        });
        try {
          const pf = await runCutoverSourceSchemaPreflight(dbMissing);
          expect(pf.ok).toBe(false);
          expect(pf.decision).toBe("NO-GO");
          expect(pf.missingColumns[tableName]).toContain(colName);
          expect(hasWriteSql(dbMissing.executedSql)).toBe(false);
        } finally {
          dbMissing.close();
        }
      }

      // (d) Affected GET routes under missing club_posts during freeze fail closed with 503 SOURCE_SCHEMA_REQUIRED (no fake/static fallback)
      const dbMissingPosts = createIsolatedSqliteAsyncDb({ omitTables: ["club_posts"] });
      dbModule.setAsyncDbOverrideForTest(dbMissingPosts);
      try {
        const [teamRes, exportRes, activitiesRes, financeRes] = await Promise.all([
          getTeamRoute(makeRequest("http://localhost:3000/api/team")),
          getExportRoute(makeRequest("http://localhost:3000/api/export")),
          getPublicActivitiesRoute(makeRequest("http://localhost:3000/api/public/activities")),
          getPublicFinancialReportRoute(
            makeRequest("http://localhost:3000/api/public/financial-report")
          ),
        ]);
        for (const res of [teamRes, exportRes, activitiesRes, financeRes]) {
          expect(res.status).toBe(503);
          const json = (await res.json()) as { code?: string };
          expect(json.code).toBe("SOURCE_SCHEMA_REQUIRED");
        }
        expect(hasWriteSql(dbMissingPosts.executedSql)).toBe(false);
      } finally {
        dbModule.setAsyncDbOverrideForTest(null);
        dbMissingPosts.close();
      }
    });

    it("F-21-FR-04 (e/f/g): enforces Source DB identity in preflight CLI, forbids CREATE/ALTER during Stage 1 callback, and persists valid callbacks when schema exists", async () => {
      // (e) Preflight CLI identity validation: rejects silent fallback, bad protocol, embedded creds, and host/db mismatch
      const { validateSourceIdentity, runSourcePreflightCli } = (await import(
        "../../scripts/p103-source-preflight.mjs"
      )) as unknown as {
        validateSourceIdentity: (opts: Record<string, string>) => {
          mode: string;
          safeIdentity: { host?: string; dbName: string };
        };
        runSourcePreflightCli: (
          argv?: string[],
          env?: Record<string, string | undefined>
        ) => Promise<{ exitCode: number; output: { ok: boolean; decision: string } }>;
      };

      expect(() =>
        validateSourceIdentity({
          url: "",
          token: "",
          expectedSourceHost: "source-db.turso.io",
          expectedSourceDb: "source-db",
          sqlitePath: "",
        })
      ).toThrow(/required/i);

      expect(() =>
        validateSourceIdentity({
          url: "libsql://wrong-db-org.aws.turso.io",
          token: "secret-token-should-not-leak",
          expectedSourceHost: "source-db-org.aws.turso.io",
          expectedSourceHostLabel: "source-db-org",
          sqlitePath: "",
        })
      ).toThrow(/host mismatch/i);

      expect(() =>
        validateSourceIdentity({
          url: "libsql://source-db-org.aws.turso.io?extra=1",
          token: "secret-token-should-not-leak",
          expectedSourceHost: "source-db-org.aws.turso.io",
          expectedSourceHostLabel: "source-db-org",
          sqlitePath: "",
        })
      ).toThrow(/query params/i);

      expect(() =>
        validateSourceIdentity({
          url: "libsql://source-db-org.aws.turso.io",
          token: "secret-token-should-not-leak",
          expectedSourceHost: "source-db-org.aws.turso.io",
          expectedSourceHostLabel: "other-label",
          sqlitePath: "",
        })
      ).toThrow(/first-label mismatch/i);

      const validTurso = validateSourceIdentity({
        url: "libsql://source-db-org.aws.turso.io",
        token: "secret-token-should-not-leak",
        expectedSourceHost: "source-db-org.aws.turso.io",
        expectedSourceHostLabel: "source-db-org",
        sqlitePath: "",
      });
      expect(validTurso.mode).toBe("turso");
      expect(JSON.stringify(validTurso.safeIdentity)).not.toContain("secret-token-should-not-leak");

      // CLI --sqlite mode with full schema + PK/UNIQUE constraints -> GO (exit 0)
      const os = await import("node:os");
      const path = await import("node:path");
      const fs = await import("node:fs");
      const tmpSqlite = path.join(os.tmpdir(), `p103-preflight-test-${Date.now()}.sqlite`);
      const sqliteDb = new DatabaseSync(tmpSqlite);
      try {
        const pkMap: Record<string, string> = {
          media_upload_records: "blob_url",
          schema_migrations: "version",
          team_settings: "id",
          club_posts: "id",
        };
        for (const [tbl, cols] of Object.entries(CUTOVER_REQUIRED_SOURCE_SCHEMA)) {
          const colDefs = cols.map((c) =>
            pkMap[tbl] === c ? `"${c}" TEXT PRIMARY KEY` : `"${c}" TEXT`
          );
          if (tbl === "match_attendances") {
            colDefs.push('UNIQUE("match_id", "player_id")');
          }
          sqliteDb.exec(`CREATE TABLE "${tbl}" (${colDefs.join(", ")});`);
        }
        sqliteDb.close();
        const cliRes = await runSourcePreflightCli(
          [
            "--sqlite",
            tmpSqlite,
            "--expected-sqlite-name",
            path.basename(tmpSqlite, ".sqlite"),
          ],
          {}
        );
        expect(cliRes.exitCode).toBe(0);
        expect(cliRes.output.ok).toBe(true);
        expect(cliRes.output.decision).toBe("GO");
      } finally {
        fs.rmSync(tmpSqlite, { force: true });
      }

      // (f) & (g) Stage 1 callback executes ZERO CREATE/ALTER, persists valid signed callback, and stays idempotent on duplicates
      process.env.P103_CUTOVER_FREEZE_WRITES = "true";
      process.env.P103_CUTOVER_FREEZE_CALLBACKS = "false";
      process.env.MEDIA_STORAGE_ENABLED = "true";
      process.env.BLOB_READ_WRITE_TOKEN = "vercel_blob_rw_test_token_123456";
      process.env.VERCEL_BLOB_CALLBACK_URL = "http://localhost:3000";

      const dbComplete = createIsolatedSqliteAsyncDb();
      dbModule.setAsyncDbOverrideForTest(dbComplete);
      try {
        const blobUrl = "https://example.public.blob.vercel-storage.com/stage1-complete.webp";
        const bodyStr = JSON.stringify({
          type: "blob.upload-completed",
          payload: {
            blob: {
              url: blobUrl,
              pathname: "stage1-complete.webp",
              contentType: "image/webp",
              contentDisposition: 'inline; filename="stage1-complete.webp"',
            },
            tokenPayload: JSON.stringify({
              entity: "player",
              playerId: 1,
              uploadedByPlayerId: 1,
            }),
          },
        });
        const sig = crypto
          .createHmac("sha256", process.env.BLOB_READ_WRITE_TOKEN)
          .update(bodyStr)
          .digest("hex");

        const res1 = await postMediaClientUploadCallbackRoute(
          makeRequest("http://localhost:3000/api/media/client-upload/callback", {
            method: "POST",
            headers: {
              "content-type": "application/json",
              "x-vercel-signature": sig,
            },
            body: bodyStr,
          })
        );
        expect(res1.status).toBe(200);

        // Duplicate valid callback remains idempotent
        const res2 = await postMediaClientUploadCallbackRoute(
          makeRequest("http://localhost:3000/api/media/client-upload/callback", {
            method: "POST",
            headers: {
              "content-type": "application/json",
              "x-vercel-signature": sig,
            },
            body: bodyStr,
          })
        );
        expect(res2.status).toBe(200);

        const ddlCalls = dbComplete.executedSql.filter((s) =>
          /\b(CREATE|ALTER|DROP)\b/i.test(s)
        );
        expect(ddlCalls).toEqual([]);
        const rows = await dbComplete.query<{ blob_url: string }>(
          "SELECT blob_url FROM media_upload_records WHERE blob_url = ?",
          [blobUrl]
        );
        expect(rows).toHaveLength(1);
      } finally {
        dbModule.setAsyncDbOverrideForTest(null);
        dbComplete.close();
      }
    });

    it("Round 2.3 (Findings B/C/D): missing audit_logs column -> 503, missing media_upload_records column -> 503, missing PK/UNIQUE -> preflight NO-GO", async () => {
      vi.spyOn(authModule, "requireManagerSession").mockResolvedValue({
        authorized: true,
        player: { id: 1, full_name: "Mgr", access_role: "manager", status: "active" },
      } as never);

      // Finding B: missing audit_logs column -> 503 AUDIT_LOGS_SCHEMA_REQUIRED when frozen, 500 when unfrozen
      const dbAuditNoCol = createIsolatedSqliteAsyncDb({
        omitColumns: { audit_logs: ["summary"] },
      });
      dbModule.setAsyncDbOverrideForTest(dbAuditNoCol);
      try {
        process.env.P103_CUTOVER_FREEZE_WRITES = "true";
        const frozenRes = await getAuditLogsRoute(
          makeRequest("http://localhost:3000/api/audit-logs")
        );
        expect(frozenRes.status).toBe(503);
        expect(frozenRes.headers.get("cache-control")).toContain("no-store");
        const frozenJson = (await frozenRes.json()) as { code?: string };
        expect(frozenJson.code).toBe("AUDIT_LOGS_SCHEMA_REQUIRED");
        expect(hasWriteSql(dbAuditNoCol.executedSql)).toBe(false);

        process.env.P103_CUTOVER_FREEZE_WRITES = "false";
        const unfrozenRes = await getAuditLogsRoute(
          makeRequest("http://localhost:3000/api/audit-logs")
        );
        expect(unfrozenRes.status).toBe(500);
      } finally {
        dbModule.setAsyncDbOverrideForTest(null);
        dbAuditNoCol.close();
      }

      // Finding C: missing media_upload_records column -> Stage 1 callback returns controlled 503 with 0 DDL/DML
      process.env.P103_CUTOVER_FREEZE_WRITES = "true";
      process.env.P103_CUTOVER_FREEZE_CALLBACKS = "false";
      process.env.MEDIA_STORAGE_ENABLED = "true";
      process.env.BLOB_READ_WRITE_TOKEN = "vercel_blob_rw_test_token_123456";
      const dbMediaNoCol = createIsolatedSqliteAsyncDb({
        omitColumns: { media_upload_records: ["updated_at"] },
      });
      dbModule.setAsyncDbOverrideForTest(dbMediaNoCol);
      try {
        const bodyStr = JSON.stringify({
          type: "blob.upload-completed",
          payload: {
            blob: {
              url: "https://example.public.blob.vercel-storage.com/missing-col.webp",
              pathname: "missing-col.webp",
              contentType: "image/webp",
              contentDisposition: 'inline; filename="missing-col.webp"',
            },
            tokenPayload: JSON.stringify({ entity: "player", playerId: 1 }),
          },
        });
        const sig = crypto
          .createHmac("sha256", process.env.BLOB_READ_WRITE_TOKEN)
          .update(bodyStr)
          .digest("hex");
        const cbRes = await postMediaClientUploadCallbackRoute(
          makeRequest("http://localhost:3000/api/media/client-upload/callback", {
            method: "POST",
            headers: {
              "content-type": "application/json",
              "x-vercel-signature": sig,
            },
            body: bodyStr,
          })
        );
        expect(cbRes.status).toBe(503);
        expect(cbRes.headers.get("cache-control")).toContain("no-store");
        const cbJson = (await cbRes.json()) as { code?: string };
        expect(cbJson.code).toBe("MEDIA_UPLOAD_RECORDS_SCHEMA_REQUIRED");
        expect(hasWriteSql(dbMediaNoCol.executedSql)).toBe(false);
      } finally {
        dbModule.setAsyncDbOverrideForTest(null);
        dbMediaNoCol.close();
      }

      // Finding D: missing PK/UNIQUE constraints on media_upload_records.blob_url or schema_migrations.version -> preflight NO-GO
      const sqliteNoPk = new DatabaseSync(":memory:");
      try {
        for (const [tbl, cols] of Object.entries(CUTOVER_REQUIRED_SOURCE_SCHEMA)) {
          // Intentionally omit PK/UNIQUE on media_upload_records and schema_migrations
          const withPk = tbl !== "media_upload_records" && tbl !== "schema_migrations";
          const colDefs = cols.map((c) => {
            if (withPk && ((tbl === "team_settings" && c === "id") || (tbl === "club_posts" && c === "id"))) {
              return `"${c}" TEXT PRIMARY KEY`;
            }
            return `"${c}" TEXT`;
          });
          if (tbl === "match_attendances") {
            colDefs.push('UNIQUE("match_id", "player_id")');
          }
          sqliteNoPk.exec(`CREATE TABLE "${tbl}" (${colDefs.join(", ")});`);
        }
        const pf = await runCutoverSourceSchemaPreflight({
          async query<T>(sql: string): Promise<T[]> {
            return sqliteNoPk.prepare(sql).all() as T[];
          },
        });
        expect(pf.ok).toBe(false);
        expect(pf.decision).toBe("NO-GO");
        expect(pf.missingConstraints.media_upload_records).toEqual([["blob_url"]]);
        expect(pf.missingConstraints.schema_migrations).toEqual([["version"]]);
      } finally {
        sqliteNoPk.close();
      }
    });

    it.each([
      { table: "media_upload_records", expectedTuple: ["blob_url"] },
      { table: "schema_migrations", expectedTuple: ["version"] },
      { table: "match_attendances", expectedTuple: ["match_id", "player_id"] },
      { table: "team_settings", expectedTuple: ["id"] },
      { table: "club_posts", expectedTuple: ["id"] },
    ])(
      "Round 2.4: enforces PK/UNIQUE constraint for $table($expectedTuple) in isolated DB",
      async ({ table, expectedTuple }) => {
        function buildIsolatedConstraintDb(omitConstraintForTable: string | null) {
          const s = new DatabaseSync(":memory:");
          const pkMap: Record<string, string> = {
            media_upload_records: "blob_url",
            schema_migrations: "version",
            team_settings: "id",
            club_posts: "id",
          };
          for (const [tbl, cols] of Object.entries(CUTOVER_REQUIRED_SOURCE_SCHEMA)) {
            const colDefs = cols.map((c) =>
              tbl !== omitConstraintForTable && pkMap[tbl] === c
                ? `"${c}" TEXT PRIMARY KEY`
                : `"${c}" TEXT`
            );
            if (tbl === "match_attendances" && omitConstraintForTable !== "match_attendances") {
              colDefs.push('UNIQUE("match_id", "player_id")');
            }
            s.exec(`CREATE TABLE "${tbl}" (${colDefs.join(", ")});`);
          }
          return s;
        }

        // 1. Complete isolated DB -> GO and no missingConstraints for target table
        const dbValid = buildIsolatedConstraintDb(null);
        try {
          const pfOk = await runCutoverSourceSchemaPreflight({
            async query<T>(sql: string): Promise<T[]> {
              return dbValid.prepare(sql).all() as T[];
            },
          });
          expect(pfOk.ok).toBe(true);
          expect(pfOk.decision).toBe("GO");
          expect(pfOk.missingConstraints[table]).toBeUndefined();
        } finally {
          dbValid.close();
        }

        // 2. Removing ONLY this table's constraint -> NO-GO
        const dbMissing = buildIsolatedConstraintDb(table);
        try {
          const pfFail = await runCutoverSourceSchemaPreflight({
            async query<T>(sql: string): Promise<T[]> {
              return dbMissing.prepare(sql).all() as T[];
            },
          });
          expect(pfFail.ok).toBe(false);
          expect(pfFail.decision).toBe("NO-GO");
          expect(pfFail.missingConstraints[table]).toEqual([expectedTuple]);
        } finally {
          dbMissing.close();
        }
      }
    );

    it("Round 2.4: rejects partial UNIQUE index, expression UNIQUE index, and missing index metadata (fail closed)", async () => {
      function createSchemaWithoutMediaPk() {
        const s = new DatabaseSync(":memory:");
        const pkMap: Record<string, string> = {
          schema_migrations: "version",
          team_settings: "id",
          club_posts: "id",
        };
        for (const [tbl, cols] of Object.entries(CUTOVER_REQUIRED_SOURCE_SCHEMA)) {
          const colDefs = cols.map((c) =>
            pkMap[tbl] === c ? `"${c}" TEXT PRIMARY KEY` : `"${c}" TEXT`
          );
          if (tbl === "match_attendances") {
            colDefs.push('UNIQUE("match_id", "player_id")');
          }
          s.exec(`CREATE TABLE "${tbl}" (${colDefs.join(", ")});`);
        }
        return s;
      }

      // 1. Partial UNIQUE index must NOT satisfy media_upload_records(blob_url)
      const dbPartial = createSchemaWithoutMediaPk();
      try {
        dbPartial.exec(
          `CREATE UNIQUE INDEX idx_media_partial ON media_upload_records(blob_url) WHERE status = 'completed';`
        );
        const pf = await runCutoverSourceSchemaPreflight({
          async query<T>(sql: string): Promise<T[]> {
            return dbPartial.prepare(sql).all() as T[];
          },
        });
        expect(pf.ok).toBe(false);
        expect(pf.decision).toBe("NO-GO");
        expect(pf.missingConstraints.media_upload_records).toEqual([["blob_url"]]);
      } finally {
        dbPartial.close();
      }

      // 2. Expression UNIQUE index must NOT satisfy media_upload_records(blob_url)
      const dbExpr = createSchemaWithoutMediaPk();
      try {
        dbExpr.exec(
          `CREATE UNIQUE INDEX idx_media_expr ON media_upload_records(lower(blob_url));`
        );
        const pf = await runCutoverSourceSchemaPreflight({
          async query<T>(sql: string): Promise<T[]> {
            return dbExpr.prepare(sql).all() as T[];
          },
        });
        expect(pf.ok).toBe(false);
        expect(pf.decision).toBe("NO-GO");
        expect(pf.missingConstraints.media_upload_records).toEqual([["blob_url"]]);
      } finally {
        dbExpr.close();
      }

      // 3. Missing index metadata (no `partial` field or `name: null` in index_info) must fail closed -> NO-GO
      const dbMockMeta = createSchemaWithoutMediaPk();
      try {
        const pf = await runCutoverSourceSchemaPreflight({
          async query<T>(sql: string): Promise<T[]> {
            if (sql === 'PRAGMA index_list("media_upload_records")') {
              return [
                { seq: 0, name: "idx_missing_partial", unique: 1 },
                { seq: 1, name: "idx_null_col", unique: 1, partial: 0 },
              ] as T[];
            }
            if (sql === 'PRAGMA index_info("idx_null_col")') {
              return [{ seqno: 0, cid: -2, name: null }] as T[];
            }
            return dbMockMeta.prepare(sql).all() as T[];
          },
        });
        expect(pf.ok).toBe(false);
        expect(pf.decision).toBe("NO-GO");
        expect(pf.missingConstraints.media_upload_records).toEqual([["blob_url"]]);
      } finally {
        dbMockMeta.close();
      }
    });

    it.each([
      { label: "cid undefined", row: { seqno: 0, cid: undefined, name: "blob_url" } },
      { label: "cid null", row: { seqno: 0, cid: null, name: "blob_url" } },
      { label: "cid NaN", row: { seqno: 0, cid: Number.NaN, name: "blob_url" } },
      { label: "cid decimal", row: { seqno: 0, cid: 0.5, name: "blob_url" } },
      { label: "seqno undefined", row: { seqno: undefined, cid: 0, name: "blob_url" } },
      { label: "seqno null", row: { seqno: null, cid: 0, name: "blob_url" } },
      { label: "seqno NaN", row: { seqno: Number.NaN, cid: 0, name: "blob_url" } },
    ])("Round 2.4.1: rejects index_info with $label -> NO-GO", async ({ row }) => {
      const s = new DatabaseSync(":memory:");
      try {
        const pkMap: Record<string, string> = {
          schema_migrations: "version",
          team_settings: "id",
          club_posts: "id",
        };
        for (const [tbl, cols] of Object.entries(CUTOVER_REQUIRED_SOURCE_SCHEMA)) {
          const colDefs = cols.map((c) =>
            pkMap[tbl] === c ? `"${c}" TEXT PRIMARY KEY` : `"${c}" TEXT`
          );
          if (tbl === "match_attendances") {
            colDefs.push('UNIQUE("match_id", "player_id")');
          }
          s.exec(`CREATE TABLE "${tbl}" (${colDefs.join(", ")});`);
        }

        const pf = await runCutoverSourceSchemaPreflight({
          async query<T>(sql: string): Promise<T[]> {
            if (sql === 'PRAGMA index_list("media_upload_records")') {
              return [{ seq: 0, name: "idx_bad_meta", unique: 1, partial: 0 }] as T[];
            }
            if (sql === 'PRAGMA index_info("idx_bad_meta")') {
              return [row] as T[];
            }
            return s.prepare(sql).all() as T[];
          },
        });
        expect(pf.ok).toBe(false);
        expect(pf.decision).toBe("NO-GO");
        expect(pf.missingConstraints.media_upload_records).toEqual([["blob_url"]]);
      } finally {
        s.close();
      }
    });

    it.each([
      {
        label: "duplicate seqno [0, 0]",
        rows: [
          { seqno: 0, cid: 1, name: "match_id" },
          { seqno: 0, cid: 2, name: "player_id" },
        ],
      },
      {
        label: "non-contiguous seqno [0, 2]",
        rows: [
          { seqno: 0, cid: 1, name: "match_id" },
          { seqno: 2, cid: 2, name: "player_id" },
        ],
      },
      {
        label: "duplicate column UNIQUE(match_id, match_id)",
        rows: [
          { seqno: 0, cid: 1, name: "match_id" },
          { seqno: 1, cid: 1, name: "match_id" },
        ],
      },
      {
        label: "duplicate column UNIQUE(player_id, player_id)",
        rows: [
          { seqno: 0, cid: 2, name: "player_id" },
          { seqno: 1, cid: 2, name: "player_id" },
        ],
      },
    ])(
      "Round 2.4.1: rejects match_attendances index_info with $label -> NO-GO",
      async ({ rows }) => {
        const s = new DatabaseSync(":memory:");
        try {
          const pkMap: Record<string, string> = {
            media_upload_records: "blob_url",
            schema_migrations: "version",
            team_settings: "id",
            club_posts: "id",
          };
          for (const [tbl, cols] of Object.entries(CUTOVER_REQUIRED_SOURCE_SCHEMA)) {
            const colDefs = cols.map((c) =>
              pkMap[tbl] === c ? `"${c}" TEXT PRIMARY KEY` : `"${c}" TEXT`
            );
            s.exec(`CREATE TABLE "${tbl}" (${colDefs.join(", ")});`);
          }

          const pf = await runCutoverSourceSchemaPreflight({
            async query<T>(sql: string): Promise<T[]> {
              if (sql === 'PRAGMA index_list("match_attendances")') {
                return [{ seq: 0, name: "idx_bad_composite", unique: 1, partial: 0 }] as T[];
              }
              if (sql === 'PRAGMA index_info("idx_bad_composite")') {
                return rows as T[];
              }
              return s.prepare(sql).all() as T[];
            },
          });
          expect(pf.ok).toBe(false);
          expect(pf.decision).toBe("NO-GO");
          expect(pf.missingConstraints.match_attendances).toEqual([["match_id", "player_id"]]);
        } finally {
          s.close();
        }
      }
    );
  });

  describe("F-AUD-CLN-01 / F-AUD-CLN-02 / F-AUD-TST-01 — Turso Preflight CLI Lifecycle & Cleanup Reliability", () => {
    interface PreflightCliResult {
      exitCode: number;
      output: {
        ok: boolean;
        decision: "GO" | "NO-GO" | "BLOCKED";
        errorCategory?: string;
        error?: string;
        primaryError?: { category: string; message: string };
        checkedTables?: string[];
        cleanup?: {
          txClosed: boolean;
          clientClosed: boolean;
          errors: Array<{ resource: string; message: string }>;
        };
      };
    }

    type MockCreateClient = (cfg: { url: string; authToken: string }) => {
      transaction: (mode: string) => Promise<{
        execute: (sql: string) => Promise<{ rows: unknown[] }>;
        close: () => void;
      }>;
      close: () => void;
    };

    async function loadPreflightCli() {
      return (await import("../../scripts/p103-source-preflight.mjs")) as unknown as {
        runSourcePreflightCli: (
          argv?: string[],
          env?: Record<string, string | undefined>,
          deps?: { createClientImpl?: MockCreateClient }
        ) => Promise<PreflightCliResult>;
      };
    }

    function buildInMemoryFullSchemaSqlite(): DatabaseSync {
      const s = new DatabaseSync(":memory:");
      const pkMap: Record<string, string> = {
        media_upload_records: "blob_url",
        schema_migrations: "version",
        team_settings: "id",
        club_posts: "id",
      };
      for (const [tbl, cols] of Object.entries(CUTOVER_REQUIRED_SOURCE_SCHEMA)) {
        const colDefs = cols.map((c) =>
          pkMap[tbl] === c ? `"${c}" TEXT PRIMARY KEY` : `"${c}" TEXT`
        );
        if (tbl === "match_attendances") {
          colDefs.push('UNIQUE("match_id", "player_id")');
        }
        s.exec(`CREATE TABLE "${tbl}" (${colDefs.join(", ")});`);
      }
      return s;
    }

    const TURSO_ARGV = ["--expected-source-host", "qa-source-org.aws-ap-northeast-1.turso.io"];
    const TURSO_ENV = {
      TURSO_DATABASE_URL: "libsql://qa-source-org.aws-ap-northeast-1.turso.io",
      TURSO_AUTH_TOKEN: "mock-ro-token-not-real",
    };

    it("1. transaction open failure -> BLOCKED (TRANSACTION_OPEN_ERROR) and closes client", async () => {
      const { runSourcePreflightCli } = await loadPreflightCli();
      const closeClient = vi.fn();
      const txOpen = vi.fn(async () => {
        throw new Error("remote transaction(read) refused");
      });

      const res = await runSourcePreflightCli(TURSO_ARGV, TURSO_ENV, {
        createClientImpl: () => ({
          transaction: txOpen,
          close: closeClient,
        }),
      });

      expect(txOpen).toHaveBeenCalledWith("read");
      expect(closeClient).toHaveBeenCalledTimes(1);
      expect(res.exitCode).toBe(1);
      expect(res.output.ok).toBe(false);
      expect(res.output.decision).toBe("BLOCKED");
      expect(res.output.errorCategory).toBe("TRANSACTION_OPEN_ERROR");
      expect(res.output.primaryError).toEqual({
        category: "TRANSACTION_OPEN_ERROR",
        message: "remote transaction(read) refused",
      });
      expect(res.output.cleanup).toEqual({
        txClosed: false,
        clientClosed: true,
        errors: [],
      });
    });

    it("2. query/PRAGMA failure -> BLOCKED (QUERY_EXECUTION_ERROR) and closes tx then client", async () => {
      const { runSourcePreflightCli } = await loadPreflightCli();
      const callOrder: string[] = [];
      const closeTx = vi.fn(() => {
        callOrder.push("tx.close");
      });
      const closeClient = vi.fn(() => {
        callOrder.push("client.close");
      });

      const res = await runSourcePreflightCli(TURSO_ARGV, TURSO_ENV, {
        createClientImpl: () => ({
          transaction: async () => ({
            execute: async (sql: string) => {
              if (sql.startsWith("PRAGMA table_info")) {
                throw new Error("PRAGMA table_info remote timeout");
              }
              return { rows: [{ name: "team_settings" }] };
            },
            close: closeTx,
          }),
          close: closeClient,
        }),
      });

      expect(callOrder).toEqual(["tx.close", "client.close"]);
      expect(res.exitCode).toBe(1);
      expect(res.output.ok).toBe(false);
      expect(res.output.decision).toBe("BLOCKED");
      expect(res.output.errorCategory).toBe("QUERY_EXECUTION_ERROR");
      expect(res.output.primaryError).toEqual({
        category: "QUERY_EXECUTION_ERROR",
        message: "PRAGMA table_info remote timeout",
      });
      expect(res.output.cleanup).toEqual({
        txClosed: true,
        clientClosed: true,
        errors: [],
      });
    });

    it("3. tx.close failure after valid schema -> never GO, returns BLOCKED (CLEANUP_ERROR) and still closes client", async () => {
      const { runSourcePreflightCli } = await loadPreflightCli();
      const s = buildInMemoryFullSchemaSqlite();
      const closeClient = vi.fn();

      try {
        const res = await runSourcePreflightCli(TURSO_ARGV, TURSO_ENV, {
          createClientImpl: () => ({
            transaction: async () => ({
              execute: async (sql: string) => ({ rows: s.prepare(sql).all() }),
              close: () => {
                throw new Error("tx stream close failed");
              },
            }),
            close: closeClient,
          }),
        });

        expect(closeClient).toHaveBeenCalledTimes(1);
        expect(res.exitCode).toBe(1);
        expect(res.output.ok).toBe(false);
        expect(res.output.decision).toBe("BLOCKED");
        expect(res.output.decision).not.toBe("GO");
        expect(res.output.errorCategory).toBe("CLEANUP_ERROR");
        expect(res.output.cleanup).toEqual({
          txClosed: false,
          clientClosed: true,
          errors: [{ resource: "tx", message: "tx stream close failed" }],
        });
      } finally {
        s.close();
      }
    });

    it("4. client.close failure after valid schema -> never GO, returns BLOCKED (CLEANUP_ERROR)", async () => {
      const { runSourcePreflightCli } = await loadPreflightCli();
      const s = buildInMemoryFullSchemaSqlite();
      const closeTx = vi.fn();

      try {
        const res = await runSourcePreflightCli(TURSO_ARGV, TURSO_ENV, {
          createClientImpl: () => ({
            transaction: async () => ({
              execute: async (sql: string) => ({ rows: s.prepare(sql).all() }),
              close: closeTx,
            }),
            close: () => {
              throw new Error("client transport shutdown failed");
            },
          }),
        });

        expect(closeTx).toHaveBeenCalledTimes(1);
        expect(res.exitCode).toBe(1);
        expect(res.output.ok).toBe(false);
        expect(res.output.decision).toBe("BLOCKED");
        expect(res.output.decision).not.toBe("GO");
        expect(res.output.errorCategory).toBe("CLEANUP_ERROR");
        expect(res.output.cleanup).toEqual({
          txClosed: true,
          clientClosed: false,
          errors: [{ resource: "client", message: "client transport shutdown failed" }],
        });
      } finally {
        s.close();
      }
    });

    it("5. primary query error + cleanup errors -> preserves primaryError and records all cleanup errors", async () => {
      const { runSourcePreflightCli } = await loadPreflightCli();

      const res = await runSourcePreflightCli(TURSO_ARGV, TURSO_ENV, {
        createClientImpl: () => ({
          transaction: async () => ({
            execute: async () => {
              throw new Error("primary sqlite_master read error");
            },
            close: () => {
              throw new Error("secondary tx close failure");
            },
          }),
          close: () => {
            throw new Error("secondary client close failure");
          },
        }),
      });

      expect(res.exitCode).toBe(1);
      expect(res.output.ok).toBe(false);
      expect(res.output.decision).toBe("BLOCKED");
      expect(res.output.errorCategory).toBe("QUERY_EXECUTION_ERROR");
      expect(res.output.primaryError).toEqual({
        category: "QUERY_EXECUTION_ERROR",
        message: "primary sqlite_master read error",
      });
      expect(res.output.error).toBe("primary sqlite_master read error");
      expect(res.output.cleanup).toEqual({
        txClosed: false,
        clientClosed: false,
        errors: [
          { resource: "tx", message: "secondary tx close failure" },
          { resource: "client", message: "secondary client close failure" },
        ],
      });
    });

    it("6. successful Turso lifecycle -> read transaction, SELECT/PRAGMA only, tx.close before client.close, GO (exit 0)", async () => {
      const { runSourcePreflightCli } = await loadPreflightCli();
      const s = buildInMemoryFullSchemaSqlite();
      const executedSql: string[] = [];
      const callOrder: string[] = [];
      const createClientSpy = vi.fn((cfg: { url: string; authToken: string }) => {
        expect(cfg.url).toBe("libsql://qa-source-org.aws-ap-northeast-1.turso.io");
        expect(cfg.authToken).toBe("mock-ro-token-not-real");
        return {
          transaction: async (mode: string) => {
            callOrder.push(`transaction:${mode}`);
            return {
              execute: async (sql: string) => {
                executedSql.push(sql);
                return { rows: s.prepare(sql).all() };
              },
              close: () => {
                callOrder.push("tx.close");
              },
            };
          },
          close: () => {
            callOrder.push("client.close");
          },
        };
      });

      try {
        const res = await runSourcePreflightCli(TURSO_ARGV, TURSO_ENV, {
          createClientImpl: createClientSpy,
        });

        expect(createClientSpy).toHaveBeenCalledTimes(1);
        expect(callOrder).toEqual(["transaction:read", "tx.close", "client.close"]);
        expect(executedSql.length).toBeGreaterThan(0);
        expect(
          executedSql.every((sql) => /^(SELECT\b|PRAGMA\b)/i.test(sql.trim()))
        ).toBe(true);
        expect(
          executedSql.some((sql) => /\b(CREATE|ALTER|INSERT|UPDATE|DELETE|DROP|REPLACE)\b/i.test(sql))
        ).toBe(false);
        expect(res.exitCode).toBe(0);
        expect(res.output.ok).toBe(true);
        expect(res.output.decision).toBe("GO");
        expect(res.output.checkedTables).toHaveLength(11);
        expect(res.output.cleanup).toEqual({
          txClosed: true,
          clientClosed: true,
          errors: [],
        });
      } finally {
        s.close();
      }
    });
  });
});
