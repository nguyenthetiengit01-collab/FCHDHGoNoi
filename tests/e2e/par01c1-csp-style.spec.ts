import { expect, test } from "@playwright/test";

const NEXT_15_5_29_STYLE_ATTR_HASHES = [
  "'sha256-/3kWSXHts8LrwfemLzY9W0tOv5I4eLIhrf0pT8cU0WI='", // next-route-announcer container
  "'sha256-2v0wUgRiMnQqfAAERz6WCRNJ9EZeUWOvHSCDVMftC6Q='", // #__next-route-announcer__
  "'sha256-ZDrxqUOB4m/L0JWL/+gS52g1CRH0l/qwMhjTw5Z/Fsc='", // next/image fill
  "'sha256-zlqnbDt84zf1iSefLU/ImC54isoprH/MRiVZGskwexk='", // next/image sized
] as const;

const NEXT_15_5_29_IMAGE_FILL_STYLE =
  "position:absolute;height:100%;width:100%;left:0;top:0;right:0;bottom:0;color:transparent";
const NEXT_15_5_29_IMAGE_FILL_DOM_STYLE =
  "position:absolute;height:100%;width:100%;inset:0px;color:transparent";
const NEXT_15_5_29_IMAGE_SIZED_STYLE = "color:transparent";
const NEXT_15_5_29_ANNOUNCER_CONTAINER_STYLE = "position:absolute";
const NEXT_15_5_29_ANNOUNCER_INNER_STYLE =
  "position:absolute;border:0;height:1px;margin:-1px;padding:0;width:1px;clip:rect(0000);overflow:hidden;white-space:nowrap;word-wrap:normal";

const NEXT_15_5_29_ALLOWED_STYLE_SIGNATURES = new Set([
  NEXT_15_5_29_IMAGE_FILL_STYLE,
  NEXT_15_5_29_IMAGE_FILL_DOM_STYLE,
  NEXT_15_5_29_IMAGE_SIZED_STYLE,
  NEXT_15_5_29_ANNOUNCER_CONTAINER_STYLE,
  NEXT_15_5_29_ANNOUNCER_INNER_STYLE,
]);

function normalizeCss(value: string): string {
  return value.toLowerCase().replace(/\s+/g, "").replace(/;+$/, "");
}

type ViolationEvent = {
  route: string;
  disposition: string;
  directive: string;
  blockedURI: string;
  sourceFile: string;
  sample: string;
};

async function attachViolationListener(page: import("@playwright/test").Page) {
  await page.addInitScript(() => {
    (window as unknown as { __cspViolations: unknown[] }).__cspViolations = [];
    document.addEventListener("securitypolicyviolation", (e) => {
      (window as unknown as { __cspViolations: unknown[] }).__cspViolations.push({
        disposition: e.disposition,
        directive: e.effectiveDirective,
        blockedURI: e.blockedURI,
        sourceFile: e.sourceFile,
        sample: e.sample,
      });
    });
  });
}

async function injectEnforcedStyleCsp(
  page: import("@playwright/test").Page,
  cspValue: string
) {
  await page.route("**/*", async (route) => {
    const req = route.request();
    if (req.resourceType() === "document" && req.url().startsWith("http://127.0.0.1")) {
      const resp = await route.fetch();
      const headers = { ...resp.headers() };
      headers["content-security-policy"] = cspValue;
      await route.fulfill({ response: resp, headers });
      return;
    }
    await route.continue();
  });
}

