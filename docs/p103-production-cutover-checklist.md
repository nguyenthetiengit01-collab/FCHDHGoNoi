# Checklist Thực Thi Cắt Chuyển Production P1-03 — FC HĐH Gò Nổi

Sử dụng checklist này song song với [p103-production-cutover-plan.md](p103-production-cutover-plan.md) trong cửa sổ bảo trì cắt chuyển. Thực hiện **tuần tự**, không bỏ bước.

- **Ngày thực hiện**: `____-__-__`
- **Release Coordinator**: `__________________`
- **Database & Backup Custodian**: `__________________`
- **Verifier / QA**: `__________________`

---

## 0. Preflight Trước Cửa Sổ Bảo Trì
- [ ] Đã thông báo lịch bảo trì cho anh em đội bóng (ngoài giờ thi đấu/điểm danh).
- [ ] Đã chuẩn bị sẵn `privateKey` (`gonoi-priv-v1:...`) ở file quyền `600` (`~/.secrets/gonoi-backup-priv.key`) và `publicKey` (`gonoi-pub-v1:...`).
- [ ] Đã tạo sẵn Turso Production DB mới (trống) và lưu URL + RW token vào Password Manager của Chủ sở hữu.
- [ ] Không lưu giữ RW token của Turso Production DB cũ làm phương án dự phòng vô thời hạn; đã lập bảng kiểm kê token tách biệt **Source DB** vs **Target DB** và mọi consumer (Vercel Production/Preview, CI/CD, scripts, backup jobs, máy vận hành, integration khác), sẵn sàng thu hồi/rotate toàn bộ RW token Source DB ở Stage 2 và cấp RW token mới trên Control Plane nếu Owner phê duyệt rollback.
- [ ] Thư mục ngoài repo `../backups/` đã sẵn sàng, không nằm trong Git working tree.

---

## 1. Trình Tự Cắt Chuyển Chuẩn (Bootstrap → Stage 1 → Legacy Token Expiry → Callback Drain → Stage 2 → Read-only Turso)
> **Chỉ tiêu thời gian (Mục tiêu thiết kế, chưa phải SLA đo đạc)**: **Post-Drain Execution RTO `<= 45 phút`** bắt đầu từ **`Stage 2 close`**; khi cutover thành công kết thúc tại **`Unfreeze` + post-unfreeze smoke test pass**; khi rollback kết thúc tại **hoàn tất rollback (khôi phục env vars + cấp RW token mới nếu cần + Vercel deployment `Ready` + rollback smoke test pass)** (không bao gồm **`>= 65 phút`** Stage 1 Drain từ `T_drain-start`). **Tổng cửa sổ bảo trì ghi (`T_drain-start` → `Unfreeze`) là `> 65 phút`**.

> **Lưu ý:** Tuyệt đối không dùng bản snapshot cũ làm final cutover backup. Tuân thủ đúng trình tự: `Bootstrap Deployment → Stage 1 → Legacy Token Expiry → Callback Drain → Stage 2 → Read-only Turso → Final Backup → Offline Migration → Restore → DB Switch → Smoke Test → Unfreeze`.

- [ ] **Tích hợp PR & Bootstrap Deployment (Bắt buộc trước Stage 1)**:
  - [ ] Owner phê duyệt & merge **PR #21** (`feat/p103-production-cutover-readiness` → `hotfix/p1-03-default-pin-containment`).
  - [ ] Chạy lại & xác nhận toàn bộ CI trên **PR #19** (`hotfix/p1-03-default-pin-containment` → `main`) pass sau khi đã chứa code freeze/callback từ PR #21.
  - [ ] Owner phê duyệt & merge **PR #19 vào `main`** để deploy Bootstrap Deployment (giữ `TURSO_AUTH_TOKEN` quyền ghi và `MEDIA_STORAGE_ENABLED=true`), xác nhận Deployment SHA trên Production chứa đủ containment + freeze/callback. *(Rollback nếu lỗi: Vercel Instant Rollback về deployment trước đó).*
