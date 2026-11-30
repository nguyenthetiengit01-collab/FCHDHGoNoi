# Kế Hoạch Cắt Chuyển Production P1-03 (Turso Cutover Plan) — FC HĐH Gò Nổi

Tài liệu thiết kế quy trình cắt chuyển (cutover) có kiểm soát cho hệ thống **FC HĐH Gò Nổi tại TP.HCM** (`https://fchdhgonoi.vercel.app/`) khi nâng cấp lên kiến trúc bảo mật **P1-03** trên một **Turso Production Database mới và sạch** (không rebuild trực tiếp bảng `players` qua Turso HTTP).

> [!CAUTION]
> **Nguyên tắc bất di bất dịch:**
> - **KHÔNG** dùng bản snapshot cũ (backup tuần tự động hoặc bản drill cũ) làm dữ liệu cắt chuyển cuối cùng.
> - **KHÔNG** rebuild bảng `players` trực tiếp trên Turso Production qua HTTP. Mọi thao tác migration `phase7-p103-pin-default-v1.mjs` phải thực hiện ngoại tuyến trên file SQLite cô lập nằm **ngoài** thư mục repository.
> - **KHÔNG** mở khóa ghi (`P103_CUTOVER_FREEZE_WRITES`) trước khi toàn bộ smoke test ở chế độ chỉ đọc trên Production mới đạt 100%.
> - **KHÔNG** commit file backup `.json`, `.json.enc`, `.sqlite`, hay bất kỳ token / private key / mã PIN nào vào Git.

---

## 1. Mục Tiêu RPO / RTO & Phân Công Trách Nhiệm (Incident Responsibilities)

### 1.1. Mục tiêu RPO & RTO *(Mục tiêu thiết kế — chưa phải SLA đã được Owner phê duyệt)*
| Kịch bản | RPO (Mất dữ liệu tối đa) | Chỉ tiêu thời gian | Ghi chú |
| --- | --- | --- | --- |
| **Cắt chuyển có kế hoạch — Post-Drain Execution RTO** | **0 (Zero data loss)** | **<= 45 phút** *(từ `Stage 2 close` đến `Unfreeze` + post-unfreeze smoke test pass; nếu rollback thì đến khi hoàn tất rollback: env vars + RW token mới + Vercel deployment `Ready` + rollback smoke test pass)* | **Không** bao gồm cửa sổ Stage 1 Drain (`>= 3.900s` = 65 phút). Đóng băng ghi trước khi chụp final backup nên không bỏ sót giao dịch. |
| **Cắt chuyển có kế hoạch — Tổng cửa sổ bảo trì ghi (Total Maintenance Window)** | **0 (Zero data loss)** | **> 65 phút** *(tính từ `T_drain-start` đến `Unfreeze`)* | Bao gồm bắt buộc **>= 65 phút (`3.900s`)** Stage 1 Legacy Token Expiry + Callback Drain cộng thời gian Stage 2, backup, migrate, restore, switch và smoke test. |
| **Rollback trước khi mở khóa ghi** | **0** | **<= 15 phút** | DB Production cũ còn nguyên vẹn; phải khôi phục cả env vars (`TURSO_DATABASE_URL`, `TURSO_AUTH_TOKEN` RW hợp lệ, cờ freeze) và rollback deployment Vercel (`Vercel Instant Rollback` chỉ hoàn tác code). |
| **Sự cố sau khi đã có giao dịch ghi mới** | **0 (sau đối soát)** | **<= 60 phút** | Bắt buộc đóng băng ghi lại và đối soát đầy đủ trước khi quyết định fix-forward hay rollback có bù giao dịch. |
| **Khôi phục thảm họa ngoài giờ cắt chuyển** | **<= 7 ngày** (hoặc **0** nếu DB gốc còn truy cập đọc) | **<= 60 phút** | Dựa trên artifact mã hóa tuần `.github/workflows/turso-backup.yml` và bản lưu trữ ngoại tuyến. |

### 1.2. Phân công trách nhiệm
- **Release Coordinator (Chủ sở hữu / Điều phối cắt chuyển)**:
  - Điều phối phê duyệt & merge **PR #21 vào `hotfix/p1-03-default-pin-containment`**, chạy lại CI trên **PR #19**, sau đó phê duyệt & merge **PR #19 vào `main`** để triển khai Bootstrap Deployment; thực thi đóng băng ghi trên Vercel, chuyển biến môi trường Production, và ra quyết định Go / No-Go / Rollback.
- **Database & Backup Custodian (Quản trị DB & Khóa giải mã)**:
  - Chụp final encrypted backup v3, giữ `privateKey` (`gonoi-priv-v1:...`) ngoại tuyến an toàn, chạy offline SQLite restore + dual-migration, re-export v3, và chạy `scripts/p103-cutover-restore.mjs` lên Turso Production mới.
- **Verifier / QA (Kiểm chứng dữ liệu & Smoke Test)**:
  - Đối chiếu `rowCounts`, `schema_migrations`, `PRAGMA integrity_check`, `PRAGMA foreign_key_check`, kiểm tra số dư tài chính, và chạy smoke test trước & sau khi mở khóa ghi.
