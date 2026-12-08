# Phase 3.5.1 – Environment Hardening Report

- **Project**: FC HĐH Gò Nổi tại TP.HCM
- **Worktree**: `D:\Test1\QuanLyDoiBong-worktrees\phase-3.5-integrated-uat`
- **Branch**: `feat/phase-3.5-integrated-uat` (PR #31 → `integration/phase-3-premium-uiux`)
- **Previous Commit**: `b5c559e`

---

## 1. Tóm tắt triển khai (Task A & Task B)

### Task A — Analytics Actor Secret Derivation (`src/lib/analytics/productEvents.ts`)
- `getActorHashSecret(env)`:
  - Ưu tiên `ANALYTICS_ACTOR_SECRET` nếu đã cấu hình (`>= 32` ký tự).
  - Nếu chưa đặt hoặc rỗng, tự động suy xuất khóa HMAC-SHA256 từ `getAuthSecret(env)` với domain separation `fc-hdhgonoi:analytics-actor:v1` (64 hex chars).
  - Preview dùng Preview `AUTH_SECRET`; Production dùng Production `APP_SECRET`/`AUTH_SECRET`.
  - Fail closed (`AnalyticsSecretError`) nếu `ANALYTICS_ACTOR_SECRET` ngắn hơn 32 ký tự hoặc nếu root secret ở Preview/Production thiếu/không hợp lệ/nằm trong danh sách cấm.
  - Không phát sinh thêm biến môi trường mới và không tạo circular import (`auth.ts` không import từ `analytics/*`).

### Task B — Redis Namespace Isolation (`src/lib/rateLimitNamespace.ts`, `src/lib/analytics/rateLimit.ts`, `src/lib/authRateLimit.ts`)
- Tạo `src/lib/rateLimitNamespace.ts` chỉ dùng `VERCEL_ENV` và `VERCEL_GIT_COMMIT_REF`:
  - **Production (`VERCEL_ENV=production`)**: giữ nguyên tuyệt đối prefix cũ (`fcgn:rl:ae`, `fcgn:auth:acct`, `fcgn:auth:pair`, `fcgn:auth:ip`).
  - **Preview (`VERCEL_ENV=preview`)**: tự động gắn `:pv:<12-hex-sha256(VERCEL_GIT_COMMIT_REF)>` và đưa namespace vào cache key của cả `analytics/rateLimit.ts` và `authRateLimit.ts` để các nhánh Preview khác nhau không dùng chung counter và không chạm vào key của Production.

---

## 2. Xác minh Vercel Environment (Task D — Không in giá trị secrets)
Kiểm tra qua `vercel env ls` trên project `fchdhg-o-noi/fchdhgonoi`:
- `TURSO_DATABASE_URL` & `TURSO_AUTH_TOKEN`: có bản ghi riêng cho `Preview` (`2d ago`) và bản ghi riêng cho `Production` (`22d ago`). *(Lưu ý: `vercel env ls` ẩn giá trị Secret nên không đối chiếu nội dung connection string trực tiếp nhằm bảo vệ thông tin nhạy cảm; xác nhận Preview dùng bản ghi riêng khác Production và không sửa bất kỳ bản ghi Production nào).*
- `UPSTASH_REDIS_REST_URL` & `UPSTASH_REDIS_REST_TOKEN`: dùng chung 1 Upstash free-tier (`Production, Preview`, `11d ago`), nay đã được cô lập logic theo namespace.
- `AUTH_SECRET`: có bản ghi riêng cho `Preview` và `Production`, cộng `APP_SECRET` (`Production`).

---

## 3. Tài liệu & Kiểm thử (Task C, E, F)
- Đã cập nhật [docs/staging-release-runbook.md](file:///D:/Test1/QuanLyDoiBong-worktrees/phase-3.5-integrated-uat/docs/staging-release-runbook.md) (Mục `2.1 Kiến trúc cô lập môi trường`).
- Bổ sung [src/lib/environmentHardeningPhase351.test.ts](file:///D:/Test1/QuanLyDoiBong-worktrees/phase-3.5-integrated-uat/src/lib/environmentHardeningPhase351.test.ts) (9 tests) và cập nhật regression test ở `workstreamA.test.ts` & `authPhase5A.test.ts`:
  - `npm test -- --maxWorkers=1`: **PASS** — **45 test files passed (45), 364 tests passed (364)**
  - `npm run lint`: **PASS** — 0 errors
  - `npx tsc --noEmit`: **PASS** — 0 errors
  - `npm run build`: **PASS** — 16 routes compiled
  - `PLAYWRIGHT_USE_NEXT_START=true npm run test:e2e`: **PASS** — **20/20 passed**
  - `data/gonoifc.sqlite` SHA256: **NGUYÊN VẸN** (`A3D978C260BFB31D74BD81EC3C347825F872398345970CFFFEB0D44A23215590`)

---

## 4. Rủi ro tồn đọng & Yêu cầu UAT còn lại
- **Rủi ro tồn đọng**: Dùng chung 1 free-tier Upstash Redis đồng nghĩa nếu Preview phát sinh lưu lượng cực lớn sẽ chia sẻ quota lệnh/ngày với Production; khi cần tách vật lý chỉ cần thêm `UPSTASH_*` riêng cho Preview trên Vercel.
- **Yêu cầu UAT còn lại**: Sau khi push commit lên PR #31, cần xác nhận GitHub Actions CI (Node `22.23.5`, Playwright Linux & Windows) và Vercel Staging Preview deploy xanh, sau đó thực hiện UAT thực tế trên URL Preview (Player RSVP + Feedback → Manager Inbox Reply → Player đọc phản hồi).
