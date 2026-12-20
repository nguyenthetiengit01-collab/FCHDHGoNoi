import { expect, it } from "vitest";
import { matchInvitation } from "./matchInvitation";

it("keeps each fixture stable and varies consecutive posts without financial reminders", () => {
  const posts = Array.from({ length: 20 }, (_, id) => matchInvitation(id));
  expect(new Set(posts.map(post => JSON.stringify(post))).size).toBe(20);
  for (const [id, post] of posts.entries()) {
    expect(post).toEqual(matchInvitation(id));
    expect(post.opening).not.toBe(matchInvitation(id + 1).opening);
    expect(JSON.stringify(post)).not.toMatch(/quỹ|nợ|đóng tiền/i);
  }
});
