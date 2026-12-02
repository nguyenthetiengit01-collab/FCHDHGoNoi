import { expect, test } from "@playwright/test";
import { NEXT_15_5_29_STYLE_ATTR_HASHES } from "../../src/lib/cspPolicy";

type ViolationRecord = {
  route: string;
  disposition: string;
  directive: string;
  blockedURI: string;
  sourceFile: string;
  sample: string;
};

function extractNonce(cspHeader: string | undefined): string {
  const match = cspHeader?.match(/script-src[^;]*'nonce-([^']+)'/);
  return match?.[1] ?? "";
}

async function installViolationCollector(page: import("@playwright/test").Page) {
  await page.addInitScript(() => {
    (window as unknown as { __par01c2Violations: unknown[] }).__par01c2Violations = [];
    document.addEventListener("securitypolicyviolation", (e) => {
      (window as unknown as { __par01c2Violations: unknown[] }).__par01c2Violations.push({
        disposition: e.disposition,
        directive: e.effectiveDirective,
        blockedURI: e.blockedURI,
        sourceFile: e.sourceFile,
        sample: e.sample,
      });
    });
  });
}

test.describe("PAR-01C.2 — Strict CSP Nonce Middleware (Chromium E2E)", () => {
  test("Enforced routes (/, /cau-thu/1, /hoat-dong/post-gd-1) emit fresh per-request nonces, match SSR scripts, block unnonced scripts/styles, and omit Report-Only", async ({
    page,
    request,
  }) => {
    // 1. Fresh nonces on consecutive requests + no x-nonce leak + no Report-Only on enforced routes
    const r1 = await request.get("/");
    const r2 = await request.get("/");
    expect(r1.status()).toBe(200);
    expect(r2.status()).toBe(200);

    const h1 = r1.headers();
    const h2 = r2.headers();
    expect(h1["content-security-policy"]).toBeTruthy();
    expect(h2["content-security-policy"]).toBeTruthy();
    expect(h1["content-security-policy-report-only"]).toBeUndefined();
    expect(h1["x-nonce"]).toBeUndefined();

    const nonce1 = extractNonce(h1["content-security-policy"]);
    const nonce2 = extractNonce(h2["content-security-policy"]);
    expect(nonce1.length).toBeGreaterThanOrEqual(16);
    expect(nonce2.length).toBeGreaterThanOrEqual(16);
    expect(nonce1).not.toBe(nonce2);

    // Verify SSR HTML <script> tags carry exact matching nonce (except type="application/ld+json")
    const html1 = await r1.text();
    const scriptOpenTags = [...html1.matchAll(/<script\b([^>]*)>/gi)].map((m) => m[1]);
    const executableScriptTags = scriptOpenTags.filter(
      (attrs) => !/type=["']application\/ld\+json["']/i.test(attrs)
    );
    expect(executableScriptTags.length).toBeGreaterThan(0);
    for (const attrs of executableScriptTags) {
      expect(attrs).toContain(`nonce="${nonce1}"`);
    }

    // Verify CSP directive contract
    const csp1 = h1["content-security-policy"];
    expect(csp1).toContain(`script-src 'self' 'nonce-${nonce1}' 'strict-dynamic'`);
    expect(csp1).toContain(`style-src 'self' 'nonce-${nonce1}'`);
    expect(csp1).toContain(
      `style-src-attr 'unsafe-hashes' ${NEXT_15_5_29_STYLE_ATTR_HASHES.join(" ")}`
    );
    expect(csp1).toContain("report-uri /api/security/csp-report");
    expect(csp1).not.toContain("'unsafe-inline'");
    expect(csp1).not.toContain("'unsafe-eval'");

    // 2. Real Chromium navigation across all 3 enforced routes + hard reload
    await installViolationCollector(page);
    const consoleErrors: string[] = [];
    page.on("pageerror", (err) => consoleErrors.push(err.message));

    for (const routePath of ["/", "/cau-thu/1", "/hoat-dong/post-gd-1"]) {
      const resp = await page.goto(routePath, { waitUntil: "domcontentloaded" });
      expect(resp).not.toBeNull();
      const respHeaders = resp!.headers();
      expect(respHeaders["content-security-policy"]).toBeTruthy();
      expect(respHeaders["content-security-policy-report-only"]).toBeUndefined();
      expect(respHeaders["x-nonce"]).toBeUndefined();
      expect(respHeaders["x-content-type-options"]).toBe("nosniff");
      expect(respHeaders["x-frame-options"]).toBe("DENY");

      // Wait for hydration
      await page.locator("next-route-announcer").waitFor({ state: "attached", timeout: 15000 });

      const navNonce = extractNonce(respHeaders["content-security-policy"]);
      const domNonces = await page.evaluate(() =>
        Array.from(document.querySelectorAll("script"))
          .filter((s) => s.type !== "application/ld+json" && s.nonce)
          .map((s) => s.nonce)
      );
      expect(domNonces.length).toBeGreaterThan(0);
      for (const n of domNonces) {
        expect(n).toBe(navNonce);
      }

      // Hard reload gets a fresh nonce and still hydrates cleanly
      const reloadResp = await page.reload({ waitUntil: "domcontentloaded" });
      await page.locator("next-route-announcer").waitFor({ state: "attached", timeout: 15000 });
      const reloadNonce = extractNonce(reloadResp?.headers()["content-security-policy"]);
      expect(reloadNonce.length).toBeGreaterThanOrEqual(16);
      expect(reloadNonce).not.toBe(navNonce);

      const violations = await page.evaluate((r) => {
        const list =
          (window as unknown as { __par01c2Violations?: Omit<ViolationRecord, "route">[] })
            .__par01c2Violations || [];
        return list.map((v) => ({ ...v, route: r }));
      }, routePath);
      expect(violations.filter((v) => v.disposition === "enforce")).toEqual([]);
    }
    expect(consoleErrors).toEqual([]);

    // 3. Verify un-nonced inline script & unauthorized inline style attribute ARE blocked on /
    await page.goto("/", { waitUntil: "domcontentloaded" });
    await page.locator("next-route-announcer").waitFor({ state: "attached", timeout: 15000 });

    await page.evaluate(() => {
      // Inline script in srcdoc inherits document CSP (blocked because it has no nonce)
      const frame = document.createElement("iframe");
      frame.setAttribute("srcdoc", "<script>window.parent.__par01c2XssBlocked = true;</script>");
      document.body.appendChild(frame);

      // Inline event handler (onload) must be blocked by script-src 'nonce-...' 'strict-dynamic'
      const badImg = document.createElement("img");
      badImg.setAttribute(
        "src",
        "data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///ywAAAAAAQABAAACAUwAOw=="
      );
      badImg.setAttribute("onload", "window.__par01c2XssBlocked = true;");
      document.body.appendChild(badImg);

      // Unauthorized inline style attribute (not in the 4 Next.js hashes) must be blocked
      const badDiv = document.createElement("div");
      badDiv.setAttribute("style", "color: rgb(255, 0, 0);");
      document.body.appendChild(badDiv);
    });
    await page.waitForTimeout(200);

    const bypassFlag = await page.evaluate(
      () => (window as unknown as { __par01c2XssBlocked?: boolean }).__par01c2XssBlocked
    );
    expect(bypassFlag).toBeUndefined();

    const blockedViolations = await page.evaluate(() => {
      return (
        (window as unknown as { __par01c2Violations?: Omit<ViolationRecord, "route">[] })
          .__par01c2Violations || []
      );
    });
    expect(
      blockedViolations.some(
        (v) => v.disposition === "enforce" && v.directive.startsWith("script-src")
      )
    ).toBe(true);
    expect(
      blockedViolations.some(
        (v) => v.disposition === "enforce" && v.directive === "style-src-attr"
      )
    ).toBe(true);

    // 4. Verify Route Announcer works on client-side navigation / -> /hoat-dong
    await page.goto("/", { waitUntil: "domcontentloaded" });
    await page.locator("next-route-announcer").waitFor({ state: "attached", timeout: 15000 });
    await page.locator('a[href="/hoat-dong"]').first().click();
    await page.waitForURL("**/hoat-dong");
    await expect
      .poll(
        async () =>
          page.evaluate(
            () =>
              document
                .querySelector("next-route-announcer")
                ?.shadowRoot?.querySelector("#__next-route-announcer__")
                ?.textContent?.trim() ?? ""
          ),
        { timeout: 10000 }
      )
      .not.toBe("");
  });

  test("Static routes (/hoat-dong, /bao-cao-tai-chinh) keep Report-Only without enforce CSP and no duplicate headers", async ({
    page,
  }) => {
    for (const staticPath of ["/hoat-dong", "/bao-cao-tai-chinh"]) {
      const resp = await page.goto(staticPath, { waitUntil: "domcontentloaded" });
      expect(resp).not.toBeNull();
      const headers = resp!.headers();

      expect(headers["content-security-policy"]).toBeUndefined();
      expect(headers["content-security-policy-report-only"]).toBeTruthy();
      expect(headers["x-content-type-options"]).toBe("nosniff");
      expect(headers["x-frame-options"]).toBe("DENY");
      expect(headers["referrer-policy"]).toBe("strict-origin-when-cross-origin");
      expect(headers["x-nonce"]).toBeUndefined();
    }
  });

  test("Player login and authenticated UI render cleanly under enforced strict nonce CSP", async ({
    page,
  }) => {
    await installViolationCollector(page);
    await page.goto("/", { waitUntil: "domcontentloaded" });
    await page.locator("next-route-announcer").waitFor({ state: "attached", timeout: 15000 });

    const loginBtn = page.getByRole("button", { name: /Vào khu thành viên/i });
    await loginBtn.click();

    await page.getByPlaceholder("VD: tieng, 0905..., hoặc #12").fill("qaplayer1");
    await page.getByPlaceholder("Nhập mật khẩu của bạn").fill("0000");
    await page.getByRole("button", { name: /Đăng nhập ngay|Xác nhận|Đăng nhập/i }).last().click();

    await page.waitForTimeout(600);
    const enforcedViolations = await page.evaluate(() => {
      const list =
        (window as unknown as { __par01c2Violations?: Omit<ViolationRecord, "route">[] })
          .__par01c2Violations || [];
      return list.filter((v) => v.disposition === "enforce");
    });
    expect(enforcedViolations).toEqual([]);
  });
});
