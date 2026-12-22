import { describe, it, expect } from "vitest";
import {
  getPlayerPositionBadge,
  getPlayerHamlet,
  buildAthleteLightboxImages,
  buildPlayerPhotoUpdate,
  getPlayerProfileImage,
  prioritizePlayerGalleryPhoto,
  getFeaturedGallery,
  replaceFeaturedPhoto,
  formatBirthYear,
  getPlayerAgeText,
  BIRTH_YEAR_OPTIONS,
  profileId,
  getPlayerProfilePath,
  getPlayerProfileUrl,
} from "./athleteProfile";
import type { Player } from "@/types/app";

describe("BroadcastAthleteCard - Deep Module Domain Logic", () => {
  it("determines correct athletic position badges", () => {
    expect(getPlayerPositionBadge({ position: "Thủ môn xuất sắc" }).code).toBe("GK");
    expect(getPlayerPositionBadge({ position: "Hậu vệ cánh" }).code).toBe("DF");
    expect(getPlayerPositionBadge({ position: "Tiền vệ trung tâm" }).code).toBe("MF");
    expect(getPlayerPositionBadge({ position: "Tiền đạo cắm" }).code).toBe("FW");
    expect(getPlayerPositionBadge({ position: "Đa năng" }).code).toBe("ĐN");
  });

  it("extracts canonical hometown / hamlet accurately", () => {
    expect(getPlayerHamlet({ hometown: "Điện Quang", notes: "" })).toBe("Điện Quang");
    expect(getPlayerHamlet({ hometown: "Xã Điện Phong", notes: "" })).toBe("Điện Phong");
    expect(getPlayerHamlet({ hometown: "xã: Điện Trung", notes: "" })).toBe("Điện Trung");
    expect(getPlayerHamlet({ hometown: "", notes: "Cầu thủ quê gốc Xã Điện Phong" })).toBe("Điện Phong");
  });

  it("sanitizes birth_year to pure integer string removing any .0 suffix", () => {
    expect(formatBirthYear("1989.0")).toBe("1989");
    expect(formatBirthYear("1992.00")).toBe("1992");
    expect(formatBirthYear(1995.0)).toBe("1995");
    expect(formatBirthYear("1991")).toBe("1991");
    expect(formatBirthYear(null)).toBe("");
    expect(formatBirthYear("")).toBe("");
  });

  it("computes player age accurately without decimal places", () => {
    const currentYear = new Date().getFullYear();
    expect(getPlayerAgeText("1990.0")).toBe(`${currentYear - 1990} tuổi`);
    expect(getPlayerAgeText(1995)).toBe(`${currentYear - 1995} tuổi`);
    expect(getPlayerAgeText("")).toBe("Nòng cốt");
    expect(getPlayerAgeText(null)).toBe("Nòng cốt");
  });

  it("provides valid birth year options for dropdown selection", () => {
    expect(BIRTH_YEAR_OPTIONS.length).toBeGreaterThan(30);
    expect(BIRTH_YEAR_OPTIONS[0]).toBe(2012);
    expect(BIRTH_YEAR_OPTIONS).toContain(1991);
    expect(BIRTH_YEAR_OPTIONS).toContain(1986);
  });

  it("builds lightbox image list with avatar and gallery items", () => {
    const mockPlayer: Player = {
      id: 1,
      code_order: 1,
      full_name: "Nguyễn Thế Tiếng",
      short_name: "Tiếng",
      jersey_number: 12,
      position: "Tiền vệ",
      phone: "",
      birth_year: "1990",
      role: "Đội trưởng",
      status: "Đang sinh hoạt",
      avatar_url: "/uploads/avatars/tieng.webp",
      profile_image_url: "/uploads/profiles/tieng-action.webp",
      hometown: "Điện Quang",
      gallery_urls: [
        "/uploads/gallery/match-1.webp",
        "/uploads/gallery/match-2.webp",
      ],
      access_role: "manager",
      pin_code: "",
      notes: "",
    };

    const images = buildAthleteLightboxImages(mockPlayer);
    expect(images).toHaveLength(4);
    expect(images[0].src).toBe("/uploads/profiles/tieng-action.webp");
    expect(images[0].tag).toBe("Ảnh Giới Thiệu Profile");
    expect(images[1].src).toBe("/uploads/avatars/tieng.webp");
    expect(images[1].tag).toBe("Ảnh Avatar Thi Đấu (3:4)");
    expect(images[2].src).toBe("/uploads/gallery/match-1.webp");
    expect(images[2].tag).toBe("Khoảnh Khắc Sân Cỏ");
  });

  it("generates correct canonical profile path and shareable profile URL", () => {
    expect(getPlayerProfilePath(12)).toBe("/cau-thu/12");
    expect(getPlayerProfileUrl(12)).toBe("https://fchdhgonoi.vercel.app/cau-thu/12");
    expect(getPlayerProfileUrl("99", "https://custom-domain.com")).toBe("https://custom-domain.com/cau-thu/99");
  });

  it.each([5, 6, 7, 8])("keeps all %i chosen photos in order", count => {
    const album = Array.from({ length: count }, (_, i) => "/media/" + i + ".webp");
    expect(getFeaturedGallery(album).map(photo => photo.src)).toEqual(album);
  });

  it("exchanges a reserve with one featured slot without losing photos or promoting duplicates", () => {
    const album = ["a", "b", "b", "c", "d", "e", "f", "g", "h", "i", "j"];
    const changed = replaceFeaturedPhoto(album, 1, 9);
    expect(getFeaturedGallery(changed).map(photo => photo.src)).toEqual(["a", "i", "c", "d", "e", "f", "g", "h"]);
    expect([...changed].sort()).toEqual([...album].sort());
    expect(replaceFeaturedPhoto(album, 1, 2)).toBe(album);
  });

  it("uses the preferred album photo for the cover and keeps at most eight distinct photos", () => {
    const gallery = Array.from({ length: 9 }, (_, index) => `/media/photo-${index + 1}.webp`);
    const ordered = prioritizePlayerGalleryPhoto(gallery, 8);
    const player = {
      full_name: "Cầu thủ QA",
      avatar_url: "/uploads/avatars/member-1.jpg",
      gallery_urls: [ordered[0], ...ordered],
    } as Player;

    expect(gallery[0]).toBe("/media/photo-1.webp");
    expect(getPlayerProfileImage(player)).toBe("/media/photo-9.webp");
    expect(buildAthleteLightboxImages(player).map(({ src }) => src)).toEqual(ordered.slice(0, 8));
    expect(buildAthleteLightboxImages({ ...player, gallery_urls: ordered.slice(0, 3) })).toHaveLength(3);
  });

  it("deduplicates identical legacy cover, portrait and album photos by content", () => {
    const photo = (field: string) => `/api/media/legacy?entity=player&id=1&field=${field}&v=abcdef0123456789`;
    const player = {
      full_name: "Cầu thủ QA",
      avatar_url: photo("avatar"),
      profile_image_url: photo("profile"),
      gallery_urls: [photo("gallery&index=0"), "/media/other.webp"],
    } as Player;

    expect(getPlayerProfileImage(player)).toBe(photo("profile"));
    expect(buildAthleteLightboxImages(player).map(({ src }) => src)).toEqual([photo("profile"), "/media/other.webp"]);
  });

  it("preserves album and saved profile fields when changing the avatar outside the editor", () => {
    const player = {
      id: 2,
      jersey_number: 12,
      bio: "Tiểu sử đã lưu",
      profile_image_url: "/media/cover.webp",
      gallery_urls: ["/media/gallery.webp"],
    } as Player;
    const update = buildPlayerPhotoUpdate(player, "avatar", "/media/avatar.webp");

    expect(update).toMatchObject({ player_id: 2, jersey_number: 12, bio: player.bio, avatar_url: "/media/avatar.webp" });
    expect(update.profile_image_url).toBeUndefined();
    expect(update).not.toHaveProperty("gallery_urls");
  });
});

it("keeps the player identity across name and shirt changes", () => {
  const player = { id: 27, full_name: "Đặng Văn An", jersey_number: 7 };
  expect(getPlayerProfilePath(player)).toBe("/cau-thu/dang-van-an-7-aa");
  for (const jersey_number of [7, 0, null, 22]) {
    const path = getPlayerProfilePath({ ...player, jersey_number });
    expect(profileId(path.split("/")[2])).toBe(27);
  }
  expect(profileId("7")).toBeNull();
  expect(profileId("invalid")).toBeNull();
});
