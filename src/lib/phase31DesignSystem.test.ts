import { describe, expect, it } from "vitest";
import fs from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import ts from "typescript";

const ROOT = process.cwd();
const require = createRequire(import.meta.url);

function loadTsxModule<T = Record<string, unknown>>(relPath: string): T {
  const fullPath = path.join(ROOT, relPath);
  const source = fs.readFileSync(fullPath, "utf8");
  const { outputText } = ts.transpileModule(source, {
    compilerOptions: {
      module: ts.ModuleKind.CommonJS,
      target: ts.ScriptTarget.ES2022,
      jsx: ts.JsxEmit.ReactJSX,
      esModuleInterop: true,
    },
  });

  const mod: { exports: unknown } = { exports: {} };
  const localRequire = (specifier: string) => {
    if (specifier.startsWith("@/")) {
      const resolved = path.join(ROOT, "src", specifier.slice(2));
      if (fs.existsSync(resolved + ".tsx")) {
        return loadTsxModule(path.relative(ROOT, resolved + ".tsx"));
      }
      if (fs.existsSync(resolved + ".ts")) {
        return loadTsxModule(path.relative(ROOT, resolved + ".ts"));
      }
      if (fs.existsSync(path.join(resolved, "index.ts"))) {
        return loadTsxModule(
          path.relative(ROOT, path.join(resolved, "index.ts"))
        );
      }
      return require(resolved);
    }
    if (specifier.startsWith("./") || specifier.startsWith("../")) {
      const dir = path.dirname(fullPath);
      const resolved = path.resolve(dir, specifier);
      if (fs.existsSync(resolved + ".tsx")) {
        return loadTsxModule(path.relative(ROOT, resolved + ".tsx"));
      }
      if (fs.existsSync(resolved + ".ts")) {
        return loadTsxModule(path.relative(ROOT, resolved + ".ts"));
      }
      if (fs.existsSync(path.join(resolved, "index.ts"))) {
        return loadTsxModule(
          path.relative(ROOT, path.join(resolved, "index.ts"))
        );
      }
      return require(resolved);
    }
    return require(specifier);
  };

  const fn = new Function("exports", "require", "module", outputText);
  fn(mod.exports, localRequire, mod);
  return mod.exports as T;
}

