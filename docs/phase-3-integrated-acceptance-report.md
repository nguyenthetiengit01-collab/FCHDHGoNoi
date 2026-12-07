# Phase 3 – Integrated Acceptance Report

- **Project**: FC HĐH Gò Nổi tại TP.HCM
- **Branch**: `feat/phase-3.5-integrated-uat`
- **Base**: `origin/integration/phase-3-premium-uiux` (`b40974251d48235d65389aaddb21c4310eff65ab`)
- **Date**: `2026-12-06` (cập nhật đồng bộ PR #31 Release Readiness: `2026-12-07`)

---

## 1. Consolidated Integration Acceptance Matrix (Workstream A)

| Hành trình / Phân hệ | Vai trò | Cơ chế kiểm chứng | Trạng thái | Bằng chứng |
| :--- | :--- | :--- | :---: | :--- |
| Public Guest Portal (`/`, `/hoat-dong`, `/hoat-dong/[id]`, `/bao-cao-tai-chinh`, `/nha-tai-tro`, `/cau-chuyen-go-noi`) | Guest | Playwright E2E (`phase322`, `phase65`) + Axe WCAG 2.2 AA | **PASS** | 13/13 public E2E tests pass (`360–1440px`, reflow 200%, `prefers-reduced-motion`, mobile drawer Escape & focus restoration) |
| Public Athlete Profile & Not-Found (`/cau-thu/1`, `/cau-thu/999999`) | Guest | Playwright E2E (`phase65`, `phase35`) + Vitest (`athleteProfile.test.ts`) | **PASS** | Skip-link, `<main>`, 0 PII leak, 0 axe violations |
| Authentication, Session Restoration & Rate Limiting | Player / Manager | Playwright E2E (`phase34`, `phase35`) + Vitest (`auth.test.ts`, `authPhase5A.test.ts`) | **PASS** | Login thật qua `/api/auth`, fail-closed Redis/HMAC tests pass |
| Schedule, RSVP & Matchday Roster Poster | Player / Manager | Playwright E2E (`phase35`) + Unit (`uiStandardizationPhase33.test.ts`) | **PASS** | Player RSVP `"Có Mặt"` (`aria-pressed="true"`), `MatchdayRosterPoster` `<dialog>` + `useDialogA11y` |
| Player Personal Profile & Gallery | Player | Unit/SSR (`uiStandardizationPhase33.test.ts`) + Touch target `min-h-11` | **PASS** | Cập nhật `PlayerPersonalTab.tsx` RSVP `min-h-11` |
| Matrix & Responsive Data Tables (`MatrixTab`, `AnalyticsCenterTab`, `FinanceTab`) | Player / Manager | Playwright E2E (`phase34`: `360, 390, 767, 768, 1024, 1440px`) + Vitest (`responsiveTablesPhase34.test.ts`) | **PASS** | Mobile card ↔ Desktop table boundary `767/768`, Tab+Arrow keyboard scroll, Player RBAC `403` |
| Club Dashboard & Analytics Center | Manager | Vitest (`analyticsPhase4.test.ts`, `dashboardIntelligence.test.ts`) + Playwright UI E2E (`phase34`) | **PASS** | Server RBAC + SQLite rollup (Vitest) & UI responsive/accessibility (Playwright) |
| Finance Ledger, Other Income & Excel 5-Sheet Import/Export | Manager | Playwright E2E (`phase34`) + Vitest (`excelRoundTripP0.test.ts`, `financialApiP1.test.ts`, `financialReconciliationPhase2.test.ts`) | **PASS** | Không thay đổi công thức tài chính, điểm danh hay Excel 5-sheet |
| Sponsors & Club Posts | Manager / Player | Vitest (`sponsors.test.ts`, `clubPhotoGallery.test.ts`) + Touch target `min-h-11` | **PASS** | Upload controls đạt `min-h-11` trên mobile |
| **Feedback Center & Mobile Bottom Nav (Phase 3.5 / 3.5.2)** | Player / Manager | Vitest (`feedbackPhase35.test.ts` 6/6, `mobileNav.test.ts` 2/2) + Playwright E2E (`phase35-integrated-uat.spec.ts` 4/4) | **PASS** | Player gửi, Manager lọc/trả lời/cập nhật status (bắt buộc nội dung khi `replied`, bảo toàn phản hồi cũ khi bỏ qua trường), Player đọc phản hồi, thanh điều hướng mobile cố định (`Góp ý` / `Hộp thư`) tại `320–430px`, RBAC/CSRF/IDOR `401/403` |

---

## 2. Kết quả Quality Gates hợp nhất

> [!NOTE]
> **Mốc lịch sử Phase 3.5 ban đầu (2026-12-06)**: `44 files / 355 Vitest tests`, `20/20 Playwright E2E` (`phase35-integrated-uat.spec.ts`: `3/3`).
> Bảng dưới đây phản ánh **trạng thái hiện tại của PR #31** sau các bước bổ sung **Phase 3.5.1 (Environment Hardening)**, **Phase 3.5.2 (Mobile Bottom Nav Refinement)** và **PR #31 Pre-Merge Remediation (2026-12-07)**.

| Quality Gate | Lệnh thực thi | Kết quả hiện tại (2026-12-07) |
| :--- | :--- | :---: |
| **Vitest Unit & Integration** | `npm test -- --maxWorkers=1` | **PASS** — 46 files, 368 tests passed |
| **ESLint** | `npm run lint` | **PASS** — 0 errors |
| **TypeScript** | `npx tsc --noEmit` | **PASS** — 0 errors |
| **Next.js Production Build** | `npm run build` | **PASS** — 16 routes compiled |
| **Playwright E2E & Axe WCAG 2.2 AA** | `PLAYWRIGHT_USE_NEXT_START=true npm run test:e2e` | **PASS** — 21/21 tests passed (`phase35-integrated-uat.spec.ts`: 4/4) |
| **Bundled SQLite Integrity (`data/gonoifc.sqlite`)** | `Get-FileHash -Algorithm SHA256` | **PRESERVED** (`A3D978C260BFB31D74BD81EC3C347825F872398345970CFFFEB0D44A23215590`) |
