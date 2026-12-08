# Phase 6.1 — Unified Design System Specification (Delta & Consolidation)

- **Project**: FC HĐH Gò Nổi tại TP.HCM (`FCHDHGoNoi`)
- **Baseline**: `integration/phase-3-premium-uiux` @ `23eecfb29a26ec3935a000c6bff90cd0d68b9479` (evolving Phase 6 baseline `0e17ce9a`)
- **Source of Truth**: `AGENTS.md`, `src/app/globals.css`, `src/components/ui/`
- **Principle**: Evolve and consolidate existing `@theme` and `:root` tokens — do **not** create a parallel design system.

---

## 1. Brand Identity & 70-25-5 Visual Rule

- **70% Surface & Backdrop**: Deep Sport Navy (`#040e1a` → `#081a33` → `#0b2447`) for Public Broadcast pages; Technical Slate (`#f1f5f9` / `#ffffff`) for high-density Player/Manager Workspace.
- **25% Typography & Technical Borders**: High-contrast Slate/White (`#092244` on light, `#f8fafc`/`#cbd5e1` on dark, `border-white/10`, `border-slate-200`).
- **5% Brand Accents**: Royal Gold (`#d4af37` / `#ffd700` / `#fde047`) & Pitch Emerald (`#059669` / `#10b981`).
- **Anti-AI-Template Guardrails**: Zero generic purple-pink gradients; sharp `8px–12px` corners (`rounded-lg`, `rounded-[10px]`, `rounded-xl`); `tabular-nums` on all financial/match numbers; `Barlow Condensed` uppercase display headers.
- **Geographic Identity**: Club-wide label `Xã Gò Nổi • TP. Đà Nẵng`; player hometown badges preserve `Điện Phong - Điện Trung - Điện Quang`.

---

## 2. Color Palette & Semantic Tokens (`src/app/globals.css`)

### 2.1 Existing `@theme` Primitives (Keep & Enforce)
| Group | Token | Hex | Usage |
| :--- | :--- | :--- | :--- |
| **Navy Scale** | `--color-navy-950` | `#040e1a` | Deepest public/footer backdrop |
| | `--color-navy-900` | `#081a33` | Public portal primary surface |
| | `--color-navy-800` | `#092244` | Dark card base / primary ink on light |
| | `--color-navy-700` | `#0b2447` | Elevated dark card / mobile nav bar |
| | `--color-navy-600` | `#0d2e5b` | Brand primary button / active header |
| | `--color-navy-500` | `#17488c` | Hover / secondary navy |
| | `--color-royal-600` / `500` | `#1e4fc2` / `#2f66dd` | Broadcast accent gradients |
| **Gold Scale** | `--color-gold-300` | `#fde047` | Highlight text on dark navy |
| | `--color-gold-400` | `#ffd700` | Active borders & dark focus ring |
| | `--color-gold-500` | `#d4af37` | Primary Royal Gold accent |
| | `--color-gold-600` | `#b89635` | Gold button border / hover |
| | `--color-gold-700` | `#8a6d14` | Accessible Gold text on light (`>=4.5:1` on `#fffbeb`) |
| **Light Workspace** | `--color-surface-page` | `#f1f5f9` | Workspace page background |
| | `--color-surface-card` | `#ffffff` | Card, table, input surface |
| | `--color-surface-subtle` | `#f8fafc` | Subtle header/empty surface |
| | `--color-ink-primary` | `#092244` | Primary text (`>12:1` on white) |
| | `--color-ink-secondary` | `#334155` | Secondary labels (`>9:1` on white) |
| | `--color-ink-muted` | `#64748b` | Muted metadata (`>=4.7:1` on white) |
| | `--color-line-default` / `subtle` | `#cbd5e1` / `#e2e8f0` | Input & card borders |
| **Feedback** | `--color-feedback-success` | `#059669` | Paid / attending / success |
| | `--color-feedback-warning` | `#d97706` | Pending / default PIN warning |
| | `--color-feedback-danger` | `#dc2626` | Unpaid / error / destructive |
| | `--color-feedback-info` | `#0284c7` | Info / Facebook / DF accent |
| **Focus (WCAG 2.2)** | `--color-focus-on-light` | `#092244` | `>=3:1` on all light/slate surfaces |
| | `--color-focus-on-dark` | `#ffd700` | `>=3:1` on all navy-950..600 surfaces |
| | `--color-focus-halo` | `#ffffff` | Outer dual-ring halo (`>=3:1` on dark buttons) |

