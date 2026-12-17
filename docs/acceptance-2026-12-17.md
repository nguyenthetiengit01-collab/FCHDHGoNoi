# FC HĐH Gò Nổi tại TP.HCM — Nghiệm thu 3.5 ngày 17/12/2026

## Phạm vi

Kiểm tra bản làm việc trên nhánh `main`, nền `e655071`, gồm 55 tệp đã sửa và 19 mục chưa được Git theo dõi trước khi lập báo cáo. Mã của riêng commit này chưa chứa đủ thay đổi. Không ghi vào Turso thật, không phát hành lên Vercel.

## Kết quả cục bộ

| Hạng mục | Kết quả |
| --- | --- |
| Vitest, một worker | 435/435 trong 55 tệp trên cả Node 22.23.5 và 24.12.0 |
| Playwright, Node 24.12.0 | 67/67 đạt trong 12,2 phút. Luồng khách, cầu thủ, quản lý, bắt buộc đổi PIN, RSVP, thu chi, hồ sơ, thư viện ảnh, PWA, bố cục và kiểm tra tiếp cận tự động |
| TypeScript và ESLint | Đạt kiểm tra kiểu trên Node 22.23.5 và lint trên Node 24.12.0 |
| Next.js 15.5.29 | Build Node 22.23.5 thành công, tạo 16/16 trang tĩnh |
| Kiểm tra đóng gói | 34 manifest, không có tham chiếu khớp danh sách tệp riêng tư của scripts/check-build-traces.mjs |
| Trang chủ trong Chromium | Một lần đo LCP 2.332 ms và CLS 0 trong môi trường thử nghiệm. Không đại diện cho người dùng thật. |

Playwright dùng Chromium trên Windows, Next.js dev, SQLite tạm và tài khoản giả lập. Lần đầu cấu hình có biến Turso giả nên bộ QA từ chối khởi tạo và 7 kiểm thử Vitest không đạt. Đã bỏ biến này khi chạy lại. Build dùng bản sao mã nguồn, ảnh WebP sẵn có, thư mục tạm riêng và bản sao dữ liệu QA qua libSQL file. Next.js cảnh báo nhiều lockfile do bản sao nằm dưới thư mục dự án. Chưa kiểm tra cài đặt sạch bằng npm ci.

Sau khi chạy xong 67 bài, Windows giữ khóa SQLite. Đã dừng các tiến trình máy chủ QA còn chạy, xác nhận Playwright kết thúc với trạng thái passed và dọn dữ liệu thử. Cần theo dõi việc dừng máy chủ trên CI Windows.

## Kiểm tra bản build chạy bằng next start

| Yêu cầu GET | Kết quả quan sát |
| --- | --- |
| /, /hoat-dong, /nha-tai-tro, /bao-cao-tai-chinh, /cau-chuyen-go-noi | HTTP 200 |
| /api/health | HTTP 200 và cơ sở dữ liệu thử nghiệm kết nối được |
| /api/team | HTTP 200, 4 hồ sơ, không có giá trị SĐT, PIN, tên đăng nhập hay số tài khoản trong các trường đã kiểm tra |
| /api/public/activities, /api/public/sponsors, /api/auth | HTTP 200 |
| /api/export, /api/audit-logs | HTTP 401 khi chưa đăng nhập |

## Việc cần hoàn tất trước khi phát hành

1. Chốt mã nguồn và kiểm tra diff. Đưa vào bản phát hành các tệp mới cần thiết trong src, tests/e2e và scripts/migrations, đặc biệt là `src/app/api/public/sponsors/route.ts`, `src/components/ClubLogo.tsx`, `src/lib/media/galleryUpload.ts` và `src/lib/seasonStats.ts`. Loại log, tệp diff, tài liệu nháp, script tạm, bí mật và dữ liệu cá nhân khỏi gói phát hành.
2. Chạy CI trên commit đã chốt với Node 22.23.5, npm ci, Vitest một worker, lint, TypeScript, build, kiểm tra manifest và Playwright. Đối chiếu kết quả với bản làm việc.
3. Theo [quy trình staging](staging-release-runbook.md), dùng Turso và AUTH_SECRET riêng. Xác minh cấu hình Upstash, Blob và analytics theo tính năng bật. Kiểm tra tải ảnh thật trên staging, lưu và tải lại hồ sơ, RSVP, xác nhận ra sân, thu quỹ, xuất báo cáo và đối soát số dư bằng tài khoản thử nghiệm.
4. Trước khi thay đổi dữ liệu, xác nhận bản sao lưu có thể phục hồi trên cơ sở dữ liệu tách biệt. Đối chiếu schema và các chỉ mục trong `scripts/migrations/phase33-query-indexes.sql`. Ghi lại mã bản triển khai ổn định và người phụ trách khôi phục.
5. Sau khi được duyệt triển khai, kiểm tra lại health, đăng nhập, phân quyền và số dư. Nếu lỗi quyền truy cập, dữ liệu hoặc ghi trùng, tạm ngừng ghi, chuyển về bản ổn định và đối soát các giao dịch mới trước khi quyết định khôi phục dữ liệu.
