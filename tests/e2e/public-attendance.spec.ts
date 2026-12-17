import { expect, test } from "@playwright/test";

test("guests only receive aggregate match counts and season results", async ({ request }) => {
  const response = await request.get("/api/team");
  expect(response.status()).toBe(200);
  const data = await response.json();
  expect(data.attendances).toEqual([]);
  expect(JSON.stringify(data)).not.toContain("rsvp_status");
  expect(data.matches).toContainEqual(expect.objectContaining({ id: 2, publicCount: expect.any(Number) }));
  expect(data.players).toContainEqual(expect.objectContaining({
    id: 1, publicSeasons: expect.objectContaining({ all: expect.objectContaining({
      matchesPlayed: expect.any(Number),
    }) }),
  }));

  for (const path of ["/", "/cau-thu/1"]) {
    const page = await request.get(path);
    expect(page.status()).toBe(200);
    const html = await page.text();
    expect(html).toContain("publicSeasons");
    expect(html).not.toMatch(/rsvp_status|absent_notice|collected_by/);
  }
});