- **Team Comms (Ban Quản Lý / Thông báo đội bóng)**:
  - Thông báo khung giờ bảo trì (khuyến nghị ngoài giờ thi đấu/điểm danh), xác nhận hoàn tất, và phối hợp đợt tái cấp credential theo [p103-account-recovery-runbook.md](p103-account-recovery-runbook.md).

---

## 2. Giai Đoạn 1: Đóng Băng Ghi (Write Freeze Procedure)

### 2.1. Lý do KHÔNG được dùng snapshot cũ làm Final Cutover Backup
Mọi bản snapshot chụp trước thời điểm đóng băng ghi (kể cả backup tuần tự động hoặc bản test trước đó vài giờ) đều có nguy cơ thiếu các thao tác phát sinh sau thời điểm chụp: điểm danh RSVP, thu/chi quỹ trận, cập nhật hồ sơ cầu thủ, đổi PIN hoặc `audit_logs`. Việc dùng snapshot cũ sẽ làm **mất dữ liệu giao dịch thật** và **lệch sổ quỹ**. Do đó, final backup **chỉ được phép chụp sau khi Write Freeze đã có hiệu lực**.

### 2.2. Hai lớp đóng băng ghi & Thứ tự triển khai trên Vercel (Zero-Gap Freeze)
> [!IMPORTANT]
> **Ngữ nghĩa biến môi trường của Vercel & Lưu trữ Blob ngoài DB:**
> 1. Thay đổi biến môi trường trên Vercel Dashboard **chỉ có hiệu lực khi tạo một Deployment mới** (không tự áp dụng vào bản Production đang chạy).
> 2. Nhánh `main` hiện tại **chưa** có `P103_CUTOVER_FREEZE_WRITES` và chưa có cơ chế callback drain trước khi tích hợp **PR #21 → PR #19 → `main`**.
> 3. Token Turso `--read-only` chỉ chặn ghi vào Turso DB, **không** chặn ghi vào **Vercel Blob** (`BLOB_READ_WRITE_TOKEN` qua `/api/media/upload`, `/api/media/client-upload`).

Vì vậy, để đóng băng **100% đường ghi DB và Blob ngoài** mà không làm gãy upload in-flight, quy trình thực hiện theo **trình tự cắt chuyển chuẩn 12 bước**:

```text
PR Integration (PR #21 → PR #19 → main) / Bootstrap Deployment → Stage 1 → T_drain-start → Legacy Token Expiry (3.900s) & Callback Drain → Stage 2 → Read-only Turso → Final Backup → Offline Migration → Restore → DB Switch → Smoke Test → Unfreeze
```

### 2.3. Chi tiết Bootstrap Deployment & Hai Giai Đoạn Freeze
1. **Trình tự tích hợp PR & Bootstrap Deployment (Bắt buộc trước Stage 1)**:
   - *(Tài liệu này chỉ mô tả kế hoạch; mọi thao tác merge/deploy đều cần phê duyệt riêng của Owner).*
   - **Bước A**: Hoàn tất review & CI cho **PR #21** (`feat/p103-production-cutover-readiness` → `hotfix/p1-03-default-pin-containment`), sau đó Owner phê duyệt và merge **PR #21 vào nhánh `hotfix/p1-03-default-pin-containment`**.
   - **Bước B**: Chạy lại và xác nhận toàn bộ CI trên **PR #19** (`hotfix/p1-03-default-pin-containment` → `main`) đã bao gồm đủ code `cutoverFreeze.ts`, `clientUploadCallback.ts`, hai callback routes và route guards.
   - **Bước C**: Owner phê duyệt và merge **PR #19 vào `main`** để deploy **Bootstrap Deployment** (giữ `TURSO_AUTH_TOKEN` quyền ghi + `MEDIA_STORAGE_ENABLED=true`). Chỉ tiến hành Stage 1 sau khi xác minh Deployment SHA trên Production thực sự chứa cả containment lẫn cutover-freeze/callback.
   - **Rollback Bootstrap**: Nếu phát sinh lỗi ở Bootstrap Deployment (trước khi migrate DB), thực hiện **Vercel Instant Rollback** về bản Production ổn định trước đó (mục tiêu `RTO <= 5 phút`, `RPO = 0` — mục tiêu thiết kế, chưa phải SLA đã đo).