describe("Phase 3.1 – Premium Design System & Visual Foundation", () => {
  const css = fs.readFileSync(path.join(ROOT, "src/app/globals.css"), "utf8");

  it("defines dark broadcast semantic tokens in @theme and :root", () => {
    expect(css).toContain("--color-surface-dark: #081a33;");
    expect(css).toContain("--color-surface-dark-elevated: #0b2447;");
    expect(css).toContain("--color-ink-on-dark: #f8fafc;");
    expect(css).toContain("--color-ink-on-dark-muted: #94a3b8;");
    expect(css).toContain("--surface-broadcast-bg: var(--color-navy-950);");
    expect(css).toContain("--surface-broadcast-card: var(--color-surface-dark);");
    expect(css).toContain(".ds-card-dark");
    expect(css).toContain(".form-input-dark");
  });

  it("Button supports dark surface focus ring and dark variants", () => {
    const { Button } = loadTsxModule<{
      Button: React.ComponentType<Record<string, unknown>>;
    }>("src/components/ui/Button.tsx");

    const html = renderToStaticMarkup(
      React.createElement(
        Button,
        { variant: "outline", surface: "dark", size: "sm" },
        "Xem chi tiết"
      )
    );
    expect(html).toContain("ds-focus-dark");
    expect(html).toContain("border-white/25");
    expect(html).toContain("min-h-11");
  });

  it("CardHeader, CardTitle, and StatCard support dark surface", () => {
    const { Card, CardHeader, CardTitle, StatCard } = loadTsxModule<{
      Card: React.ComponentType<Record<string, unknown>>;
      CardHeader: React.ComponentType<Record<string, unknown>>;
      CardTitle: React.ComponentType<Record<string, unknown>>;
      StatCard: React.ComponentType<Record<string, unknown>>;
    }>("src/components/ui/Card.tsx");

    const cardHtml = renderToStaticMarkup(
      React.createElement(
        Card,
        { tone: "navy" },
        React.createElement(
          CardHeader,
          { surface: "dark" },
          React.createElement(CardTitle, { surface: "dark" }, "Thống kê")
        )
      )
    );
    expect(cardHtml).toContain("border-white/15");
    expect(cardHtml).toContain("text-ink-on-dark");

    const statHtml = renderToStaticMarkup(
      React.createElement(StatCard, {
        label: "Quỹ đội",
        value: "12.500.000đ",
        accent: "gold",
        surface: "dark",
      })
    );
    expect(statHtml).toContain("bg-surface-dark");
    expect(statHtml).toContain("text-gold-300");
    expect(statHtml).toContain("tabular-nums");
  });

  it("FormField propagates dark surface and error ARIA to controls", () => {
    const { FormField, Input } = loadTsxModule<{
      FormField: React.ComponentType<Record<string, unknown>>;
      Input: React.ComponentType<Record<string, unknown>>;
    }>("src/components/ui/FormControls.tsx");

    const html = renderToStaticMarkup(
      React.createElement(
        FormField,
        { label: "Tìm cầu thủ", surface: "dark", error: "Vui lòng nhập tên" },
        React.createElement(Input, { placeholder: "Nhập tên..." })
      )
    );
    expect(html).toContain("form-input-dark");
    expect(html).toContain("text-slate-200");
    expect(html).toContain("text-rose-300");
    expect(html).toContain('aria-invalid="true"');
  });

  it("StateViews support dark surface", () => {
    const { LoadingState, EmptyState, ErrorState } = loadTsxModule<{
      LoadingState: React.ComponentType<Record<string, unknown>>;
      EmptyState: React.ComponentType<Record<string, unknown>>;
      ErrorState: React.ComponentType<Record<string, unknown>>;
    }>("src/components/ui/StateViews.tsx");

    const loadingHtml = renderToStaticMarkup(
      React.createElement(LoadingState, { surface: "dark" })
    );
    const emptyHtml = renderToStaticMarkup(
      React.createElement(EmptyState, { title: "Trống", surface: "dark" })
    );
    const errorHtml = renderToStaticMarkup(
      React.createElement(ErrorState, {
        description: "Lỗi mạng",
        surface: "dark",
        onRetry: () => {},
      })
    );

    expect(loadingHtml).toContain("bg-surface-dark");
    expect(emptyHtml).toContain("text-ink-on-dark");
    expect(errorHtml).toContain("bg-rose-950/60");
    expect(errorHtml).toContain("ds-focus-dark");
  });

  it("Toast supports success, info, warning, and error variants with proper live regions", () => {
    const { Toast } = loadTsxModule<{
      Toast: React.ComponentType<Record<string, unknown>>;
    }>("src/components/ui/Toast.tsx");

    const infoHtml = renderToStaticMarkup(
      React.createElement(Toast, {
        message: "Thông tin",
        variant: "info",
        onClose: () => {},
      })
    );
    const warnHtml = renderToStaticMarkup(
      React.createElement(Toast, {
        message: "Cảnh báo",
        variant: "warning",
        onClose: () => {},
      })
    );
    expect(infoHtml).toContain('role="status"');
    expect(infoHtml).toContain('aria-live="polite"');
    expect(warnHtml).toContain('role="alert"');
    expect(warnHtml).toContain('aria-live="assertive"');
  });

  it("ModalDialog supports size and dark surface props", () => {
    const { ModalDialog } = loadTsxModule<{
      ModalDialog: React.ComponentType<Record<string, unknown>>;
    }>("src/components/ModalDialog.tsx");

    const html = renderToStaticMarkup(
      React.createElement(
        ModalDialog,
        {
          isOpen: false,
          onClose: () => {},
          title: "Chi tiết trận",
          size: "lg",
          surface: "dark",
        },
        React.createElement("p", null, "Nội dung")
      )
    );
    expect(html).toContain("ds-dialog-lg");
    expect(html).toContain("ds-dialog-dark");
    expect(html).toContain("ds-focus-dark");
  });

  it("Layout foundations render PageContainer, SectionHeader, Toolbar, and FilterBar", () => {
    const ui = loadTsxModule<{
      PageContainer: React.ComponentType<Record<string, unknown>>;
      SectionHeader: React.ComponentType<Record<string, unknown>>;
      Toolbar: React.ComponentType<Record<string, unknown>>;
      FilterBar: React.ComponentType<Record<string, unknown>>;
    }>("src/components/ui/index.ts");

    const html = renderToStaticMarkup(
      React.createElement(
        ui.PageContainer,
        { variant: "broadcast", as: "main" },
        React.createElement(ui.SectionHeader, {
          eyebrow: "FC HĐH Gò Nổi",
          title: "Bảng điều khiển",
          surface: "dark",
          headingAs: "h1",
          displayFont: true,
        }),
        React.createElement(ui.Toolbar, { surface: "dark" }, "Actions"),
        React.createElement(ui.FilterBar, { surface: "light" }, "Filters")
      )
    );
    expect(html).toContain("max-w-[1600px]");
    expect(html).toContain("font-display uppercase");
    expect(html).toContain("bg-surface-dark");
    expect(html).toContain("bg-slate-50/90");
  });
});
