"use client";

import React, { useCallback, useEffect, useMemo, useState } from "react";
import {
  CheckCircle2,
  Clock,
  Filter,
  Inbox,
  MapPin,
  MessageSquarePlus,
  MessageSquareReply,
  RefreshCw,
  Send,
  ShieldCheck,
} from "lucide-react";
import type { AuthSession } from "@/types/app";
import { buildManagerUpdatePayload } from "@/lib/feedback";
import {
  Badge,
  Button,
  Card,
  CardHeader,
  CardTitle,
  EmptyState,
  ErrorState,
  FilterBar,
  FormField,
  Input,
  LoadingState,
  ModalDialog,
  PositionBadge,
  SectionHeader,
  Select,
  StatCard,
  Textarea,
  Toast,
  type BadgeVariant,
  type ToastVariant,
} from "./ui";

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

export interface FeedbackItem {
  id: number | string;
  playerId: number | null;
  playerName: string;
  jerseyNumber: number | null;
  position: string;
  category: FeedbackCategory;
  status: FeedbackStatus;
  subject: string;
  message: string;
  pagePath: string | null;
  managerReply: string | null;
  repliedBy: string | null;
  repliedAt: string | null;
  createdAt: string;
  updatedAt: string | null;
}

export interface FeedbackCenterTabProps {
  session: AuthSession;
  currentPath?: string;
}

const CATEGORY_META: Record<
  FeedbackCategory,
  { label: string; badgeVariant: BadgeVariant }
> = {
  bug: { label: "Báo lỗi / Sự cố", badgeVariant: "danger" },
  ui: { label: "Giao diện / Trải nghiệm", badgeVariant: "info" },
  schedule_rsvp: { label: "Lịch đấu & Điểm danh", badgeVariant: "navy" },
  profile: { label: "Hồ sơ cầu thủ", badgeVariant: "purple" },
  finance_workflow: { label: "Quỹ đội & Thu chi", badgeVariant: "gold" },
  feature: { label: "Đề xuất tính năng", badgeVariant: "success" },
};

const STATUS_META: Record<
  FeedbackStatus,
  { label: string; badgeVariant: BadgeVariant }
> = {
  new: { label: "Mới tiếp nhận", badgeVariant: "info" },
  reviewing: { label: "Đang xem xét", badgeVariant: "warning" },
  replied: { label: "Đã phản hồi", badgeVariant: "navy" },
  resolved: { label: "Đã xử lý", badgeVariant: "success" },
  closed: { label: "Đã đóng", badgeVariant: "neutral" },
};

const OPEN_STATUSES = new Set<FeedbackStatus>(["new", "reviewing", "replied"]);
const COMPLETED_STATUSES = new Set<FeedbackStatus>(["resolved", "closed"]);

function isFeedbackCategory(val: unknown): val is FeedbackCategory {
  return (
    typeof val === "string" &&
    (FEEDBACK_CATEGORIES as readonly string[]).includes(val)
  );
}

function isFeedbackStatus(val: unknown): val is FeedbackStatus {
  return (
    typeof val === "string" &&
    (FEEDBACK_STATUSES as readonly string[]).includes(val)
  );
}

function normalizeFeedbackItem(raw: Record<string, unknown>): FeedbackItem {
  const rawCategory = raw.category;
  const rawStatus = raw.status;
  const rawJersey = raw.jerseyNumber ?? raw.jersey_number;
  const rawPlayerId = raw.playerId ?? raw.player_id;

  return {
    id:
      typeof raw.id === "number" || typeof raw.id === "string"
        ? raw.id
        : String(raw.id ?? ""),
    playerId: typeof rawPlayerId === "number" ? rawPlayerId : null,
    playerName: String(
      raw.playerName ?? raw.player_name ?? raw.fullName ?? "Thành viên"
    ),
    jerseyNumber:
      typeof rawJersey === "number" && Number.isFinite(rawJersey)
        ? rawJersey
        : null,
    position: String(raw.position ?? ""),
    category: isFeedbackCategory(rawCategory) ? rawCategory : "feature",
    status: isFeedbackStatus(rawStatus) ? rawStatus : "new",
    subject: String(raw.subject ?? ""),
    message: String(raw.message ?? ""),
    pagePath:
      typeof (raw.pagePath ?? raw.page_path) === "string"
        ? String(raw.pagePath ?? raw.page_path)
        : null,
    managerReply:
      typeof (raw.managerReply ?? raw.manager_reply) === "string"
        ? String(raw.managerReply ?? raw.manager_reply)
        : null,
    repliedBy:
      typeof (raw.repliedBy ?? raw.replied_by) === "string"
        ? String(raw.repliedBy ?? raw.replied_by)
        : null,
    repliedAt:
      typeof (raw.repliedAt ?? raw.replied_at) === "string"
        ? String(raw.repliedAt ?? raw.replied_at)
        : null,
    createdAt: String(
      raw.createdAt ?? raw.created_at ?? new Date().toISOString()
    ),
    updatedAt:
      typeof (raw.updatedAt ?? raw.updated_at) === "string"
        ? String(raw.updatedAt ?? raw.updated_at)
        : null,
  };
}

