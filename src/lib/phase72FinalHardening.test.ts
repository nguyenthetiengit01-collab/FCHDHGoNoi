import os from "os";
import path from "path";
import fs from "fs";

const tempDbPath = path.join(
  os.tmpdir(),
  `gonoifc-phase72-hardening-${process.pid}-${Date.now()}.sqlite`
);
process.env.USE_LOCAL_SQLITE = "true";
process.env.SQLITE_DB_PATH = tempDbPath;

import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { NextRequest } from "next/server";
import * as XLSX from "xlsx";
import nextConfig, {
  BASELINE_SECURITY_HEADERS,
  CSP_REPORT_ONLY_POLICY,
  buildSecurityHeaders,
} from "../../next.config";
import { sanitizeExcelTextCell } from "@/lib/excelSanitize";
import { GET as exportGet } from "@/app/api/export/route";
import { getAsyncDb, getFullAppData } from "@/lib/db";
import { createSessionToken, hashPassword, SESSION_COOKIE_NAME } from "@/lib/auth";
import type { Player } from "@/types/app";

describe("Phase 7.2 Final Hardening (P1-04, P1-06, P1-07)", () => {
  afterAll(() => {
    for (const suffix of ["", "-wal", "-shm"]) {
      const target = `${tempDbPath}${suffix}`;
      if (fs.existsSync(target)) {
        try {
          fs.unlinkSync(target);
        } catch {
          // ignore cleanup lock
        }
      }
    }
  });

  describe("P1-04: Security Response Headers & CSP Report-Only", () => {
    it("configures baseline security headers and CSP Report-Only while preserving SQLite outputFileTracingExcludes", async () => {
      const headersConfig = await nextConfig.headers?.();
      expect(headersConfig).toBeDefined();
      expect(headersConfig).toHaveLength(1);
      expect(headersConfig![0].source).toBe("/:path*");

      const headerMap = new Map(
        headersConfig![0].headers.map((h) => [h.key, h.value])
      );
      expect(headerMap.get("X-Content-Type-Options")).toBe("nosniff");
      expect(headerMap.get("X-Frame-Options")).toBe("DENY");
      expect(headerMap.get("Referrer-Policy")).toBe(
        "strict-origin-when-cross-origin"
      );
      expect(headerMap.get("Permissions-Policy")).toContain("camera=()");
      expect(headerMap.get("Content-Security-Policy-Report-Only")).toBe(
        CSP_REPORT_ONLY_POLICY
      );
      expect(CSP_REPORT_ONLY_POLICY).toContain("frame-ancestors 'none'");
      expect(CSP_REPORT_ONLY_POLICY).toContain("object-src 'none'");
      expect(buildSecurityHeaders()).toHaveLength(
        BASELINE_SECURITY_HEADERS.length + 1
      );

      // Bảo đảm không làm mất cấu hình loại trừ SQLite/Excel của PR #47
      const excludes = nextConfig.outputFileTracingExcludes?.["/*"] ?? [];
      expect(excludes).toContain("./data/gonoifc.sqlite");
      expect(excludes).toContain("./data/gonoifc.sqlite-wal");
      expect(excludes).toContain("./data/gonoifc.sqlite-shm");
      expect(excludes).toContain("./Quan_Ly_Thu_Chi_GONOIFC.xlsx");
    });
  });

  describe("P1-06: Excel Formula Injection Sanitization", () => {
    it("neutralizes cells starting with =, +, -, @, tab, or carriage return without altering safe text", () => {
      expect(sanitizeExcelTextCell("=SUM(A1:A5)")).toBe("'=SUM(A1:A5)");
      expect(sanitizeExcelTextCell("+cmd|'/C calc'!A0")).toBe("'+cmd|'/C calc'!A0");
      expect(sanitizeExcelTextCell("-2+3")).toBe("'-2+3");
      expect(sanitizeExcelTextCell("@SUM(1,2)")).toBe("'@SUM(1,2)");
      expect(sanitizeExcelTextCell("\t=1+1")).toBe("'\t=1+1");
      expect(sanitizeExcelTextCell("\r=1+1")).toBe("'\r=1+1");

      expect(sanitizeExcelTextCell("Nguyễn Thế Tiếng")).toBe("Nguyễn Thế Tiếng");
      expect(sanitizeExcelTextCell("0901234567")).toBe("0901234567");
      expect(sanitizeExcelTextCell("")).toBe("");
      expect(sanitizeExcelTextCell(null)).toBe("");
      expect(sanitizeExcelTextCell(undefined)).toBe("");
    });

    describe("GET /api/export formula neutralization", () => {
      let managerToken = "";

      beforeAll(async () => {
        await getFullAppData();
        const db = getAsyncDb();
        await db.run(
          `UPDATE players SET pin_code = ?, must_change_pin = 0 WHERE access_role = 'manager'`,
          [hashPassword("998877")]
        );
        const manager = (
          await db.query<Player>(
            "SELECT * FROM players WHERE access_role = 'manager' ORDER BY id ASC LIMIT 1"
          )
        )[0];
        managerToken = createSessionToken(manager);

        await db.run(
          `INSERT INTO players (
            code_order, full_name, short_name, jersey_number, position,
            phone, birth_year, role, access_role, pin_code, must_change_pin, status, notes
          ) VALUES (99, '=HYPERLINK("http://evil")', '+Evil', 99, 'FW', '@0909', 1995, 'Thành viên', 'player', ?, 0, 'Đang sinh hoạt', '-2+3')`,
          [hashPassword("665544")]
        );
        await db.run(
          `INSERT INTO expenses (expense_date, category, description, amount, payer)
           VALUES ('2026-12-10', '=Tiền sân', '+Chi bất thường', 500000, '@Tester')`
        );
      });

      it("prefixes dangerous formulas in exported sheets while keeping legitimate Excel sum formulas", async () => {
        const res = await exportGet(
          new NextRequest("http://localhost:3000/api/export", {
            method: "GET",
            headers: {
              cookie: `${SESSION_COOKIE_NAME}=${managerToken}`,
            },
          })
        );
        expect(res.status).toBe(200);

        const buf = Buffer.from(await res.arrayBuffer());
        const wb = XLSX.read(buf, { type: "buffer" });

        const playersSheet = wb.Sheets["2. Danh sách"];
        const playersRows = XLSX.utils.sheet_to_json<unknown[]>(playersSheet, {
          header: 1,
        });
        const evilPlayerRow = playersRows.find((r) =>
          String(r[2] ?? "").includes("HYPERLINK")
        );
        expect(evilPlayerRow).toBeDefined();
        expect(evilPlayerRow![2]).toBe(`'=HYPERLINK("http://evil")`);
        expect(evilPlayerRow![5]).toBe(`'@0909`);
        expect(evilPlayerRow![6]).toBe(`'-2+3`);

        const chiSheet = wb.Sheets["5. Chi"];
        const chiRows = XLSX.utils.sheet_to_json<unknown[]>(chiSheet, {
          header: 1,
        });
        const evilExpenseRow = chiRows.find((r) =>
          String(r[4] ?? "").includes("Chi bất thường")
        );
        expect(evilExpenseRow).toBeDefined();
        expect(evilExpenseRow![3]).toBe(`'=Tiền sân`);
        expect(evilExpenseRow![4]).toBe(`'+Chi bất thường`);
        expect(evilExpenseRow![6]).toBe(`'@Tester`);

        // Công thức tổng hợp hợp lệ trên Sheet 1. Dashboard vẫn được giữ nguyên
        const dashboardSheet = wb.Sheets["1. Dashboard"];
        expect(dashboardSheet["B6"]?.f).toContain("3. Thu Trận");
      });
    });
  });

  describe("P1-07: App Router Error Boundaries & 404 Page", () => {
    it("provides error.tsx, global-error.tsx, and not-found.tsx with brand standards and no raw error leakage", () => {
      const rootDir = process.cwd();
      const files = [
        "src/app/error.tsx",
        "src/app/global-error.tsx",
        "src/app/not-found.tsx",
      ];

      for (const rel of files) {
        const full = path.join(rootDir, rel);
        expect(fs.existsSync(full)).toBe(true);
        const content = fs.readFileSync(full, "utf8");
        expect(content).toContain("FC HĐH Gò Nổi tại TP.HCM");
        expect(content).toContain("Xã Gò Nổi • TP. Đà Nẵng");
        expect(content).not.toContain("error.stack");
        expect(content).not.toContain("error.message");
      }

      const notFoundContent = fs.readFileSync(
        path.join(rootDir, "src/app/not-found.tsx"),
        "utf8"
      );
      expect(notFoundContent).toContain('href="/"');
      expect(notFoundContent).toContain('href="/hoat-dong"');
      expect(notFoundContent).not.toContain('href="/cau-thu"');
    });
  });
});
