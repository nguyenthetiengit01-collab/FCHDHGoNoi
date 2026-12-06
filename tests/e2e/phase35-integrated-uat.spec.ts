import { expect, test, type Browser, type Page } from "@playwright/test";
import AxeBuilder from "@axe-core/playwright";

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
  await expect(userField).toBeHidden({ timeout: 15_000 });
  await expect(
    page.getByRole("button", { name: "Đăng xuất về Trang Khách" })
  ).toBeVisible({ timeout: 15_000 });
}

async function assertNoGlobalHorizontalOverflow(page: Page, width: number) {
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
}

async function assertAxeClean(page: Page, contextLabel: string) {
  const axeResults = await new AxeBuilder({ page })
    .withTags(["wcag2a", "wcag2aa", "wcag22aa"])
    .analyze();
  expect(axeResults.violations, `Axe violations (${contextLabel})`).toEqual([]);
}

async function openAppTab(page: Page, labelPattern: RegExp) {
  const desktopNav = page.locator('nav[aria-label="Điều hướng chính"]');
  if (await desktopNav.isVisible()) {
    await desktopNav.getByRole("button", { name: labelPattern }).click();
    return;
  }

  const menuBtn = page.getByRole("button", { name: "Mở menu điều hướng" });
  await expect(menuBtn).toBeVisible();
  await menuBtn.click();
  const drawerCloseBtn = page.getByRole("button", {
    name: "Đóng menu điều hướng",
  });
  await expect(drawerCloseBtn).toBeVisible();
  await page
    .getByRole("button", { name: labelPattern })
    .filter({ visible: true })
    .first()
    .click();
  await expect(drawerCloseBtn).toBeHidden();
}