2. **Stage 1 Freeze Deployment, Thứ tự WAF & Ghi nhận `T_drain-start` (`F-21-FR-01` & `F-21-FR-04`)**:
   - **Bước 2.0 — Source Schema Preflight (Read-Only, bắt buộc trước Stage 1)**: trước khi bật freeze, chạy CLI read-only bằng **dedicated Source `--read-only` token** (tuyệt đối **không** dùng Production RW token, không in token ra log, không fallback sang SQLite local hoặc Target DB):
     ```bash
     TURSO_DATABASE_URL="<old-prod-turso-url>" \
     TURSO_AUTH_TOKEN="<dedicated-source-readonly-token>" \
       node scripts/p103-source-preflight.mjs \
         --expected-source-host "<trusted-source-turso-hostname>" \
         --expected-source-host-label "<expected-first-hostname-label>"
     ```
     CLI pin chính xác hostname từ inventory Source DB tin cậy của Owner (`--expected-source-host`, trong đó `--expected-source-host-label` chỉ kiểm tra nhãn đầu tiên của hostname chứ không phải tra cứu database ID độc lập từ server), kiểm tra đủ `club_posts`, `sponsors`, `audit_logs`, `media_upload_records`, các bảng nghiệp vụ (`team_settings`, `players`, `matches`, `match_attendances`, `other_incomes`, `expenses`), toàn bộ cột truy vấn thực tế, ràng buộc `PK`/`UNIQUE` bắt buộc (`media_upload_records.blob_url`, `schema_migrations.version`, `match_attendances(match_id, player_id)`, `team_settings.id`, `club_posts.id`) và `schema_migrations`. Nếu thiếu bảng/cột/ràng buộc hoặc sai host → **NO-GO** (`exit 1`).
   - **Bước 2.1 — Stage 1 Freeze Deployment (Tạo Deployment mới & Xác minh nhận traffic)**:
     - Owner đặt `P103_CUTOVER_FREEZE_WRITES=true`, `P103_CUTOVER_FREEZE_CALLBACKS=false`, giữ nguyên `TURSO_AUTH_TOKEN` (quyền RW) và `MEDIA_STORAGE_ENABLED=true` trên Vercel Production.
     - Tạo một **Production Deployment mới** trên Vercel để nhận Environment Variables vừa thay đổi và đợi đạt **`Ready`**.
     - **Xác minh độc lập 3 điều kiện** (không đánh đồng `Ready` với đã nhận traffic):
       1. Deployment mới đạt `Ready`.
       2. Production domain/alias (`https://fchdhgonoi.vercel.app/`) thực sự đang trỏ đúng Deployment ID và Git SHA mới.
       3. Request Production thực tế đi vào Deployment mới: kiểm tra `POST /api/media/client-upload` (`blob.generate-client-token`) trả **`HTTP 503 CUTOVER_WRITE_FROZEN`**, `POST /api/media/client-upload/callback` từ chối cấp token (**`HTTP 403 CALLBACK_TOKEN_GENERATION_FORBIDDEN`**), và không còn Production ingress/deployment nào có thể cấp Legacy Blob Token.
   - **Bước 2.2 — Thứ tự bật WAF Stage 1 (Fail-Closed)**:
     - **Tuyệt đối không** bật ngoại lệ WAF Stage 1 cho `/api/media/client-upload` và `/api/media/client-upload/callback` trước khi đã xác minh Application Freeze đang thực sự nhận Production traffic ở Bước 2.1 (nếu bật ngoại lệ sớm hơn khi deployment cũ còn phục vụ, deployment cũ vẫn có thể cấp Legacy Blob Token).
     - Trong lúc chuyển Deployment (nếu Edge WAF đang tạm chặn toàn bộ `POST /api/*`), mọi callback bị chặn tạm thời phải được theo dõi/đối chiếu lại qua `media_upload_records` và danh sách Blob trong giai đoạn Drain/Reconciliation (không tự suy đoán hành vi retry của Vercel Blob).
     - **Chỉ sau khi Application Freeze đã hoạt động**, mới cấu hình WAF Stage 1: `Deny` (`HTTP 403`) toàn bộ `POST /api/*` ghi dữ liệu và `GET /api/cron/analytics-cleanup`, đồng thời **cho phép** `/api/media/client-upload` (app trả `503` cho token-gen, xử lý `blob.upload-completed` hợp lệ qua shared handler) và `/api/media/client-upload/callback` (app trả `403` cho token-gen, xử lý callback có chữ ký Vercel hợp lệ). Hai path này cùng tuân theo `P103_CUTOVER_FREEZE_CALLBACKS` ở Stage 2.
   - **Bước 2.3 — Định nghĩa chuẩn `T_drain-start` (8 điều kiện đồng thời)**: chỉ ghi nhận `T_drain-start` sau khi đã xác minh đồng thời:
     1. Production Deployment mới ở trạng thái `Ready`.
     2. Production alias/domain phục vụ đúng Deployment ID và Git SHA.
     3. `P103_CUTOVER_FREEZE_WRITES=true` thực sự có hiệu lực.
     4. Legacy token generation bị chặn (`503` / `403`).
     5. Không còn ingress/deployment Production nào có thể cấp Legacy Token.
     6. WAF Stage 1 áp dụng đúng chính sách.
     7. Cả hai callback paths được phép đi qua và callback hợp lệ vẫn được xử lý.
     8. Các đường ghi còn lại bị chặn.
     - **Bằng chứng bắt buộc lưu lại**: ISO-8601 timestamp + timezone, Deployment ID, Git SHA, Production URL/alias đã xác minh, kết quả kiểm tra legacy token generation, kết quả kiểm tra callback, và WAF rule/version evidence.
