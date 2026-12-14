import fs from "node:fs";
import path from "node:path";
import { runInNewContext } from "node:vm";
import { describe, expect, it } from "vitest";
import manifest from "../app/manifest";

const ROOT_DIR = process.cwd();

describe("PWA manifest & assets", () => {
  it("generates a valid standalone web manifest for FC HĐH Gò Nổi", () => {
    const data = manifest();

    expect(data.name).toBe("FC HĐH Gò Nổi tại TP.HCM");
    expect(data.short_name).toBe("FC Gò Nổi");
    expect(data.display).toBe("standalone");
    expect(data.start_url).toBe("/");
    expect(data.theme_color).toBe("#040e1a");
    expect(data.background_color).toBe("#040e1a");
    expect(Array.isArray(data.icons)).toBe(true);
    expect(data.icons).toHaveLength(3);

    const sizes = data.icons?.map((icon) => icon.sizes);
    expect(sizes).toEqual(["192x192", "512x512", "512x512"]);
    expect(data.icons?.[2]?.purpose).toBe("maskable");
  });

  it("provides generated PNG icons for Android and iOS", () => {
    const requiredIcons = {
      "icon-192.png": 192,
      "icon-512.png": 512,
      "icon-maskable-512.png": 512,
      "apple-touch-icon.png": 180,
    };
    for (const [filename, size] of Object.entries(requiredIcons)) {
      const png = fs.readFileSync(path.join(ROOT_DIR, "public/icons", filename));
      expect(png.toString("ascii", 1, 4)).toBe("PNG");
      expect([png.readUInt32BE(16), png.readUInt32BE(20)]).toEqual([size, size]);
    }
  });
});

describe("Service Worker cache security invariants", () => {
  const swPath = path.join(ROOT_DIR, "public/sw.js");
  const swSource = fs.readFileSync(swPath, "utf8");

  it("bypasses non-GET requests, cross-origin requests, and all /api/* endpoints", () => {
    expect(swSource).toMatch(/request\.method\s*!==\s*"GET"/);
    expect(swSource).toMatch(/url\.origin\s*!==\s*self\.location\.origin/);
    expect(swSource).toMatch(/url\.pathname\.startsWith\("\/api\/"\)/);
  });

  function worker(cacheStorage: Partial<CacheStorage>) {
    const handlers = new Map<string, (event: object) => void>();
    runInNewContext(swSource, {
      URL,
      fetch: async () => { throw new Error("offline"); },
      caches: cacheStorage,
      self: {
        location: { origin: "https://qa.invalid" },
        addEventListener: handlers.set.bind(handlers),
      },
    });
    return handlers;
  }

  it("rejects an incomplete offline installation instead of replacing the active worker", async () => {
    const cache = {
      addAll: async () => { throw new Error("unavailable"); },
    };
    const handlers = worker({ open: async () => cache as unknown as Cache });
    let installation: Promise<void> | undefined;
    handlers.get("install")!({ waitUntil: (promise: Promise<void>) => { installation = promise; } });
    await expect(installation).rejects.toThrow("unavailable");
  });

  it("serves only the current offline document, never a fallback from another cache", async () => {
    const matches: unknown[] = [];
    const offline = new Response("offline");
    const handlers = worker({
      match: async (key, options) => {
        matches.push([key, options?.cacheName]);
        return offline;
      },
    });
    let result: Promise<Response> | undefined;
    handlers.get("fetch")!({
      request: { url: "https://qa.invalid/hoat-dong", method: "GET", mode: "navigate" },
      respondWith: (promise: Promise<Response>) => { result = promise; },
    });
    await expect(result).resolves.toBe(offline);
    expect(matches).toEqual([["/offline", expect.stringMatching(/^fc-gonoi-static-/)]]);
  });

  it("supports immediate activation via SKIP_WAITING message", () => {
    expect(swSource).toMatch(/SKIP_WAITING/);
    expect(swSource).toMatch(/self\.skipWaiting\(\)/);
  });
});
