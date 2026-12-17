# Operations & Incident Runbook — FC HĐH Gò Nổi

Tài liệu vận hành chính thức cho hệ thống **FC HĐH Gò Nổi tại TP.HCM** (`https://fchdhgonoi.vercel.app/`).

---

## 1. Monitoring & Healthcheck

- **Endpoint**: `GET /api/health`
- **Kỳ vọng khỏe mạnh**: HTTP `200`, JSON `{ "status": "ok", "db": "connected", "latencyMs": <number>, "timestamp": <iso> }`, `Cache-Control: no-store`.
- **Trạng thái lỗi**: HTTP `503`, JSON `{ "status": "degraded", "db": "unreachable" }`.
- **Runtime Logs (Vercel)**:
  ```bash
  npx vercel logs --deployment <deployment-url-or-id>
  ```

---

## 2. Backup Định Kỳ Turso & Kiểm Tra Tính Toàn Vẹn

### 2.1. Sao lưu Read-Only Thủ Công
- Xuất bản sao JSON (gồm cả `schema` DDL và toàn bộ dữ liệu các bảng) ra ngoài thư mục Git:
  ```bash
  TURSO_DATABASE_URL="..." TURSO_AUTH_TOKEN="..." \
    node scripts/db-backup.mjs --out ../backups/gonoi-prod-$(date +%Y%m%d).json
  ```
- **Không bao giờ** commit file backup, file `.sqlite` / `.db` hoặc secrets vào Git.

### 2.2. Lịch Backup Tự Động (`.github/workflows/turso-backup.yml`)
Workflow [turso-backup.yml](../.github/workflows/turso-backup.yml) chỉ kích hoạt trên nhánh `main` (sau khi release) theo lịch tuần (`0 20 * * 0` UTC = 03:00 sáng Thứ Hai UTC+7) hoặc chạy thủ công qua `workflow_dispatch`:

- **Repository Secrets bắt buộc** (cấu hình trong **GitHub → Settings → Secrets and variables → Actions**):
  - `TURSO_PROD_DATABASE_URL`: URL Production Turso DB (ánh xạ vào `TURSO_DATABASE_URL`).
  - `TURSO_PROD_AUTH_TOKEN_RO`: Token **chỉ đọc (`--read-only`)** (ánh xạ vào `TURSO_AUTH_TOKEN`). Tuyệt đối không dùng token có quyền ghi Production trong workflow backup.
  - `TURSO_BACKUP_PUBLIC_KEY`: Khóa công khai (`gonoi-pub-v1:...`) sinh ngoại tuyến bằng `node scripts/backup-crypto.mjs keygen`. **Tuyệt đối không** lưu private key (`gonoi-priv-v1:...`) trên GitHub repository.
- **Bảo vệ & Mã hóa Artifact (X25519 + HKDF-SHA256 + AES-256-GCM)**:
  - File backup chứa dữ liệu nhạy cảm (`players.phone`, `players.pin_code`, giao dịch tài chính, `audit_logs`), do đó workflow mã hóa thành `.json.enc` và xóa file plaintext trước khi upload.
  - `concurrency: turso-production-backup` (`cancel-in-progress: false`), `timeout-minutes: 15`, `permissions: contents: read`, mọi action đều pin bằng full 40-char commit SHA, không có `continue-on-error`.
  - Artifact `turso-prod-backup-<run_id>.enc` lưu với `retention-days: 30`, `if-no-files-found: error`. Đề xuất chủ sở hữu tải định kỳ bản `.enc` sang kho lưu trữ độc lập thứ hai (ví dụ Google Drive / ổ cứng mã hóa ngoại tuyến).