### 2.2 Phase 6.2 & Phase 3.1 Implemented Tokens (`src/app/globals.css`)
- `@theme` Navy/Gold extensions: `--color-navy-975: #030912`, `--color-navy-850: #071933`, `--color-gold-450: #e6c466`, `--color-emerald-500: #10b981`, `--color-emerald-600: #059669`.
- `@theme` Dark Broadcast tokens: `--color-surface-dark: #081a33`, `--color-surface-dark-elevated: #0b2447`, `--color-ink-on-dark: #f8fafc`, `--color-ink-on-dark-muted: #94a3b8`, `--color-line-on-dark: rgba(255, 255, 255, 0.12)`.
- `:root` aliases: `--brand-navy-deepest`, `--brand-navy-dark`, `--brand-gold-light`, `--surface-broadcast-bg`, `--surface-broadcast-card`, `--surface-broadcast-elevated`, `--text-on-dark`, `--text-on-dark-muted`, `--border-on-dark`, `--shadow-dark-card`.
- **Export-Safe Exception**: `MatchdayRosterPoster.tsx` (poster capture element `posterRef`) and `BroadcastAthleteCard.tsx` export-safe SVG/canvas layers retain explicit hex constants where required by `html-to-image` / Canvas PNG rendering.

---

## 3. Typography

- **Display Font**: `Barlow Condensed` (`--font-display`, weights `600`, `700`, `800`, subsets `latin`, `vietnamese`, `display: "swap"` in `src/app/layout.tsx:12-17`), applied via `.font-display` (`uppercase tracking-tight`).
- **Body Font**: `Inter, -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif` (`src/app/globals.css:107`), `line-height: 1.5`, `antialiased`.
- **Tabular Numbers**: Mandatory `tabular-nums` on all VND amounts, match scores, jersey numbers, dates, and attendance counts.
- **Responsive Type Scale**:
  - Hero Display: `clamp` / responsive `text-[18vw] sm:text-[14vw] lg:text-[11rem]–[13rem]` (leading `0.82`).
  - Page `<h1>` (Workspace / Standalone): `text-xl sm:text-3xl font-extrabold tracking-tight`.
  - Section `<h2>`: `text-lg sm:text-2xl font-bold`.
  - Card `<h3>`: `text-base sm:text-lg font-bold` (`CardTitle`).
  - Body: `text-sm sm:text-base` (`14px–16px`); Form controls: `0.9375rem` (`15px`, prevents iOS auto-zoom while staying readable); Micro labels: `text-xs` (`12px`, avoid `<11px` for essential copy).

---

## 4. Layout, Spacing & Border Radius

- **Container Widths**:
  - Public Broadcast Portal: `max-w-[1600px] px-5 sm:px-10 lg:px-16` (`WRAP`).
  - Workspace & Standalone Subpages: `max-w-7xl mx-auto px-3 sm:px-6`.
- **Spacing Scale**: Standard Tailwind `4px` base (`gap-2`, `gap-3`, `gap-4`, `p-4 sm:p-5` for cards, `space-y-5` between workspace sections, `py-14 sm:py-20` between public sections).
- **Breakpoints**: Mobile-first `<640px` (`360×800`, `390×844`), `sm: 640px`, `md: 768px` (`768×1024`), `lg: 1024px`, `xl: 1280px` (`1440×900`).
- **Mobile Safe Areas**: `viewportFit: "cover"` (`layout.tsx:67`), `pt-[env(safe-area-inset-top)]` (`TeamManagerApp.tsx:497`), `.safe-bottom { padding-bottom: env(safe-area-inset-bottom); }` (`globals.css:358-360`), `pb-20 md:pb-8` on authenticated shell to clear the fixed bottom nav.
- **Border Radius Contract (`8px–12px` Standard + Compact Exception)**:
  - Card, modal (`dialog:modal`, `cropper-dialog`, `poster-dialog` = `0.75rem`), table, button, input, select, tab: **8–12px** (`rounded-lg` = `8px`, `rounded-[10px]` = `10px`, `rounded-xl` = `12px`).
  - **Compact Chip/Badge Exception**: Dense inline chips and badges may use `rounded-md` (`6px` / `0.375rem`) where needed for data density; this is an explicit compact exception, not part of the `8–12px` container/control rule.
  - **Prohibited**: `rounded-2xl` (`16px`) and `rounded-3xl` (`24px`) are eliminated across all `src/**/*.tsx`. `rounded-full` is reserved strictly for circular avatars and 8–10px status dots.

---

## 5. Component Inventory & Standards (`src/components/ui/`)

