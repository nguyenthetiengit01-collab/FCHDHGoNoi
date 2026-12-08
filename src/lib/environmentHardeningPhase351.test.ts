import crypto from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";
import { NextRequest } from "next/server";
import { afterEach, describe, expect, it, vi } from "vitest";
import { POST as postAnalyticsEventsRoute } from "@/app/api/analytics/events/route";
import { initQaDatabaseSchema } from "@/lib/db";
import { runPhase4Migration } from "../../scripts/migrations/phase4-analytics-v1.mjs";
import {
  ANALYTICS_ACTOR_DERIVATION_CONTEXT,
  AnalyticsSecretError,
  deriveActorKeyHash,
  getActorHashSecret,
} from "./analytics/productEvents";
import {
  __getAnalyticsRateLimitCacheKeyForTest,
  __resetRateLimitStateForTest,
  __setRateLimiterForTest,
  evaluateAnalyticsEventRateLimit,
  getAnalyticsRateLimitPrefix,
} from "./analytics/rateLimit";
import {
  __getCachedRedisDriverKeyForTest,
  __resetAuthRateLimitForTest,
  getUpstashConfigCacheKey,
} from "./authRateLimit";
import {
  ANALYTICS_RATE_LIMIT_BASE_PREFIX,
  AUTH_ACCOUNT_RATE_LIMIT_BASE_PREFIX,
  AUTH_IP_RATE_LIMIT_BASE_PREFIX,
  AUTH_PAIR_RATE_LIMIT_BASE_PREFIX,
  buildRateLimitPrefix,
  getRateLimitNamespaceCacheKey,
  resolveRateLimitNamespace,
} from "./rateLimitNamespace";

const PREVIEW_AUTH_SECRET = "preview-auth-secret-at-least-32-characters!!";
const PROD_APP_SECRET = "prod-app-secret-at-least-32-characters-long!!";
const EXPLICIT_ACTOR_SECRET = "explicit-actor-secret-at-least-32-characters!";
const VALID_UPSTASH_URL = "https://example-upstash-qa.upstash.io";
const VALID_UPSTASH_TOKEN = "example-upstash-rest-token";

const tempDirs: string[] = [];

function createTempAnalyticsDb() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "fc-p351-"));
  tempDirs.push(dir);
  const sqlitePath = path.join(dir, "test.sqlite");
  const raw = new DatabaseSync(sqlitePath);
  initQaDatabaseSchema(raw as never);
  return { sqlitePath, raw };
}

afterEach(() => {
  delete process.env.ANALYTICS_ENABLED;
  delete process.env.ANALYTICS_ACTOR_SECRET;
  delete process.env.AUTH_SECRET;
  delete process.env.APP_SECRET;
  delete process.env.VERCEL_ENV;
  delete process.env.VERCEL_GIT_COMMIT_REF;
  delete process.env.UPSTASH_REDIS_REST_URL;
  delete process.env.UPSTASH_REDIS_REST_TOKEN;
  delete process.env.USE_LOCAL_SQLITE;
  delete process.env.SQLITE_DB_PATH;
  __resetRateLimitStateForTest();
  __resetAuthRateLimitForTest();
  vi.restoreAllMocks();
  for (const dir of tempDirs.splice(0)) {
    try {
      fs.rmSync(dir, { recursive: true, force: true });
    } catch {
      // ignore cleanup race
    }
  }
});