test.describe("PAR-01C.1 / PAR-01C.1.1 — Browser style-src-attr CSP Verification", () => {
  test("style-src-attr 'none': Reveal and /hoat-dong hero emit zero style attributes or violations", async ({
    page,
  }) => {
    await attachViolationListener(page);
    await injectEnforcedStyleCsp(
      page,
      "style-src 'self' 'unsafe-inline'; style-src-attr 'none' 'report-sample'"
    );

    const remainingStyleAttrs: Array<{ route: string; tag: string; style: string }> = [];
    const enforcedViolations: ViolationEvent[] = [];

    for (const routePath of ["/", "/bao-cao-tai-chinh", "/hoat-dong"]) {
      await page.goto(routePath, { waitUntil: "domcontentloaded" });
      await page.waitForTimeout(300);

      const attrs = await page.evaluate((r) => {
        const nodes = Array.from(document.querySelectorAll("[style]"));
        return nodes.map((el) => ({
          route: r,
          tag: el.tagName.toLowerCase(),
          style: (el.getAttribute("style") || "").trim(),
        }));
      }, routePath);
      remainingStyleAttrs.push(...attrs);

      if (routePath === "/") {
        const fbIframeStyle = await page
          .locator('iframe[title="Fanpage FC HĐH Gò Nổi"]')
          .getAttribute("style");
        expect(fbIframeStyle).toBeNull();
      }

      if (routePath === "/hoat-dong") {
        const heroBg = await page
          .locator(".hoat-dong-hero-grid")
          .first()
          .evaluate((el) => getComputedStyle(el).backgroundImage);
        expect(heroBg).toContain("radial-gradient");
      }

      const pageViolations = await page.evaluate((r) => {
        const list =
          (window as unknown as {
            __cspViolations?: Array<Omit<ViolationEvent, "route">>;
          }).__cspViolations || [];
        return list.map((v) => ({ ...v, route: r }));
      }, routePath);
      enforcedViolations.push(
        ...pageViolations.filter((v) => v.disposition === "enforce")
      );
    }

    // Explicitly allow only verified Next.js 15.5.29 framework signatures
    const unexpectedStyleAttrs = remainingStyleAttrs.filter((item) => {
      const style = normalizeCss(item.style);
      const isVerifiedNextImageStyle =
        item.tag === "img" &&
        (style === NEXT_15_5_29_IMAGE_FILL_STYLE ||
          style === NEXT_15_5_29_IMAGE_FILL_DOM_STYLE ||
          style === NEXT_15_5_29_IMAGE_SIZED_STYLE);
      const isVerifiedAnnouncerStyle =
        item.tag === "next-route-announcer" &&
        style === NEXT_15_5_29_ANNOUNCER_CONTAINER_STYLE;
      const isFinancialReportHeight =
        item.route === "/bao-cao-tai-chinh" &&
        item.tag === "div" &&
        /^height:\d+(?:\.\d+)?px$/i.test(style);
      return (
        !isVerifiedNextImageStyle &&
        !isVerifiedAnnouncerStyle &&
        !isFinancialReportHeight &&
        item.tag !== "script" &&
        item.tag !== "nextjs-portal"
      );
    });
    expect(unexpectedStyleAttrs).toEqual([]);

    // Ensure /hoat-dong hero and Reveal do not trigger style-src-attr violations
    // (W3C CSP3 truncates SecurityPolicyViolationEvent.sample to 40 chars)
    const allowedList = Array.from(NEXT_15_5_29_ALLOWED_STYLE_SIGNATURES);
    const nonFrameworkViolations = enforcedViolations.filter((v) => {
      const sample = normalizeCss(v.sample);
      const isVerifiedFrameworkSample =
        NEXT_15_5_29_ALLOWED_STYLE_SIGNATURES.has(sample) ||
        (sample.length === 40 &&
          allowedList.some((sig) => sig.startsWith(sample)));
      return (
        v.directive.startsWith("style-src-attr") &&
        v.route !== "/bao-cao-tai-chinh" &&
        !isVerifiedFrameworkSample
      );
    });
    expect(nonFrameworkViolations).toEqual([]);

    const iframeBorder = await page
      .goto("/", { waitUntil: "domcontentloaded" })
      .then(() =>
        page
          .locator('iframe[title="Fanpage FC HĐH Gò Nổi"]')
          .evaluate((el) => getComputedStyle(el).borderTopWidth)
      );
    expect(iframeBorder).toBe("0px");
  });

  test("style-src-attr 'unsafe-hashes' with Next 15.5.29 hash allowlist yields 0 enforced violations across / -> /hoat-dong navigation", async ({
    page,
  }) => {
    await attachViolationListener(page);
    await injectEnforcedStyleCsp(
      page,
      `style-src 'self' 'unsafe-inline'; style-src-attr 'unsafe-hashes' ${NEXT_15_5_29_STYLE_ATTR_HASHES.join(" ")}`
    );

    await page.goto("/", { waitUntil: "domcontentloaded" });
    // Wait for Next.js client hydration (AppRouterAnnouncer mounts <next-route-announcer> in useEffect)
    await page.locator("next-route-announcer").waitFor({ state: "attached", timeout: 15000 });

    // Trigger client-side App Router navigation to activate AppRouterAnnouncer
    await page.locator('a[href="/hoat-dong"]').first().click();
    await page.waitForURL("**/hoat-dong");

    await expect
      .poll(
        async () =>
          page.evaluate(() => {
            const host = document.querySelector("next-route-announcer");
            const inner = host?.shadowRoot?.querySelector("#__next-route-announcer__");
            return inner?.textContent?.trim() ?? "";
          }),
        { timeout: 10000 }
      )
      .not.toBe("");

    const announcerState = await page.evaluate(() => {
      const host = document.querySelector("next-route-announcer");
      const inner = host?.shadowRoot?.querySelector("#__next-route-announcer__");
      return {
        hasHost: Boolean(host),
        hasShadowRoot: Boolean(host?.shadowRoot),
        role: inner?.getAttribute("role") ?? null,
        ariaLive: inner?.getAttribute("aria-live") ?? null,
        text: inner?.textContent?.trim() ?? "",
      };
    });
    expect(announcerState.hasHost).toBe(true);
    expect(announcerState.hasShadowRoot).toBe(true);
    expect(announcerState.role).toBe("alert");
    expect(announcerState.ariaLive).toBe("assertive");
    expect(announcerState.text.length).toBeGreaterThan(0);

    const heroBg = await page
      .locator(".hoat-dong-hero-grid")
      .first()
      .evaluate((el) => getComputedStyle(el).backgroundImage);
    expect(heroBg).toContain("radial-gradient");

    const enforcedViolations = await page.evaluate(() => {
      const list =
        (window as unknown as {
          __cspViolations?: Array<Omit<ViolationEvent, "route">>;
        }).__cspViolations || [];
      return list.filter(
        (v) => v.disposition === "enforce" && v.directive.startsWith("style-src")
      );
    });
    expect(enforcedViolations).toEqual([]);
  });
});
