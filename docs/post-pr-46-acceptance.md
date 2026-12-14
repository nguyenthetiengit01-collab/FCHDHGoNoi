# Biên bản nghiệm thu sau PR #46

**FC HĐH Gò Nổi tại TP.HCM · 14/12/2026 · [`c924502`](https://github.com/nguyenthetiengit01-collab/FCHDHGoNoi/commit/c92450287b95d1ed1899d309867f264ac5dce4d0)**

**Đã nghiệm thu 12/13 tiêu chí.** Tất cả 12 mục đã thực hiện đều đạt. A5 chờ bản cập nhật service worker tiếp theo. Kết luận này áp dụng cho PWA và đổi PIN trong phạm vi dưới đây. Các phát hiện về dữ liệu trả về, cấu hình HTTP và hiệu năng vẫn cần theo dõi.

## Kết quả người dùng xác nhận

| Mục | Môi trường | Kết quả và bằng chứng |
| --- | --- | --- |
| A1–A4 | Production, Chrome trên Android | Đạt 4/4. Cài đặt, biểu tượng, mở độc lập, ngoại tuyến và phục hồi. |
| I1–I4 | Production, Safari trên iPhone | Đạt 4/4. Thêm vào màn hình chính, mở độc lập, thao tác khi có bàn phím, ngoại tuyến và phục hồi. |
| P1–P4 | Preview Staging, Player QA | Đạt 4/4. Tải lại vẫn khóa, từ chối mã trùng, mất mạng rồi thử lại, đăng nhập lại bằng mã mới. |
| A5 | Android, Chrome | Chưa thực hiện. Giữ bản đã cài và kiểm tra khi có service worker mới. |

Trước P1, API đăng nhập và đọc lại phiên đều yêu cầu đổi PIN. Sau P4, nhật ký Staging ghi đúng một lần đổi thành công kể từ lần đặt lại cuối. Cờ bắt buộc đổi PIN đã tắt và phiên Player hoạt động. Kết quả P2 và tình huống ngắt mạng ở P3 do người thử xác nhận. Không lưu thông tin đăng nhập trong biên bản.

Chưa ghi nhận mẫu máy, phiên bản hệ điều hành và trình duyệt cụ thể. Xem [checklist thiết bị và cách hoàn tất A5](./pwa-real-device-checklist.md).

## Phạm vi nhánh sau nghiệm thu

Các xác nhận thủ công ở trên thuộc bản `c924502`. Nhánh `codex/post-46-quality-acceptance` chỉ được kiểm thử cục bộ. Trước khi phát hành, chạy CI trên cùng một PR, xác minh lại ngoại tuyến trên thiết bị và kiểm tra quyền truy cập bằng dữ liệu QA. Chưa có kết quả A5 trên điện thoại.

Ở lần chạy đầu, 57/58 bài Playwright đạt. Trace 390 px ghi nhận cú bấm **Thử tải lại** nhưng không có yêu cầu điều hướng mới trong 20 giây. Chưa đủ bằng chứng khẳng định nguyên nhân duy nhất. [Trang ngoại tuyến](../src/app/offline/page.tsx) dùng liên kết HTML trỏ về địa chỉ đang mở để trình duyệt xử lý ngay cả trước khi React sẵn sàng. [Service worker](../public/sw.js) dùng phiên bản bộ nhớ đệm mới để thay trang cũ khi cập nhật. [Bài kiểm tra PWA](../tests/e2e/pwa-offline.spec.ts) kiểm tra cả tham số trên đường dẫn sau khi kết nối lại.

## Kiểm tra tự động

[CI sau hợp nhất trên main](https://github.com/nguyenthetiengit01-collab/FCHDHGoNoi/actions/runs/49237681093) đã đạt cả ba job gồm Quality Gates, Playwright Linux và Playwright Windows. Bảng dưới ghi kết quả trên nhánh mới. Hai thư mục tạm được tạo từ `git archive` của `c924502`, sau đó nhận cùng các tệp mã nguồn đã sửa. Máy chạy Node 22.23.5 cho các công cụ kiểm thử. Trình cài npm 11.6.2 dùng Node hệ thống 24.12.0 nên có cảnh báo phiên bản khi cài.

| Phép kiểm | Kết quả cục bộ |
| --- | --- |
| `npm ci` | Cài thành công từ lockfile trong cả hai thư mục tạm. |
| `npm run lint` và `tsc --noEmit` | Đạt cả hai. |
| `npm test -- --maxWorkers=1` | 420/420 bài đạt trong 51 tệp. |
| `npm run build` | Đạt với Next.js 15.5.29, tạo 16/16 trang tĩnh. |
| `npm run test:e2e` | 58/58 bài đạt trong 11,7 phút, không còn cảnh báo ảnh QA không hợp lệ. Chạy riêng PWA hai lần đạt 6/6. |
| `npm audit` | 0 phát hiện trong báo cáo tại thời điểm kiểm tra. Cảnh báo ESLint 9.39.5 đã hết hỗ trợ cần theo dõi riêng. |

Bài xác thực thu tiền ban đầu chạy 46 yêu cầu trong một test, có lần vượt giới hạn 5 giây. [Các ca tài chính](../src/lib/financialApiP1.test.ts) nay chia thành bảy ca cho các giá trị không hợp lệ và một ca cho giá trị thiếu. Giữ nguyên 46 kỳ vọng HTTP 400 và giới hạn thời gian. Số bài Vitest tăng do cách nhóm này và một bài mới kiểm tra quyền riêng tư.

Playwright chạy Chromium với SQLite tổng hợp, một worker, Analytics tắt. Các bài kiểm tra bao gồm giao diện từ 360 đến 1440 px, phân quyền, thu chi và thử lại, hồ sơ, điểm danh, đổi PIN, PWA và các quy tắc axe tự động. Kết quả axe chỉ áp dụng cho trạng thái và trang được kiểm tra.

## Bảo mật và chất lượng dữ liệu

1. **Giới hạn dữ liệu hồ sơ.** [Hàm đọc dữ liệu đội](../src/lib/db.ts) lấy toàn bộ cột cầu thủ. Trước khi sửa, [bộ lọc vai trò](../src/lib/auth.ts) sao chép hàng gốc rồi ghi đè một số trường. Thử với một hàng giả lập chứa `must_change_pin` và `gallery_urls_json` cho thấy cả hai trường vẫn còn trong kết quả dành cho khách và Player xem người khác. Số điện thoại, tên đăng nhập, PIN và ghi chú đã được che. Hai danh sách thu khác và chi của khách rỗng. Đây là kiểm tra hàm cục bộ, không truy xuất hồ sơ thật để kiểm chứng. Bản sửa dùng danh sách trường công khai cho hồ sơ và thêm các trường riêng của chính chủ theo [hợp đồng dữ liệu](./data-contracts.md). [Bài hồi quy](../src/lib/securityPhase1.test.ts) xác nhận khách và người khác không nhận cờ đổi PIN. Chuỗi ảnh gốc được loại khỏi cả ba trường hợp khách, chính chủ và người khác.
2. **Cấu hình HTTP.** Phản hồi đầu tiên của trang chủ công khai có HSTS. Không thấy `Content-Security-Policy`, `X-Frame-Options`, `X-Content-Type-Options`, `Referrer-Policy` và `Permissions-Policy`. Đề xuất thử chính sách CSP ở chế độ báo cáo trên Preview, kiểm tra nhúng nội dung và ảnh trước khi áp dụng. Quan sát này chỉ áp dụng cho trang đã đo.
3. **Ảnh QA.** Trước khi sửa, [dữ liệu khởi tạo](../tests/e2e/initSyntheticQaDb.ts) tham chiếu `/images/hinhanh-webp/01.webp` và `/images/hinhanh-webp/02.webp` không có trong bản Git. Next.js ghi cảnh báo khi tải ảnh QA. Nhánh mới dùng hai biểu tượng PNG cục bộ để tránh phụ thuộc vào ảnh cá nhân. Các ảnh thay thế chỉ kiểm tra đường dẫn và bố cục, chưa đánh giá cách cắt ảnh chân dung thật.
4. **Đóng gói.** Lần build đầu có 18/33 manifest liệt kê cả WAL và SHM do kiểm thử tạo ra trong thư mục tạm. Không suy ra nội dung gói Production từ lần build này. [Cấu hình Next.js](../next.config.ts) đã bổ sung tên cụ thể của WAL, SHM và journal bên cạnh mẫu loại trừ chung. Sau khi sửa, 0/33 manifest chứa các đường dẫn bị chặn. Đã kiểm tra trong bản tạm có SQLite tổng hợp, WAL, SHM và tệp Excel giả. [CI](../.github/workflows/ci.yml) chạy `node scripts/check-build-traces.mjs` sau bước build. Lệnh chỉ đọc danh sách đường dẫn và dừng khi phát hiện tệp thuộc nhóm bị loại. Đã thử 8 trường hợp cục bộ gồm thiếu manifest, 6 loại đường dẫn cần chặn và một phụ thuộc hợp lệ.

## Hiệu năng

Ba lượt GET tuần tự trên trang chủ Production, không đăng nhập, không tải tài nguyên con, đều HTTP 200 và `x-vercel-cache: MISS`. Đo bằng Node từ một máy, tính từ lúc gọi fetch. HTML sau giải nén là 399.518 byte mỗi lượt và không chứa ảnh Base64 nhúng.

| Chỉ số (ms) | Lượt 1 | Lượt 2 | Lượt 3 | Trung vị |
| --- | ---: | ---: | ---: | ---: |
| Nhận tiêu đề HTTP | 2.295 | 581 | 664 | 664 |
| Đọc hết HTML | 2.407 | 715 | 778 | 778 |

Lượt đầu chậm hơn hai lượt sau. Ba mẫu chưa đủ để quy nguyên nhân hoặc suy ra trải nghiệm của toàn bộ người dùng. Nên đo riêng thời gian kết nối, truy vấn và dựng trang trước khi quyết định tối ưu. Xem [thiết kế tải dữ liệu trang chủ](./adr/0002-object-storage-and-homepage-payload.md).

| First Load JS theo Next.js | Trước | Sau |
| --- | ---: | ---: |
| Trang chủ | 181 kB | 181 kB |
| Hoạt động | 140 kB | 140 kB |
| Hồ sơ cầu thủ | 133 kB | 133 kB |
| Ngoại tuyến | 110 kB | 108 kB |

Playwright đo trang chủ ở 1440 × 900 px. Lần đầu ghi nhận LCP 2.440 ms, CLS 0. Lần chạy trên nhánh mới ghi nhận LCP 2.348 ms, CLS 0. Hai mẫu đơn lẻ không chứng minh tốc độ đã cải thiện. Đây là số liệu phòng thử nghiệm trên máy chạy Next.js dev và SQLite tổng hợp. Bài kiểm tra chỉ yêu cầu LCP dương và CLS dưới 0,1. Chưa có số liệu INP hoặc phân vị 75 từ thiết bị người dùng.

## Cách kiểm tra lại

Dùng hai bản sao sạch, không mang theo tệp môi trường hay DB thật, mỗi bản cài bằng `npm ci`. Dùng Node 22.23.5 và cài Chromium theo [CI](../.github/workflows/ci.yml).

- Bản thứ nhất chạy Vitest, lint, TypeScript, build rồi kiểm tra manifest theo bảng trên. Có thể đặt tệp Excel giả và các tệp phụ SQLite tổng hợp vào bản tạm trước khi build để kiểm tra lại điều kiện loại trừ.
- Bản thứ hai chạy `npm run test:e2e -- pwa-offline.spec.ts --repeat-each=2`, rồi `npm run test:e2e`. Để Playwright khởi tạo DB riêng. Không dùng chung thư mục `.next` giữa webServer và bước build.

## Việc còn lại

- **A5** — Đợi bản cập nhật kế tiếp. Kiểm tra thông báo không che điều hướng, chỉ tab bấm cập nhật tải lại và tab khác giữ bản nháp. Ghi phiên bản trước và sau rồi mới đánh dấu đạt.
- **Redis và Analytics** — Giữ Analytics tắt. Chờ Upstash xác nhận Redis Preview có giá 0 USD và Production vẫn Free. Sau khi tách Redis, xác minh kết nối và khóa băm theo từng môi trường, kiểm tra phương án quay lui và xin phê duyệt trước khi bật. Lịch dọn dữ liệu chưa có trong [cấu hình Vercel](../vercel.json). Chỉ lên lịch sau khi kiểm tra cấu hình bí mật, chạy thử và được duyệt theo [runbook Analytics](./analytics-operations-runbook.md).
- **Phạm vi thay đổi** — Một nhánh cục bộ gồm sửa đóng gói và lọc dữ liệu, phục hồi ngoại tuyến, kiểm thử và tài liệu. Không thay đổi phiên bản thư viện, dữ liệu người dùng hoặc cấu hình dịch vụ.
