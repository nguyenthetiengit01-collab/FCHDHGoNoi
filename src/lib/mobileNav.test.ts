import { describe, expect, it } from "vitest";
import {
  getMobileBottomPrimaryTabs,
  isMobileMoreTabActive,
} from "./mobileNav";

describe("Phase 3.5 — Mobile Bottom Navigation Refinement", () => {
  it("exposes 'Góp ý' directly on the fixed bottom bar for Player alongside 3 core tabs", () => {
    const tabs = getMobileBottomPrimaryTabs("player");
    expect(tabs).toHaveLength(4);
    expect(tabs.map((t) => t.id)).toEqual([
      "schedule",
      "players",
      "personal",
      "feedback",
    ]);
    expect(tabs.find((t) => t.id === "feedback")?.label).toBe("Góp ý");

    expect(isMobileMoreTabActive("player", "feedback")).toBe(false);
    expect(isMobileMoreTabActive("player", "schedule")).toBe(false);
    expect(isMobileMoreTabActive("player", "dashboard")).toBe(true);
    expect(isMobileMoreTabActive("player", "matrix")).toBe(true);
    expect(isMobileMoreTabActive("player", "posts")).toBe(true);
  });

  it("exposes 'Hộp thư' directly on the fixed bottom bar for Manager alongside 3 core tabs", () => {
    const tabs = getMobileBottomPrimaryTabs("manager");
    expect(tabs).toHaveLength(4);
    expect(tabs.map((t) => t.id)).toEqual([
      "schedule",
      "collection",
      "finance",
      "feedback",
    ]);
    expect(tabs.find((t) => t.id === "feedback")?.label).toBe("Hộp thư");

    expect(isMobileMoreTabActive("manager", "feedback")).toBe(false);
    expect(isMobileMoreTabActive("manager", "finance")).toBe(false);
    expect(isMobileMoreTabActive("manager", "players")).toBe(true);
    expect(isMobileMoreTabActive("manager", "analytics")).toBe(true);
    expect(isMobileMoreTabActive("manager", "sponsors")).toBe(true);
  });
});