| Component | Contract, Variants & States | Surface & Accessibility |
| :--- | :--- | :--- |
| **`Button`** | `primary \| secondary \| gold \| outline \| ghost \| danger`; `sm \| md \| lg`; `loading` (`aria-busy`); `leftIcon`/`rightIcon`; `disabled`. | `surface="light \| dark"`; `min-h-11` (`44px`) on mobile (`sm`: `min-h-11 md:min-h-9`); `focus-visible:outline-focus-on-light` or `focus-visible:outline-focus-on-dark`. |
| **`Card` / `StatCard`** | `Card` (`default \| navy \| subtle`, `rounded-xl`); `CardHeader`, `CardTitle`; `StatCard` with `navy \| emerald \| rose \| amber \| gold \| sky` left accent + `tabular-nums`. | `CardHeader`, `CardTitle`, and `StatCard` support `surface="light \| dark"`. |
| **`Badge` / `PositionBadge`** | `neutral \| navy \| gold \| success \| warning \| danger \| info \| purple`; `sm \| md`. `GK` Emerald, `DF` Blue, `MF` Amber, `FW` Rose, `ĐN` Purple. | `surface="light \| dark"`; compact `rounded-md` (`6px`) badge exception. |
| **`Input`, `Select`, `Textarea`, `FormField`** | `min-h-11` (`44px`), `hasError`, auto `id`, `aria-describedby`, `aria-invalid`, `required` indicator. | `surface="light \| dark"` (`.form-input-dark` etc.) with WCAG AA contrast on dark navy. |
| **`LoadingState` / `EmptyState` / `ErrorState` / `ConfirmDialog`** | Unified async & empty state views in `ui/StateViews.tsx`; `ConfirmDialog` replaces native `window.confirm`. | `surface="light \| dark"` on `LoadingState`, `EmptyState`, `ErrorState`; `role="status"` / `role="alert"`. |
| **`Toast`** | `success \| error \| warning \| info` with semantic Lucide icons. | `role="status"` (`aria-live="polite"`) for `success`/`info`, `role="alert"` (`aria-live="assertive"`) for `error`/`warning`, `min-h-11 min-w-11` close button. |
| **`ModalDialog`** | Native `<dialog showModal()>`, `size="sm \| md \| lg \| xl"`, `aria-labelledby`, `closedby="any"`, `useDialogA11y` focus-trap/restore, `12px` (`rounded-xl`) radius. | `surface="light \| dark"` (`ds-dialog-dark`), `min-h-11 min-w-11` close button. |
| **`PageContainer` / `SectionHeader` / `Toolbar` / `FilterBar`** | Layout foundations (`ui/Layout.tsx`): `variant="workspace \| broadcast"`, `headingAs="h1 \| h2 \| h3"`, `displayFont`. | `surface="light \| dark"`; standardizes `max-w-7xl` (Workspace) and `max-w-[1600px]` (Broadcast). |
| **`Table` (`.ds-table-wrap` / `.matrix-table`)** | Horizontal scroll containment (`overscroll-behavior-x: contain`), sticky first column on Matrix, `md:hidden` card view for wide ledgers. | Preserves `tabular-nums` and mobile touch ergonomics. |

### 5.1 Usage Examples

```tsx
import {
  PageContainer,
  SectionHeader,
  Toolbar,
  Button,
  Badge,
  FormField,
  Input,
  ModalDialog,
  Toast,
} from "@/components/ui";

<PageContainer variant="workspace">
  <SectionHeader
    eyebrow="Quản lý đội bóng"
    title="Danh sách cầu thủ"
    actions={<Button variant="primary" size="md">Thêm cầu thủ</Button>}
  />
  <Toolbar className="mt-4">
    <Badge variant="gold">Xã Gò Nổi • TP. Đà Nẵng</Badge>
  </Toolbar>
</PageContainer>;
```

---

## 6. Visual Interaction & Accessibility States

- **Hover**: Subtle surface/border shift (`hover:bg-navy-500`, `hover:border-gold-500`), zero layout shift.
- **Active**: `scale(0.98)` on buttons (disabled under `prefers-reduced-motion: reduce`).
- **Focus-visible**: `2px solid var(--focus-on-light)` + `2px` white halo on light surfaces; `2px solid var(--focus-on-dark)` (`#ffd700`) on dark navy surfaces; `Highlight` under `forced-colors: active`.
- **Disabled / Loading**: `opacity: 0.55–0.6`, `cursor: not-allowed`, `aria-busy="true"` + `Loader2` spinner on loading buttons.
- **Reduced Motion**: Extend `globals.css:203-225` so `@media (prefers-reduced-motion: reduce)` also disables `.animate-pulse`, `.animate-spin` (or slows/replaces decorative spins), and `.animate-fade-in`.