describe("Phase 3.5.1 — Task B: Redis Namespace Isolation", () => {
  it("preserves existing Production prefixes verbatim", () => {
    const prodEnv = { VERCEL_ENV: "production", VERCEL_GIT_COMMIT_REF: "main" };
    expect(resolveRateLimitNamespace(prodEnv)).toEqual({
      environment: "production",
      branchHash: null,
      namespaceSuffix: "",
      cacheKey: "production",
    });
    expect(buildRateLimitPrefix(ANALYTICS_RATE_LIMIT_BASE_PREFIX, prodEnv)).toBe("fcgn:rl:ae");
    expect(buildRateLimitPrefix(AUTH_ACCOUNT_RATE_LIMIT_BASE_PREFIX, prodEnv)).toBe("fcgn:auth:acct");
    expect(buildRateLimitPrefix(AUTH_PAIR_RATE_LIMIT_BASE_PREFIX, prodEnv)).toBe("fcgn:auth:pair");
    expect(buildRateLimitPrefix(AUTH_IP_RATE_LIMIT_BASE_PREFIX, prodEnv)).toBe("fcgn:auth:ip");
    expect(getAnalyticsRateLimitPrefix(prodEnv)).toBe("fcgn:rl:ae");
  });

  it("isolates Preview prefixes from Production using VERCEL_GIT_COMMIT_REF hash", () => {
    const previewEnv = {
      VERCEL_ENV: "preview",
      VERCEL_GIT_COMMIT_REF: "feat/phase-3.5-integrated-uat",
    };
    const ns = resolveRateLimitNamespace(previewEnv);
    expect(ns.environment).toBe("preview");
    expect(ns.branchHash).toMatch(/^[0-9a-f]{12}$/);
    expect(ns.namespaceSuffix).toBe(`:pv:${ns.branchHash}`);

    expect(buildRateLimitPrefix(ANALYTICS_RATE_LIMIT_BASE_PREFIX, previewEnv)).toBe(
      `fcgn:rl:ae:pv:${ns.branchHash}`
    );
    expect(buildRateLimitPrefix(AUTH_ACCOUNT_RATE_LIMIT_BASE_PREFIX, previewEnv)).toBe(
      `fcgn:auth:acct:pv:${ns.branchHash}`
    );
    expect(buildRateLimitPrefix(AUTH_PAIR_RATE_LIMIT_BASE_PREFIX, previewEnv)).toBe(
      `fcgn:auth:pair:pv:${ns.branchHash}`
    );
    expect(buildRateLimitPrefix(AUTH_IP_RATE_LIMIT_BASE_PREFIX, previewEnv)).toBe(
      `fcgn:auth:ip:pv:${ns.branchHash}`
    );
  });

  it("isolates different Preview branches and includes namespace in cached Redis driver keys", () => {
    const branchA = {
      VERCEL_ENV: "preview",
      VERCEL_GIT_COMMIT_REF: "feat/branch-a",
    };
    const branchB = {
      VERCEL_ENV: "preview",
      VERCEL_GIT_COMMIT_REF: "feat/branch-b",
    };
    const prod = {
      VERCEL_ENV: "production",
      VERCEL_GIT_COMMIT_REF: "main",
    };

    const keyA = getRateLimitNamespaceCacheKey(branchA);
    const keyB = getRateLimitNamespaceCacheKey(branchB);
    const keyProd = getRateLimitNamespaceCacheKey(prod);
    expect(keyA).not.toBe(keyB);
    expect(keyA).not.toBe(keyProd);

    expect(getUpstashConfigCacheKey(VALID_UPSTASH_URL, VALID_UPSTASH_TOKEN, keyA)).not.toBe(
      getUpstashConfigCacheKey(VALID_UPSTASH_URL, VALID_UPSTASH_TOKEN, keyB)
    );
    expect(getUpstashConfigCacheKey(VALID_UPSTASH_URL, VALID_UPSTASH_TOKEN, keyA)).not.toBe(
      getUpstashConfigCacheKey(VALID_UPSTASH_URL, VALID_UPSTASH_TOKEN, keyProd)
    );
    expect(__getAnalyticsRateLimitCacheKeyForTest()).toBe("");
    expect(__getCachedRedisDriverKeyForTest()).toBe("");
  });
});

