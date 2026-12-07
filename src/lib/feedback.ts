export const FEEDBACK_CATEGORIES = [
  "bug",
  "ui",
  "schedule_rsvp",
  "profile",
  "finance_workflow",
  "feature",
] as const;

export type FeedbackCategory = (typeof FEEDBACK_CATEGORIES)[number];

export const FEEDBACK_STATUSES = [
  "new",
  "reviewing",
  "replied",
  "resolved",
  "closed",
] as const;

export type FeedbackStatus = (typeof FEEDBACK_STATUSES)[number];

export const FEEDBACK_CATEGORY_LABELS: Record<FeedbackCategory, string> = {
  bug: "Báo lỗi hệ thống",
  ui: "Cải thiện giao diện",
  schedule_rsvp: "Lịch & Điểm danh RSVP",
  profile: "Hồ sơ & Cá nhân",
  finance_workflow: "Quỹ & Quy trình",
  feature: "Đề xuất tính năng mới",
};

export const FEEDBACK_STATUS_LABELS: Record<FeedbackStatus, string> = {
  new: "Mới tiếp nhận",
  reviewing: "Đang xem xét",
  replied: "Đã phản hồi",
  resolved: "Đã xử lý",
  closed: "Đã đóng",
};

export interface FeedbackItemDto {
  id: string;
  playerId: number | null;
  playerName?: string;
  playerShortName?: string;
  jerseyNumber?: number | null;
  position?: string;
  category: FeedbackCategory;
  subject: string;
  message: string;
  pagePath: string;
  status: FeedbackStatus;
  managerReply: string;
  repliedByPlayerId?: number | null;
  repliedByName?: string;
  repliedAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface FeedbackSummary {
  total: number;
  unresolved: number;
  completed: number;
}

export interface CreateFeedbackInput {
  category: FeedbackCategory;
  subject: string;
  message: string;
  pagePath: string;
}

export interface ManagerUpdateFeedbackInput {
  id: string;
  status: FeedbackStatus;
  managerReply?: string;
}

export function isFeedbackCategory(value: unknown): value is FeedbackCategory {
  return (
    typeof value === "string" &&
    (FEEDBACK_CATEGORIES as readonly string[]).includes(value)
  );
}

export function isFeedbackStatus(value: unknown): value is FeedbackStatus {
  return (
    typeof value === "string" &&
    (FEEDBACK_STATUSES as readonly string[]).includes(value)
  );
}

/**
 * Chuẩn hóa đường dẫn trang: loại bỏ origin, query, hash; chặn javascript:/data:;
 * luôn bắt đầu bằng '/' và giới hạn tối đa 120 ký tự.
 */
export function sanitizePagePath(raw: unknown): string {
  if (typeof raw !== "string") return "/";

  const cleaned = raw.replace(/[\u0000-\u001f\u007f]/g, "").trim();
  if (!cleaned) return "/";

  const compactLower = cleaned.replace(/\s+/g, "").toLowerCase();
  if (
    compactLower.startsWith("javascript:") ||
    compactLower.startsWith("data:") ||
    compactLower.startsWith("vbscript:")
  ) {
    return "/";
  }

  let pathname = cleaned;
  if (/^https?:\/\//i.test(cleaned)) {
    try {
      pathname = new URL(cleaned).pathname;
    } catch {
      return "/";
    }
  } else if (cleaned.startsWith("//")) {
    try {
      pathname = new URL(`https:${cleaned}`).pathname;
    } catch {
      return "/";
    }
  } else {
    pathname = cleaned.split(/[?#]/, 1)[0] ?? "";
  }

  const normalized = pathname.replace(/^\/+/, "/");
  const lowerNorm = normalized.replace(/\s+/g, "").toLowerCase();
  if (
    lowerNorm.includes("javascript:") ||
    lowerNorm.includes("data:") ||
    lowerNorm.includes("vbscript:")
  ) {
    return "/";
  }

  const withLeadingSlash = normalized.startsWith("/")
    ? normalized
    : `/${normalized}`;

  const collapsed = withLeadingSlash.replace(/^\/+/, "/").slice(0, 120);
  return collapsed || "/";
}

export function validateCreateFeedbackInput(
  body: unknown
): { ok: true; data: CreateFeedbackInput } | { ok: false; error: string } {
  if (!body || typeof body !== "object" || Array.isArray(body)) {
    return { ok: false, error: "Dữ liệu gửi lên không hợp lệ." };
  }

  const obj = body as Record<string, unknown>;

  if (!isFeedbackCategory(obj.category)) {
    return { ok: false, error: "Danh mục góp ý không hợp lệ." };
  }

  if (typeof obj.subject !== "string") {
    return { ok: false, error: "Tiêu đề góp ý không hợp lệ." };
  }
  const subject = obj.subject.trim();
  if (subject.length < 3 || subject.length > 120) {
    return {
      ok: false,
      error: "Tiêu đề góp ý phải có từ 3 đến 120 ký tự.",
    };
  }

  if (typeof obj.message !== "string") {
    return { ok: false, error: "Nội dung góp ý không hợp lệ." };
  }
  const message = obj.message.trim();
  if (message.length < 10 || message.length > 2000) {
    return {
      ok: false,
      error: "Nội dung góp ý phải có từ 10 đến 2000 ký tự.",
    };
  }

  const pagePath = sanitizePagePath(obj.pagePath);

  return {
    ok: true,
    data: {
      category: obj.category,
      subject,
      message,
      pagePath,
    },
  };
}

export function validateManagerUpdateInput(
  body: unknown
):
  | { ok: true; data: ManagerUpdateFeedbackInput }
  | { ok: false; error: string } {
  if (!body || typeof body !== "object" || Array.isArray(body)) {
    return { ok: false, error: "Dữ liệu cập nhật không hợp lệ." };
  }

  const obj = body as Record<string, unknown>;

  if (typeof obj.id !== "string" || !obj.id.trim() || obj.id.trim().length > 100) {
    return { ok: false, error: "Mã góp ý không hợp lệ." };
  }
  const id = obj.id.trim();

  if (!isFeedbackStatus(obj.status)) {
    return { ok: false, error: "Trạng thái xử lý không hợp lệ." };
  }

  if (
    obj.managerReply !== undefined &&
    obj.managerReply !== null &&
    typeof obj.managerReply !== "string"
  ) {
    return { ok: false, error: "Nội dung phản hồi không hợp lệ." };
  }

  const trimmedReply =
    typeof obj.managerReply === "string" ? obj.managerReply.trim() : "";

  if (trimmedReply.length > 2000) {
    return {
      ok: false,
      error: "Nội dung phản hồi tối đa 2000 ký tự.",
    };
  }

  if (obj.status === "replied" && trimmedReply.length === 0) {
    return {
      ok: false,
      error:
        "Vui lòng nhập nội dung phản hồi khi chuyển trạng thái sang Đã phản hồi.",
    };
  }

  const managerReply = trimmedReply.length > 0 ? trimmedReply : undefined;

  return {
    ok: true,
    data: {
      id,
      status: obj.status,
      ...(managerReply !== undefined ? { managerReply } : {}),
    },
  };
}

/**
 * Xây dựng payload PATCH từ UI: chỉ gửi trường `managerReply` khi nội dung
 * phản hồi thực sự thay đổi (hoặc khi chuyển sang trạng thái `replied`).
 */
export function buildManagerUpdatePayload(params: {
  id: string;
  status: FeedbackStatus;
  replyText: string;
  existingManagerReply?: string | null;
}): ManagerUpdateFeedbackInput {
  const trimmedNext = params.replyText.trim();
  const trimmedExisting = (params.existingManagerReply ?? "").trim();
  const replyChanged = trimmedNext !== trimmedExisting;

  if (params.status === "replied") {
    return {
      id: params.id,
      status: params.status,
      managerReply: trimmedNext,
    };
  }

  if (replyChanged && trimmedNext.length > 0) {
    return {
      id: params.id,
      status: params.status,
      managerReply: trimmedNext,
    };
  }

  return {
    id: params.id,
    status: params.status,
  };
}

/**
 * Xác định nội dung phản hồi và metadata (`replied_at`, `replied_by_player_id`)
 * một cách idempotent: chỉ cập nhật khi nội dung phản hồi thực sự thay đổi.
 */
export function resolveManagerReplyUpdate(params: {
  incomingReply?: string;
  existingReply: string | null | undefined;
  existingRepliedAt: string | null | undefined;
  existingRepliedByPlayerId: number | null | undefined;
  actorPlayerId: number;
  nowIso: string;
}): {
  managerReply: string;
  repliedAt: string | null;
  repliedByPlayerId: number | null;
  replyChanged: boolean;
} {
  const currentReply = (params.existingReply ?? "").trim();
  const normalizedIncoming =
    typeof params.incomingReply === "string"
      ? params.incomingReply.trim()
      : "";

  const hasActualReplyChange =
    normalizedIncoming.length > 0 && normalizedIncoming !== currentReply;

  if (!hasActualReplyChange) {
    return {
      managerReply: params.existingReply ?? "",
      repliedAt: params.existingRepliedAt ?? null,
      repliedByPlayerId: params.existingRepliedByPlayerId ?? null,
      replyChanged: false,
    };
  }

  return {
    managerReply: normalizedIncoming,
    repliedAt: params.nowIso,
    repliedByPlayerId: params.actorPlayerId,
    replyChanged: true,
  };
}
