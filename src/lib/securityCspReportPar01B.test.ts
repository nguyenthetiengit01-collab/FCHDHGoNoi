import fs from "node:fs";
import path from "node:path";
import { NextRequest } from "next/server";
import { beforeEach, describe, expect, it, vi } from "vitest";
import nextConfig, {
  BASELINE_SECURITY_HEADERS,
  buildSecurityHeaders,
  CSP_REPORT_PATH,
  resolveCspReportingConfig,
} from "../../next.config";
import {
  __getCspReportRateLimitBucketCountForTest,
  __resetCspReportRateLimitForTest,
  CSP_REPORT_MAX_BYTES,
  CSP_REPORT_MAX_ITEMS,
  CSP_REPORT_RATE_LIMIT_MAX_BUCKETS,
  CSP_REPORT_RATE_LIMIT_MAX_REQUESTS,
  CSP_REPORT_RATE_LIMIT_WINDOW_MS,
} from "./cspReport";
import {
  DELETE,
  GET,
  OPTIONS,
  PATCH,
  POST,
  PUT,
} from "../app/api/security/csp-report/route";

function makeReportRequest(
  body: string | ReadableStream<Uint8Array>,
  headers: Record<string, string> = {}
): NextRequest {
  return new NextRequest("https://fchdhgonoi.vercel.app/api/security/csp-report", {
    method: "POST",
    headers,
    body,
    ...(typeof body !== "string" ? { duplex: "half" } : {}),
  } as never);
}