describe("Phase 3.5.1 — Task A & C: Analytics HMAC Secret Derivation & No 503", () => {
  it("derives dedicated HMAC-SHA256 key from Preview AUTH_SECRET using domain separation", () => {
    const env = {
      VERCEL_ENV: "preview",
      AUTH_SECRET: PREVIEW_AUTH_SECRET,
    };
    const expected = crypto
      .createHmac("sha256", PREVIEW_AUTH_SECRET)
      .update(ANALYTICS_ACTOR_DERIVATION_CONTEXT)
      .digest("hex");

    expect(getActorHashSecret(env)).toBe(expected);
    expect(getActorHashSecret(env)).not.toBe(PREVIEW_AUTH_SECRET);
    expect(deriveActorKeyHash("player", 7, env)).toMatch(/^[0-9a-f]{64}$/);
  });

  it("derives dedicated HMAC-SHA256 key from Production APP_SECRET / AUTH_SECRET", () => {
    const env = {
      VERCEL_ENV: "production",
      APP_SECRET: PROD_APP_SECRET,
    };
    const expected = crypto
      .createHmac("sha256", PROD_APP_SECRET)
      .update(ANALYTICS_ACTOR_DERIVATION_CONTEXT)
      .digest("hex");

    expect(getActorHashSecret(env)).toBe(expected);
    expect(getActorHashSecret(env)).not.toBe(
      getActorHashSecret({ VERCEL_ENV: "preview", AUTH_SECRET: PREVIEW_AUTH_SECRET })
    );
  });

  it("prefers explicit ANALYTICS_ACTOR_SECRET when configured (>= 32 chars)", () => {
    const env = {
      VERCEL_ENV: "production",
      APP_SECRET: PROD_APP_SECRET,
      ANALYTICS_ACTOR_SECRET: EXPLICIT_ACTOR_SECRET,
    };
    expect(getActorHashSecret(env)).toBe(EXPLICIT_ACTOR_SECRET);
  });

  it("fails closed when root secret is missing or invalid in deployed environments", () => {
    expect(() => getActorHashSecret({ VERCEL_ENV: "preview" })).toThrow(AnalyticsSecretError);
    expect(() =>
      getActorHashSecret({ VERCEL_ENV: "preview", AUTH_SECRET: "short-secret" })
    ).toThrow(AnalyticsSecretError);
    expect(() => getActorHashSecret({ VERCEL_ENV: "production" })).toThrow(AnalyticsSecretError);
    expect(() =>
      getActorHashSecret({
        VERCEL_ENV: "production",
        APP_SECRET: "fc-hdh-go-noi-sapphire-secret-key-2026-production-fallback-key-32c",
      })
    ).toThrow(AnalyticsSecretError);
  });

  it("evaluates analytics rate limiter with existing Upstash URL and token", async () => {
    const env = {
      VERCEL_ENV: "preview",
      VERCEL_GIT_COMMIT_REF: "feat/phase-3.5-integrated-uat",
      AUTH_SECRET: PREVIEW_AUTH_SECRET,
      UPSTASH_REDIS_REST_URL: VALID_UPSTASH_URL,
      UPSTASH_REDIS_REST_TOKEN: VALID_UPSTASH_TOKEN,
    };

    const res = await evaluateAnalyticsEventRateLimit({
      playerId: null,
      headers: new Headers({ "x-real-ip": "203.0.113.1" }),
      env,
      timeoutMs: 15,
    });
    // Network call to example URL fails closed to degraded fallback in test, confirming shared driver path initialized with cache key
    expect(["shared", "degraded"]).toContain("mode" in res ? res.mode : "degraded");
    expect(__getAnalyticsRateLimitCacheKeyForTest()).toMatch(/^[0-9a-f]{64}$/);
  });

  it("does NOT return 503 on POST /api/analytics/events when ANALYTICS_ACTOR_SECRET is absent but AUTH_SECRET is set", async () => {
    const { sqlitePath, raw } = createTempAnalyticsDb();
    try {
      await runPhase4Migration({
        execute: async (sql: string, args: unknown[] = []) => {
          const res = raw.prepare(sql).run(...(args as never[]));
          return {
            changes: Number(res.changes || 0),
            lastInsertRowid: Number(res.lastInsertRowid || 0),
          };
        },
        query: async (sql: string, args: unknown[] = []) =>
          raw.prepare(sql).all(...(args as never[])),
      });
      raw.close();

      process.env.USE_LOCAL_SQLITE = "true";
      process.env.SQLITE_DB_PATH = sqlitePath;
      process.env.ANALYTICS_ENABLED = "true";
      process.env.AUTH_SECRET = PREVIEW_AUTH_SECRET;
      delete process.env.ANALYTICS_ACTOR_SECRET;
      __setRateLimiterForTest({ limit: async () => ({ success: true }) });

      const res = await postAnalyticsEventsRoute(
        new NextRequest("http://localhost/api/analytics/events", {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            Host: "localhost",
            Origin: "http://localhost",
          },
          body: JSON.stringify({
            events: [
              {
                eventUuid: "11111111-2222-4333-8444-555555555555",
                eventName: "page_view",
                routeKey: "/",
              },
            ],
          }),
        })
      );

      expect(res.status).toBe(200);
    } finally {
      try {
        raw.close();
      } catch {
        // already closed
      }
    }
  });
});
