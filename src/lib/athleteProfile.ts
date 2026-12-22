import type { Player } from "@/types/app";

export interface PositionBadgeInfo {
  code: "GK" | "DF" | "MF" | "FW" | "ĐN";
  label: string;
  badgeClass: string;
  tone: string;
}

export function getPlayerPositionBadge(
  player: Pick<Player, "position">
): PositionBadgeInfo {
  const pos = (player.position || "").trim();
  const upper = pos.toUpperCase();
  if (pos.includes("Thủ môn") || upper === "GK") {
    return {
      code: "GK",
      label: "THỦ MÔN",
      badgeClass: "bg-emerald-950/60 text-emerald-200 border-emerald-400/50",
      tone: "bg-emerald-950/60 text-emerald-200 border-emerald-400/50",
    };
  }
  if (pos.includes("Hậu vệ") || pos.includes("Trung vệ") || upper === "DF") {
    return {
      code: "DF",
      label: "HẬU VỆ",
      badgeClass: "bg-blue-950/60 text-blue-200 border-blue-400/50",
      tone: "bg-blue-950/60 text-blue-200 border-blue-400/50",
    };
  }
  if (pos.includes("Tiền vệ") || upper === "MF") {
    return {
      code: "MF",
      label: "TIỀN VỆ",
      badgeClass: "bg-amber-950/60 text-amber-200 border-amber-400/50",
      tone: "bg-amber-950/60 text-amber-200 border-amber-400/50",
    };
  }
  if (pos.includes("Tiền đạo") || upper === "FW") {
    return {
      code: "FW",
      label: "TIỀN ĐẠO",
      badgeClass: "bg-rose-950/60 text-rose-200 border-rose-400/50",
      tone: "bg-rose-950/60 text-rose-200 border-rose-400/50",
    };
  }
  return {
    code: "ĐN",
    label: "ĐA NĂNG",
    badgeClass: "bg-purple-950/60 text-purple-200 border-purple-400/50",
    tone: "bg-purple-950/60 text-purple-200 border-purple-400/50",
  };
}

export function getPlayerHamlet(
  player: Pick<Player, "hometown" | "notes">
): string {
  let raw = (player.hometown || "").trim();
  if (raw) {
    // Loại bỏ tiền tố "Xã " nếu có để tránh hiển thị trùng "Xã Xã ..."
    raw = raw.replace(/^(Xã|xa|XÃ)[:\s]+/i, "").trim();
    if (raw) return raw;
  }
  const notes = player.notes || "";
  if (notes.includes("Điện Quang")) return "Điện Quang";
  if (notes.includes("Điện Trung")) return "Điện Trung";
  if (notes.includes("Điện Phong")) return "Điện Phong";
  return "Điện Quang";
}

export interface AthleteLightboxImageItem {
  src: string;
  title?: string;
  caption?: string;
  tag?: string;
}

export const PLAYER_FEATURED_PHOTO_LIMIT = 8;

export type PlayerPhotos = Pick<Player, "avatar_url" | "profile_image_url" | "gallery_urls">;

function photoKey(src: string): string {
  const version = src.startsWith("/api/media/legacy?")
    ? new URLSearchParams(src.split("?")[1]).get("v")
    : null;
  return version ? `legacy:${version}` : src;
}

export function getPlayerProfileImage(player: PlayerPhotos): string {
  return player.profile_image_url?.trim() ||
    player.gallery_urls?.find((src) => src.trim())?.trim() ||
    player.avatar_url?.trim() || "";
}

export function prioritizePlayerGalleryPhoto(gallery: string[], index: number): string[] {
  const photo = gallery[index];
  if (!photo || index === 0) return gallery;
  return [photo, ...gallery.filter((_, currentIndex) => currentIndex !== index)];
}

export function buildPlayerPhotoUpdate(
  player: Player,
  mode: "avatar" | "profile",
  src: string
): Record<string, unknown> {
  return {
    player_id: player.id,
    full_name: player.full_name,
    short_name: player.short_name,
    jersey_number: player.jersey_number,
    position: player.position,
    phone: player.phone,
    birth_year: player.birth_year,
    avatar_url: mode === "avatar" ? src : player.avatar_url,
    profile_image_url: mode === "profile" ? src : undefined,
    bio: player.bio,
    notes: player.notes,
    hometown: player.hometown,
    nickname: player.nickname,
    playing_style: player.playing_style,
  };
}

type OrderedAthletePhoto =
  | { src: string; kind: "profile" }
  | { src: string; kind: "avatar" }
  | { src: string; kind: "gallery"; index: number };

export function getAthletePhotoOrder(
  player: PlayerPhotos,
  fallbackPhotos: string[] = []
): OrderedAthletePhoto[] {
  const gallery = player.gallery_urls?.length ? player.gallery_urls : fallbackPhotos;
  const images: OrderedAthletePhoto[] = [];
  const seen = new Set<string>();
  const add = (image: OrderedAthletePhoto) => {
    const src = image.src.trim();
    if (!src || images.length === PLAYER_FEATURED_PHOTO_LIMIT) return;
    const key = photoKey(src);
    if (seen.has(key)) return;
    seen.add(key);
    images.push({ ...image, src });
  };

  if (player.profile_image_url) {
    add({ src: player.profile_image_url, kind: "profile" });
  }
  if (player.avatar_url && (!gallery.length || player.avatar_url !== "/uploads/avatars/member-1.jpg")) {
    add({ src: player.avatar_url, kind: "avatar" });
  }
  gallery.forEach((src, index) => {
    if (src) add({ src, kind: "gallery", index });
  });
  return images;
}

