import { createHash } from "node:crypto";

export function getLegacyPlayerPhotoVersion(dataUri: string): string {
  return createHash("sha256").update(dataUri.trim()).digest("hex").slice(0, 16);
}