3. **Legacy Token Expiry & Callback Drain (`>= 3.900 giây` = 65 phút từ `T_drain-start`)**:
   - Bản deploy cũ trước Bootstrap (`b9bad43:src/app/api/media/client-upload/route.ts`) không đặt `validUntil`, nên `@vercel/blob` `handleUpload()` mặc định cấp token có thời hạn **1 giờ (`3.600 giây`)** và `tokenPayload` cũ `{ entity, uploadedByPlayerId }`.
   - Công thức Drain tối thiểu: **`3.600 giây` (legacy max TTL) + `300 giây` (safety margin) = `3.900 giây` (65 phút)** tính từ **`T_drain-start`** (không dùng TTL `60 giây` của bản mới).
   - Stage 2 không được phép bắt đầu trước khi đủ `3.900 giây` từ `T_drain-start` và hoàn tất **Quy trình đối chiếu Callback & Blob (Callback Reconciliation)**:
     1. **Callback Inventory (Source DB)**: Truy vấn `SELECT blob_url, pathname, entity, player_id, status, created_at FROM media_upload_records WHERE created_at >= '<T_drain-start_UTC>' ORDER BY created_at ASC` để lập danh sách toàn bộ callback đã ghi nhận.
     2. **Blob Inventory (Vercel Blob Store)**: Liệt kê toàn bộ object tạo từ `T_drain-start - 60s` trên Vercel Blob Dashboard / CLI (`@vercel/blob` `list()`) kèm `url`, `pathname`, `uploadedAt`.
     3. **Phát hiện Upload hoàn tất nhưng thiếu metadata (`Completed Upload Missing Metadata`)**: So khớp `Blob Inventory` với `media_upload_records` và các cột URL trong DB (`players.avatar_url`, `players.profile_image_url`, `players.gallery_urls_json`, `club_posts.featured_image`, `club_posts.gallery_images_json`, `sponsors.logo_url`, `sponsors.banner_url`). **Không tự giả định Vercel Blob tự động retry callback**; nếu có Blob hoàn tất nhưng thiếu bản ghi `media_upload_records` (ví dụ do nghẽn tạm khi đổi deployment), người vận hành phải kiểm tra log Vercel (`npx vercel logs`) để xác định upload hợp lệ hay bị ngắt giữa chừng.
     4. **Xử lý Upload chưa hoàn tất / Blob mồ côi (`Incomplete Uploads & Orphan Handling`)**: Nếu Blob có mặt trên Storage nhưng không gắn với bất kỳ hồ sơ/bài viết/nhà tài trợ hợp lệ nào (hoặc upload dở dang trước freeze), đánh dấu **orphan**, cách ly/xóa Blob mồ côi sau khi Owner xác nhận (không tự ý ghi đè DB trong lúc đang khóa ghi trừ khi được Owner phê duyệt quy trình bù trước Stage 2).
     5. **Bằng chứng & Người chịu trách nhiệm**: Ghi nhận tên **Operator thực hiện**, **UTC timestamp đối chiếu**, số lượng `media_upload_records` vs `Blob objects`, danh sách chênh lệch (nếu có) và xác nhận `0` orphan chưa xử lý trước khi chuyển sang Stage 2.
4. **Stage 2 → Read-only Turso**:
   - Bật `P103_CUTOVER_FREEZE_CALLBACKS=true` (app trả `503 CUTOVER_WRITE_FROZEN` cho cả `/api/media/client-upload` và `/api/media/client-upload/callback`) và cập nhật Edge WAF `Deny` chặn toàn bộ `POST /api/*` gồm cả hai callback path (`403` trước khi vào app).
   - **Sau khi Stage 2 có hiệu lực — Quy trình cô lập RW / RO Token (`F-21-REV-02`)**:
     1. **Kiểm kê token & phân tách Source vs Target DB**: lập danh sách toàn bộ token còn hiệu lực tách biệt giữa **Source DB** (Production cũ) và **Target DB** (Production mới), cùng toàn bộ consumer đang dùng RW token (Vercel Production/Preview, GitHub Actions CI/CD, scripts vận hành, backup jobs, máy vận hành và integration khác). Không thu hồi nhầm credential của **Target DB** đang cần cho bước restore/kiểm chứng.
     2. **Cấp & xác minh RO token (Control Plane)**: Owner hoặc operator có quyền thực hiện `turso db tokens create <old-prod-db-name> --read-only` trên Turso Control Plane, đặt `TURSO_AUTH_TOKEN` = RO token và `MEDIA_STORAGE_ENABLED=false` trên Vercel Dashboard rồi **redeploy Vercel và xác minh Deployment `Ready`**.
     3. **Thu hồi / Rotate toàn bộ RW token cũ của Source DB**: do `--read-only` chỉ giới hạn token mới được tạo và **không** vô hiệu hóa các RW token cũ, Owner/operator phải thu hồi hoặc rotate toàn bộ RW token cũ của Source DB trên Turso Control Plane, đồng thời xác minh deployment/script/integration cũ không còn ghi được vào Source DB (`0 DB write, 0 Blob write`) trước khi chụp Final Backup.
     4. **Quy trình Rollback (cần Owner phê duyệt)**: tuyệt đối **không** lưu giữ vô thời hạn một RW token đang hoạt động làm phương án dự phòng. Nếu Owner phê duyệt rollback về Source DB, Owner/operator có quyền sẽ cấp **một RW token mới** trên Turso Control Plane, cập nhật lại `TURSO_AUTH_TOKEN` cùng các cờ freeze trên Vercel và **redeploy Vercel (xác minh Deployment `Ready`)** (vì `Vercel Instant Rollback` chỉ hoàn tác code deployment, không hoàn tác env vars).