export function getFeaturedGallery(gallery: string[]) {
  return getAthletePhotoOrder({ avatar_url: "", profile_image_url: "", gallery_urls: gallery });
}

/** Keep duplicate copies of the displaced photo out of the featured slots. */
export function replaceFeaturedPhoto(gallery: string[], slot: number, reserve: number) {
  const featured = getFeaturedGallery(gallery);
  const target = featured[slot];
  const next = gallery[reserve]?.trim();
  if (target?.kind !== "gallery" || !next ||
      featured.some(photo => photoKey(photo.src) === photoKey(next))) return gallery;
  const used = new Set(featured.map(photo => photo.kind === "gallery" ? photo.index : -1));
  return [
    ...featured.map((photo, i) => i === slot ? next : photo.src),
    ...gallery.flatMap((src, i) => used.has(i) ? [] : [i === reserve ? target.src : src]),
  ];
}

export function buildAthleteLightboxImages(
  player: Player,
  fallbackPhotos: string[] = []
): AthleteLightboxImageItem[] {
  const hamlet = getPlayerHamlet(player);
  const posBadge = getPlayerPositionBadge(player);

  return getAthletePhotoOrder(player, fallbackPhotos).map((photo) => {
    if (photo.kind === "profile") {
      return {
        src: photo.src,
        title: `${player.full_name} #${player.jersey_number ?? ""} • Ảnh Giới Thiệu Profile`,
        caption: `Ảnh toàn thân & phong thái thi đấu • ${posBadge.label} • Xã ${hamlet}`,
        tag: "Ảnh Giới Thiệu Profile",
      };
    }
    if (photo.kind === "avatar") {
      return {
        src: photo.src,
        title: `${player.full_name} #${player.jersey_number ?? ""} • Ảnh Thẻ VĐV`,
        caption: `Ảnh chân dung chuẩn 3:4 hồ sơ thi đấu • ${posBadge.label} • Xã ${hamlet}`,
        tag: "Ảnh Avatar Thi Đấu (3:4)",
      };
    }
    return {
      src: photo.src,
      title: `${player.full_name} • Khoảnh khắc #${photo.index + 1}`,
      caption: "Hình ảnh thi đấu và hoạt động cùng FC HĐH Gò Nổi",
      tag: "Khoảnh Khắc Sân Cỏ",
    };
  });
}

/**
 * Chuẩn hoá năm sinh thành chuỗi số nguyên 4 chữ số, loại bỏ hoàn toàn hậu tố ".0"
 * Ví dụ: "1991.0" -> "1991", 1989.0 -> "1989", "1995" -> "1995", null -> ""
 */
export function formatBirthYear(birthYear?: string | number | null): string {
  if (birthYear === undefined || birthYear === null) return "";
  const raw = String(birthYear).trim().replace(/\.0+$/, "");
  if (!raw || raw === "NaN" || raw === "null" || raw === "undefined") return "";
  const num = parseInt(raw, 10);
  return isNaN(num) || num <= 1900 ? "" : String(num);
}

/**
 * Tính tuổi cầu thủ chính xác hoặc trả về "Nòng cốt"
 */
export function getPlayerAgeText(birthYear?: string | number | null): string {
  const yearStr = formatBirthYear(birthYear);
  if (!yearStr) return "Nòng cốt";
  const num = parseInt(yearStr, 10);
  const currentYear = new Date().getFullYear();
  if (num > 1950 && num <= currentYear) {
    return `${currentYear - num} tuổi`;
  }
  return "Nòng cốt";
}

/**
 * Danh sách năm sinh khả dụng để chọn từ Dropdown (từ 2012 về 1965)
 */
export const BIRTH_YEAR_OPTIONS: number[] = Array.from(
  { length: 2012 - 1965 + 1 },
  (_, i) => 2012 - i
);

/**
 * Đường dẫn nội bộ đến hồ sơ cầu thủ độc lập
 */
type ProfileRef = Pick<Player, "id" | "full_name" | "jersey_number">;

// A stable alphabetic suffix keeps old links valid after shirt changes.
function profileKey(id: number) {
  let key = "";
  while (id > 0) {
    id--;
    key = String.fromCharCode(97 + id % 26) + key;
    id = Math.floor(id / 26);
  }
  return key;
}

export function profileId(segment: string): number | null {
  const key = /^[a-z0-9]+(?:-[a-z0-9]+)*-(?:[0-9]+|na)-([a-z]+)$/.exec(segment)?.[1];
  if (!key) return null;
  const id = [...key].reduce((n, c) => n * 26 + c.charCodeAt(0) - 96, 0);
  return Number.isSafeInteger(id) ? id : null;
}

export function getPlayerProfilePath(playerId: ProfileRef | number | string): string {
  if (typeof playerId === "object") {
    const slug = playerId.full_name.toLowerCase().normalize("NFD").replace(/\p{M}/gu, "")
      .replace(/đ/g, "d").replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
    return "/cau-thu/" + [slug || "vdv", playerId.jersey_number ?? "na", profileKey(playerId.id)].join("-");
  }
  return `/cau-thu/${playerId}`;
}

/**
 * Đường dẫn URL đầy đủ đến hồ sơ cầu thủ để chia sẻ đa nền tảng
 */
export function getPlayerProfileUrl(
  playerId: ProfileRef | number | string,
  baseUrl = "https://fchdhgonoi.vercel.app"
): string {
  return `${baseUrl.replace(/\/+$/, "")}${getPlayerProfilePath(playerId)}`;
}