- [ ] **Source Schema Preflight (Read-Only, bắt buộc trước Stage 1)**:
  - [ ] Chạy `TURSO_DATABASE_URL="<old-prod-turso-url>" TURSO_AUTH_TOKEN="<dedicated-source-readonly-token>" node scripts/p103-source-preflight.mjs --expected-source-host <trusted-source-host> --expected-source-host-label <first-host-label>` (chỉ dùng **dedicated Source `--read-only` token**, tuyệt đối không dùng Production RW token; `SELECT`/`PRAGMA` only, **0 DDL/DML**, không in token, không fallback sang SQLite local hoặc Target DB) pin chính xác hostname Source DB tin cậy (nhãn đầu hostname không thay thế tra cứu DB ID độc lập từ server) và kiểm tra đủ `club_posts`, `sponsors`, `audit_logs`, `media_upload_records`, các bảng nghiệp vụ, toàn bộ cột thực tế, ràng buộc `PK`/`UNIQUE` bắt buộc và `schema_migrations`. Nếu thiếu hoặc sai host → **NO-GO**.
- [ ] **Stage 1 Freeze Deployment (Tạo Deployment mới trước khi mở ngoại lệ WAF)**:
  - [ ] Đặt `P103_CUTOVER_FREEZE_WRITES=true`, `P103_CUTOVER_FREEZE_CALLBACKS=false`, giữ nguyên `TURSO_AUTH_TOKEN` (quyền RW) và `MEDIA_STORAGE_ENABLED=true` trên Vercel Production.
  - [ ] Tạo **Production Deployment mới**, đợi đạt **`Ready`**, xác minh Production alias/domain đang trỏ đúng Deployment ID & Git SHA mới, và xác minh request Production thực tế đi vào Deployment mới (`POST /api/media/client-upload` `blob.generate-client-token` trả `503`; `/api/media/client-upload/callback` trả `403` cho token-gen; không còn ingress/deployment nào cấp được Legacy Token).
- [ ] **WAF Stage 1 & Ghi nhận `T_drain-start` (chỉ sau khi Application Freeze đã hoạt động)**:
  - [ ] *(Tầng Edge)* Bật rule **Vercel Firewall / WAF (`Deny` → HTTP `403`)** chặn `POST /api/*` ghi dữ liệu và `GET /api/cron/analytics-cleanup`, đồng thời cho phép `/api/media/client-upload` và `/api/media/client-upload/callback`.
  - [ ] Xác minh đủ **8 điều kiện đồng thời của `T_drain-start`**: (1) Production Deployment mới ở trạng thái `Ready`; (2) Production alias/domain phục vụ đúng Deployment ID và Git SHA; (3) `P103_CUTOVER_FREEZE_WRITES=true` thực sự có hiệu lực; (4) Legacy token generation bị chặn (`503` / `403`); (5) Không còn ingress/deployment Production nào có thể cấp Legacy Token; (6) WAF Stage 1 áp dụng đúng chính sách; (7) Cả hai callback paths được phép đi qua và callback hợp lệ vẫn được xử lý; (8) Các đường ghi còn lại bị chặn. Lưu bằng chứng (ISO-8601 + timezone, Deployment ID, Git SHA, URL/alias, kết quả token-gen/callback, WAF rule/version).
  - [ ] *(Tùy chọn cho smoke test 6)* Lưu 1 cookie `fc_session` Manager hợp lệ trước khi đóng băng ghi.
- [ ] **Legacy Token Expiry & Callback Reconciliation (Không giả định Vercel tự retry callback)**:
  - [ ] Chờ đủ **`3.900 giây` (65 phút)** tính từ **`T_drain-start`** (`3.600 giây` legacy max TTL + `300 giây` safety margin).
  - [ ] Lập **Callback Inventory** (`media_upload_records` từ `T_drain-start`) và **Blob Inventory** (Vercel Blob list từ `T_drain-start - 60s`), đối chiếu upload hoàn tất thiếu metadata vs upload chưa hoàn tất/orphan (không mặc định Vercel sẽ retry callback), xử lý orphan theo phê duyệt Owner, và ghi nhận **Operator thực hiện + UTC timestamp + bằng chứng đối chiếu**.