function extractFeedbackList(payload: unknown): FeedbackItem[] {
  const candidates = Array.isArray(payload)
    ? payload
    : payload && typeof payload === "object"
      ? (payload as Record<string, unknown>).items ??
        (payload as Record<string, unknown>).feedback ??
        (payload as Record<string, unknown>).data
      : [];

  if (!Array.isArray(candidates)) return [];
  return candidates
    .filter((row): row is Record<string, unknown> => !!row && typeof row === "object")
    .map(normalizeFeedbackItem);
}

function formatDateTimeVN(isoOrSql: string | null | undefined): string {
  if (!isoOrSql) return "—";
  const normalized = isoOrSql.includes("T")
    ? isoOrSql
    : isoOrSql.replace(" ", "T");
  const date = new Date(normalized);
  if (Number.isNaN(date.getTime())) return isoOrSql;
  return new Intl.DateTimeFormat("vi-VN", {
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  }).format(date);
}

export function FeedbackCenterTab({
  session,
  currentPath = "/",
}: FeedbackCenterTabProps) {
  const isManager = session.role === "manager";
  const [managerMode, setManagerMode] = useState<"inbox" | "personal">("inbox");

  // List state
  const [items, setItems] = useState<FeedbackItem[]>([]);
  const [isLoading, setIsLoading] = useState<boolean>(true);
  const [fetchError, setFetchError] = useState<string | null>(null);

  // Manager filters
  const [categoryFilter, setCategoryFilter] = useState<string>("");
  const [statusFilter, setStatusFilter] = useState<string>("");

  // Player submit form state
  const [category, setCategory] = useState<FeedbackCategory>("bug");
  const [subject, setSubject] = useState("");
  const [message, setMessage] = useState("");
  const [fieldErrors, setFieldErrors] = useState<{
    category?: string;
    subject?: string;
    message?: string;
  }>({});
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);

  // Manager reply modal state
  const [activeItem, setActiveItem] = useState<FeedbackItem | null>(null);
  const [replyStatus, setReplyStatus] = useState<FeedbackStatus>("replied");
  const [replyText, setReplyText] = useState("");
  const [replyError, setReplyError] = useState<string | null>(null);
  const [isUpdating, setIsUpdating] = useState(false);

  // Toast state
  const [toast, setToast] = useState<{
    message: string;
    variant: ToastVariant;
  } | null>(null);

  useEffect(() => {
    if (!toast) return;
    const timer = window.setTimeout(() => setToast(null), 4000);
    return () => window.clearTimeout(timer);
  }, [toast]);

  const showInboxView = isManager && managerMode === "inbox";

  const loadFeedback = useCallback(async () => {
    setIsLoading(true);
    setFetchError(null);
    try {
      const params = new URLSearchParams();
      if (showInboxView) {
        if (categoryFilter) params.set("category", categoryFilter);
        if (statusFilter) params.set("status", statusFilter);
      }
      const query = params.toString();
      const url = query ? `/api/feedback?${query}` : "/api/feedback";
      const res = await fetch(url, { cache: "no-store" });
      const data = await res.json().catch(() => null);
      if (!res.ok) {
        const msg =
          data && typeof data === "object" && "error" in data
            ? String((data as { error: unknown }).error)
            : "Không thể tải danh sách góp ý. Vui lòng thử lại.";
        throw new Error(msg);
      }
      setItems(extractFeedbackList(data));
    } catch (err) {
      setFetchError(
        err instanceof Error
          ? err.message
          : "Đã xảy ra lỗi khi tải dữ liệu góp ý."
      );
    } finally {
      setIsLoading(false);
    }
  }, [categoryFilter, showInboxView, statusFilter]);

  useEffect(() => {
    void loadFeedback();
  }, [loadFeedback]);

  const ownItems = useMemo(() => {
    if (!isManager) return items;
    if (session.playerId == null) return items;
    return items.filter((item) => item.playerId === session.playerId);
  }, [isManager, items, session.playerId]);

  const kpiSummary = useMemo(() => {
    let openCount = 0;
    let completedCount = 0;
    for (const item of items) {
      if (OPEN_STATUSES.has(item.status)) openCount += 1;
      else if (COMPLETED_STATUSES.has(item.status)) completedCount += 1;
    }
    return {
      total: items.length,
      openCount,
      completedCount,
    };
  }, [items]);

  const validateSubmitForm = () => {
    const errors: { category?: string; subject?: string; message?: string } =
      {};
    if (!isFeedbackCategory(category)) {
      errors.category = "Vui lòng chọn phân loại góp ý hợp lệ.";
    }
    const trimmedSubject = subject.trim();
    if (!trimmedSubject) {
      errors.subject = "Vui lòng nhập tiêu đề góp ý.";
    } else if (trimmedSubject.length < 3) {
      errors.subject = "Tiêu đề cần ít nhất 3 ký tự.";
    } else if (trimmedSubject.length > 120) {
      errors.subject = "Tiêu đề tối đa 120 ký tự.";
    }

    const trimmedMessage = message.trim();
    if (!trimmedMessage) {
      errors.message = "Vui lòng mô tả chi tiết nội dung góp ý.";
    } else if (trimmedMessage.length < 10) {
      errors.message = "Nội dung góp ý cần ít nhất 10 ký tự.";
    } else if (trimmedMessage.length > 2000) {
      errors.message = "Nội dung góp ý tối đa 2000 ký tự.";
    }

    setFieldErrors(errors);
    return Object.keys(errors).length === 0;
  };

  const handleSubmitFeedback = async (e: React.FormEvent) => {
    e.preventDefault();
    setSubmitError(null);
    if (!validateSubmitForm()) return;

    setIsSubmitting(true);
    try {
      const res = await fetch("/api/feedback", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          category,
          subject: subject.trim(),
          message: message.trim(),
          pagePath: currentPath || "/",
        }),
      });
      const data = await res.json().catch(() => null);
      if (!res.ok) {
        const msg =
          data && typeof data === "object" && "error" in data
            ? String((data as { error: unknown }).error)
            : "Gửi góp ý thất bại. Vui lòng kiểm tra lại thông tin.";
        setSubmitError(msg);
        return;
      }

      setSubject("");
      setMessage("");
      setFieldErrors({});
      setToast({
        message: "Đã gửi góp ý tới Ban Quản Lý",
        variant: "success",
      });
      await loadFeedback();
    } catch {
      setSubmitError(
        "Không thể kết nối máy chủ. Vui lòng thử lại sau ít phút."
      );
    } finally {
      setIsSubmitting(false);
    }
  };

  const openReplyModal = (item: FeedbackItem) => {
    setActiveItem(item);
    setReplyStatus(item.status === "new" ? "replied" : item.status);
    setReplyText(item.managerReply ?? "");
    setReplyError(null);
  };

  const closeReplyModal = () => {
    if (isUpdating) return;
    setActiveItem(null);
    setReplyError(null);
  };

  const handleUpdateFeedback = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeItem) return;
    setReplyError(null);

    const trimmedReply = replyText.trim();
    if (replyStatus === "replied" && !trimmedReply) {
      setReplyError(
        "Vui lòng nhập nội dung phản hồi khi chuyển trạng thái sang Đã phản hồi."
      );
      return;
    }

    const payload = buildManagerUpdatePayload({
      id: String(activeItem.id),
      status: replyStatus,
      replyText,
      existingManagerReply: activeItem.managerReply,
    });
    const replyChanged =
      trimmedReply.length > 0 &&
      trimmedReply !== (activeItem.managerReply ?? "").trim();

    setIsUpdating(true);
    try {
      const res = await fetch("/api/feedback", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const data = await res.json().catch(() => null);
      if (!res.ok) {
        const msg =
          data && typeof data === "object" && "error" in data
            ? String((data as { error: unknown }).error)
            : "Không thể cập nhật góp ý. Vui lòng thử lại.";
        setReplyError(msg);
        return;
      }

      setActiveItem(null);
      setToast({
        message: replyChanged
          ? "Đã cập nhật trạng thái và phản hồi góp ý"
          : "Đã cập nhật trạng thái góp ý",
        variant: "success",
      });
      await loadFeedback();
    } catch {
      setReplyError("Lỗi kết nối máy chủ khi cập nhật góp ý.");
    } finally {
      setIsUpdating(false);
    }
  };

  return (
    <div className="space-y-5">
      <SectionHeader
        eyebrow="Kênh Tiếp Nhận Nội Bộ • FC HĐH Gò Nổi"
        title="Trung Tâm Góp Ý & Báo Lỗi"
        description={
          showInboxView
            ? "Theo dõi, phân loại và phản hồi trực tiếp các góp ý từ anh em cầu thủ."
            : "Gửi phản ánh lỗi, đề xuất cải tiến giao diện hoặc quy trình tới Ban Quản Lý CLB."
        }
        actions={
          <div className="flex flex-wrap items-center gap-2">
            {isManager && (
              <div
                role="tablist"
                aria-label="Chế độ xem góp ý"
                className="inline-flex rounded-xl border border-slate-200 bg-slate-100 p-1"
              >
                <button
                  type="button"
                  role="tab"
                  aria-selected={managerMode === "inbox"}
                  onClick={() => setManagerMode("inbox")}
                  className={`min-h-11 md:min-h-9 px-3 py-1.5 text-xs font-bold rounded-lg transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus-on-light ${
                    managerMode === "inbox"
                      ? "bg-navy-600 text-white shadow-xs"
                      : "text-slate-700 hover:text-slate-900"
                  }`}
                >
                  Hộp thư BQL
                </button>
                <button
                  type="button"
                  role="tab"
                  aria-selected={managerMode === "personal"}
                  onClick={() => setManagerMode("personal")}
                  className={`min-h-11 md:min-h-9 px-3 py-1.5 text-xs font-bold rounded-lg transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus-on-light ${
                    managerMode === "personal"
                      ? "bg-navy-600 text-white shadow-xs"
                      : "text-slate-700 hover:text-slate-900"
                  }`}
                >
                  Góp ý cá nhân
                </button>
              </div>
            )}
            <Button
              variant="outline"
              size="sm"
              onClick={() => void loadFeedback()}
              loading={isLoading}
              className="disabled:bg-slate-100 disabled:opacity-100!"
              leftIcon={<RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />}
            >
              Làm mới
            </Button>
          </div>
        }
      />

      {showInboxView ? (
        <div className="space-y-4">
          {/* KPI Strip */}
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <StatCard
              label="Tổng góp ý"
              value={kpiSummary.total}
              hint="Theo bộ lọc hiện tại"
              accent="navy"
              icon={<Inbox className="h-4 w-4" />}
            />
            <StatCard
              label="Chưa xử lý"
              value={kpiSummary.openCount}
              hint="Mới • Đang xem xét • Đã phản hồi"
              accent="amber"
              icon={<Clock className="h-4 w-4" />}
            />
            <StatCard
              label="Đã hoàn tất"
              value={kpiSummary.completedCount}
              hint="Đã xử lý • Đã đóng"
              accent="emerald"
              icon={<CheckCircle2 className="h-4 w-4" />}
            />
          </div>

          {/* Filter Bar */}
          <FilterBar>
            <div className="flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-slate-600 self-center mr-1">
              <Filter className="h-4 w-4 text-navy-600" aria-hidden="true" />
              <span>Bộ lọc</span>
            </div>

            <div className="w-full sm:w-56">
              <FormField label="Phân loại">
                <Select
                  value={categoryFilter}
                  onChange={(e) => setCategoryFilter(e.target.value)}
                  className="min-h-11 md:min-h-9"
                  aria-label="Lọc theo phân loại góp ý"
                >
                  <option value="">Tất cả phân loại</option>
                  {FEEDBACK_CATEGORIES.map((cat) => (
                    <option key={cat} value={cat}>
                      {CATEGORY_META[cat].label}
                    </option>
                  ))}
                </Select>
              </FormField>
            </div>

            <div className="w-full sm:w-52">
              <FormField label="Trạng thái">
                <Select
                  value={statusFilter}
                  onChange={(e) => setStatusFilter(e.target.value)}
                  className="min-h-11 md:min-h-9"
                  aria-label="Lọc theo trạng thái góp ý"
                >
                  <option value="">Tất cả trạng thái</option>
                  {FEEDBACK_STATUSES.map((st) => (
                    <option key={st} value={st}>
                      {STATUS_META[st].label}
                    </option>
                  ))}
                </Select>
              </FormField>
            </div>

            {(categoryFilter || statusFilter) && (
              <Button
                variant="ghost"
                size="sm"
                onClick={() => {
                  setCategoryFilter("");
                  setStatusFilter("");
                }}
              >
                Xóa bộ lọc
              </Button>
            )}
          </FilterBar>

          {/* Manager Inbox List */}
          {isLoading ? (
            <LoadingState label="Đang tải hộp thư góp ý..." />
          ) : fetchError ? (
            <ErrorState
              title="Không thể tải hộp thư góp ý"
              description={fetchError}
              onRetry={() => void loadFeedback()}
            />
          ) : items.length === 0 ? (
            <EmptyState
              title="Chưa có góp ý nào phù hợp"
              description="Khi cầu thủ gửi góp ý mới hoặc bạn thay đổi bộ lọc, danh sách sẽ hiển thị tại đây."
            />
          ) : (
            <div className="space-y-3">
              {items.map((item) => {
                const catMeta = CATEGORY_META[item.category];
                const stMeta = STATUS_META[item.status];
                return (
                  <Card key={item.id} className="space-y-3">
                    <div className="flex flex-col sm:flex-row sm:items-start sm:justify-between gap-3">
                      <div className="space-y-1.5 min-w-0">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="text-sm font-bold text-ink-primary">
                            {item.playerName}
                          </span>
                          {item.jerseyNumber !== null && (
                            <Badge variant="gold">#{item.jerseyNumber}</Badge>
                          )}
                          {item.position && (
                            <PositionBadge position={item.position} />
                          )}
                          <Badge variant={catMeta.badgeVariant}>
                            {catMeta.label}
                          </Badge>
                          <Badge variant={stMeta.badgeVariant}>
                            {stMeta.label}
                          </Badge>
                        </div>

                        <h3 className="text-base font-bold text-navy-600 leading-snug">
                          {item.subject}
                        </h3>
                      </div>

                      <div className="flex items-center gap-2 shrink-0">
                        <Button
                          variant="primary"
                          size="sm"
                          onClick={() => openReplyModal(item)}
                          leftIcon={
                            <MessageSquareReply
                              className="h-3.5 w-3.5"
                              aria-hidden="true"
                            />
                          }
                        >
                          Phản hồi / Cập nhật
                        </Button>
                      </div>
                    </div>

                    <p className="text-sm text-slate-700 whitespace-pre-line leading-relaxed">
                      {item.message}
                    </p>

                    {item.managerReply && (
                      <div className="rounded-xl border border-navy-600/15 bg-navy-600/5 p-3 space-y-1">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <span className="inline-flex items-center gap-1.5 text-xs font-bold uppercase tracking-wider text-navy-600">
                            <ShieldCheck
                              className="h-3.5 w-3.5 text-gold-600"
                              aria-hidden="true"
                            />
                            Phản hồi của Ban Quản Lý
                            {item.repliedBy ? ` (${item.repliedBy})` : ""}
                          </span>
                          {item.repliedAt && (
                            <span className="text-xs text-slate-600">
                              {formatDateTimeVN(item.repliedAt)}
                            </span>
                          )}
                        </div>
                        <p className="text-sm text-slate-800 whitespace-pre-line leading-relaxed">
                          {item.managerReply}
                        </p>
                      </div>
                    )}

                    <div className="flex flex-wrap items-center gap-x-4 gap-y-1 pt-2 border-t border-slate-100 text-xs text-slate-600">
                      <span className="inline-flex items-center gap-1">
                        <Clock className="h-3.5 w-3.5" aria-hidden="true" />
                        {formatDateTimeVN(item.createdAt)}
                      </span>
                      {item.pagePath && (
                        <span className="inline-flex items-center gap-1 font-mono text-[11px] text-slate-600">
                          <MapPin className="h-3.5 w-3.5" aria-hidden="true" />
                          {item.pagePath}
                        </span>
                      )}
                    </div>
                  </Card>
                );
              })}
            </div>
          )}
        </div>
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
          {/* Player Submit Form */}
          <Card className="lg:col-span-5">
            <CardHeader>
              <div className="flex items-center gap-2">
                <div className="inline-flex h-9 w-9 items-center justify-center rounded-lg bg-navy-600 text-gold-400">
                  <MessageSquarePlus className="h-4 w-4" aria-hidden="true" />
                </div>
                <div>
                  <CardTitle>Gửi Góp Ý Mới</CardTitle>
                  <p className="text-xs text-slate-600 mt-0.5">
                    Thông tin được gửi trực tiếp tới Ban Quản Lý đội bóng
                  </p>
                </div>
              </div>
            </CardHeader>

            <form
              onSubmit={handleSubmitFeedback}
              noValidate
              className="mt-4 space-y-4"
            >
              {submitError && (
                <div
                  role="alert"
                  className="rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-xs sm:text-sm font-semibold text-rose-700"
                >
                  {submitError}
                </div>
              )}

              <FormField
                label="Phân loại góp ý"
                required
                error={fieldErrors.category}
              >
                <Select
                  value={category}
                  onChange={(e) => {
                    const val = e.target.value;
                    if (isFeedbackCategory(val)) setCategory(val);
                    setFieldErrors((prev) => ({ ...prev, category: undefined }));
                  }}
                  className="min-h-11"
                >
                  {FEEDBACK_CATEGORIES.map((cat) => (
                    <option key={cat} value={cat}>
                      {CATEGORY_META[cat].label}
                    </option>
                  ))}
                </Select>
              </FormField>

              <FormField
                label="Tiêu đề"
                required
                error={fieldErrors.subject}
                hint="Ngắn gọn, tối đa 120 ký tự"
              >
                <Input
                  type="text"
                  value={subject}
                  maxLength={120}
                  placeholder="Ví dụ: Lỗi không hiện nút điểm danh trên điện thoại"
                  onChange={(e) => {
                    setSubject(e.target.value);
                    if (fieldErrors.subject) {
                      setFieldErrors((prev) => ({
                        ...prev,
                        subject: undefined,
                      }));
                    }
                  }}
                  className="min-h-11"
                />
              </FormField>

              <FormField
                label="Nội dung chi tiết"
                required
                error={fieldErrors.message}
                hint="Mô tả rõ thao tác hoặc đề xuất để BQL xử lý nhanh hơn"
              >
                <Textarea
                  rows={5}
                  value={message}
                  maxLength={2000}
                  placeholder="Mô tả tình huống bạn gặp phải hoặc ý kiến đóng góp cho CLB..."
                  onChange={(e) => {
                    setMessage(e.target.value);
                    if (fieldErrors.message) {
                      setFieldErrors((prev) => ({
                        ...prev,
                        message: undefined,
                      }));
                    }
                  }}
                />
              </FormField>

              <div className="flex items-center justify-between gap-3 pt-1">
                <span className="text-xs text-slate-600 font-mono truncate">
                  Trang: {currentPath || "/"}
                </span>
                <Button
                  type="submit"
                  variant="gold"
                  loading={isSubmitting}
                  leftIcon={<Send className="h-4 w-4" aria-hidden="true" />}
                >
                  Gửi góp ý
                </Button>
              </div>
            </form>
          </Card>

          {/* Own Submissions List */}
          <div className="lg:col-span-7 space-y-3">
            <div className="flex items-center justify-between">
              <h3 className="text-base font-bold text-ink-primary">
                Góp Ý Đã Gửi
              </h3>
              <Badge variant="navy">{ownItems.length} mục</Badge>
            </div>

            {isLoading ? (
              <LoadingState label="Đang tải góp ý của bạn..." />
            ) : fetchError ? (
              <ErrorState
                title="Không thể tải góp ý đã gửi"
                description={fetchError}
                onRetry={() => void loadFeedback()}
              />
            ) : ownItems.length === 0 ? (
              <EmptyState
                title="Bạn chưa gửi góp ý nào"
                description="Mọi báo lỗi hoặc đề xuất cải tiến bạn gửi sẽ được lưu tại đây để theo dõi tiến độ xử lý."
              />
            ) : (
              <div className="space-y-3">
                {ownItems.map((item) => {
                  const catMeta = CATEGORY_META[item.category];
                  const stMeta = STATUS_META[item.status];
                  return (
                    <Card key={item.id} className="space-y-3">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="flex flex-wrap items-center gap-2">
                          <Badge variant={catMeta.badgeVariant}>
                            {catMeta.label}
                          </Badge>
                          <Badge variant={stMeta.badgeVariant}>
                            {stMeta.label}
                          </Badge>
                        </div>
                        <span className="inline-flex items-center gap-1 text-xs text-slate-600">
                          <Clock className="h-3.5 w-3.5" aria-hidden="true" />
                          {formatDateTimeVN(item.createdAt)}
                        </span>
                      </div>

                      <h4 className="text-sm sm:text-base font-bold text-ink-primary">
                        {item.subject}
                      </h4>

                      <p className="text-sm text-slate-700 whitespace-pre-line leading-relaxed">
                        {item.message}
                      </p>

                      {item.managerReply && (
                        <div className="rounded-xl border border-emerald-200 bg-emerald-50/70 p-3 space-y-1">
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <span className="inline-flex items-center gap-1.5 text-xs font-bold uppercase tracking-wider text-emerald-800">
                              <ShieldCheck
                                className="h-3.5 w-3.5 text-emerald-700"
                                aria-hidden="true"
                              />
                              Phản hồi từ Ban Quản Lý
                            </span>
                            {item.repliedAt && (
                              <span className="text-xs text-emerald-700">
                                {formatDateTimeVN(item.repliedAt)}
                              </span>
                            )}
                          </div>
                          <p className="text-sm text-emerald-950 whitespace-pre-line leading-relaxed">
                            {item.managerReply}
                          </p>
                        </div>
                      )}
                    </Card>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      )}

      {/* Manager Reply / Update Modal */}
      <ModalDialog
        isOpen={Boolean(activeItem)}
        onClose={closeReplyModal}
        title="Phản hồi & Cập nhật góp ý"
        subtitle={
          activeItem
            ? `${activeItem.playerName}${
                activeItem.jerseyNumber !== null
                  ? ` (#${activeItem.jerseyNumber})`
                  : ""
              } • ${CATEGORY_META[activeItem.category].label}`
            : undefined
        }
        size="md"
      >
        {activeItem && (
          <form onSubmit={handleUpdateFeedback} className="space-y-4">
            <div className="rounded-xl border border-slate-200 bg-slate-50 p-3 space-y-1.5">
              <p className="text-sm font-bold text-navy-600">
                {activeItem.subject}
              </p>
              <p className="text-xs sm:text-sm text-slate-700 whitespace-pre-line leading-relaxed">
                {activeItem.message}
              </p>
            </div>

            {replyError && (
              <div
                role="alert"
                className="rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-xs sm:text-sm font-semibold text-rose-700"
              >
                {replyError}
              </div>
            )}

            <FormField label="Trạng thái xử lý" required>
              <Select
                value={replyStatus}
                onChange={(e) => {
                  const val = e.target.value;
                  if (isFeedbackStatus(val)) setReplyStatus(val);
                }}
                className="min-h-11"
              >
                {FEEDBACK_STATUSES.map((st) => (
                  <option key={st} value={st}>
                    {STATUS_META[st].label}
                  </option>
                ))}
              </Select>
            </FormField>

            <FormField
              label="Nội dung phản hồi tới cầu thủ"
              hint="Cầu thủ sẽ nhìn thấy phản hồi này trong mục Góp Ý Đã Gửi"
            >
              <Textarea
                rows={4}
                value={replyText}
                maxLength={2000}
                placeholder="Nhập phản hồi hoặc ghi chú hướng xử lý..."
                onChange={(e) => setReplyText(e.target.value)}
              />
            </FormField>

            <div className="flex items-center justify-end gap-2.5 pt-2 border-t border-slate-200">
              <Button
                variant="outline"
                onClick={closeReplyModal}
                disabled={isUpdating}
              >
                Hủy
              </Button>
              <Button
                type="submit"
                variant="primary"
                loading={isUpdating}
                leftIcon={
                  <MessageSquareReply className="h-4 w-4" aria-hidden="true" />
                }
              >
                Lưu phản hồi
              </Button>
            </div>
          </form>
        )}
      </ModalDialog>

      {toast && (
        <Toast
          message={toast.message}
          variant={toast.variant}
          onClose={() => setToast(null)}
        />
      )}
    </div>
  );
}
