# Analytics Operations Runbook

## 1. Biến môi trường bắt buộc (Chỉ nêu tên biến)
- `ANALYTICS_ENABLED`: Mặc định **`false`** (tắt). Chỉ bật `true` trên Staging hoặc Production sau khi đã chạy migration `phase4-analytics-v1.mjs` thành công và cấu hình đủ các biến bảo mật bên dưới.
- `ANALYTICS_ACTOR_SECRET`: Khóa riêng để băm `actor_key_hash` và khóa giới hạn tần suất. Nếu có giá trị sau khi bỏ khoảng trắng ở hai đầu, khóa phải có ít nhất **32 ký tự**. Khi bỏ trống, hệ thống dẫn xuất khóa riêng bằng HMAC-SHA256 với nhãn `fc-hdhgonoi:analytics-actor:v1` từ khóa xác thực hợp lệ do `getAuthSecret` chọn. Trên Preview, thứ tự là `PREVIEW_AUTH_SECRET`, `APP_SECRET`, `AUTH_SECRET`, `NEXTAUTH_SECRET`, `SESSION_SECRET`. Trên Production áp dụng thứ tự này từ `APP_SECRET`. Với Analytics đang bật, khóa riêng quá ngắn hoặc khóa xác thực dùng để dẫn xuất không hợp lệ khiến `POST /api/analytics/events` trả HTTP 503 và không ghi dữ liệu.
- `UPSTASH_REDIS_REST_URL` & `UPSTASH_REDIS_REST_TOKEN` (**Bắt buộc khi `ANALYTICS_ENABLED=true`**): Kết nối Upstash Redis cho shared atomic sliding-window rate limiting (`60` requests / `60` giây / identity đã băm HMAC). Nếu thiếu cấu hình khi `ANALYTICS_ENABLED=true`, hệ thống **fail-closed HTTP 503**.
- `CRON_SECRET` (**Bắt buộc cho Cron endpoint**, tối thiểu **16 ký tự**): Bearer token dùng để xác thực `GET /api/cron/analytics-cleanup`.

## 2. Chế độ Degraded Mode của Rate Limiter
- Khi Upstash Redis đã cấu hình hợp lệ nhưng gặp timeout (`1,500 ms`) hoặc lỗi kết nối tạm thời:
  - Hệ thống phát log cảnh báo `event=analytics_rate_limit_degraded` (không chứa IP, `playerId` hay secret).
  - Kích hoạt emergency in-memory fallback cục bộ với ngưỡng chặt hơn (`20` requests / `60` giây, tối đa `1,000` bucket, tự dọn key hết hạn).
  - **Lưu ý giới hạn**: Degraded fallback **không** cung cấp rate limiting phân tán xuyên serverless instances và chỉ là lớp bảo vệ khẩn cấp tạm thời.

## 3. Chạy Migration An Toàn (Staging trước, Production sau)

- Trước khi chạy lệnh, đối chiếu đích của `TURSO_DATABASE_URL` và quyền của `TURSO_AUTH_TOKEN` trên đúng nhánh Vercel Preview với đích migration. CLI Staging lấy đích từ `TURSO_STAGING_DATABASE_URL` và `TURSO_STAGING_AUTH_TOKEN`, với tên DB đích trong allowlist là `fchdhgonoi-staging-restore`. Giữ kín URL và token khi ghi nhận kết quả.
- Trước khi bật Analytics, kiểm tra bản ghi phiên bản trong `schema_migrations` và các bảng Analytics trên cùng DB mà Preview sẽ dùng. Xác minh cấu hình khóa băm và Upstash cho Preview.

```bash
# 1. Dry-run kiểm tra trên Staging
node scripts/migrations/phase4-analytics-v1.mjs --env staging --dry-run

# 2. Thực thi Migration trên Staging
node scripts/migrations/phase4-analytics-v1.mjs --env staging

# 3. Kiểm tra lại (idempotent — lần 2 phải báo insertedBaselines: 0)
node scripts/migrations/phase4-analytics-v1.mjs --env staging
```

