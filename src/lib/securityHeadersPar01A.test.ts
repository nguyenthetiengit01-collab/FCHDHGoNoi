import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import nextConfig, {
  BASELINE_SECURITY_HEADERS,
  NON_ENFORCED_CSP_REPORT_ONLY_SOURCE,
} from "../../next.config";
import { verifyCsrfOrigin } from "./auth";
import { buildVietQRUrl } from "./format";

describe("PAR-01A — Baseline Security Response Headers", () => {
  it("configures exact baseline security headers on /:path* without duplicates, Cache-Control, HSTS, or enforce CSP", async () => {
    expect(typeof nextConfig.headers).toBe("function");
    const rules = await nextConfig.headers!();
    expect(rules).toHaveLength(2);
    expect(rules[0].source).toBe("/:path*");

    const headers = rules[0].headers;
    const keys = headers.map((h) => h.key.toLowerCase());
    expect(new Set(keys).size).toBe(keys.length);

    for (const baseline of BASELINE_SECURITY_HEADERS) {
      expect(headers).toContainEqual(baseline);
    }

    expect(BASELINE_SECURITY_HEADERS).toHaveLength(4);
    expect(keys).not.toContain("cache-control");
    expect(keys).not.toContain("strict-transport-security");
    expect(keys).not.toContain("content-security-policy");

    expect(rules[1].source).toBe(NON_ENFORCED_CSP_REPORT_ONLY_SOURCE);
    expect(rules[1].headers.map((h) => h.key.toLowerCase())).toContain(
      "content-security-policy-report-only"
    );
  });

  it("preserves same-origin Referer/Origin for CSRF verification and does not break VietQR, Facebook iframe, or SW", () => {
    // Referrer-Policy: strict-origin-when-cross-origin preserves same-origin Referer on POST/PUT/DELETE
    const sameOriginReq = {
      method: "POST",
      headers: new Headers({
        host: "fchdhgonoi.vercel.app",
        referer: "https://fchdhgonoi.vercel.app/",
      }),
    } as never;
    expect(verifyCsrfOrigin(sameOriginReq)).toBe(true);

    const crossOriginReq = {
      method: "POST",
      headers: new Headers({
        host: "fchdhgonoi.vercel.app",
        origin: "https://evil.example",
      }),
    } as never;
    expect(verifyCsrfOrigin(crossOriginReq)).toBe(false);

    // VietQR URL remains valid HTTPS
    const qrUrl = buildVietQRUrl({
      bankBin: "970422",
      accountNo: "0123456789",
      accountName: "NGUYEN VAN A",
      amount: 100000,
      addInfo: "Dong quy",
    });
    expect(qrUrl).toMatch(/^https:\/\/img\.vietqr\.io\/image\//);

    // Facebook iframe embed uses outbound frame (unaffected by X-Frame-Options: DENY on app responses)
    const activitiesSrc = fs.readFileSync(
      path.join(process.cwd(), "src", "components", "guest", "ActivitiesMagazine.tsx"),
      "utf8"
    );
    expect(activitiesSrc).toContain("https://www.facebook.com/plugins/page.php");

    // Service Worker stays same-origin only and never caches /api/
    const swSrc = fs.readFileSync(path.join(process.cwd(), "public", "sw.js"), "utf8");
    expect(swSrc).toContain('url.pathname.startsWith("/api/")');
    expect(swSrc).toContain("url.origin !== self.location.origin");
  });

  it("confirms Route Handlers preserve explicit Cache-Control and Content-Type without header conflicts", () => {
    const exportSrc = fs.readFileSync(
      path.join(process.cwd(), "src", "app", "api", "export", "route.ts"),
      "utf8"
    );
    expect(exportSrc).toContain(
      "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
    );
    expect(exportSrc).toContain("no-store, no-cache, must-revalidate");

    const healthSrc = fs.readFileSync(
      path.join(process.cwd(), "src", "app", "api", "health", "route.ts"),
      "utf8"
    );
    expect(healthSrc).toContain("no-store, no-cache, must-revalidate");
  });
});