- [ ] **Stage 2 → Read-only Turso**:
  - [ ] Bật `P103_CUTOVER_FREEZE_CALLBACKS=true` (app trả `503 CUTOVER_WRITE_FROZEN`) và bật WAF `Deny` chặn toàn bộ `POST /api/*` gồm cả callback (`403`).
  - [ ] **Sau khi Stage 2 có hiệu lực — Cô lập RW / RO Token (Control Plane + Owner approval)**:
    - [ ] Kiểm kê toàn bộ token đang hoạt động theo từng DB (**Source DB** vs **Target DB**) và từng consumer (Vercel Production/Preview, CI/CD, scripts, backup jobs, máy vận hành, integration khác); không thu hồi nhầm token Target DB.
    - [ ] Tạo `--read-only` token mới cho **Source DB** (`turso db tokens create <old-prod-db> --read-only`), gán `TURSO_AUTH_TOKEN` = RO token và `MEDIA_STORAGE_ENABLED=false` trên Vercel Production rồi **redeploy Vercel và xác minh Deployment `Ready`**.
    - [ ] Thu hồi / rotate **toàn bộ RW token cũ** của Source DB trên Turso Control Plane (không thu hồi nhầm token Target DB cần cho restore/verify; không giữ RW token cũ làm dự phòng — nếu Owner phê duyệt rollback sẽ cấp RW token mới, cập nhật Vercel env vars và **redeploy Vercel `Ready`**) rồi xác minh consumer cũ không còn ghi được vào Source DB.
  - [ ] Xác nhận `GET /api/health` trả HTTP `200`, `POST /api/team`, `POST /api/media/upload`, `POST /api/media/client-upload` và `POST /api/media/client-upload/callback` đều bị chặn (`403` ở WAF hoặc `503` từ app; **0 DB write, 0 Blob write**) trước khi chụp final backup.

---

## 2. Final Encrypted v3 Backup & Key Custody
- [ ] Chụp final backup v3 từ DB Production cũ (read-only):
  ```bash
  TURSO_DATABASE_URL="<old-prod-turso-url>" \
  TURSO_AUTH_TOKEN="<old-prod-readonly-token>" \
    node scripts/db-backup.mjs --out ../backups/gonoi-prod-cutover-<YYYYMMDD-HHMM>.json
  ```
- [ ] Ghi nhận golden baseline `rowCounts` & `objectCounts`:
  - `players`: `____` | `matches`: `____` | `match_attendances`: `____`
  - `other_incomes`: `____` | `expenses`: `____` | `audit_logs`: `____`
- [ ] Mã hóa file backup bằng `backup-crypto.mjs`:
  ```bash
  BACKUP_ENCRYPTION_PUBLIC_KEY="gonoi-pub-v1:..." \
    node scripts/backup-crypto.mjs encrypt \
      --in ../backups/gonoi-prod-cutover-<YYYYMMDD-HHMM>.json \
      --out ../backups/gonoi-prod-cutover-<YYYYMMDD-HHMM>.json.enc
  ```
- [ ] Xác nhận bản `.json.enc` đã được lưu sang kho dự phòng độc lập thứ hai và `privateKey` được giữ ngoại tuyến (không nằm trên GitHub/Vercel).

---

## 3. Offline SQLite Restore & Dual-Migration
- [ ] Restore JSON v3 vào file SQLite cô lập **ngoài** thư mục repo (không dùng tên `gonoifc.sqlite` hay chứa `prod`/`production`):
  ```bash
  node scripts/db-restore.mjs \
    --in ../backups/gonoi-prod-cutover-<YYYYMMDD-HHMM>.json \
    --target ../backups/cutover-work.sqlite \
    --confirm
  ```
