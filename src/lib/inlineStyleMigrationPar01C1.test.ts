import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

const TARGET_COMPONENTS = [
  "src/components/guest/ActivitiesMagazine.tsx",
  "src/components/AnalyticsCenterTab.tsx",
  "src/components/DashboardTab.tsx",
  "src/components/FinanceTab.tsx",
  "src/components/PlayersTab.tsx",
  "src/components/AvatarCropperModal.tsx",
  "src/components/guest/shared.tsx",
  "src/app/hoat-dong/page.tsx",
] as const;

describe("PAR-01C.1 — Inline Style Migration for Strict CSP (style-src-attr 'none')", () => {
  it("removes all React inline style={{}}, setAttribute('style'), and style.cssText across all 6 target components", () => {
    for (const relPath of TARGET_COMPONENTS) {
      const src = fs.readFileSync(path.join(process.cwd(), relPath), "utf8");
      expect(src, `${relPath} must not contain style={{`).not.toMatch(/style=\{\{/);
      expect(src, `${relPath} must not call setAttribute('style')`).not.toMatch(
        /setAttribute\(\s*["']style["']/i
      );
      expect(src, `${relPath} must not assign style.cssText`).not.toMatch(/cssText/);
    }
  });

  it("uses Tailwind utility classes on ActivitiesMagazine iframe and SVG progress/chart bars in dashboard/finance/analytics/players", () => {
    const activities = fs.readFileSync(
      path.join(process.cwd(), "src/components/guest/ActivitiesMagazine.tsx"),
      "utf8"
    );
    expect(activities).toContain('className="border-0 overflow-hidden max-w-full"');

    for (const relPath of [
      "src/components/AnalyticsCenterTab.tsx",
      "src/components/DashboardTab.tsx",
      "src/components/FinanceTab.tsx",
      "src/components/PlayersTab.tsx",
    ]) {
      const src = fs.readFileSync(path.join(process.cwd(), relPath), "utf8");
      expect(src).toContain("<svg");
      expect(src).toContain("<rect");
    }
  });

  it("uses direct CSSOM property assignments on refs in AvatarCropperModal and DashboardTab", () => {
    const cropper = fs.readFileSync(
      path.join(process.cwd(), "src/components/AvatarCropperModal.tsx"),
      "utf8"
    );
    expect(cropper).toContain("vp.style.width =");
    expect(cropper).toContain("vp.style.height =");
    expect(cropper).toContain("pan.style.transform =");
    expect(cropper).toContain("img.style.width =");
    expect(cropper).toContain("img.style.height =");
    expect(cropper).toContain("img.style.transform =");
    expect(cropper).toContain("img.style.filter =");
    expect(cropper).toContain("max-w-none");

    const dashboard = fs.readFileSync(
      path.join(process.cwd(), "src/components/DashboardTab.tsx"),
      "utf8"
    );
    expect(dashboard).toContain("el.style.minWidth =");
  });
});
