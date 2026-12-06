import { describe, expect, it } from "vitest";
import fs from "node:fs";
import path from "node:path";

const ROOT = process.cwd();

function readSrc(relPath: string): string {
  return fs.readFileSync(path.join(ROOT, relPath), "utf8");
}

describe("Phase 3.3 – UI Component Standardization v2", () => {
  const targets = [
    "src/components/ClubPostsTab.tsx",
    "src/components/SponsorsTab.tsx",
    "src/components/PlayerPersonalTab.tsx",
  ];

  it("zero window.confirm(), window.alert(), or standalone alert() calls remain", () => {
    for (const file of targets) {
      const src = readSrc(file);
      expect(src).not.toMatch(/\bwindow\.confirm\s*\(/);
      expect(src).not.toMatch(/\bwindow\.alert\s*\(/);
      expect(src).not.toMatch(/(?<![.\w])alert\s*\(/);
    }
  });

  it("zero hardcoded HEX colors remain in ClubPostsTab, SponsorsTab, and PlayerPersonalTab", () => {
    for (const file of targets) {
      const src = readSrc(file);
      expect(src).not.toMatch(/#[0-9a-fA-F]{3,8}\b/);
    }
  });

  it("ClubPostsTab adopts FilterBar, FormField, and Textarea with zero raw <textarea>", () => {
    const src = readSrc("src/components/ClubPostsTab.tsx");
    expect(src).toContain("<FilterBar");
    expect(src).toContain("<Textarea");
    expect(src).not.toMatch(/<textarea\b/);
    expect(src).toContain("aria-pressed={filterCategory === cat.id}");
  });

  it("SponsorsTab adopts Card and SectionHeader for header and sponsor cards", () => {
    const src = readSrc("src/components/SponsorsTab.tsx");
    expect(src).toContain("<Card");
    expect(src).toContain("<SectionHeader");
    expect(src).toContain("<ConfirmDialog");
    expect(src).toContain('role="alert"');
  });

  it("PlayerPersonalTab adopts Button surface='dark' and FormField + Input for PIN controls", () => {
    const src = readSrc("src/components/PlayerPersonalTab.tsx");
    expect(src).toContain('surface="dark"');
    expect(src).toContain('htmlFor="new-pin"');
    expect(src).toContain('htmlFor="confirm-pin"');
    expect(src).toContain('htmlFor="old-pin"');
    expect(src).toContain("hasError={Boolean(pwdError)}");
  });
});