- **Giải mã & Kiểm chứng Restore (Chỉ trên SQLite tạm hoặc Staging riêng)**:
  - Ưu tiên dùng `--private-key-file` (file quyền `600`, không dán private key trực tiếp vào shell history):
  ```bash
  chmod 600 ~/.secrets/gonoi-backup-priv.key
  node scripts/backup-crypto.mjs decrypt \
    --in ../backups/gonoi-prod-backup.json.enc \
    --out ../backups/decrypted.json \
    --private-key-file ~/.secrets/gonoi-backup-priv.key
  chmod 600 ../backups/decrypted.json
  node scripts/db-restore.mjs --in ../backups/decrypted.json --target ../backups/verify.sqlite --confirm
  # Hoặc kiểm chứng lên Turso Staging riêng (fchdhgonoi-staging-restore):
  node scripts/db-restore.mjs --env staging --in ../backups/decrypted.json --confirm
  rm -f ../backups/decrypted.json ../backups/verify.sqlite
  ```
  - Không tự động xóa database Staging sau kiểm thử; luôn xóa file `decrypted.json` ngay sau khi kiểm tra xong.
- **Lưu trữ Dự Phòng & Xoay Vòng Khóa (Key Recovery & Rotation)**:
  - Lưu **hai bản sao độc lập** của `privateKey` (ví dụ: Password Manager được mã hóa + USB/Vault ngoại tuyến) và định kỳ kiểm tra giải mã thử từ bản sao dự phòng để chắc chắn khóa phục hồi hoạt động.
  - Mỗi file `.json.enc` mang trường `keyId` (`k1-<fingerprint>`). Khi xoay vòng khóa (cập nhật `TURSO_BACKUP_PUBLIC_KEY` mới trên GitHub), **giữ lại private key cũ tối thiểu 30 ngày** cho tới khi toàn bộ artifact cũ hết hạn retention.
- **Hướng dẫn Staging chi tiết**: Xem [turso-staging-guide.md](turso-staging-guide.md).

---

## 3. Quy Trình Phục Hồi Production (Không Ghi Đè Trực Tiếp)

1. **Tạo database Turso mới hoặc nhánh phục hồi** (không ghi đè trực tiếp lên Production DB đang lỗi trước khi kiểm tra).
2. **Chạy Restore Drill cục bộ** từ bản sao lưu JSON gần nhất để kiểm tra schema, `rowCounts` và đối chiếu số dư tài chính:
   ```bash
   node scripts/db-restore.mjs --in ../backups/gonoi-backup.json --target ../backups/verify.sqlite --confirm
   ```
3. **Đẩy dữ liệu đã kiểm tra lên Turso DB phục hồi** (dùng `turso db shell` hoặc client đã xác thực) và kiểm tra bảng `team_settings`, `players`, `matches`, `match_attendances`, `other_incomes`, `expenses`, `audit_logs`.
4. **Chuyển trỏ biến môi trường Production** trên Vercel Dashboard (`TURSO_DATABASE_URL`, `TURSO_AUTH_TOKEN`) sang DB phục hồi, redeploy Production và kiểm tra `GET /api/health` + `/bao-cao-tai-chinh`.

---

## 4. Nhật Ký Thao Tác Quản Trị (`audit_logs`)

- Mọi thao tác ghi qua `POST /api/team` và `POST /api/import` được ghi nhận vào bảng `audit_logs` (`actor_id`, `actor_name`, `actor_role`, `action`, `summary`, `created_at`) — **tuyệt đối không lưu `pin_code`, mật khẩu hay token**.
- Xem nhật ký qua `GET /api/audit-logs` (chỉ dành cho tài khoản **Manager**).

---

## 5. Quy Trình Xử Lý Sự Cố & Rollback Code Production

1. Kiểm tra `GET /api/health` và `npx vercel logs` để xác định lỗi ứng dụng hay lỗi kết nối Turso DB.
2. Nếu lỗi phát sinh từ bản phát hành mới:
   - Không reset DB, không force push `main`.
   - Rollback nhanh trên Vercel Dashboard về Deployment Production ổn định trước đó.
3. Nếu liên quan đến `AUTH_SECRET` hoặc `TURSO_AUTH_TOKEN`:
   - Chủ sở hữu kiểm tra trực tiếp trên **Vercel Dashboard → Project Settings → Environment Variables** (tách riêng `Preview` và `Production`).