- [ ] Chạy Migration 1 (`phase7-p103-pin-default-v1.mjs`) — dry-run trước, apply sau:
  ```bash
  node scripts/migrations/phase7-p103-pin-default-v1.mjs --sqlite ../backups/cutover-work.sqlite --dry-run
  node scripts/migrations/phase7-p103-pin-default-v1.mjs --sqlite ../backups/cutover-work.sqlite
  ```
- [ ] Chạy Migration 2 (`phase7-p103-must-change-pin-v1.mjs`) — dry-run trước, apply sau:
  ```bash
  node scripts/migrations/phase7-p103-must-change-pin-v1.mjs --sqlite ../backups/cutover-work.sqlite --dry-run
  node scripts/migrations/phase7-p103-must-change-pin-v1.mjs --sqlite ../backups/cutover-work.sqlite
  ```
- [ ] Re-export file SQLite đã migrate ra bản JSON v3 mới:
  ```bash
  node scripts/db-backup.mjs \
    --sqlite ../backups/cutover-work.sqlite \
    --out ../backups/gonoi-prod-migrated-<YYYYMMDD-HHMM>.json
  ```

---

## 4. Restore Lên Turso Production Mới & Kiểm Chứng
- [ ] Chạy `--dry-run` với `scripts/p103-cutover-restore.mjs` dùng `TURSO_CUTOVER_TARGET_DATABASE_URL` / `TURSO_CUTOVER_TARGET_AUTH_TOKEN` (khớp chính xác host `fchdhgonoi-prod-cutover-nguyenthetiengit01-collab.aws-ap-northeast-1.turso.io` & DB `fchdhgonoi-prod-cutover-nguyenthetiengit01-collab`; `--expected-target-host` chỉ là xác nhận bổ sung):
  ```bash
  TURSO_CUTOVER_TARGET_DATABASE_URL="<new-prod-turso-url>" \
  TURSO_CUTOVER_TARGET_AUTH_TOKEN="<new-prod-rw-token>" \
    node scripts/p103-cutover-restore.mjs \
      --in ../backups/gonoi-prod-migrated-<YYYYMMDD-HHMM>.json \
      --dry-run
  ```
- [ ] Chạy `--apply --confirm-production-cutover`:
  ```bash
  TURSO_CUTOVER_TARGET_DATABASE_URL="<new-prod-turso-url>" \
  TURSO_CUTOVER_TARGET_AUTH_TOKEN="<new-prod-rw-token>" \
    node scripts/p103-cutover-restore.mjs \
      --in ../backups/gonoi-prod-migrated-<YYYYMMDD-HHMM>.json \
      --apply --confirm-production-cutover
  ```
- [ ] **Post-Restore Verification** trên Turso Production DB mới:
  - [ ] `rowCounts` mọi bảng khớp 100% với golden baseline ở Bước 2.
  - [ ] `SELECT version FROM schema_migrations;` có đủ `phase7-p103-pin-default-v1` và `phase7-p103-must-change-pin-v1`.
  - [ ] `PRAGMA table_info(players);` xác nhận `pin_code` có `dflt_value` là `''` (không còn `'1234'`).
  - [ ] `PRAGMA table_info(players);` xác nhận có cột `must_change_pin` (`INTEGER NOT NULL DEFAULT 0`).
  - [ ] `PRAGMA integrity_check;` trả về `ok`.
  - [ ] `PRAGMA foreign_key_check;` trả về `0` vi phạm.

---

## 5. Chuyển Đổi Vercel Env & Redeploy (Trong Chế Độ Freeze)
- [ ] Xác nhận `P103_CUTOVER_FREEZE_WRITES=true` vẫn đang **BẬT** trên Vercel Production.
- [ ] Cập nhật `TURSO_DATABASE_URL` và `TURSO_AUTH_TOKEN` trên **Vercel Dashboard → Production** sang **Turso Production DB mới**.
- [ ] Thực hiện **Redeploy Production** trên Vercel Dashboard (để env mới có hiệu lực) và đợi đạt trạng thái `Ready`.

---

## 6. Smoke Tests (Read-Only Freeze)
> **Cấm mở khóa ghi** nếu bất kỳ mục nào dưới đây chưa pass.