---

## 3. Giai Đoạn 2: Final Encrypted v3 Backup & Lưu Trữ Khóa

### 3.1. Chụp Final Backup v3 (Read-Only)
Thực hiện từ máy vận hành, lưu file **bên ngoài thư mục Git** (ví dụ `../backups/`):
```bash
TURSO_DATABASE_URL="<old-prod-turso-url>" \
TURSO_AUTH_TOKEN="<old-prod-readonly-token>" \
  node scripts/db-backup.mjs --out ../backups/gonoi-prod-cutover-<YYYYMMDD-HHMM>.json
```
Kiểm tra output JSON từ terminal:
- `status: "ok"`, `version: 3`
- Ghi nhận `objectCounts` (`tables`, `indexes`, `triggers`, `views`, `sequences`) và `rowCounts` của từng bảng (`players`, `matches`, `match_attendances`, `other_incomes`, `expenses`, `team_settings`, `audit_logs`, v.v.) làm **mốc đối chiếu chuẩn (golden baseline)**.

### 3.2. Mã hóa Artifact v3 bằng `backup-crypto.mjs`
Mã hóa file JSON vừa xuất bằng public key (`gonoi-pub-v1:...`, thuật toán `X25519-HKDF-SHA256-AES-256-GCM`):
```bash
BACKUP_ENCRYPTION_PUBLIC_KEY="gonoi-pub-v1:..." \
  node scripts/backup-crypto.mjs encrypt \
    --in ../backups/gonoi-prod-cutover-<YYYYMMDD-HHMM>.json \
    --out ../backups/gonoi-prod-cutover-<YYYYMMDD-HHMM>.json.enc
```
Lưu bản `.json.enc` vào ít nhất 2 nơi độc lập (máy vận hành + kho lưu trữ mã hóa ngoại tuyến / Google Drive riêng của Chủ sở hữu).

### 3.3. Quy tắc quản lý khóa Backup (Key Custody Rules)
- **Tách biệt khóa**: `TURSO_BACKUP_PUBLIC_KEY` (`gonoi-pub-v1:...`) dùng để mã hóa; `privateKey` (`gonoi-priv-v1:...`) **tuyệt đối không** lưu trên GitHub, Vercel env, hay commit vào repository.
- **Dự phòng 2 bản độc lập**: Lưu `privateKey` ở tối thiểu 2 nơi độc lập (Password Manager mã hóa + USB/Vault ngoại tuyến).
- **Bảo vệ file cục bộ**: Khi cần giải mã trên máy vận hành, luôn dùng `--private-key-file` với quyền `600` (tránh dán private key vào shell history):
  ```bash
  chmod 600 ~/.secrets/gonoi-backup-priv.key
  ```
- **Xoay vòng & lưu trữ khóa cũ**: Mỗi file `.json.enc` ghi nhận `keyId` (`k1-<fingerprint>`). Khi xoay vòng khóa, giữ lại `privateKey` cũ tối thiểu **30 ngày** cho tới khi mọi bản backup cũ hết hạn.
- **Dọn dẹp plaintext**: Xóa toàn bộ file `.json` giải mã tạm và file `.sqlite` trung gian ngay sau khi hoàn tất cắt chuyển và kiểm chứng.

---

## 4. Giai Đoạn 3: Offline SQLite Restore & Dual-Migration

> [!IMPORTANT]
> Cả `phase7-p103-pin-default-v1.mjs` và `phase7-p103-must-change-pin-v1.mjs` đều áp dụng `validateLocalSqlitePath`: từ chối mọi đường dẫn nằm **bên trong** thư mục repository và từ chối tên file `gonoifc.sqlite` hoặc chứa `prod` / `production`. Luôn đặt file SQLite tạm ở thư mục ngoài repo (ví dụ `../backups/cutover-work.sqlite`).

### 4.1. Giải mã (nếu thao tác từ bản `.json.enc`)
```bash
node scripts/backup-crypto.mjs decrypt \
  --in ../backups/gonoi-prod-cutover-<YYYYMMDD-HHMM>.json.enc \
  --out ../backups/gonoi-prod-cutover-<YYYYMMDD-HHMM>.json \
  --private-key-file ~/.secrets/gonoi-backup-priv.key
chmod 600 ../backups/gonoi-prod-cutover-<YYYYMMDD-HHMM>.json
```

