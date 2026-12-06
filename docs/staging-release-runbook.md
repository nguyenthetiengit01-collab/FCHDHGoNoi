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
| `UPSTASH_REDIS_REST_URL` & `UPSTASH_REDIS_REST_TOKEN` | Dùng chung 1 Upstash Redis free-tier hiện có cho Production & Preview (tách biệt logic qua namespace prefix theo `VERCEL_ENV` + `VERCEL_GIT_COMMIT_REF`) |
| `ANALYTICS_ENABLED` | `true` hoặc `false` tùy cấu hình Staging (`getActorHashSecret()` tự suy xuất khóa HMAC từ `AUTH_SECRET` nếu không đặt `ANALYTICS_ACTOR_SECRET`) |
| `VERCEL_ENV` | `preview` (tự động bởi Vercel) |

---

## 2.1 Kiến trúc cô lập môi trường (Phase 3.5.1 Environment Hardening)

- **Single Free-Tier Upstash Database & Key Namespaces**:
  - Production và Preview dùng chung 1 instance Upstash Redis free-tier mà không cần tạo database mới hay thêm biến môi trường mới.
  - `src/lib/rateLimitNamespace.ts` sử dụng `VERCEL_ENV` và `VERCEL_GIT_COMMIT_REF`:
    - **Production (`VERCEL_ENV=production`)**: giữ nguyên tuyệt đối prefix cũ (`fcgn:rl:ae`, `fcgn:auth:acct`, `fcgn:auth:pair`, `fcgn:auth:ip`) để không làm đứt counter hiện hành.
    - **Preview (`VERCEL_ENV=preview`)**: tự động gắn hậu tố `:pv:<12-hex-sha256(VERCEL_GIT_COMMIT_REF)>` và đưa vào cache key của Redis driver, bảo đảm các nhánh Preview khác nhau không bao giờ dùng chung bộ đếm và không chạm vào key của Production.
- **HMAC Key Derivation từ Auth Secret hiện hữu**:
  - `getActorHashSecret()` (`src/lib/analytics/productEvents.ts`) ưu tiên `ANALYTICS_ACTOR_SECRET` nếu đã cấu hình (`>= 32` ký tự); nếu chưa đặt, tự động suy xuất khóa HMAC-SHA256 chuyên biệt từ `getAuthSecret(env)` với chuỗi tách miền (`domain separation`) `fc-hdhgonoi:analytics-actor:v1`.
  - Nhờ đó Preview dùng Preview `AUTH_SECRET` và Production dùng Production `APP_SECRET`/`AUTH_SECRET`, không phát sinh lỗi `503` khi thiếu `ANALYTICS_ACTOR_SECRET` và vẫn fail-closed nếu root secret bị thiếu hoặc không đạt độ dài tối thiểu.
- **Logical vs Physical Isolation**:
  - **Tách vật lý (Physical isolation)**: Turso Database (`TURSO_DATABASE_URL` / `TURSO_AUTH_TOKEN`) và Root Secret (`AUTH_SECRET` / `APP_SECRET`) có bản ghi riêng cho Preview (Staging) và Production trên Vercel.
  - **Tách logic (Logical isolation)**: Upstash Redis dùng chung 1 cluster free-tier và phân tách namespace theo `:pv:<branchHash>`.
- **Rủi ro tồn đọng & Lộ trình nâng cấp**:
  - *Rủi ro tồn đọng*: Vì dùng chung 1 cluster Upstash free-tier, lưu lượng thử nghiệm quá lớn trên Preview có thể tiêu thụ chung hạn mức lệnh/ngày của free-tier.
  - *Hướng nâng cấp tương lai*: Khi lưu lượng UAT hoặc Production tăng cao, chỉ cần gán `UPSTASH_REDIS_REST_URL` / `UPSTASH_REDIS_REST_TOKEN` riêng cho Preview trên Vercel (không cần sửa code).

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
