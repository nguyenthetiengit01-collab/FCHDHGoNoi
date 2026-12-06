export type MobilePrimaryTabId =
  | "schedule"
  | "collection"
  | "players"
  | "personal"
  | "finance"
  | "feedback";

export interface MobilePrimaryTabItem {
  id: MobilePrimaryTabId;
  label: string;
}

/**
 * Returns the 4 fixed primary tabs shown alongside the "Thêm" button
 * in the mobile bottom navigation bar (5-column grid total).
 * Feedback is promoted directly onto the bottom bar for both roles:
 * - Player: "Góp ý"
 * - Manager: "Hộp thư"
 */
export function getMobileBottomPrimaryTabs(
  role: "player" | "manager"
): readonly MobilePrimaryTabItem[] {
  if (role === "manager") {
    return [
      { id: "schedule", label: "Điểm danh" },
      { id: "collection", label: "Thu tiền" },
      { id: "finance", label: "Sổ quỹ" },
      { id: "feedback", label: "Hộp thư" },
    ] as const;
  }

  return [
    { id: "schedule", label: "Điểm danh" },
    { id: "players", label: "Đội hình" },
    { id: "personal", label: "Cá nhân" },
    { id: "feedback", label: "Góp ý" },
  ] as const;
}

export function isMobileMoreTabActive(
  role: "player" | "manager",
  activeTab: string
): boolean {
  const primaryTabs = getMobileBottomPrimaryTabs(role);
  return !primaryTabs.some((t) => t.id === activeTab) && activeTab !== "public";
}
