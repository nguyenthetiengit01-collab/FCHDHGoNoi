import { expect, test, type Locator, type Page } from "@playwright/test";
import AxeBuilder from "@axe-core/playwright";
import fs from "node:fs";
import path from "node:path";
import { SCREENSHOT_DIR } from "./qaPaths";

const ALL_VIEWPORTS = [360, 390, 767, 768, 1024, 1440] as const;
const RBAC_UI_VIEWPORTS = [360, 768, 1440] as const;

test.beforeAll(() => {
  fs.mkdirSync(SCREENSHOT_DIR, { recursive: true });
});

async function loginAs(page: Page, username: string, pin = "0000") {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto("/", { waitUntil: "load" });
  const loginBtn = page.getByRole("button", { name: /Đăng nhập/i }).first();
  await expect(loginBtn).toBeVisible();
  const userField = page.locator("#login-username-field");
  await expect(async () => {
    if (!(await userField.isVisible())) {
      await loginBtn.click();
    }
    await expect(userField).toBeVisible({ timeout: 2000 });
  }).toPass({ timeout: 15_000 });
  await userField.fill(username);
  await page.locator('dialog input[type="password"]').fill(pin);
  await page.locator('dialog button[type="submit"]').click();
}

async function assertNoGlobalHorizontalOverflow(
  page: Page,
  width: number,
  region?: Locator
) {
  const overflow = await page.evaluate(() => {
    window.scrollTo(500, 0);
    const scrollXAfterAttempt = window.scrollX;
    return {
      bodyScrollWidth: document.body.scrollWidth,
      docScrollWidth: document.documentElement.scrollWidth,
      innerWidth: window.innerWidth,
      scrollXAfterAttempt,
    };
  });
  expect(
    overflow.bodyScrollWidth,
    `Body scrollWidth at ${width}px`
  ).toBeLessThanOrEqual(overflow.innerWidth);
  expect(
    overflow.docScrollWidth,
    `Document scrollWidth at ${width}px`
  ).toBeLessThanOrEqual(overflow.innerWidth);
  expect(overflow.scrollXAfterAttempt, `Global scrollX at ${width}px`).toBe(0);

  if (region && (await region.isVisible())) {
    const box = await region.boundingBox();
    expect(box, `Region boundingBox at ${width}px`).toBeTruthy();
    expect(
      Math.round(box!.x + box!.width),
      `Region right edge at ${width}px`
    ).toBeLessThanOrEqual(width + 1);
  }
}

async function assertAxeClean(page: Page, contextLabel: string) {
  const axeResults = await new AxeBuilder({ page })
    .withTags(["wcag2a", "wcag2aa", "wcag22aa"])
    .analyze();
  expect(axeResults.violations, `Axe violations (${contextLabel})`).toEqual([]);
}

