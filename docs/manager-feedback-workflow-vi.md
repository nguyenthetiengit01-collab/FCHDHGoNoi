# Quy Trình Xử Lý Hộp Thư Góp Ý — Ban Quản Lý CLB

Hướng dẫn dành cho Ban Quản Lý / Thủ Quỹ khi tiếp nhận, phân loại, phản hồi và theo dõi góp ý của cầu thủ trên hệ thống.

---

## 1. Truy cập Hộp Thư Góp Ý
1. Đăng nhập bằng tài khoản **Ban Quản Lý** (`access_role = manager`).
2. Trên máy tính: chọn tab **Hộp Thư Góp Ý** trên thanh điều hướng. Trên điện thoại: chạm trực tiếp biểu tượng **Hộp thư** trên thanh điều hướng cố định dưới cùng (`Điểm danh` • `Thu tiền` • `Sổ quỹ` • **Hộp thư** • `Thêm`).
3. Mặc định hiển thị chế độ **Hộp thư BQL** (có thể chuyển sang **Góp ý cá nhân** nếu muốn tự gửi góp ý kỹ thuật).

---

## 2. Theo dõi chỉ số & Lọc danh sách
- **3 thẻ tổng quan**:
  - **Tổng góp ý**: Tổng số phản ánh đã tiếp nhận.
  - **Chưa xử lý**: Các mục đang ở trạng thái `new`, `reviewing`, hoặc `replied`.
  - **Đã hoàn tất**: Các mục đã chuyển sang `resolved` hoặc `closed`.
- **Bộ lọc nhanh**: Lọc theo **Phân loại** (`Báo lỗi`, `Giao diện`, `Lịch & RSVP`, `Hồ sơ`, `Quỹ & Quy trình`, `Tính năng mới`) và **Trạng thái**.

---

## 3. Phản hồi & Cập nhật trạng thái
1. Đọc nội dung góp ý từ cầu thủ (hiển thị tên cầu thủ, số áo, vị trí và trang phát sinh `pagePath` đã được làm sạch query/hash).
2. Nhấn **Phản hồi / Cập nhật** trên thẻ góp ý tương ứng.
3. Trong hộp thoại cập nhật:
   - Chọn **Trạng thái mới**:
     - `Đang xem xét` (`reviewing`): Đã nhận và đang kiểm tra.
     - `Đã phản hồi` (`replied`): Đã trả lời cầu thủ, chờ xác nhận thêm.
     - `Đã xử lý` (`resolved`): Đã khắc phục/hoàn thành yêu cầu.
     - `Đã đóng` (`closed`): Kết thúc xử lý.
   - Nhập **Nội dung phản hồi tới cầu thủ** (rõ ràng, lịch sự, tối đa 2.000 ký tự; **bắt buộc nhập nội dung** khi chuyển sang trạng thái `Đã phản hồi`). Nếu chuyển trạng thái khác mà không gửi trường phản hồi, hệ thống tự động giữ nguyên nội dung phản hồi trước đó.
4. Nhấn **Lưu cập nhật**. Hệ thống sẽ:
   - Lưu trạng thái & phản hồi xuống cơ sở dữ liệu.
   - Hiển thị phản hồi ngay lập tức trong màn hình **Góp Ý Đã Gửi** của cầu thủ đó.
   - Ghi nhận dấu vết vào **Audit Log** (`feedback_manager_update`) phục vụ kiểm tra minh bạch.
