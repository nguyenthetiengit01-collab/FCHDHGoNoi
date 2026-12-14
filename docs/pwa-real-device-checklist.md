# Nghiệm thu PWA và đổi PIN — FC HĐH Gò Nổi tại TP.HCM

**Ngày 14/12/2026 · `c924502` · 12/13 tiêu chí đạt.** Người nghiệm thu xác nhận A1–A4 và I1–I4 trên Production, P1–P4 trên Preview Staging. Xem [biên bản sau PR #46](./post-pr-46-acceptance.md) để phân biệt kết quả thủ công với kiểm thử tự động.

**A5 chờ phiên bản có service worker mới.** Giữ bản đã cài trên Android. Trước khi cập nhật, mở thêm một tab và nhập nháp dữ liệu giả. Kiểm tra thông báo, cập nhật đúng tab và xác nhận tab còn lại giữ nguyên bản nháp. Ghi phiên bản trước và sau, thiết bị, trình duyệt và kết quả. Nếu chưa có bản chờ cập nhật, tiếp tục để trống A5.

Tài liệu phân biệt rõ **kiểm thử tự động (Playwright/Vitest)** và **kiểm thử thủ công trên thiết bị thật** (Android Chrome & iOS Safari) cho `https://fchdhgonoi.vercel.app/`.

---

## 1. Phạm Vi Đã Kiểm Chứng Tự Động (Playwright + Vitest)
- [x] `GET /manifest.webmanifest` trả HTTP `200`, `display: "standalone"`, `theme_color: "#040e1a"`.
- [x] 4 icons (`/icons/icon-192.png`, `icon-512.png`, `icon-maskable-512.png`, `apple-touch-icon.png`) trả HTTP `200`.
- [x] `GET /sw.js` trả HTTP `200`, đăng ký thành công trên Production ở scope `/` trạng thái `activated`.
- [x] `CacheStorage` trên Production không chứa `/api/team` hay `/api/public/financial-report`.
- [x] Offline fallback `/offline` hiển thị khi ngắt mạng trong Playwright và điều hướng tới `/hoat-dong`.

---

### Kiểm tra bản tích hợp trên máy phát triển

Chạy `npm run test:e2e -- pwa-offline.spec.ts force-must-change-pin.spec.ts` để kiểm tra nhanh. Chạy toàn bộ Playwright trên mã nguồn ổn định sau khi kết thúc build và Vitest để tránh Next.js tải lại trang giữa thao tác.

- Chromium ở 360 và 390 px dùng service worker thật. Lần cài đầu giữ nguyên trang, không xoá cache khác và không lưu phản hồi API. Khi mất mạng, truy cập trang hoạt động phải hiện trang ngoại tuyến. Khi có mạng, chọn **Thử tải lại** phải trở về đúng trang hoạt động.
- Bài cập nhật dùng URL script thử nghiệm trên localhost. Chỉ tab chọn **Cập nhật** mới được tải lại. Khi nghiệm thu bằng máy thật, mở thêm một tab có dữ liệu nhập dở để kiểm tra tab đó không tự tải lại.
- Vitest kiểm tra kích thước PNG và xử lý khi cài trang ngoại tuyến thất bại. Kết quả này không xác nhận hình dạng biểu tượng trên launcher thật.

## 2. Checklist Thiết Bị Thật — Android (Chrome)
*Mở `https://fchdhgonoi.vercel.app/` trên Chrome Android mới nhất:*

- [x] **A1** · **Cài đặt (Installability)**: Banner cài đặt PWA hoặc menu Chrome hiển thị tùy chọn **"Install app" / "Cài đặt ứng dụng"**.
- [x] **A2** · **Icon & Maskable**: Biểu tượng FC HĐH Gò Nổi hiển thị tròn/bo góc đúng safe-zone trên launcher Android (không bị cắt viền logo).
- [x] **A3** · **Chế độ Standalone**: Mở từ màn hình chính không còn thanh URL trình duyệt, thanh trạng thái dùng màu `#040e1a`.
- [x] **A4** · **Chế độ Offline**: Bật chế độ Máy bay → mở lại app hoặc chuyển trang bất kỳ → hiển thị trang **"BẠN ĐANG NGOẠI TUYẾN"** và liên kết **"THỬ TẢI LẠI"** hoạt động khi bật mạng lại.
- [ ] **A5** · **Cập nhật phiên bản mới**: Khi có bản SW mới ở trạng thái `waiting`, thông báo nằm phía trên thanh điều hướng, không che nút và chỉ tải lại khi bấm **Cập nhật**.

---

## 3. Checklist Thiết Bị Thật — iOS (Safari)
*Mở `https://fchdhgonoi.vercel.app/` trên Safari iOS:*

- [x] **I1** · **Add to Home Screen**: Bấm nút Chia sẻ (Share) → **"Thêm vào MH chính" (Add to Home Screen)** hiển thị đúng tên **"FC Gò Nổi"** và icon `apple-touch-icon.png` (`180×180`).
- [x] **I2** · **Chế độ Standalone**: Mở từ màn hình chính chạy full-screen (`apple-mobile-web-app-capable`), status bar `black-translucent` đọc rõ chữ.
- [x] **I3** · **Điều hướng & Chạm**: Toàn bộ nút, menu, form đăng nhập và bảng báo cáo tài chính thao tác mượt, không bị che khuất bởi notch/home indicator.
- [x] **I4** · **Chế độ Offline**: Bật chế độ Máy bay → điều hướng trang → hiển thị trang fallback `/offline` và khôi phục bình thường khi có mạng.

---

## 4. Đổi PIN bắt buộc trên Preview Staging

Dùng tài khoản QA được phép thử trên đúng môi trường. Không lưu PIN, mã phiên hay ảnh chứa thông tin cá nhân trong biên bản.

- [x] **P1** · Tài khoản đang buộc đổi PIN chỉ vào được biểu mẫu hoặc đăng xuất. Tải lại vẫn bị khoá.
- [x] **P2** · Khi mở bàn phím, cuộn được đến nút lưu và đọc được báo lỗi. PIN trùng mã hiện tại bị từ chối.
- [x] **P3** · Ngắt mạng trước khi gửi. Tài khoản vẫn bị khoá. Kết nối lại và thử lại với mã mới, xác nhận chỉ mở khoá sau khi lưu thành công.
- [x] **P4** · Đăng xuất, đăng nhập lại bằng mã mới và kiểm tra không còn yêu cầu đổi PIN.

Ở các lần kiểm tra tiếp theo, ghi rõ môi trường, commit, thiết bị, phiên bản hệ điều hành, trình duyệt, kết quả và bước gặp lỗi. Chỉ đánh dấu mục đã trực tiếp kiểm tra.
