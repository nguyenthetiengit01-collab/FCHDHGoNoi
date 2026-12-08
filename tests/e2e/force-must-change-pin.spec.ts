import crypto from "node:crypto";
import { DatabaseSync } from "node:sqlite";
import { expect, test, type Page } from "@playwright/test";
import { QA_DB_PATH } from "./qaPaths";

function hashScryptPin(pin: string): string {
  const salt = crypto.randomBytes(16).toString("hex");
  const derived = crypto.scryptSync(pin, salt, 64).toString("hex");
  return `scrypt$${salt}$${derived}`;
}

function setQaPlayerTempPin(username: string, tempPin: string, mustChangePin: 0 | 1) {
  const db = new DatabaseSync(QA_DB_PATH);
  try {
    db.prepare(
      "UPDATE players SET pin_code = ?, must_change_pin = ? WHERE username = ?"
    ).run(hashScryptPin(tempPin), mustChangePin, username);
  } finally {
    db.close();
  }
}

function readMustChangePin(username: string): number {
  const db = new DatabaseSync(QA_DB_PATH);
  try {
    const row = db
      .prepare("SELECT must_change_pin FROM players WHERE username = ?")
      .get(username) as { must_change_pin: number } | undefined;
    return Number(row?.must_change_pin ?? -1);
  } finally {
    db.close();
  }
}

async function loginWithCredentials(page: Page, username: string, pin: string) {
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
}

test.describe("Force must_change_pin UI Enforcement (Desktop & Mobile)", () => {
  const TARGET_USER = "qaplayer2";
  const TEMP_PIN = "948271635012";
  const NEW_PIN = "GoNoiQA2026#99";

  test.afterAll(() => {
    setQaPlayerTempPin(TARGET_USER, "0000", 0);
  });

  test("Desktop 1440x900: Guest portal stays accessible; non-default PIN with must_change_pin=1 blocks app until changed", async ({
    page,
  }) => {
    setQaPlayerTempPin(TARGET_USER, TEMP_PIN, 1);

    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto("/", { waitUntil: "load" });

    // Public Guest Portal renders normally without mandatory PIN modal
    await expect(page.getByRole("button", { name: /Đăng nhập/i }).first()).toBeVisible();
    await expect(page.getByTestId("force-change-pin-modal")).toHaveCount(0);

    // Login with non-default temporary PIN while must_change_pin=1
    await loginWithCredentials(page, TARGET_USER, TEMP_PIN);

    const modal = page.getByTestId("force-change-pin-modal");
    await expect(modal).toBeVisible({ timeout: 15_000 });
    await expect(page.getByText("Yêu cầu đổi mã PIN bảo mật")).toBeVisible();

    // Pressing Escape must not dismiss the modal
    await page.keyboard.press("Escape");
    await expect(modal).toBeVisible();

    // Reloading the page must re-enforce via GET /api/auth
    await page.reload({ waitUntil: "load" });
    await expect(modal).toBeVisible({ timeout: 15_000 });

    // Wrong current PIN shows error and keeps must_change_pin=1
    await page.locator("#force-old-pin").fill("000000");
    await page.locator("#force-new-pin").fill(NEW_PIN);
    await page.locator("#force-confirm-pin").fill(NEW_PIN);
    await modal.getByRole("button", { name: /Đổi mã PIN/i }).click();
    await expect(modal.getByRole("alert")).toBeVisible({ timeout: 10_000 });
    expect(readMustChangePin(TARGET_USER)).toBe(1);

    // Valid PIN change unlocks application and clears must_change_pin=0
    await page.locator("#force-old-pin").fill(TEMP_PIN);
    await page.locator("#force-new-pin").fill(NEW_PIN);
    await page.locator("#force-confirm-pin").fill(NEW_PIN);
    await modal.getByRole("button", { name: /Đổi mã PIN/i }).click();

    await expect(modal).toBeHidden({ timeout: 15_000 });
    expect(readMustChangePin(TARGET_USER)).toBe(0);

    // Reloading after successful change must not re-open modal
    await page.reload({ waitUntil: "load" });
    await expect(page.getByTestId("force-change-pin-modal")).toHaveCount(0);
    await expect(
      page.getByRole("button", { name: "Đăng xuất về Trang Khách" })
    ).toBeVisible({ timeout: 15_000 });
  });

  test("Mobile 390x844: Mandatory PIN screen fits viewport, hides mobile bottom nav, and unlocks after change", async ({
    page,
  }) => {
    setQaPlayerTempPin(TARGET_USER, TEMP_PIN, 1);

    await page.setViewportSize({ width: 390, height: 844 });
    await loginWithCredentials(page, TARGET_USER, TEMP_PIN);

    const modal = page.getByTestId("force-change-pin-modal");
    await expect(modal).toBeVisible({ timeout: 15_000 });

    // Mobile bottom navigation must not be accessible while locked
    await expect(page.locator('nav[aria-label="Điều hướng di động"]')).toHaveCount(0);

    // No horizontal overflow on 390px viewport
    const overflow = await page.evaluate(() => ({
      docWidth: document.documentElement.scrollWidth,
      innerWidth: window.innerWidth,
    }));
    expect(overflow.docWidth).toBeLessThanOrEqual(overflow.innerWidth);

    await page.locator("#force-old-pin").fill(TEMP_PIN);
    await page.locator("#force-new-pin").fill(NEW_PIN);
    await page.locator("#force-confirm-pin").fill(NEW_PIN);
    await modal.getByRole("button", { name: /Đổi mã PIN/i }).click();

    await expect(modal).toBeHidden({ timeout: 15_000 });
    await expect(page.locator('nav[aria-label="Điều hướng di động"]')).toBeVisible({
      timeout: 15_000,
    });
    expect(readMustChangePin(TARGET_USER)).toBe(0);
  });
});