## 4. Dọn dẹp Raw Events Quá Hạn (90 ngày, Batching)
- Chỉ xóa `product_analytics_events` quá hạn `90` ngày (UTC ISO cutoff), tối đa `5,000` dòng/batch (tối đa `10` batch hoặc `8,000 ms` mỗi lần chạy); giữ nguyên `product_analytics_daily`, `product_analytics_monthly_actors`, `player_lifecycle_events` và toàn bộ bảng nghiệp vụ.
- Báo cáo rõ `partial: true` và `remainingEligible > 0` nếu còn dữ liệu quá hạn chưa xóa hết trong 1 lần gọi.
```bash
# Staging
node scripts/analytics-cleanup.mjs --env staging --days 90 --dry-run
node scripts/analytics-cleanup.mjs --env staging --days 90

# Production CLI (bắt buộc --confirm-production và target allowlist)
node scripts/analytics-cleanup.mjs --env production --confirm-production --days 90 --dry-run
node scripts/analytics-cleanup.mjs --env production --confirm-production --days 90
```

## 5. Protected Cron Endpoint (`GET /api/cron/analytics-cleanup`)
- Chỉ chấp nhận `GET` với header `Authorization: Bearer <CRON_SECRET>` (so sánh constant-time).
- Bắt buộc `VERCEL_ENV=production` và xác thực đích Production DB (`TURSO_DATABASE_URL` / `TURSO_AUTH_TOKEN`) do server kiểm soát; từ chối mọi URL do caller truyền vào và trả `Cache-Control: no-store`.
- Vercel Cron gọi endpoint hằng ngày theo lịch `0 20 * * *` (20 giờ UTC, khoảng 3 giờ sáng hôm sau tại Việt Nam). Chỉ xóa sự kiện thô quá 90 ngày. Giữ lại số liệu tổng hợp và lịch sử thành viên.
- Sau mỗi lần triển khai Production, kiểm tra lịch trong Vercel Cron Jobs. Theo dõi `analytics_cleanup_completed` và `analytics_cleanup_failed`. Khi cần tạm dừng dọn dữ liệu, tắt lịch Cron riêng. Cờ `ANALYTICS_ENABLED` chỉ điều khiển báo cáo và ghi nhận sự kiện.

## 6. Rollback / Xử lý sự cố
1. **Tắt khẩn cấp**: Đặt `ANALYTICS_ENABLED=false` trên Vercel Dashboard và Redeploy. Website chính, điểm danh và thu quỹ vẫn hoạt động bình thường.
2. **Schema**: Migration mang tính additive (chỉ thêm cột nullable và bảng mới). Nếu cần sửa schema, dùng forward-fix migration mới; không drop cột hoặc xóa dữ liệu tài chính/lịch sử.

## 7. Kiểm tra thí điểm trên Staging

1. Kiểm tra `GET /api/analytics` bằng tài khoản Player và Manager. Máy chủ đối chiếu phiên với tài khoản hiện tại trong DB. Phiên không hợp lệ hoặc bị thu hồi trả 401. Tài khoản đang bắt buộc đổi PIN trả 403 với mã `PIN_CHANGE_REQUIRED`. Quyền Manager cần khớp giữa phiên và DB.
2. Với Player, mở giao diện điểm danh ở tab Lịch và tab Cá nhân, rồi lưu một phản hồi thành công. Kiểm tra hai sự kiện `rsvp_flow_open` và `rsvp_submit_success` trong thống kê. Lượt lưu thất bại không phát sự kiện thành công. Mỗi sự kiện RSVP chỉ gửi tuyến `/workspace` cùng UUID sự kiện.
3. Với Guest, kiểm tra vẫn có thể ghi nhận lượt xem công khai. Sự kiện RSVP chỉ được ghi cho phiên Player đã đối chiếu với DB. Khi đọc chỉ số RSVP, đối chiếu số lượt mở và lưu theo kỳ báo cáo. Một Player có thể có nhiều lượt.