## 6. Trực vận hành và phục hồi

Mục tiêu đề xuất để Ban Quản Lý duyệt. Chủ kho mã phân công người trực kỹ thuật và người thay thế. Thủ quỹ xác nhận số dư, trưởng Ban Quản Lý quyết định mở lại ghi dữ liệu. Ghi người phụ trách và thời điểm vào biên bản nội bộ trước mỗi lần phục hồi.

- RPO mục tiêu 7 ngày theo lịch sao lưu tuần. Tính khoảng mất dữ liệu thực tế từ thời điểm chụp bản gần nhất đã kiểm chứng. Lịch có thể chạy trễ. Chạy thêm bản thủ công trước các đợt thu chi lớn và trước thay đổi schema. Nếu bản gần nhất quá 7 ngày, báo người trực và chạy lại trên main.
- RTO mục tiêu 4 giờ kể từ lúc xác nhận ngừng dịch vụ. Mỗi quý diễn tập giải mã và phục hồi trên máy cách ly. Ghi thời lượng, kiểm tra khóa ngoại, số dòng, tổng thu, chi và số dư trước khi kết luận. Thử lại sau mỗi thay đổi định dạng sao lưu.
- Sau mỗi lần sao lưu, kiểm tra bước phục hồi SQLite và tệp .enc có dung lượng dương. Khi GitHub Actions báo lỗi, kiểm tra bước hỏng, giữ nguyên bản tốt gần nhất, sửa nguyên nhân rồi chạy lại. Người trực cần bật thông báo Actions thất bại trong tài khoản GitHub. Nếu tác vụ không khởi chạy, kiểm tra trực tiếp lịch sử Actions.
- API sức khỏe trả 503 khi truy vấn báo lỗi hoặc chờ quá 5 giây. Giới hạn này chỉ áp dụng cho thời gian chờ phản hồi của API. Khi có lỗi, kiểm tra lại từ mạng khác và xem trạng thái Turso, Vercel trước khi rollback.

### Mức độ và xử lý

| Mức | Dấu hiệu | Việc cần làm |
| --- | --- | --- |
| SEV1 | Lộ khóa, mất dữ liệu, sai quyền hoặc ghi trùng tiền | Cô lập luồng bị ảnh hưởng ngay, báo trưởng BQL, bảo toàn nhật ký và đối soát trước khi mở lại |
| SEV2 | Website gián đoạn, thiếu bản sao còn hiệu lực | Người trực xác minh trong 30 phút, chuyển bản ổn định nếu lỗi ứng dụng, kiểm tra lại health |
| SEV3 | Một chức năng lỗi có cách thay thế | Ghi bước tái hiện và giao người xử lý trong ngày |
| SEV4 | Lỗi trình bày nhỏ | Đưa vào đợt bảo trì kế tiếp |

Khi lộ khóa, thu hồi khóa bị lộ tại nhà cung cấp, cấp lại đúng phạm vi, cập nhật các môi trường liên quan và triển khai lại. Kiểm tra khóa cũ đã mất hiệu lực và rà nhật ký truy cập. Không đưa khóa hoặc dữ liệu thành viên vào báo cáo.

Nếu thay đổi schema, ưu tiên bổ sung tương thích ngược. Chỉ chuyển ứng dụng về bản cũ khi đã xác nhận tương thích với schema hiện hành. Với thay đổi phá vỡ tương thích, dừng ghi, giữ bản hiện trạng và thử sửa tiến trên bản sao. Đối soát giao dịch phát sinh sau mốc sao lưu trước khi chuyển dữ liệu.

Mẫu cập nhật nội bộ — [giờ Việt Nam] [mức độ] [phạm vi ảnh hưởng] [việc đã làm] [người trực] [giờ cập nhật tiếp]. Trong 48 giờ sau SEV1 hoặc SEV2, ghi diễn biến, nguyên nhân, thiệt hại, bằng chứng phục hồi và người chịu trách nhiệm từng việc phòng ngừa kèm thời hạn.