### 4.2. Restore vào file SQLite cô lập ngoại tuyến
```bash
node scripts/db-restore.mjs \
  --in ../backups/gonoi-prod-cutover-<YYYYMMDD-HHMM>.json \
  --target ../backups/cutover-work.sqlite \
  --confirm
```
Xác nhận `status: "ok"` và `restoredCounts` khớp 100% với golden baseline.

### 4.3. Chạy Dual-Migration trên file SQLite cô lập
1. **Migration 1 — Gỡ `DEFAULT '1234'` khỏi `players.pin_code`** (`scripts/migrations/phase7-p103-pin-default-v1.mjs`):
   ```bash
   # Dry-run trước
   node scripts/migrations/phase7-p103-pin-default-v1.mjs --sqlite ../backups/cutover-work.sqlite --dry-run
   # Áp dụng thật
   node scripts/migrations/phase7-p103-pin-default-v1.mjs --sqlite ../backups/cutover-work.sqlite
   ```
2. **Migration 2 — Bổ sung cột `players.must_change_pin`** (`scripts/migrations/phase7-p103-must-change-pin-v1.mjs`):
   ```bash
   # Dry-run trước
   node scripts/migrations/phase7-p103-must-change-pin-v1.mjs --sqlite ../backups/cutover-work.sqlite --dry-run
   # Áp dụng thật
   node scripts/migrations/phase7-p103-must-change-pin-v1.mjs --sqlite ../backups/cutover-work.sqlite
   ```

### 4.4. Re-export bản Backup v3 đã Migrate
Xuất lại toàn bộ schema và dữ liệu đã migrate từ `cutover-work.sqlite` ra file JSON v3 mới:
```bash
node scripts/db-backup.mjs \
  --sqlite ../backups/cutover-work.sqlite \
  --out ../backups/gonoi-prod-migrated-<YYYYMMDD-HHMM>.json
```
*(Khuyến nghị mã hóa thêm một bản `.json.enc` của file đã migrate để lưu vết phục hồi sau cutover.)*

---

## 5. Giai Đoạn 4: Restore Lên Turso Production Mới & Kiểm Chứng

### 5.1. Tạo Turso Production Database mới (trống)
```bash
turso db create fchdhgonoi-prod-cutover-nguyenthetiengit01-collab --group default
turso db show fchdhgonoi-prod-cutover-nguyenthetiengit01-collab --url
turso db tokens create fchdhgonoi-prod-cutover-nguyenthetiengit01-collab
```
*(Xác nhận URL từ `turso db show --url` khớp chính xác `libsql://fchdhgonoi-prod-cutover-nguyenthetiengit01-collab.aws-ap-northeast-1.turso.io`.)*

### 5.2. Chạy `scripts/p103-cutover-restore.mjs`
Script sử dụng biến môi trường riêng `TURSO_CUTOVER_TARGET_DATABASE_URL` và `TURSO_CUTOVER_TARGET_AUTH_TOKEN` (từ chối trùng lặp với `TURSO_DATABASE_URL` của Production cũ hay Staging, và **bắt buộc khớp chính xác** `APPROVED_CUTOVER_TARGET_HOST` = `fchdhgonoi-prod-cutover-nguyenthetiengit01-collab.aws-ap-northeast-1.turso.io` và `APPROVED_CUTOVER_TARGET_DB_NAME` = `fchdhgonoi-prod-cutover-nguyenthetiengit01-collab`; cờ `--expected-target-host <hostname>` chỉ là xác nhận bổ sung thứ hai, **không** mở rộng hay thay thế allowlist):
1. **Chạy `--dry-run` trước** (mặc định không ghi):
   ```bash
   TURSO_CUTOVER_TARGET_DATABASE_URL="<new-prod-turso-url>" \
   TURSO_CUTOVER_TARGET_AUTH_TOKEN="<new-prod-rw-token>" \
     node scripts/p103-cutover-restore.mjs \
       --in ../backups/gonoi-prod-migrated-<YYYYMMDD-HHMM>.json \
       --dry-run
   ```
   Kiểm tra output preflight: target là DB mới/trống, payload v3 hợp lệ, số lượng bảng & dòng dự kiến khớp baseline.
2. **Chạy `--apply --confirm-production-cutover`**:
   ```bash
   TURSO_CUTOVER_TARGET_DATABASE_URL="<new-prod-turso-url>" \
   TURSO_CUTOVER_TARGET_AUTH_TOKEN="<new-prod-rw-token>" \
     node scripts/p103-cutover-restore.mjs \
       --in ../backups/gonoi-prod-migrated-<YYYYMMDD-HHMM>.json \
       --apply --confirm-production-cutover
   ```