test.describe("Phase 3.5 Integrated UAT", () => {
  test("1. Workstream A & B: /cau-thu/999999 not-found accessibility, skip-link, and 390px layout", async ({
    page,
  }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto("/cau-thu/999999", { waitUntil: "load" });

    const skipLink = page.locator('a.skip-link[href="#main-content"]');
    await expect(skipLink).toBeAttached();
    await expect(skipLink).toHaveAttribute("href", "#main-content");

    const mainContent = page.locator("main#main-content");
    await expect(mainContent).toBeVisible();

    const interactiveBoxes = await page
      .locator("main#main-content a, main#main-content button")
      .evaluateAll((els) =>
        els
          .filter((el) => {
            const style = window.getComputedStyle(el);
            return style.display !== "none" && style.visibility !== "hidden";
          })
          .map((el) => {
            const rect = el.getBoundingClientRect();
            return {
              text: (el.textContent || "").trim(),
              width: Math.round(rect.width),
              height: Math.round(rect.height),
            };
          })
      );
    for (const box of interactiveBoxes) {
      expect(
        box.height,
        `Touch target height for "${box.text}" at 390px`
      ).toBeGreaterThanOrEqual(40);
    }

    await assertNoGlobalHorizontalOverflow(page, 390);
    await assertAxeClean(page, "not-found /cau-thu/999999 @ 390px");
  });

  test("2. Full Integrated Player -> Manager -> Player UAT Journey (390px & 1440px)", async ({
    browser,
  }: {
    browser: Browser;
  }) => {
    test.setTimeout(180_000);
    const uniqueTs = Date.now();
    const feedbackSubject = `UAT Test: Lỗi hiển thị lịch ${uniqueTs}`;
    const feedbackMessage =
      "Kiểm tra luồng gửi góp ý tích hợp trên Staging.";
    const managerReplyText =
      "Ban Quản Lý đã tiếp nhận và kiểm tra lỗi này.";

    // --- PART A: Player (qaplayer1) ---
    const playerContext = await browser.newContext();
    const playerPage = await playerContext.newPage();

    try {
      await loginAs(playerPage, "qaplayer1", "0000");

      // View Schedule (Lịch) and click RSVP ("Có Mặt Ra Sân")
      await openAppTab(playerPage, /Lịch, Thông Báo & Điểm Danh/i);
      const rsvpButton = playerPage.getByRole("button", {
        name: /Có Mặt Ra Sân/i,
      });
      await expect(rsvpButton).toBeVisible();
      await expect(async () => {
        if ((await rsvpButton.getAttribute("aria-pressed")) !== "true") {
          await rsvpButton.click();
        }
        await expect(rsvpButton).toHaveAttribute("aria-pressed", "true", {
          timeout: 5000,
        });
      }).toPass({ timeout: 20_000 });

      // Open Feedback Center (Góp Ý & Báo Lỗi)
      await openAppTab(playerPage, /Góp Ý & Báo Lỗi/i);
      await expect(
        playerPage.getByRole("heading", { name: "Trung Tâm Góp Ý & Báo Lỗi" })
      ).toBeVisible();

      // Verify EmptyState on Desktop (1440px) and Mobile (390px) before submitting
      await expect(
        playerPage.getByRole("heading", { name: "Bạn chưa gửi góp ý nào" })
      ).toBeVisible();
      await assertNoGlobalHorizontalOverflow(
        playerPage,
        1440
      );

      await playerPage.setViewportSize({ width: 390, height: 844 });
      await expect(
        playerPage.getByRole("heading", { name: "Bạn chưa gửi góp ý nào" })
      ).toBeVisible();
      await assertNoGlobalHorizontalOverflow(playerPage, 390);

      // Verify ErrorState by intercepting GET /api/feedback with 500, then retry
      await playerPage.route("**/api/feedback*", (route) => {
        if (route.request().method() === "GET") {
          return route.fulfill({
            status: 500,
            contentType: "application/json",
            body: JSON.stringify({ error: "Simulated 500 error for UAT" }),
          });
        }
        return route.continue();
      });

      await playerPage.getByRole("button", { name: /Làm mới/i }).click();
      await expect(
        playerPage.getByRole("heading", { name: "Không thể tải góp ý đã gửi" })
      ).toBeVisible();

      await playerPage.unroute("**/api/feedback*");
      await playerPage.getByRole("button", { name: /Thử lại/i }).click();
      await expect(
        playerPage.getByRole("heading", { name: "Bạn chưa gửi góp ý nào" })
      ).toBeVisible();

      // Submit feedback at 390px mobile
      await playerPage.getByLabel(/Phân loại góp ý/i).selectOption("bug");
      await playerPage.getByLabel(/Tiêu đề/i).fill(feedbackSubject);
      await playerPage.getByLabel(/Nội dung chi tiết/i).fill(feedbackMessage);
      await playerPage.getByRole("button", { name: /Gửi góp ý/i }).click();

      // Verify submission appears in own list with status "Mới tiếp nhận"
      const ownCard = playerPage
        .locator("div.space-y-3 > div")
        .filter({ hasText: feedbackSubject })
        .first();
      await expect(ownCard).toBeVisible({ timeout: 15_000 });
      await expect(ownCard.getByText("Mới tiếp nhận")).toBeVisible();

      // Check overflow & axe at 390px and 1440px
      await assertNoGlobalHorizontalOverflow(playerPage, 390);
      await assertAxeClean(playerPage, "Player Feedback Center @ 390px");

      await playerPage.setViewportSize({ width: 1440, height: 900 });
      await assertNoGlobalHorizontalOverflow(playerPage, 1440);
      await assertAxeClean(playerPage, "Player Feedback Center @ 1440px");
    } finally {
      await playerContext.close();
    }

    // --- PART B: Manager (qamanager) ---
    const managerContext = await browser.newContext();
    const managerPage = await managerContext.newPage();

    try {
      await loginAs(managerPage, "qamanager", "0000");

      await openAppTab(managerPage, /Hộp Thư Góp Ý/i);
      await expect(
        managerPage.getByRole("heading", { name: "Trung Tâm Góp Ý & Báo Lỗi" })
      ).toBeVisible();

      // Verify summary KPI cards
      await expect(managerPage.getByText("Tổng góp ý")).toBeVisible();
      await expect(managerPage.getByText("Chưa xử lý")).toBeVisible();
      await expect(managerPage.getByText("Đã hoàn tất")).toBeVisible();

      // Filter by category "bug" and status "new"
      await managerPage
        .getByLabel("Lọc theo phân loại góp ý")
        .selectOption("bug");
      await managerPage
        .getByLabel("Lọc theo trạng thái góp ý")
        .selectOption("new");

      const managerCard = managerPage
        .locator("div.space-y-3 > div")
        .filter({ hasText: feedbackSubject })
        .first();
      await expect(managerCard).toBeVisible({ timeout: 15_000 });
      await expect(managerCard.getByText(feedbackMessage)).toBeVisible();

      // Confirm no phone/PIN of qaplayer1 is leaked in the inbox card
      const cardText = await managerCard.innerText();
      expect(cardText).not.toContain("0900000001");
      expect(cardText).not.toMatch(/\b0000\b/);

      // Reply to player and update status to "replied"
      await managerCard
        .getByRole("button", { name: /Phản hồi \/ Cập nhật/i })
        .click();
      await expect(
        managerPage.getByRole("heading", {
          name: /Phản hồi & Cập nhật góp ý/i,
        })
      ).toBeVisible();
      await managerPage
        .getByLabel(/Trạng thái xử lý/i)
        .selectOption("replied");
      await managerPage
        .getByLabel(/Nội dung phản hồi tới cầu thủ/i)
        .fill(managerReplyText);
      await managerPage.getByRole("button", { name: /Lưu phản hồi/i }).click();
      await expect(
        managerPage.getByRole("heading", {
          name: /Phản hồi & Cập nhật góp ý/i,
        })
      ).toBeHidden({ timeout: 15_000 });

      // Switch status filter to "replied" to verify updated history & badge
      await managerPage
        .getByLabel("Lọc theo trạng thái góp ý")
        .selectOption("replied");

      const updatedManagerCard = managerPage
        .locator("div.space-y-3 > div")
        .filter({ hasText: feedbackSubject })
        .first();
      await expect(updatedManagerCard).toBeVisible({ timeout: 15_000 });
      await expect(updatedManagerCard.getByText("Đã phản hồi")).toBeVisible();
      await expect(
        updatedManagerCard.getByText(managerReplyText)
      ).toBeVisible();

      // Check overflow & axe at 1440px and 390px
      await assertNoGlobalHorizontalOverflow(managerPage, 1440);
      await assertAxeClean(managerPage, "Manager Feedback Inbox @ 1440px");

      await managerPage.setViewportSize({ width: 390, height: 844 });
      await assertNoGlobalHorizontalOverflow(managerPage, 390);
      await assertAxeClean(managerPage, "Manager Feedback Inbox @ 390px");
    } finally {
      await managerContext.close();
    }

    // --- PART C: Player (qaplayer1) verifies Manager response ---
    const verifyContext = await browser.newContext();
    const verifyPage = await verifyContext.newPage();

    try {
      await loginAs(verifyPage, "qaplayer1", "0000");
      await openAppTab(verifyPage, /Góp Ý & Báo Lỗi/i);

      const repliedCard = verifyPage
        .locator("div.space-y-3 > div")
        .filter({ hasText: feedbackSubject })
        .first();
      await expect(repliedCard).toBeVisible({ timeout: 15_000 });
      await expect(repliedCard.getByText("Đã phản hồi")).toBeVisible();
      await expect(repliedCard.getByText(managerReplyText)).toBeVisible();
    } finally {
      await verifyContext.close();
    }
  });

  test("3. Negative Security & RBAC: Guest 401, Player PATCH 403, CSRF 403, Bad Payload 400, Cross-Player Isolation", async ({
    browser,
    request,
    baseURL,
  }) => {
    const origin = baseURL || "http://127.0.0.1:3105";

    // Unauthenticated Guest checks -> 401
    const guestGet = await request.get("/api/feedback");
    expect(guestGet.status()).toBe(401);

    const guestPost = await request.post("/api/feedback", {
      headers: { Origin: origin },
      data: {
        category: "bug",
        subject: "Unauth test",
        message: "Should be rejected with 401",
      },
    });
    expect(guestPost.status()).toBe(401);

    const guestPatch = await request.patch("/api/feedback", {
      headers: { Origin: origin },
      data: {
        id: "non-existent",
        status: "replied",
        managerReply: "Should fail",
      },
    });
    expect(guestPatch.status()).toBe(401);

    // Player 1 checks
    const p1Context = await browser.newContext();
    const p1Page = await p1Context.newPage();
    const uniqueSubject = `RBAC Isolation Check ${Date.now()}`;
    let createdId = "";

    try {
      await loginAs(p1Page, "qaplayer1", "0000");

      // Submit feedback via POST /api/feedback
      const createRes = await p1Page.request.post("/api/feedback", {
        headers: { Origin: origin },
        data: {
          category: "bug",
          subject: uniqueSubject,
          message: "Kiểm tra phân quyền RBAC và cách ly dữ liệu cầu thủ.",
          pagePath: "/",
        },
      });
      expect(createRes.status()).toBe(201);
      const createBody = await createRes.json();
      createdId = String(createBody.item?.id || "");
      expect(createdId).toBeTruthy();

      // Player cannot PATCH /api/feedback -> 403
      const playerPatch = await p1Page.request.patch("/api/feedback", {
        headers: { Origin: origin },
        data: {
          id: createdId,
          status: "resolved",
          managerReply: "Player attempting escalation",
        },
      });
      expect(playerPatch.status()).toBe(403);

      // Invalid Origin -> 403
      const badOriginRes = await p1Page.request.post("/api/feedback", {
        headers: { Origin: "https://evil.example.com" },
        data: {
          category: "bug",
          subject: "CSRF Test",
          message: "Should be blocked by origin check",
        },
      });
      expect(badOriginRes.status()).toBe(403);

      // Invalid payload -> 400
      const badPayloadRes = await p1Page.request.post("/api/feedback", {
        headers: { Origin: origin },
        data: {
          category: "invalid_category",
          subject: "",
          message: "short",
        },
      });
      expect(badPayloadRes.status()).toBe(400);
    } finally {
      await p1Context.close();
    }

    // Player 2 cross-player isolation checks in fresh context
    const p2Context = await browser.newContext();
    const p2Page = await p2Context.newPage();

    try {
      await loginAs(p2Page, "qaplayer2", "0000");

      const p2ListRes = await p2Page.request.get("/api/feedback");
      expect(p2ListRes.status()).toBe(200);
      const p2ListBody = await p2ListRes.json();
      const ids = (p2ListBody.items || []).map((it: { id: unknown }) =>
        String(it.id)
      );
      expect(ids).not.toContain(createdId);

      const p2CrossPlayerRes = await p2Page.request.get(
        "/api/feedback?playerId=1"
      );
      expect(p2CrossPlayerRes.status()).toBe(403);
    } finally {
      await p2Context.close();
    }
  });
});