describe("PAR-01B — CSP Report-Only & Reporting Endpoint", () => {
  beforeEach(() => {
    __resetCspReportRateLimitForTest();
    vi.restoreAllMocks();
  });

  it("emits Content-Security-Policy-Report-Only (never enforce CSP), preserves baseline headers, and never emits unsafe-eval, *, or fake report-to", async () => {
    const rules = await nextConfig.headers!();
    const headers = rules.flatMap((r) => r.headers);
    const keys = headers.map((h) => h.key.toLowerCase());

    expect(keys).toContain("content-security-policy-report-only");
    expect(keys).not.toContain("content-security-policy");
    expect(keys).not.toContain("cache-control");
    expect(keys).not.toContain("report-to");

    for (const baseline of BASELINE_SECURITY_HEADERS) {
      expect(rules[0].headers).toContainEqual(baseline);
    }

    const cspHeader = headers.find(
      (h) => h.key === "Content-Security-Policy-Report-Only"
    )!;
    expect(cspHeader.value).toContain("default-src 'self'");
    expect(cspHeader.value).toContain("object-src 'none'");
    expect(cspHeader.value).toContain("frame-ancestors 'none'");
    expect(cspHeader.value).toContain("frame-src https://www.facebook.com");
    expect(cspHeader.value).toContain(`report-uri ${CSP_REPORT_PATH}`);
    expect(cspHeader.value).not.toContain("'unsafe-eval'");
    expect(cspHeader.value).not.toContain("'unsafe-inline'");
    expect(cspHeader.value).not.toMatch(/(?:^|\s)\*(?:\s|;|$)/);

    // Local/no-host env: no Reporting-Endpoints, no report-to csp
    const localCfg = resolveCspReportingConfig({});
    expect(localCfg.canonicalEndpoint).toBeNull();
    expect(localCfg.reportingEndpointsHeader).toBeNull();
    expect(localCfg.cspReportOnlyValue).not.toContain("report-to");

    // Production env: canonical Production host only
    const prodHeaders = buildSecurityHeaders({
      VERCEL_ENV: "production",
      VERCEL_PROJECT_PRODUCTION_URL: "fchdhgonoi.vercel.app",
    });
    expect(prodHeaders).toContainEqual({
      key: "Reporting-Endpoints",
      value: 'csp="https://fchdhgonoi.vercel.app/api/security/csp-report"',
    });
    const prodCsp = prodHeaders.find(
      (h) => h.key === "Content-Security-Policy-Report-Only"
    )!;
    expect(prodCsp.value).toContain("report-to csp");
    expect(prodCsp.value).toContain(`report-uri ${CSP_REPORT_PATH}`);

    // Preview env: uses VERCEL_BRANCH_URL, NEVER sends Preview reports to Production
    const previewHeaders = buildSecurityHeaders({
      VERCEL_ENV: "preview",
      VERCEL_BRANCH_URL: "gonoi-git-feat-par01.vercel.app",
      VERCEL_PROJECT_PRODUCTION_URL: "fchdhgonoi.vercel.app",
    });
    expect(previewHeaders).toContainEqual({
      key: "Reporting-Endpoints",
      value: 'csp="https://gonoi-git-feat-par01.vercel.app/api/security/csp-report"',
    });
  });

  it("accepts legacy application/csp-report, returns 204 no-store + nosniff, and strips sensitive URL query/hash/path/referrer/UA/secrets", async () => {
    const logSpy = vi.spyOn(console, "info").mockImplementation(() => {});
    const sentinel = "SENTINEL_SECRET_QUERY_999";

    const req = makeReportRequest(
      JSON.stringify({
        "csp-report": {
          "document-uri": `https://fchdhgonoi.vercel.app/cau-thu/12?token=${sentinel}#secretHash=${sentinel}`,
          "referrer": `https://evil.example/ref?${sentinel}`,
          "violated-directive": "img-src",
          "effective-directive": "img-src",
          "original-policy": "default-src 'self'",
          "blocked-uri": `https://sponsor.example.com/banner.png?api_key=${sentinel}#${sentinel}`,
          "source-file": `https://fchdhgonoi.vercel.app/_next/static/chunks/app.js?${sentinel}`,
          "status-code": 200,
          "line-number": 42,
          "column-number": 7,
          "disposition": "report",
        },
      }),
      {
        "content-type": "application/csp-report; charset=utf-8",
        "user-agent": `SecretUA/${sentinel}`,
        "authorization": `Bearer ${sentinel}`,
        "cookie": `fc_session=${sentinel}`,
      }
    );

    const res = await POST(req);
    expect(res.status).toBe(204);
    expect(res.headers.get("cache-control")).toBe("no-store, no-cache, must-revalidate");
    expect(res.headers.get("x-content-type-options")).toBe("nosniff");

    expect(logSpy).toHaveBeenCalledTimes(1);
    const loggedJson = String(logSpy.mock.calls[0][0]);
    const parsed = JSON.parse(loggedJson);
    expect(parsed.event).toBe("csp_violation_report");
    expect(parsed.format).toBe("application/csp-report");
    expect(parsed.count).toBe(1);
    expect(parsed.reports[0]).toEqual({
      effectiveDirective: "img-src",
      disposition: "report",
      blockedOrigin: "https://sponsor.example.com",
      documentOrigin: "https://fchdhgonoi.vercel.app",
      sourceOrigin: "https://fchdhgonoi.vercel.app",
      statusCode: 200,
      lineNumber: 42,
      columnNumber: 7,
    });
    expect(loggedJson).not.toContain(sentinel);
    expect(loggedJson).not.toContain("/cau-thu/12");
    expect(loggedJson).not.toContain("banner.png");
    expect(loggedJson).not.toContain("original-policy");
    expect(loggedJson).not.toContain("evil.example");
  });

  it("accepts Reporting API application/reports+json batch up to 10 reports and returns 204", async () => {
    const logSpy = vi.spyOn(console, "info").mockImplementation(() => {});
    const batch = Array.from({ length: 2 }, (_, idx) => ({
      type: "csp-violation",
      url: `https://fchdhgonoi.vercel.app/private/${idx}?secret=abc`,
      body: {
        effectiveDirective: "script-src",
        disposition: "report",
        blockedURL: "inline",
        documentURL: "https://fchdhgonoi.vercel.app/hoat-dong?secret=xyz",
        sourceFile: "https://fchdhgonoi.vercel.app/chunk.js",
        statusCode: 200,
        lineNumber: idx + 1,
        columnNumber: 10,
      },
    }));

    const req = makeReportRequest(JSON.stringify(batch), {
      "content-type": "application/reports+json",
    });
    const res = await POST(req);
    expect(res.status).toBe(204);
    expect(logSpy).toHaveBeenCalledTimes(1);
    const logged = String(logSpy.mock.calls[0][0]);
    expect(logged).not.toContain("secret=abc");
    expect(logged).not.toContain("secret=xyz");
    expect(JSON.parse(logged).count).toBe(2);
  });

  it("rejects GET and other non-POST methods with 405 + Allow: POST + no-store + nosniff", async () => {
    for (const fn of [GET, PUT, PATCH, DELETE, OPTIONS]) {
      const res = await fn();
      expect(res.status).toBe(405);
      expect(res.headers.get("allow")).toBe("POST");
      expect(res.headers.get("cache-control")).toBe("no-store, no-cache, must-revalidate");
      expect(res.headers.get("x-content-type-options")).toBe("nosniff");
    }
  });

  it("rejects unsupported MIME types (415) and malformed JSON (400)", async () => {
    const badMime = await POST(
      makeReportRequest('{"csp-report":{"effective-directive":"img-src"}}', {
        "content-type": "application/json",
      })
    );
    expect(badMime.status).toBe(415);

    const badJson = await POST(
      makeReportRequest("{not-valid-json", {
        "content-type": "application/csp-report",
      })
    );
    expect(badJson.status).toBe(400);
  });

  it("enforces 16 KB max payload even when Content-Length is missing or spoofed", async () => {
    const oversized = "a".repeat(CSP_REPORT_MAX_BYTES + 256);
    const stream = new ReadableStream<Uint8Array>({
      start(controller) {
        controller.enqueue(new TextEncoder().encode(oversized));
        controller.close();
      },
    });

    // Spoofed small Content-Length header, actual stream > 16 KB
    const req = makeReportRequest(stream, {
      "content-type": "application/csp-report",
      "content-length": "100",
    });
    const res = await POST(req);
    expect(res.status).toBe(413);
    expect(res.headers.get("cache-control")).toBe("no-store, no-cache, must-revalidate");
    expect(res.headers.get("x-content-type-options")).toBe("nosniff");
  });

  it("rejects > 10 reports in application/reports+json and invalid schemas with 400", async () => {
    const tooMany = Array.from({ length: CSP_REPORT_MAX_ITEMS + 1 }, () => ({
      type: "csp-violation",
      body: { effectiveDirective: "img-src" },
    }));
    const tooManyRes = await POST(
      makeReportRequest(JSON.stringify(tooMany), {
        "content-type": "application/reports+json",
      })
    );
    expect(tooManyRes.status).toBe(400);

    const badLegacySchema = await POST(
      makeReportRequest(JSON.stringify({ "csp-report": { blockedURI: "https://x.test" } }), {
        "content-type": "application/csp-report",
      })
    );
    expect(badLegacySchema.status).toBe(400);

    const badReportsSchema = await POST(
      makeReportRequest(JSON.stringify([{ type: "other-type", body: { effectiveDirective: "img-src" } }]), {
        "content-type": "application/reports+json",
      })
    );
    expect(badReportsSchema.status).toBe(400);
  });

  it("has zero DB/Turso/network imports in csp-report route", () => {
    const routeSrc = fs.readFileSync(
      path.join(process.cwd(), "src", "app", "api", "security", "csp-report", "route.ts"),
      "utf8"
    );
    expect(routeSrc).not.toMatch(/@\/lib\/db|@libsql\/client|fetch\(/);
  });

  describe("PAR-01B.2 — Rate Limiter Hardening (Trusted IP + Bounded LRU) & Edge Cases", () => {
    const VALID_LEGACY_BODY = JSON.stringify({
      "csp-report": {
        "effective-directive": "img-src",
        "blocked-uri": "https://cdn.example.com/img.png",
        "document-uri": "https://fchdhgonoi.vercel.app/",
      },
    });

    it("enforces 60 req/60s per trusted IP, returns 429 + Retry-After: 60, and resets after expired window", async () => {
      vi.useFakeTimers();
      vi.setSystemTime(new Date("2026-12-01T00:00:00.000Z"));
      vi.spyOn(console, "info").mockImplementation(() => {});

      try {
        for (let i = 0; i < CSP_REPORT_RATE_LIMIT_MAX_REQUESTS; i += 1) {
          const res = await POST(
            makeReportRequest(VALID_LEGACY_BODY, {
              "content-type": "application/csp-report",
              "x-vercel-forwarded-for": "203.0.113.10",
            })
          );
          expect(res.status).toBe(204);
        }

        const limitedRes = await POST(
          makeReportRequest(VALID_LEGACY_BODY, {
            "content-type": "application/csp-report",
            "x-vercel-forwarded-for": "203.0.113.10",
          })
        );
        expect(limitedRes.status).toBe(429);
        expect(limitedRes.headers.get("retry-after")).toBe("60");
        expect(limitedRes.headers.get("cache-control")).toBe(
          "no-store, no-cache, must-revalidate"
        );
        expect(limitedRes.headers.get("x-content-type-options")).toBe("nosniff");

        // Advance past 60s window -> bucket expires and resets cleanly
        vi.advanceTimersByTime(CSP_REPORT_RATE_LIMIT_WINDOW_MS + 1);
        const afterWindowRes = await POST(
          makeReportRequest(VALID_LEGACY_BODY, {
            "content-type": "application/csp-report",
            "x-vercel-forwarded-for": "203.0.113.10",
          })
        );
        expect(afterWindowRes.status).toBe(204);
      } finally {
        vi.useRealTimers();
      }
    });

    it("prioritizes x-vercel-forwarded-for (cannot bypass via spoofed x-forwarded-for) and falls back to x-real-ip then x-forwarded-for", async () => {
      vi.spyOn(console, "info").mockImplementation(() => {});

      // Exhaust limit on x-vercel-forwarded-for while rotating x-forwarded-for every request
      for (let i = 0; i < CSP_REPORT_RATE_LIMIT_MAX_REQUESTS; i += 1) {
        const res = await POST(
          makeReportRequest(VALID_LEGACY_BODY, {
            "content-type": "application/csp-report",
            "x-vercel-forwarded-for": "198.51.100.77",
            "x-real-ip": `10.0.0.${i % 250}`,
            "x-forwarded-for": `192.0.2.${i}`,
          })
        );
        expect(res.status).toBe(204);
      }
      const bypassedAttempt = await POST(
        makeReportRequest(VALID_LEGACY_BODY, {
          "content-type": "application/csp-report",
          "x-vercel-forwarded-for": "198.51.100.77",
          "x-forwarded-for": "192.0.2.254",
        })
      );
      expect(bypassedAttempt.status).toBe(429);

      // x-real-ip fallback when x-vercel-forwarded-for is absent
      for (let i = 0; i < CSP_REPORT_RATE_LIMIT_MAX_REQUESTS; i += 1) {
        const res = await POST(
          makeReportRequest(VALID_LEGACY_BODY, {
            "content-type": "application/csp-report",
            "x-real-ip": "198.51.100.88",
            "x-forwarded-for": `192.0.2.${i}`,
          })
        );
        expect(res.status).toBe(204);
      }
      const realIpLimited = await POST(
        makeReportRequest(VALID_LEGACY_BODY, {
          "content-type": "application/csp-report",
          "x-real-ip": "198.51.100.88",
          "x-forwarded-for": "192.0.2.253",
        })
      );
      expect(realIpLimited.status).toBe(429);

      // x-forwarded-for fallback when both x-vercel-forwarded-for and x-real-ip are absent
      const xffRes = await POST(
        makeReportRequest(VALID_LEGACY_BODY, {
          "content-type": "application/csp-report",
          "x-forwarded-for": "198.51.100.99",
        })
      );
      expect(xffRes.status).toBe(204);
    });

    it("caps Map at 500 entries, evicts only 1 LRU entry on overflow, and preserves rate-limited non-LRU buckets", async () => {
      vi.spyOn(console, "info").mockImplementation(() => {});

      // 1. Insert 1st IP (will become LRU once others follow)
      expect(
        (
          await POST(
            makeReportRequest(VALID_LEGACY_BODY, {
              "content-type": "application/csp-report",
              "x-vercel-forwarded-for": "10.1.0.1",
            })
          )
        ).status
      ).toBe(204);

      // 2. Insert and rate-limit 2nd IP ("10.1.0.2")
      for (let i = 0; i < CSP_REPORT_RATE_LIMIT_MAX_REQUESTS; i += 1) {
        expect(
          (
            await POST(
              makeReportRequest(VALID_LEGACY_BODY, {
                "content-type": "application/csp-report",
                "x-vercel-forwarded-for": "10.1.0.2",
              })
            )
          ).status
        ).toBe(204);
      }
      expect(
        (
          await POST(
            makeReportRequest(VALID_LEGACY_BODY, {
              "content-type": "application/csp-report",
              "x-vercel-forwarded-for": "10.1.0.2",
            })
          )
        ).status
      ).toBe(429);

      // 3. Fill remaining buckets up to 500
      for (let i = 3; i <= CSP_REPORT_RATE_LIMIT_MAX_BUCKETS; i += 1) {
        const res = await POST(
          makeReportRequest(VALID_LEGACY_BODY, {
            "content-type": "application/csp-report",
            "x-vercel-forwarded-for": `10.2.${Math.floor(i / 250)}.${i % 250}`,
          })
        );
        expect(res.status).toBe(204);
      }
      expect(__getCspReportRateLimitBucketCountForTest()).toBe(
        CSP_REPORT_RATE_LIMIT_MAX_BUCKETS
      );

      // Refresh recency of rate-limited IP "10.1.0.2" so it is MRU (still 429)
      expect(
        (
          await POST(
            makeReportRequest(VALID_LEGACY_BODY, {
              "content-type": "application/csp-report",
              "x-vercel-forwarded-for": "10.1.0.2",
            })
          )
        ).status
      ).toBe(429);

      // 4. Add 501st IP -> must evict ONLY 1 entry (LRU "10.1.0.1"), stay at 500, and keep "10.1.0.2" at 429
      expect(
        (
          await POST(
            makeReportRequest(VALID_LEGACY_BODY, {
              "content-type": "application/csp-report",
              "x-vercel-forwarded-for": "10.99.0.1",
            })
          )
        ).status
      ).toBe(204);
      expect(__getCspReportRateLimitBucketCountForTest()).toBe(
        CSP_REPORT_RATE_LIMIT_MAX_BUCKETS
      );
      expect(
        (
          await POST(
            makeReportRequest(VALID_LEGACY_BODY, {
              "content-type": "application/csp-report",
              "x-vercel-forwarded-for": "10.1.0.2",
            })
          )
        ).status
      ).toBe(429);
    });

    it("rejects 9KB + 8KB multi-chunk stream before JSON.parse, and handles missing/-1/NaN Content-Length", async () => {
      const parseSpy = vi.spyOn(JSON, "parse");
      const chunk1 = new Uint8Array(9 * 1024).fill(97); // 9 KB 'a'
      const chunk2 = new Uint8Array(8 * 1024).fill(98); // 8 KB 'b'

      for (const badContentLength of [undefined, "-1", "NaN"]) {
        parseSpy.mockClear();
        const stream = new ReadableStream<Uint8Array>({
          start(controller) {
            controller.enqueue(chunk1);
            controller.enqueue(chunk2);
            controller.close();
          },
        });
        const headers: Record<string, string> = {
          "content-type": "application/csp-report",
        };
        if (badContentLength !== undefined) {
          headers["content-length"] = badContentLength;
        }
        const res = await POST(makeReportRequest(stream, headers));
        expect(res.status).toBe(413);
        expect(parseSpy).not.toHaveBeenCalled();
      }
    });

    it("sanitizes eval, data:, and blob: blocked URIs without leaking sentinel tokens", async () => {
      const logSpy = vi.spyOn(console, "info").mockImplementation(() => {});
      const sentinel = "SENTINEL_RAW_TOKEN_98765";

      const batch = [
        {
          type: "csp-violation",
          body: {
            effectiveDirective: "script-src",
            blockedURL: "eval",
            documentURL: `https://fchdhgonoi.vercel.app/?token=${sentinel}`,
          },
        },
        {
          type: "csp-violation",
          body: {
            effectiveDirective: "img-src",
            blockedURL: `data:text/html,<script>${sentinel}</script>`,
            documentURL: "https://fchdhgonoi.vercel.app/hoat-dong",
          },
        },
        {
          type: "csp-violation",
          body: {
            effectiveDirective: "worker-src",
            blockedURL: `blob:https://fchdhgonoi.vercel.app/${sentinel}`,
            documentURL: "https://fchdhgonoi.vercel.app/",
          },
        },
      ];

      const res = await POST(
        makeReportRequest(JSON.stringify(batch), {
          "content-type": "application/reports+json",
        })
      );
      expect(res.status).toBe(204);
      const logged = String(logSpy.mock.calls[0][0]);
      expect(logged).not.toContain(sentinel);
      const parsed = JSON.parse(logged);
      expect(parsed.reports.map((r: { blockedOrigin: string | null }) => r.blockedOrigin)).toEqual([
        "eval",
        "data",
        "blob",
      ]);
    });

    it("Preview without VERCEL_BRANCH_URL falls back to VERCEL_URL (never Production host)", () => {
      const previewHeaders = buildSecurityHeaders({
        VERCEL_ENV: "preview",
        VERCEL_URL: "gonoi-preview-abc123.vercel.app",
        VERCEL_PROJECT_PRODUCTION_URL: "fchdhgonoi.vercel.app",
      });
      expect(previewHeaders).toContainEqual({
        key: "Reporting-Endpoints",
        value: 'csp="https://gonoi-preview-abc123.vercel.app/api/security/csp-report"',
      });
      expect(JSON.stringify(previewHeaders)).not.toContain("fchdhgonoi.vercel.app");
    });
  });
});
