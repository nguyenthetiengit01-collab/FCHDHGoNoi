import { test, expect } from "@playwright/test";
import { loginQaMember } from "./qaLogin";
import { generateVAPIDKeys } from "web-push";

test("guest cannot register, member can opt in and out on this device", async ({
  page,
}) => {
  const device = {
    endpoint: "https://fcm.googleapis.com/fcm/send/synthetic-qa",
    keys: {
      p256dh: generateVAPIDKeys().publicKey,
      auth: Buffer.alloc(16).toString("base64url"),
    },
  };
  await page.addInitScript((subscription) => {
    let active = false;
    const current = {
      ...subscription,
      unsubscribe: async () => {
        active = false;
        return true;
      },
    };
    const pushManager = {
      getSubscription: async () => (active ? current : null),
      subscribe: async () => {
        active = true;
        return current;
      },
    };
    Object.defineProperty(navigator, "serviceWorker", {
      value: {
        addEventListener: () => {},
        register: async () => ({ addEventListener: () => {} }),
        getRegistration: async () => ({ active: true, pushManager }),
      },
    });
    Object.defineProperty(window, "PushManager", { value: class {} });
    Object.defineProperty(window, "Notification", {
      value: {
        permission: "default",
        requestPermission: async () => "granted",
      },
    });
  }, device);
  await page.goto("/");
  const guest = await page.request.post("/api/schedule-push", {
    headers: { Origin: new URL(page.url()).origin },
    data: { action: "enable", device },
  });
  expect(guest.status()).toBe(403);
  await loginQaMember(page, "qamanager");
  const panel = page.getByRole("region", { name: "Thông báo lịch thi đấu" });
  await panel.getByRole("button", { name: "Bật thông báo" }).click();
  await expect(panel).toContainText("Đã bật thông báo");
  await panel.getByRole("button", { name: "Tắt thông báo" }).click();
  await expect(panel).toContainText("Đã tắt thông báo");
});

test("iPhone shows Safari instructions before requesting permission", async ({
  browser,
}) => {
  const page = await browser.newPage({
    userAgent:
      "Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit Safari",
    viewport: { width: 390, height: 844 },
  });
  try {
    await page.goto("/");
    await expect(page.getByText(/mở bằng Safari/).first()).toBeVisible();
    await page.getByRole("button", { name: "Đóng gợi ý cài đặt" }).click();
    await expect(page.getByText(/mở bằng Safari/)).toHaveCount(0);
  } finally {
    await page.close();
  }
});

test("Android shows Chrome installation steps outside standalone mode", async ({
  browser,
}) => {
  const page = await browser.newPage({
    userAgent:
      "Mozilla/5.0 (Linux; Android 14) Chrome/130.0 Mobile Safari/537.36",
    viewport: { width: 360, height: 800 },
  });
  try {
    await page.goto("/");
    await expect(page.getByText(/Trong Chrome, chọn/).first()).toBeVisible();
  } finally {
    await page.close();
  }
});
