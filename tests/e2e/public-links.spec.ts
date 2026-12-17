import { expect, test } from "@playwright/test";

test("missing player and article links return 404 and prevent indexing", async ({ request }) => {
  for (const path of ["/cau-thu/khong-co-ho-so", "/cau-thu/99999999", "/hoat-dong/khong-co-bai-viet"]) {
    const res = await request.get(path);
    expect(res.status(), path).toBe(404);
    expect(await res.text()).toContain("noindex");
  }
  expect((await request.get("/api/public/activities?id=khong-co-bai-viet")).status()).toBe(404);
});

test("article ID and slug serve the same canonical content without JavaScript", async ({ request }) => {
  for (const key of ["post-gd-1", "bai-viet-kiem-thu-qa-tong-hop"]) {
    const res = await request.get("/hoat-dong/" + key);
    expect(res.status()).toBe(200);
    const html = await res.text();
    expect(html).toContain('rel="canonical" href="https://fchdhgonoi.vercel.app/hoat-dong/post-gd-1"');
    expect(html.replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi, "")).toContain("Nội dung bài viết tổng hợp không chứa dữ liệu thật.");
  }
});