async function verifyRealKeyboardScrollRegion(
  page: Page,
  region: Locator,
  label: string,
  requireHorizontalScroll: boolean
) {
  await expect(region).toBeVisible();
  await region.scrollIntoViewIfNeeded();

  // Focus the closest focusable element immediately preceding `region` in DOM order,
  // then press real Tab (up to 6 times to clear composite inputs like <input type="date">)
  // to prove keyboard focus enters `region` naturally.
  const focusedPrev = await region.evaluate((el) => {
    const focusables = Array.from(
      document.querySelectorAll<HTMLElement>(
        'a[href], button:not(:disabled), input:not(:disabled), select:not(:disabled), textarea:not(:disabled), [tabindex]:not([tabindex="-1"])'
      )
    ).filter((node) => {
      const style = window.getComputedStyle(node);
      return (
        style.display !== "none" &&
        style.visibility !== "hidden" &&
        node.getClientRects().length > 0
      );
    });
    const idx = focusables.indexOf(el as HTMLElement);
    if (idx <= 0) return false;
    focusables[idx - 1].focus();
    return document.activeElement === focusables[idx - 1];
  });
  expect(focusedPrev, `${label}: preceding focusable control`).toBe(true);

  let enteredRegion = false;
  for (let step = 0; step < 6; step++) {
    await page.keyboard.press("Tab");
    if (await region.evaluate((el) => document.activeElement === el)) {
      enteredRegion = true;
      break;
    }
  }
  expect(enteredRegion, `${label}: Tab must enter region`).toBe(true);
  await expect(region, `${label}: Tab must enter region`).toBeFocused();

  const outline = await region.evaluate((el) => {
    const cs = window.getComputedStyle(el);
    return {
      style: cs.outlineStyle,
      width: parseFloat(cs.outlineWidth || "0"),
    };
  });
  expect(outline.style, `${label}: visible focus outline`).not.toBe("none");
  expect(outline.width, `${label}: focus outline >= 2px`).toBeGreaterThanOrEqual(
    2
  );

  const dims = await region.evaluate((el) => ({
    clientW: el.clientWidth,
    scrollW: el.scrollWidth,
    beforeScroll: el.scrollLeft,
  }));

  if (requireHorizontalScroll) {
    expect(
      dims.scrollW,
      `${label}: expected horizontal overflow for Arrow scroll`
    ).toBeGreaterThan(dims.clientW);
  }

  for (let i = 0; i < 6; i++) {
    await page.keyboard.press("ArrowRight");
  }
  await page.waitForTimeout(250);
  const afterRight = await region.evaluate((el) => el.scrollLeft);

  if (dims.scrollW > dims.clientW) {
    expect(
      afterRight,
      `${label}: ArrowRight must scroll horizontally`
    ).toBeGreaterThan(dims.beforeScroll);
  }

  for (let i = 0; i < 8; i++) {
    await page.keyboard.press("ArrowLeft");
  }
  await page.waitForTimeout(250);
  const afterLeft = await region.evaluate((el) => el.scrollLeft);

  if (dims.scrollW > dims.clientW) {
    expect(
      afterLeft,
      `${label}: ArrowLeft must scroll back left`
    ).toBeLessThan(afterRight);
  }

  const pageScrollX = await page.evaluate(() => window.scrollX);
  expect(pageScrollX, `${label}: global scrollX remains 0`).toBe(0);

  await page.keyboard.press("Tab");
  await expect(region, `${label}: Tab must exit region`).not.toBeFocused();

  return {
    overflowing: dims.scrollW > dims.clientW,
    beforeScroll: dims.beforeScroll,
    afterRight,
    afterLeft,
  };
}