### 5.3. Kiểm chứng sau Restore (Post-Restore Verification)
Kiểm tra trực tiếp trên Turso Production DB mới (có thể dùng `turso db shell <new-prod-db-name>` hoặc script kiểm chứng read-only):
- **Row counts**: Số lượng dòng của mọi bảng (`players`, `matches`, `match_attendances`, `other_incomes`, `expenses`, `team_settings`, `audit_logs`, v.v.) phải **khớp chính xác** với golden baseline.
- **`schema_migrations`**: Có đủ cả 2 bản ghi `phase7-p103-pin-default-v1` và `phase7-p103-must-change-pin-v1`.
- **`pin_code DEFAULT`**: `PRAGMA table_info(players);` xác nhận cột `pin_code` có `dflt_value` là `''` (không còn `'1234'`).
- **`must_change_pin`**: `PRAGMA table_info(players);` xác nhận cột `must_change_pin` tồn tại (`INTEGER NOT NULL DEFAULT 0`).
- **Toàn vẹn cấu trúc**:
  - `PRAGMA integrity_check;` trả về `ok`.
  - `PRAGMA foreign_key_check;` trả về `0` dòng vi phạm.

---

## 6. Giai Đoạn 5: Chuyển Đổi Vercel Env Sang DB Mới (Trong Chế Độ Freeze)

> [!WARNING]
> **Thứ tự bắt buộc:** Giữ nguyên `P103_CUTOVER_FREEZE_WRITES=true` khi đổi `TURSO_DATABASE_URL` / `TURSO_AUTH_TOKEN` sang DB Production mới, sau đó **Redeploy Production** để biến môi trường mới có hiệu lực. Chỉ tắt `P103_CUTOVER_FREEZE_WRITES` **sau khi** smoke test ở chế độ chỉ đọc đã pass.

1. Xác nhận `P103_CUTOVER_FREEZE_WRITES=true` đang bật trên **Vercel Dashboard → Project Settings → Environment Variables (Production)**.
2. Cập nhật `TURSO_DATABASE_URL` và `TURSO_AUTH_TOKEN` trên Vercel **Production** trỏ sang **Turso Production DB mới** (không sửa môi trường `Preview`).
3. Thực hiện **Redeploy Production** trên Vercel Dashboard và đợi deployment mới đạt trạng thái `Ready`.
4. **Chạy Smoke Tests (Chế độ Read-Only Freeze)** (xem Mục 7.1).
5. **Mở khóa ghi (Unfreeze Writes)**:
   - Chỉ khi toàn bộ Smoke Test mục 7.1 đạt: cập nhật `P103_CUTOVER_FREEZE_WRITES=false` (hoặc xóa biến) trên Vercel Production và thực hiện Redeploy Production.
6. **Chạy Smoke Tests (Sau khi mở khóa ghi)** (xem Mục 7.2).
7. Dọn dẹp file `.json` plaintext và `.sqlite` tạm trên máy vận hành (`rm -f ...`).

---

## 7. Smoke Tests (Trong Read-Only Freeze & Sau Khi Mở Khóa Ghi)

### 7.1. Smoke Tests khi đang đóng băng ghi (`P103_CUTOVER_FREEZE_WRITES=true`)
- `GET https://fchdhgonoi.vercel.app/api/health`: trả HTTP `200`, JSON `{ "status": "ok", "db": "connected", ... }`.
- Trang chủ (`/`), danh sách cầu thủ công khai, `/bao-cao-tai-chinh`, `GET /api/team` (Guest), `GET /api/auth` (Guest) và `GET /api/media/legacy`: hiển thị đầy đủ dữ liệu, số dư quỹ khớp với sổ cũ, 0 ghi DB/Blob.
- *(Với cookie `fc_session` Manager đã lấy từ trước freeze)* `GET /api/audit-logs` và `GET /api/export`: trả HTTP `200` với 0 DDL/DML và 0 ghi Blob.
- Thử gọi `POST /api/team`, `POST /api/auth`, `POST /api/media/upload` và `POST /api/media/client-upload`:
  - Khi **Edge WAF Deny** đang bật: trả HTTP **`403`** tại edge.
  - Khi kiểm tra trực tiếp lớp ứng dụng **`guardCutoverWrite()`** (WAF đã tắt hoặc test nội bộ): trả HTTP **`503`** (`code: "CUTOVER_WRITE_FROZEN"`, `Cache-Control: no-store`, `Retry-After: 300`), không làm thay đổi dữ liệu trong DB mới hay Vercel Blob. *(Lưu ý: `POST /api/auth` bị khóa trong thời gian freeze để chặn auto-rehash; kiểm tra đăng nhập mới thực hiện ở mục 7.2 sau khi mở khóa ghi.)*

### 7.2. Smoke Tests sau khi mở khóa ghi (`P103_CUTOVER_FREEZE_WRITES=false`)
- `GET /api/health` trả HTTP `200`.
- Đăng nhập Manager (`POST /api/auth`) và kiểm tra `GET /api/audit-logs`: đọc được nhật ký cũ bình thường.
- Thực hiện một thao tác ghi có kiểm soát (ví dụ Manager thực hiện đổi/reset mật khẩu cho 1 tài khoản thử nghiệm hoặc ghi nhận 1 điểm danh test rồi hoàn tác) → thành công, có bản ghi mới trong `audit_logs`.
- Kiểm tra luồng `must_change_pin`: tài khoản vừa được reset bị chặn API nghiệp vụ với HTTP `403 PIN_CHANGE_REQUIRED` cho tới khi hoàn tất `change_own_password`.
- **Đối chiếu Blob mồ côi (Orphan Reconciliation)**: Nếu có upload in-flight trong cửa sổ `[T_freeze - 60s, T_freeze + 60s]`, đối chiếu danh sách Blob mới tạo với các cột URL trong DB (`players`, `club_posts`, `sponsors`) và xóa các Blob object chưa được tham chiếu.
- Kiểm tra `npx vercel logs` không có lỗi 500 hoặc lỗi kết nối Turso.

