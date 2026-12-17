import { isDataImageUri, isSafeMediaUrl, type MediaEntityType } from "@/lib/media/validation";
import { getLegacyPlayerPhotoVersion } from "@/lib/media/legacyPlayerPhoto";

export function toPublicMediaSrc(
  rawValue: string | null | undefined,
  ref: {
    entity: MediaEntityType;
    id: number | string;
    field: "avatar" | "profile" | "featured" | "logo" | "banner" | "gallery";
    index?: number;
  }
): string {
  if (!rawValue || typeof rawValue !== "string") return "";
  const trimmed = rawValue.trim();
  if (!trimmed) return "";

  if (isDataImageUri(trimmed)) {
    const encodedId = encodeURIComponent(String(ref.id));
    const version = ref.entity === "player" ? `&v=${getLegacyPlayerPhotoVersion(trimmed)}` : "";
    if (ref.field === "gallery" && typeof ref.index === "number" && Number.isInteger(ref.index) && ref.index >= 0) {
      return `/api/media/legacy?entity=${ref.entity}&id=${encodedId}&field=gallery&index=${ref.index}${version}`;
    }
    return `/api/media/legacy?entity=${ref.entity}&id=${encodedId}&field=${ref.field}${version}`;
  }
  return isSafeMediaUrl(trimmed) ? trimmed : "";
}
