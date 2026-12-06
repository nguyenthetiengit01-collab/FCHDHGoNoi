# Staging Release Runbook — Phase 3 Integration & Phase 3.5 UAT

## 1. Mục tiêu & Phạm vi
Runbook này quy định quy trình triển khai bản **Staging UAT** (Vercel Preview / Staging environment) từ nhánh `integration/phase-3-premium-uiux` cho cầu thủ và Ban Quản Lý FC HĐH Gò Nổi tại TP.HCM dùng thử và gửi góp ý.

> [!CAUTION]
> **TUYỆT ĐỐI KHÔNG** kết nối Staging/Preview vào Turso Production, **KHÔNG** dùng chung `AUTH_SECRET` với Production, và **KHÔNG** sử dụng `data/gonoifc.sqlite` làm database vận hành cho Preview/Staging.

---

## 2. Yêu cầu biến môi trường Staging (Vercel Preview)
Đảm bảo các biến môi trường sau được cấu hình **riêng biệt** cho môi trường **Preview / Staging**:

| Biến môi trường | Yêu cầu bắt buộc |
| --- | --- |
| `TURSO_DATABASE_URL` | URL tới **Staging Turso database riêng** (tuyệt đối khác Production) |
| `TURSO_AUTH_TOKEN` | Token có quyền đọc/ghi của **Staging Turso database** |
| `AUTH_SECRET` | Chuỗi bí mật ngẫu nhiên ≥ 32 ký tự, **khác hoàn toàn Production** |
| `UPSTASH_REDIS_REST_URL` & `UPSTASH_REDIS_REST_TOKEN` | Redis riêng cho Staging (bắt buộc cho rate limiter fail-closed trên môi trường deploy) |
| `ANALYTICS_ENABLED` | `true` hoặc `false` tùy cấu hình Staging (nếu `true`, cần `ANALYTICS_IP_HASH_SECRET` riêng) |
| `VERCEL_ENV` | `preview` (tự động bởi Vercel) |

---

## 3. Quy trình Schema & Dữ liệu Staging
1. Kiểm tra `src/lib/db.ts` có `player_feedback` và `ensureFeedbackTableReady()` (tự động tạo bảng & index idempotent khi API `/api/feedback` được gọi lần đầu, hoặc chạy qua `initSchema`).
2. Dữ liệu cầu thủ trên Staging phải sử dụng **tài khoản thử nghiệm hoặc dữ liệu đã làm sạch PII** (PIN thử nghiệm riêng, không copy mật khẩu/PIN/dữ liệu tài chính thật từ Production).

---

## 4. Kiểm tra Pre-Release Quality Gates
Trước khi mở UAT cho cầu thủ:
1. `npm ci`
2. `npm test -- --maxWorkers=1` (toàn bộ Vitest pass)
3. `npm run lint` (0 errors)
4. `npx tsc --noEmit` (0 errors)
5. `npm run build` (build thành công toàn bộ routes)
6. `PLAYWRIGHT_USE_NEXT_START=true npm run test:e2e` (chạy trên QA SQLite cô lập trong `os.tmpdir()`)
7. Xác nhận GitHub Actions CI (`Quality Gates (Node 22.23.5)`, `Playwright Visual & Accessibility QA (Linux)`, `Playwright Visual & Accessibility QA (Windows)`) đều xanh trên PR hướng vào `integration/phase-3-premium-uiux`.

---

## 5. Smoke Test sau khi Preview Deploy lên Staging
1. Mở URL Preview, xác nhận Guest Portal hiển thị chuẩn và không lộ SĐT/PIN/ghi chú riêng tư.
2. Đăng nhập bằng tài khoản **Player UAT**:
   - Kiểm tra **Lịch & Điểm danh RSVP** (bấm Có Mặt / Báo Vắng).
   - Mở **Góp Ý & Báo Lỗi**, gửi 1 góp ý thử nghiệm, xác nhận trạng thái `Mới tiếp nhận`.
3. Đăng nhập bằng tài khoản **Manager UAT**:
   - Mở **Hộp Thư Góp Ý**, kiểm tra đếm `Chưa xử lý`, lọc danh mục, trả lời và chuyển trạng thái sang `Đã phản hồi` / `Đã xử lý`.
4. Đăng nhập lại **Player UAT** xác nhận thấy nội dung phản hồi của Quản lý.
5. Kiểm tra RBAC: Player gọi `PATCH /api/feedback` hoặc `GET /api/feedback?playerId=<other>` phải nhận `HTTP 403`.

---

## 6. Rollback / Tạm dừng UAT
- Nếu phát hiện sự cố nghiêm trọng trên Staging, thu hồi URL Preview hoặc revert commit trên `integration/phase-3-premium-uiux`. Không ảnh hưởng tới `main` và Production.