---

## 8. Chiến Lược Rollback (Trước vs Sau Khi Có Giao Dịch Mới)

### 8.1. Rollback TRƯỚC khi mở khóa ghi trên Target DB (`P103_CUTOVER_FREEZE_WRITES=true`)
Tại thời điểm này, **chưa có bất kỳ giao dịch ghi mới nào** phát sinh trên DB Production mới; DB Production cũ (Source DB) vẫn nguyên vẹn 100%. Nếu Source DB đã bị thu hồi RW token cũ ở Stage 2:
1. **Tuyệt đối không dùng lại RW token cũ đã bị thu hồi**. Owner hoặc operator được ủy quyền phải cấp **một RW token mới** trên Turso Control Plane cho **Source DB** (xác minh chính xác Source DB host và database identity; không nhầm credential Source DB và Target DB).
2. **Giữ nguyên Write Freeze** (`P103_CUTOVER_FREEZE_WRITES=true`) trong suốt quá trình thay đổi credential/database.
3. Trên Vercel Dashboard (Production), cập nhật `TURSO_DATABASE_URL` về **Source DB**, cập nhật `TURSO_AUTH_TOKEN` bằng **RW token mới**, và khôi phục `MEDIA_STORAGE_ENABLED=true` nếu cần cho rollback theo cấu hình được Owner duyệt.
4. Nếu lỗi đến từ code mới, thực hiện rollback code; đồng thời **bắt buộc Redeploy Production** để Environment Variables mới có hiệu lực (vì **`Vercel Instant Rollback` chỉ hoàn tác code Deployment, không tự khôi phục Environment Variables đã thay đổi**).
5. Xác minh Deployment đạt **`Ready`** và Production alias đang phục vụ đúng Deployment.
6. Chạy smoke tests `GET /api/health`, `/bao-cao-tai-chinh` và các kiểm tra read-only.
7. Chỉ tắt `P103_CUTOVER_FREEZE_WRITES` / `P103_CUTOVER_FREEZE_CALLBACKS` (Unfreeze + redeploy) sau khi toàn bộ kiểm chứng đạt.

### 8.2. Rollback SAU khi đã mở khóa ghi và có giao dịch/thay đổi mới
> [!CAUTION]
> **TUYỆT ĐỐI KHÔNG** trỏ thẳng về DB Production cũ hoặc ghi đè lại DB cũ nếu đã có giao dịch tài chính, điểm danh, reset PIN hay `audit_logs` mới phát sinh trên DB mới. Việc rollback mù quáng sẽ làm **mất trắng giao dịch mới** của đội bóng.

Quy trình bắt buộc khi cần xử lý sự cố sau khi đã có giao dịch mới:
1. **Đóng băng ghi ngay lập tức**: Đặt lại `P103_CUTOVER_FREEZE_WRITES=true` trên Vercel Production và redeploy để ngăn dữ liệu tiếp tục phân kỳ.
2. **Chụp backup khẩn cấp DB mới**:
   ```bash
   TURSO_DATABASE_URL="<new-prod-turso-url>" \
   TURSO_AUTH_TOKEN="<new-prod-rw-token>" \
     node scripts/db-backup.mjs --out ../backups/gonoi-incident-snapshot-<YYYYMMDD-HHMM>.json
   ```
3. **Đánh giá Fix-Forward vs Rollback có đối soát**:
   - **Ưu tiên Fix-Forward**: Nếu lỗi chỉ nằm ở UI/API code (dữ liệu DB mới chuẩn), giữ nguyên DB mới, vá hotfix hoặc rollback code có tương thích schema, rồi mở khóa ghi.
   - **Nếu bắt buộc phải quay lại DB cũ**: Thực hiện **đối soát bắt buộc (Mandatory Reconciliation)** toàn bộ các bảng có phát sinh (`audit_logs`, `matches`, `match_attendances`, `other_incomes`, `expenses`, `players`) giữa bản snapshot sự cố và DB cũ; xuất danh sách giao dịch chênh lệch và nhập/bù đầy đủ (replay) sang DB đích trước khi mở khóa ghi cho người dùng.

---

## Tài Liệu Liên Quan
- [p103-production-cutover-checklist.md](p103-production-cutover-checklist.md) — Checklist thực thi từng bước tại thời điểm cắt chuyển.
- [operations-runbook.md](operations-runbook.md) — Runbook vận hành tổng quát.
- [p103-account-recovery-runbook.md](p103-account-recovery-runbook.md) — Quy trình tái cấp mật khẩu 4 đợt sau khi cắt chuyển P1-03.
- [turso-staging-guide.md](turso-staging-guide.md) — Hướng dẫn diễn tập trên Turso Staging.
