import fs from "node:fs";
import path from "node:path";
import { NextRequest } from "next/server";
import { describe, expect, it } from "vitest";
import { config, middleware } from "../middleware";
import {
  buildStrictEnforceCsp,
  generateCspNonce,
  NEXT_15_5_29_STYLE_ATTR_HASHES,
} from "./cspPolicy";
import { NON_ENFORCED_CSP_REPORT_ONLY_SOURCE } from "../../next.config";

describe("PAR-01C.2 — Strict CSP Nonce Middleware", () => {
  it("uses the exact required matcher and excludes static pages and /hoat-dong index", () => {
    expect(config.matcher).toEqual(["/", "/cau-thu/:id", "/hoat-dong/:id"]);
  });

  it("generates unique cryptographically random nonces per request and never trusts user-supplied nonce", () => {
    const n1 = generateCspNonce();
    const n2 = generateCspNonce();
    expect(n1).not.toBe(n2);
    expect(Buffer.from(n1, "base64").length).toBe(16);

    const attackerNonce = "ATTACKER_FIXED_NONCE";
    const req = new NextRequest("https://fchdhgonoi.vercel.app/", {
      headers: {
        "x-nonce": attackerNonce,
        "content-security-policy": `script-src 'nonce-${attackerNonce}'`,
      },
    });
    const res = middleware(req);
    const csp = res.headers.get("Content-Security-Policy") || "";

    expect(csp).not.toContain(attackerNonce);
    expect(res.headers.get("x-nonce")).toBeNull();
    expect(csp).toMatch(/script-src 'self' 'nonce-[A-Za-z0-9+/=]+' 'strict-dynamic'/);
    expect(csp).toMatch(/style-src 'self' 'nonce-[A-Za-z0-9+/=]+'/);

    const forwardedCsp = res.headers.get("x-middleware-request-content-security-policy");
    expect(forwardedCsp).toBe(csp);
  });

  it("enforces exact CSP directives without unsafe-inline, unsafe-eval, or wildcard * and keeps reporting", () => {
    const csp = buildStrictEnforceCsp("TEST_NONCE_123", {
      VERCEL_ENV: "production",
      VERCEL_PROJECT_PRODUCTION_URL: "fchdhgonoi.vercel.app",
    });

    expect(csp).toContain("script-src 'self' 'nonce-TEST_NONCE_123' 'strict-dynamic'");
    expect(csp).toContain("style-src 'self' 'nonce-TEST_NONCE_123'");
    expect(csp).toContain(
      `style-src-attr 'unsafe-hashes' ${NEXT_15_5_29_STYLE_ATTR_HASHES.join(" ")}`
    );
    expect(csp).toContain("report-to csp");
    expect(csp).toContain("report-uri /api/security/csp-report");
    expect(csp).not.toContain("'unsafe-inline'");
    expect(csp).not.toContain("'unsafe-eval'");
    expect(csp).not.toMatch(/(?:^|\s)\*(?:\s|;|$)/);
  });

  it("keeps RootLayout free of headers() so static routes remain static", () => {
    const layoutSrc = fs.readFileSync(
      path.join(process.cwd(), "src", "app", "layout.tsx"),
      "utf8"
    );
    expect(layoutSrc).not.toMatch(/from\s+["']next\/headers["']/);
    expect(layoutSrc).not.toMatch(/\bheaders\s*\(/);
  });

  it("excludes enforced dynamic routes from next.config.ts Report-Only rule while keeping static routes covered", () => {
    // Strip leading "/" and test inner regex used by path-to-regexp
    const inner = NON_ENFORCED_CSP_REPORT_ONLY_SOURCE.slice(1);
    const re = new RegExp(`^/${inner}$`);

    expect(re.test("/")).toBe(false);
    expect(re.test("/cau-thu/1")).toBe(false);
    expect(re.test("/hoat-dong/post-1")).toBe(false);

    expect(re.test("/hoat-dong")).toBe(true);
    expect(re.test("/bao-cao-tai-chinh")).toBe(true);
    expect(re.test("/cau-chuyen-go-noi")).toBe(true);
    expect(re.test("/nha-tai-tro")).toBe(true);
    expect(re.test("/offline")).toBe(true);
  });
});