- [ ] `GET /api/health` trả HTTP `200`, `db: "connected"`.
- [ ] Trang chủ (`/`), danh sách cầu thủ, `/bao-cao-tai-chinh`, `GET /api/team` (Guest), `GET /api/media/legacy` hiển thị đúng dữ liệu & số dư quỹ.
- [ ] *(Với cookie `fc_session` Manager có sẵn từ trước freeze)* `GET /api/audit-logs` và `GET /api/export` trả HTTP `200` (0 ghi DB/Blob).
- [ ] Thử gọi `POST /api/team`, `POST /api/auth`, `POST /api/media/upload` và `POST /api/media/client-upload`: trả HTTP `403` (nếu Edge WAF Deny đang bật) hoặc HTTP `503 CUTOVER_WRITE_FROZEN` (`Cache-Control: no-store`, từ `guardCutoverWrite()`).

---

## 7. Mở Khóa Ghi & Smoke Tests Sau Unfreeze
- [ ] Đổi `P103_CUTOVER_FREEZE_WRITES=false` và `P103_CUTOVER_FREEZE_CALLBACKS=false` (hoặc xóa biến) trên **Vercel Dashboard → Production** và redeploy Production.
- [ ] Đợi deployment mới đạt trạng thái `Ready`.
- [ ] `GET /api/health` trả HTTP `200`.
- [ ] Đăng nhập Manager (`POST /api/auth`) và kiểm tra `GET /api/audit-logs` thành công.
- [ ] Thử 1 thao tác ghi có kiểm soát (và xác nhận xuất hiện bản ghi mới trong `audit_logs`).
- [ ] Kiểm tra `npx vercel logs` không có lỗi 500 hoặc lỗi kết nối DB.
- [ ] Xóa các file plaintext `.json` và `.sqlite` tạm trong `../backups/` (`rm -f ...`), chỉ giữ bản `.json.enc`.
- [ ] Thông báo hoàn tất bảo trì tới đội bóng và bắt đầu quy trình tái cấp mật khẩu theo [p103-account-recovery-runbook.md](p103-account-recovery-runbook.md).

---

## 8. Quy Tắc Rollback Nhanh (Nếu Có Sự Cố)
- **Nếu CHƯA mở khóa ghi trên Target DB** (`P103_CUTOVER_FREEZE_WRITES=true`):
  - [ ] **Không dùng lại RW token cũ đã bị thu hồi**. Owner/operator được ủy quyền cấp **RW token mới** trên Turso Control Plane cho **Source DB** (xác minh đúng Source DB host/identity, không nhầm Target DB).
  - [ ] Giữ nguyên Write Freeze; trên Vercel Production, cập nhật `TURSO_DATABASE_URL` về Source DB, gán `TURSO_AUTH_TOKEN` = **RW token mới**, khôi phục `MEDIA_STORAGE_ENABLED=true` (nếu được Owner duyệt), và **Redeploy Production** (lưu ý `Vercel Instant Rollback` chỉ hoàn tác code, không hoàn tác env vars).
  - [ ] Xác minh Deployment **`Ready`** và Production alias trỏ đúng Deployment; chạy `GET /api/health`, `/bao-cao-tai-chinh` và read-only smoke tests.
  - [ ] Chỉ tắt `P103_CUTOVER_FREEZE_WRITES` / `P103_CUTOVER_FREEZE_CALLBACKS` sau khi toàn bộ kiểm chứng đạt.
- **Nếu ĐÃ mở khóa ghi và có giao dịch mới phát sinh**:
  - [ ] Bật lại `P103_CUTOVER_FREEZE_WRITES=true` và redeploy ngay lập tức.
  - [ ] Chụp backup khẩn cấp DB mới (`scripts/db-backup.mjs`).
  - [ ] **Không** tự ý trỏ về DB cũ khi chưa đối soát; thực hiện đối soát toàn bộ giao dịch mới (`audit_logs`, tài chính, điểm danh, `players`) trước khi fix-forward hoặc replay bù giao dịch.
