# Phase 3.5 – Integrated UAT Implementation Report

- **Project**: FC HĐH Gò Nổi tại TP.HCM
- **Worktree**: `D:\Test1\QuanLyDoiBong-worktrees\phase-3.5-integrated-uat`
- **Branch**: `feat/phase-3.5-integrated-uat` → `integration/phase-3-premium-uiux`
- **Base Commit**: `b40974251d48235d65389aaddb21c4310eff65ab`

---

## 1. Workstream B — Revalidated UX & Accessibility Polish
Đã kiểm tra trực tiếp từng hạng mục trên codebase hiện tại (tránh áp dụng lại những điểm đã được đóng ở Phase 3.1–3.4):
- **Đã có sẵn từ Phase 3.1–3.4**:
  - Public mobile drawer (`PublicGuestPortal.tsx` + `GuestHeaderNav.tsx`) dùng `useDialogA11y` (focus trap, Escape, focus restoration).
  - `MatchdayRosterPoster.tsx` dùng `<dialog>` + `useDialogA11y` và giữ nguyên export-safe hex colors.
  - `/cau-thu/[id]` (`src/app/cau-thu/[id]/page.tsx`) not-found đã có `skip-link` và `<main id="main-content" tabIndex={-1}>`.
  - `globals.css` đã có `@media (prefers-reduced-motion: reduce)` và các token/bo góc 8–12px chuẩn hóa.
- **Đã bổ sung trong Phase 3.5**:
  - Nâng các touch targets lên tối thiểu `44px` (`min-h-11` trên mobile, giữ `md:min-h-9`/`md:min-h-10` trên desktop) cho các nút/nhãn còn sót ở `PlayerPersonalTab.tsx` (`L392, L404`), `ClubPostsTab.tsx` (`L413, L605, L638, L717, L737, L838`), và `SponsorsTab.tsx` (`L503, L538, L590`).
  - Khắc phục triệt để 5 vị trí `text-slate-500` → `text-slate-600` trong `FeedbackCenterTab.tsx` (được phát hiện bởi axe-core WCAG 2.2 AA tại `1440px` trên nền `bg-navy-600/5`).

---

## 2. Workstream C — Authenticated Feedback Center
- **Database (`src/lib/db.ts`)**:
  - Thêm bảng `player_feedback` và 2 index (`idx_player_feedback_player_created`, `idx_player_feedback_status_created`) theo cơ chế additive, idempotent trong `initSchema()` và `ensureFeedbackTableReady()`.
- **Domain & Validation (`src/lib/feedback.ts`)**:
  - 6 danh mục: `bug`, `ui`, `schedule_rsvp`, `profile`, `finance_workflow`, `feature`.
  - 5 trạng thái: `new`, `reviewing`, `replied`, `resolved`, `closed`.
  - `sanitizePagePath()`: loại bỏ origin/query/hash, chặn `javascript:`/`data:`/`vbscript:`, giới hạn 120 ký tự.
  - `validateCreateFeedbackInput()` & `validateManagerUpdateInput()` kiểm soát độ dài và kiểu dữ liệu chặt chẽ.
- **API (`src/app/api/feedback/route.ts`)**:
  - Tách riêng hoàn toàn khỏi `/api/team`, đặt `Cache-Control: no-store, no-cache, must-revalidate`.
  - `GET`: `requirePlayerSession`; Player chỉ đọc feedback của `session.playerId` (`403` nếu query `playerId`/`id` của người khác); Manager đọc tất cả kèm filter `category`/`status` và `summary` (`total`, `unresolved`, `completed`), chỉ trả thông tin cầu thủ công khai (`full_name`, `short_name`, `jersey_number`, `position`), tuyệt đối không trả `phone`, `pin_code`, `notes`, `username` hay IP/user-agent.
  - `POST`: `verifyCsrfOrigin` (`403`), `requirePlayerSession` (`401`), rate limiting (`evaluateAnalyticsEventRateLimit`, `429`/`503`), dùng `session.playerId` từ server (bỏ qua `playerId` client gửi).
  - `PATCH`: `verifyCsrfOrigin` (`403`), `requireManagerSession` (`401` Guest, `403` Player), ghi `recordAuditLog` (`action: "feedback_manager_update"`).
  - Không bật upload ảnh/screenshot (tuân thủ điều kiện an toàn media riêng tư).
- **UI (`src/components/FeedbackCenterTab.tsx` & `TeamManagerApp.tsx`)**:
  - Sử dụng các primitive Design System (`Card`, `FormField`, `Input`, `Select`, `Textarea`, `Button`, `Badge`, `StatCard`, `FilterBar`, `ModalDialog`, `Toast`, `LoadingState`, `EmptyState`, `ErrorState`).
  - Hỗ trợ đầy đủ cho Player (`Góp Ý & Báo Lỗi`) và Manager (`Hộp Thư Góp Ý` + `Góp ý cá nhân`).

---

## 3. Workstream D — UAT, Security Testing & Deliverables
- **Vitest (`src/lib/feedbackPhase35.test.ts`)**: 4/4 tests pass (validation, sanitization, auth 401, RBAC 403, IDOR 403, CSRF 403, DTO PII exclusion, audit log, rate limit 429).
- **Playwright UAT (`tests/e2e/phase35-integrated-uat.spec.ts`)**: 3/3 tests pass trên QA SQLite cô lập (`os.tmpdir()`):
  1. `/cau-thu/999999` not-found accessibility, skip-link, touch targets, 0 overflow.
  2. Luồng đầy đủ `qaplayer1` (Login → Schedule RSVP → Feedback Center empty/error/submit) → `qamanager` (Inbox filter → Reply + Status update, 0 PII leak) → `qaplayer1` (đọc phản hồi Manager) ở cả `390px` và `1440px` với 0 vi phạm axe WCAG 2.2 AA.
  3. Negative security & RBAC tests (Guest `401`, Player `PATCH` `403`, CSRF `403`, bad payload `400`, cross-player `qaplayer2` isolation `403`).
- **Tài liệu bàn giao trong `docs/`**:
  - `docs/phase-3-integrated-acceptance-report.md`
  - `docs/phase-3.5-implementation-report.md`
  - `docs/player-quick-start-vi.md`
  - `docs/manager-feedback-workflow-vi.md`
  - `docs/staging-release-runbook.md`
