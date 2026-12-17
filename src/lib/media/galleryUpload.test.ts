import { expect, it, vi } from "vitest";
import { uploadGalleryImages } from "./galleryUpload";

it("skips duplicate album data and URLs without replacing existing items", async () => {
  const existing = ["original", "album-url"];
  const upload = vi.fn(async (src: string) => src === "b" ? "album-url" : src + "-url");
  const result = await uploadGalleryImages(
    ["original", "a", "b", "a", "c"].map(dataUrl => ({ dataUrl })), existing, upload
  );
  expect(upload.mock.calls).toEqual([["a"], ["b"], ["c"]]);
  expect(existing).toEqual(["original", "album-url"]);
  expect(result).toEqual(["a-url", "c-url"]);
});

it("limits in-flight uploads and keeps the selection order", async () => {
  let active = 0;
  let max = 0;
  const names = ["a", "b", "c", "d", "e"];
  const result = await uploadGalleryImages(names.map(dataUrl => ({ dataUrl })), [], async src => {
    max = Math.max(max, ++active);
    await new Promise(resolve => setTimeout(resolve, src === "a" ? 10 : 1));
    active--;
    return src;
  });
  expect(max).toBe(2);
  expect(result).toEqual(names);
});

it("reports upload failure without changing the original list", async () => {
  const existing = ["old"];
  await expect(uploadGalleryImages([{ dataUrl: "new" }], existing, async () => {
    throw new Error("offline");
  })).rejects.toThrow("offline");
  expect(existing).toEqual(["old"]);
});