test.describe("Phase 3.4 – Pre-Merge Remediation E2E Matrix", () => {
  test("Player: MatrixTab across 360–1440px, real Tab+Arrow keyboard scroll, sticky column, and RBAC negative checks", async ({
    page,
  }) => {
    await loginAs(page, "qaplayer1");

    const matrixTabBtn = page
      .getByRole("button", { name: /Bảng Thu Trận/i })
      .first();
    await expect(matrixTabBtn).toBeVisible({ timeout: 20_000 });

    // 1. Player RBAC Negative UI check across 360, 768, 1440
    for (const width of RBAC_UI_VIEWPORTS) {
      await page.setViewportSize({ width, height: width >= 1024 ? 900 : 844 });
      await page.waitForTimeout(150);
      await expect(
        page.getByRole("button", {
          name: /Thống kê & Phân tích|Sổ Quỹ & Chi Tiêu|Tài Trợ & Đối Tác|Thu Tiền & Chi Sân/i,
        })
      ).toHaveCount(0);
    }

    // 2. Player RBAC Negative Server API check (at 360px)
    await page.setViewportSize({ width: 360, height: 844 });
    const financeRes = await page.request.get("/api/analytics?section=finance");
    expect(financeRes.status()).toBe(403);
    const sponsorsRes = await page.request.get("/api/analytics?section=sponsors");
    expect(sponsorsRes.status()).toBe(403);
    const origin = new URL(page.url()).origin;
    const mutRes = await page.request.post("/api/team", {
      headers: { Origin: origin },
      data: { action: "upsert_expense", payload: {} },
    });
    expect(mutRes.status()).toBe(403);

    // 3. Open MatrixTab and verify across all 6 viewports (incl. 767px boundary)
    await page.setViewportSize({ width: 1440, height: 900 });
    await matrixTabBtn.click();

    const matrixRegion = page.getByRole("region", {
      name: "Ma trận điểm danh và đóng quỹ theo cầu thủ và trận đấu",
    });
    await expect(matrixRegion).toBeVisible();
    await expect(matrixRegion).toHaveAttribute("tabindex", "0");

    for (const width of ALL_VIEWPORTS) {
      const height = width >= 1024 ? 900 : 844;
      await page.setViewportSize({ width, height });
      await page.waitForTimeout(200);

      await assertNoGlobalHorizontalOverflow(page, width, matrixRegion);

      const stickyPos = await page.evaluate(() => {
        const el = document.querySelector(".matrix-table .sticky-col");
        return el ? window.getComputedStyle(el).position : null;
      });
      expect(stickyPos, `Sticky column at ${width}px`).toBe("sticky");

      if (width <= 390) {
        const scrollDims = await matrixRegion.evaluate((el) => ({
          clientW: el.clientWidth,
          scrollW: el.scrollWidth,
        }));
        expect(scrollDims.scrollW).toBeGreaterThan(scrollDims.clientW);
      }

      await assertAxeClean(page, `Player Matrix @ ${width}px`);

      if (width === 390) {
        // Real Keyboard Navigation & Horizontal Scroll Test on Matrix
        const beforeFilterBtn = page
          .getByRole("button", { name: /Đã đóng đủ/i })
          .first();
        await beforeFilterBtn.click();
        await page.getByRole("button", { name: /^Tất cả/i }).first().click();

        let reachedRegion = false;
        for (let step = 0; step < 8; step++) {
          await page.keyboard.press("Tab");
          const isFocused = await matrixRegion.evaluate(
            (el) => document.activeElement === el
          );
          if (isFocused) {
            reachedRegion = true;
            break;
          }
        }
        expect(reachedRegion, "Tab key must reach Matrix scroll region").toBe(
          true
        );

        const outline = await matrixRegion.evaluate((el) => {
          const cs = window.getComputedStyle(el);
          return {
            style: cs.outlineStyle,
            width: parseFloat(cs.outlineWidth || "0"),
          };
        });
        expect(outline.style).not.toBe("none");
        expect(outline.width).toBeGreaterThanOrEqual(2);

        const beforeScroll = await matrixRegion.evaluate((el) => el.scrollLeft);
        for (let i = 0; i < 6; i++) {
          await page.keyboard.press("ArrowRight");
        }
        await page.waitForTimeout(250);
        const afterRight = await matrixRegion.evaluate((el) => el.scrollLeft);
        expect(
          afterRight,
          "ArrowRight must scroll Matrix region horizontally"
        ).toBeGreaterThan(beforeScroll);

        for (let i = 0; i < 8; i++) {
          await page.keyboard.press("ArrowLeft");
        }
        await page.waitForTimeout(250);
        const afterLeft = await matrixRegion.evaluate((el) => el.scrollLeft);
        expect(
          afterLeft,
          "ArrowLeft must scroll Matrix region back left"
        ).toBeLessThan(afterRight);

        const pageScrollX = await page.evaluate(() => window.scrollX);
        expect(pageScrollX).toBe(0);

        await page.keyboard.press("Tab");
        await expect(matrixRegion).not.toBeFocused();

        await page.screenshot({
          path: path.join(SCREENSHOT_DIR, "phase34-matrix-mobile-390.png"),
          fullPage: false,
        });
      }

      if (width === 1440) {
        await page.screenshot({
          path: path.join(SCREENSHOT_DIR, "phase34-matrix-desktop-1440.png"),
          fullPage: false,
        });
      }
    }
  });

  test("Manager: AnalyticsCenterTab (Cashflow, Matches, Sponsors) across 360–1440px incl. 767/768 boundary and mobile label", async ({
    page,
  }) => {
    await page.route("**/api/analytics?*", async (route) => {
      const url = new URL(route.request().url());
      const section = url.searchParams.get("section") || "overview";
      const base = {
        enabled: true,
        section,
        generatedAt: "2026-12-06T04:00:00.000Z",
        timezone: "Asia/Ho_Chi_Minh",
        period: {
          preset: "90d",
          from: "2026-09-08",
          to: "2026-12-06",
          label: "90 ngày gần nhất",
          previousFrom: "2026-06-10",
          previousTo: "2026-09-07",
        },
        coverage: {
          baselineAt: null,
          rate: 1,
          eligibleRecords: 2,
          knownRecords: 2,
          missingRecords: 0,
          isLowCoverage: false,
          limitations: [],
        },
      };

      const clubHealth = {
        totalPlayers: 3,
        activePlayers: 3,
        pausedPlayers: 0,
        stoppedPlayers: 0,
        unknownPlayers: 0,
        newMembers: 0,
        stoppedInPeriod: 0,
        netMemberGrowth: 0,
        eligibleSlots: 2,
        knownAttendanceSlots: 2,
        missingAttendanceSlots: 0,
        attendanceCoverage: 1,
        teamAttendanceRate: 1,
        rsvpRespondedSlots: 2,
        rsvpResponseRate: 1,
        rsvpPositiveSlots: 2,
        rsvpPositiveRate: 1,
        attendanceAfterPositiveRsvp: 1,
      };
      const matchPerformance = {
        totalMatchesInPeriod: 2,
        completedMatches: 1,
        scoredMatches: 1,
        missingScoreMatches: 0,
        missingCostMatches: 0,
        wins: 1,
        draws: 0,
        losses: 0,
        winRate: 1,
        goalsFor: 3,
        goalsAgainst: 1,
        goalDifference: 2,
        recentForm: [],
        totalMatchCost: 900000,
        totalAttendees: 2,
        costPerAttendee: 450000,
        matches: [
          {
            id: 2,
            matchNumber: 2,
            label: "Trận QA Đã Đá",
            matchDate: "2026-10-15",
            opponent: "FC Giao Hữu QA",
            venue: "Sân QA Tổng Hợp",
            status: "Đã đá",
            teamScore: 3,
            opponentScore: 1,
            result: "W",
            rsvpCount: 2,
            attendeesCount: 2,
            paidCount: 1,
            collected: 100000,
            expense: 900000,
            net: -800000,
            costPerAttendee: 450000,
            hasMissingScore: false,
            hasMissingCost: false,
          },
        ],
      };
      const financeData = {
        matchIncome: 100000,
        mandatoryExpected: 200000,
        mandatoryCollected: 100000,
        collectionRate: 0.5,
        outstandingDebt: 100000,
        voluntaryContribution: 0,
        voluntaryCount: 0,
        otherIncome: 1500000,
        totalIncome: 1600000,
        operatingExpense: 900000,
        operatingBalance: 700000,
        cumulativeBalance: 700000,
        averageMatchCost: 900000,
        costPerAttendance: 450000,
        sponsorAttributedIncome: 1500000,
        unattributedOtherIncome: 0,
        expenseBreakdown: [
          { category: "Tiền sân", amount: 900000, percentage: 100 },
        ],
        cashflowTrend: [
          {
            periodKey: "2026-12",
            label: "12/2026",
            income: 1600000,
            expense: 900000,
            net: 700000,
          },
        ],
      };

      let data: unknown = {
        clubHealth,
        matchPerformance,
        finance: financeData,
        trends: {
          attendanceByMonth: [
            {
              periodKey: "2026-10",
              label: "10/2026",
              rsvpPositive: 2,
              attended: 2,
              eligibleSlots: 2,
              attendanceRate: 1,
            },
          ],
          cashflowByMonth: [
            {
              periodKey: "2026-12",
              label: "Tháng 12/2026 (Kỳ quyết toán)",
              income: 1600000,
              expense: 900000,
              net: 700000,
            },
          ],
        },
        insights: [],
      };
      if (section === "matches") {
        data = matchPerformance;
      } else if (section === "sponsors") {
        data = {
          totalImpressions: 120,
          totalClicks: 12,
          overallCtr: 0.1,
          sponsorAttributedIncome: 1500000,
          unattributedOtherIncome: 0,
          sponsors: [
            {
              sponsorId: 1,
              name: "Đơn Vị Đồng Hành QA",
              tier: "title",
              isActive: true,
              impressions: 120,
              clicks: 12,
              ctr: 0.1,
              attributedIncome: 1500000,
            },
          ],
          totalPostViews: 45,
          posts: [],
        };
      }

      await route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({ ...base, data }),
      });
    });

    await loginAs(page, "qamanager");

    const analyticsTabBtn = page
      .getByRole("button", { name: /Thống kê & Phân tích/i })
      .first();
    await expect(analyticsTabBtn).toBeVisible({ timeout: 20_000 });
    await analyticsTabBtn.click();

    // A. Cashflow Table (Analytics -> Tổng quan)
    const cashflowRegion = page.getByRole("region", {
      name: "Bảng dòng tiền thu chi theo tháng",
    });
    await expect(cashflowRegion).toBeVisible({ timeout: 15_000 });
    await expect(cashflowRegion).toHaveAttribute("tabindex", "0");

      for (const width of ALL_VIEWPORTS) {
      await page.setViewportSize({ width, height: width >= 1024 ? 900 : 844 });
      await page.waitForTimeout(150);
      await assertNoGlobalHorizontalOverflow(page, width, cashflowRegion);
      await assertAxeClean(page, `Manager Cashflow @ ${width}px`);
      if (width === 360) {
        await verifyRealKeyboardScrollRegion(
          page,
          cashflowRegion,
          "Analytics Cashflow @ 360px",
          true
        );
      }
    }

    // B. Matches Table & Mobile Cards (Analytics -> Trận đấu)
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.getByRole("button", { name: /^Trận đấu$/i }).first().click();
    const matchesMobile = page.getByLabel("Chi tiết từng trận trong kỳ (di động)");
    const matchesDesktop = page.getByRole("region", {
      name: "Chi tiết từng trận trong kỳ",
    });

    for (const width of ALL_VIEWPORTS) {
      await page.setViewportSize({ width, height: width >= 1024 ? 900 : 844 });
      await page.waitForTimeout(150);
      if (width < 768) {
        await expect(matchesMobile).toBeVisible();
        await expect(matchesDesktop).toBeHidden();
        await expect(matchesMobile).toContainText("RSVP / Ra sân:");
      } else {
        await expect(matchesMobile).toBeHidden();
        await expect(matchesDesktop).toBeVisible();
        await expect(matchesDesktop).toHaveAttribute("tabindex", "0");
        await expect(matchesDesktop).toContainText("RSVP / Ra sân");
      }
      await assertNoGlobalHorizontalOverflow(
        page,
        width,
        width >= 768 ? matchesDesktop : undefined
      );
      await assertAxeClean(page, `Manager Matches @ ${width}px`);

      if (width === 390) {
        await page.screenshot({
          path: path.join(SCREENSHOT_DIR, "phase34-analytics-matches-390.png"),
          fullPage: false,
        });
      }
      if (width === 768) {
        await verifyRealKeyboardScrollRegion(
          page,
          matchesDesktop,
          "Analytics Matches @ 768px",
          false
        );
      }
    }

    // C. Sponsors Table & Mobile Cards (Analytics -> Tài trợ & Cộng đồng)
    await page.setViewportSize({ width: 1440, height: 900 });
    await page
      .getByRole("button", { name: /Tài trợ & Cộng đồng/i })
      .first()
      .click();
    const sponsorsMobile = page.getByLabel(
      "Hiệu quả hiển thị và đóng góp theo nhà tài trợ (di động)"
    );
    const sponsorsDesktop = page.getByRole("region", {
      name: "Hiệu quả hiển thị và đóng góp theo nhà tài trợ",
    });

    for (const width of ALL_VIEWPORTS) {
      await page.setViewportSize({ width, height: width >= 1024 ? 900 : 844 });
      await page.waitForTimeout(150);
      if (width < 768) {
        await expect(sponsorsMobile).toBeVisible();
        await expect(sponsorsDesktop).toBeHidden();
      } else {
        await expect(sponsorsMobile).toBeHidden();
        await expect(sponsorsDesktop).toBeVisible();
        await expect(sponsorsDesktop).toHaveAttribute("tabindex", "0");
      }
      await assertNoGlobalHorizontalOverflow(
        page,
        width,
        width >= 768 ? sponsorsDesktop : undefined
      );
      await assertAxeClean(page, `Manager Sponsors @ ${width}px`);
      if (width === 768) {
        await verifyRealKeyboardScrollRegion(
          page,
          sponsorsDesktop,
          "Analytics Sponsors @ 768px",
          false
        );
      }
    }
  });

  test("Manager: AnalyticsCenterTab Sponsors empty state on mobile (390px) and desktop (1440px)", async ({
    page,
  }) => {
    await page.route("**/api/analytics?*", async (route) => {
      const url = new URL(route.request().url());
      const section = url.searchParams.get("section") || "overview";
      const base = {
        enabled: true,
        section,
        generatedAt: "2026-12-06T04:00:00.000Z",
        timezone: "Asia/Ho_Chi_Minh",
        period: {
          preset: "90d",
          from: "2026-09-08",
          to: "2026-12-06",
          label: "90 ngày gần nhất",
          previousFrom: "2026-06-10",
          previousTo: "2026-09-07",
        },
        coverage: {
          baselineAt: null,
          rate: 1,
          eligibleRecords: 0,
          knownRecords: 0,
          missingRecords: 0,
          isLowCoverage: false,
          limitations: [],
        },
      };
      const overviewData = {
        clubHealth: {
          totalPlayers: 3,
          activePlayers: 3,
          pausedPlayers: 0,
          stoppedPlayers: 0,
          unknownPlayers: 0,
          newMembers: 0,
          stoppedInPeriod: 0,
          netMemberGrowth: 0,
          eligibleSlots: 0,
          knownAttendanceSlots: 0,
          missingAttendanceSlots: 0,
          attendanceCoverage: null,
          teamAttendanceRate: null,
          rsvpRespondedSlots: 0,
          rsvpResponseRate: null,
          rsvpPositiveSlots: 0,
          rsvpPositiveRate: null,
          attendanceAfterPositiveRsvp: null,
        },
        matchPerformance: {
          totalMatchesInPeriod: 0,
          completedMatches: 0,
          scoredMatches: 0,
          missingScoreMatches: 0,
          missingCostMatches: 0,
          wins: 0,
          draws: 0,
          losses: 0,
          winRate: null,
          goalsFor: 0,
          goalsAgainst: 0,
          goalDifference: 0,
          recentForm: [],
          totalMatchCost: 0,
          totalAttendees: 0,
          costPerAttendee: null,
          matches: [],
        },
        finance: {
          matchIncome: 0,
          mandatoryExpected: 0,
          mandatoryCollected: 0,
          collectionRate: null,
          outstandingDebt: 0,
          voluntaryContribution: 0,
          voluntaryCount: 0,
          otherIncome: 0,
          totalIncome: 0,
          operatingExpense: 0,
          operatingBalance: 0,
          cumulativeBalance: 0,
          averageMatchCost: null,
          costPerAttendance: null,
          sponsorAttributedIncome: 0,
          unattributedOtherIncome: 0,
          expenseBreakdown: [],
          cashflowTrend: [],
        },
        trends: { attendanceByMonth: [], cashflowByMonth: [] },
        insights: [],
      };
      const sponsorsEmptyData = {
        totalImpressions: 0,
        totalClicks: 0,
        overallCtr: null,
        sponsorAttributedIncome: 0,
        unattributedOtherIncome: 0,
        sponsors: [],
        totalPostViews: 0,
        posts: [],
      };
      await route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({
          ...base,
          data: section === "sponsors" ? sponsorsEmptyData : overviewData,
        }),
      });
    });

    await loginAs(page, "qamanager");
    const analyticsTabBtn = page
      .getByRole("button", { name: /Thống kê & Phân tích/i })
      .first();
    await expect(analyticsTabBtn).toBeVisible({ timeout: 20_000 });
    await analyticsTabBtn.click();

    await page
      .getByRole("button", { name: /Tài trợ & Cộng đồng/i })
      .first()
      .click();

    const emptyHeading = page.getByText("Chưa có dữ liệu nhà tài trợ trong kỳ");
    for (const width of [390, 1440] as const) {
      await page.setViewportSize({ width, height: width === 1440 ? 900 : 844 });
      await page.waitForTimeout(150);
      await expect(emptyHeading).toBeVisible();
      await expect(
        page.getByLabel(
          "Hiệu quả hiển thị và đóng góp theo nhà tài trợ (di động)"
        )
      ).toHaveCount(0);
      await expect(
        page.getByRole("region", {
          name: "Hiệu quả hiển thị và đóng góp theo nhà tài trợ",
        })
      ).toHaveCount(0);
      await assertNoGlobalHorizontalOverflow(page, width);
      await assertAxeClean(page, `Manager Sponsors Empty @ ${width}px`);
    }
  });

  test("Manager: FinanceTab (ExpenseLedgerSection & OtherIncomeSection) across 360–1440px incl. 767/768 boundary", async ({
    page,
  }) => {
    await loginAs(page, "qamanager");

    const financeTabBtn = page
      .getByRole("button", { name: /Sổ Quỹ & Chi Tiêu/i })
      .first();
    await expect(financeTabBtn).toBeVisible({ timeout: 20_000 });
    await financeTabBtn.click();

    // A. ExpenseLedgerSection
    const expMobile = page.getByLabel("Sổ chi tiêu quỹ đội bóng (di động)");
    const expDesktop = page.getByRole("region", {
      name: "Sổ chi tiêu quỹ đội bóng",
    });

    for (const width of ALL_VIEWPORTS) {
      await page.setViewportSize({ width, height: width >= 1024 ? 900 : 844 });
      await page.waitForTimeout(150);
      if (width < 768) {
        await expect(expMobile).toBeVisible();
        await expect(expDesktop).toBeHidden();
        await expect(expMobile).toContainText("Thuê sân giao hữu QA");
      } else {
        await expect(expMobile).toBeHidden();
        await expect(expDesktop).toBeVisible();
        await expect(expDesktop).toHaveAttribute("tabindex", "0");
        await expect(expDesktop).toContainText("Thuê sân giao hữu QA");
      }
      await assertNoGlobalHorizontalOverflow(
        page,
        width,
        width >= 768 ? expDesktop : undefined
      );
      await assertAxeClean(page, `Manager ExpenseLedger @ ${width}px`);

      if (width === 767) {
        await page.screenshot({
          path: path.join(SCREENSHOT_DIR, "phase34-finance-767-mobile.png"),
          fullPage: false,
        });
      }
      if (width === 768) {
        await verifyRealKeyboardScrollRegion(
          page,
          expDesktop,
          "Finance Expense Ledger @ 768px",
          false
        );
        await page.screenshot({
          path: path.join(SCREENSHOT_DIR, "phase34-finance-768-desktop.png"),
          fullPage: false,
        });
      }
    }

    // B. OtherIncomeSection
    await page.setViewportSize({ width: 1440, height: 900 });
    await page
      .getByRole("button", { name: /Thu Khác & Quỹ Giải/i })
      .first()
      .click();
    const incMobile = page.getByLabel(
      "Bảng các khoản thu ngoài và tài trợ (di động)"
    );
    const incDesktop = page.getByRole("region", {
      name: "Bảng các khoản thu ngoài và tài trợ",
    });

    for (const width of ALL_VIEWPORTS) {
      await page.setViewportSize({ width, height: width >= 1024 ? 900 : 844 });
      await page.waitForTimeout(150);
      if (width < 768) {
        await expect(incMobile).toBeVisible();
        await expect(incDesktop).toBeHidden();
        await expect(incMobile).toContainText("Đơn Vị Đồng Hành QA");
      } else {
        await expect(incMobile).toBeHidden();
        await expect(incDesktop).toBeVisible();
        await expect(incDesktop).toHaveAttribute("tabindex", "0");
        await expect(incDesktop).toContainText("Đơn Vị Đồng Hành QA");
      }
      await assertNoGlobalHorizontalOverflow(
        page,
        width,
        width >= 768 ? incDesktop : undefined
      );
      await assertAxeClean(page, `Manager OtherIncome @ ${width}px`);
      if (width === 768) {
        await verifyRealKeyboardScrollRegion(
          page,
          incDesktop,
          "Finance Other Income @ 768px",
          false
        );
      }
    }
  });
});
