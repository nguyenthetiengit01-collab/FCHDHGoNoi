import { OFFICIAL_LOGO_URL } from "@/types/app";
import type { PositionBadgeInfo } from "./athleteProfile";

export interface CardDetails {
  name: string;
  number: string;
  position: PositionBadgeInfo;
  hometown: string;
  birth: string;
  season: string;
  appearances: string;
  rate: string;
  profile: string;
}

async function loadPhoto(url: string) {
  const image = new Image();
  image.crossOrigin = "anonymous";
  image.src = url;
  try {
    await image.decode();
  } catch {
    // Some decoders reject decode() even for a loadable image.
    await new Promise<void>((resolve, reject) => {
      image.onload = () => resolve();
      image.onerror = () => reject(new Error("Card image unavailable"));
      image.src = url;
    });
  }
  return image;
}

const colors = { GK: "#6ee7b7", DF: "#93c5fd", MF: "#fcd34d", FW: "#fda4af", ĐN: "#d8b4fe" };

export async function renderAthleteCard(card: CardDetails, src: string, cover: boolean) {
  let family = getComputedStyle(document.body).getPropertyValue("--font-display").trim() || "Arial";
  const [logo, photo] = await Promise.all([
    loadPhoto(OFFICIAL_LOGO_URL),
    src ? loadPhoto(src) : null,
    document.fonts.load(`800 90px ${family}`, card.name.toUpperCase() + "ĐÁ BÓNG 0123456789")
      .catch(() => { family = "Arial"; }),
  ]);
  const canvas = document.createElement("canvas");
  canvas.width = 1080;
  canvas.height = 1350;
  const ctx = canvas.getContext("2d", { willReadFrequently: true });
  if (!ctx) throw new Error("Canvas unavailable");
  const navy = "#06162c", gold = "#fde047", white = "#ffffff", muted = "#bed2e8";
  function rect(x: number, y: number, w: number, h: number, color: string) {
    ctx!.fillStyle = color;
    ctx!.fillRect(x, y, w, h);
  }
  function text(value: string, x: number, y: number, size: number, width: number, color = white, display = false) {
    ctx!.font = display ? `800 ${size}px ${family}, sans-serif` : `bold ${size}px Arial, sans-serif`;
    ctx!.fillStyle = color;
    ctx!.fillText(value, x, y, width);
  }
  rect(0, 0, 1080, 1350, navy);
  rect(0, 0, 1080, 10, gold);
  ctx.save();
  ctx.beginPath();
  ctx.arc(100, 87, 56, 0, Math.PI * 2);
  ctx.clip();
  ctx.drawImage(logo, 44, 31, 112, 112);
  ctx.restore();
  text("FC HĐH GÒ NỔI TẠI TP.HCM", 184, 81, 48, 570, white, true);
  text("Xã Gò Nổi • TP. Đà Nẵng", 185, 122, 26, 550, muted);
  text("THẺ VẬN ĐỘNG VIÊN", 764, 80, 26, 275, gold);
  text(card.season.toUpperCase(), 764, 122, 28, 275);
  const w = 864, h = 650;
  ctx.save();
  ctx.translate(0, 166);
  ctx.beginPath();
  ctx.rect(0, 0, w, h);
  ctx.clip();
  rect(0, 0, w, h, "#103a68");
  if (photo) {
    const sx = w / photo.naturalWidth, sy = h / photo.naturalHeight;
    const draw = (scale: number) => {
      const width = photo.naturalWidth * scale, height = photo.naturalHeight * scale;
      ctx.drawImage(photo, (w - width) / 2, (h - height) * (height > h ? 0.2 : 0.5), width, height);
    };
    if (!cover) {
      ctx.globalAlpha = 0.32;
      ctx.filter = "blur(24px)";
      draw(Math.max(sx, sy) * 1.12);
      ctx.filter = "none";
      ctx.globalAlpha = 1;
    }
    draw((cover ? Math.max : Math.min)(sx, sy));
  } else {
    ctx.textAlign = "center";
    text(card.name.trim().split(/\s+/).slice(-2).map(word => word[0]).join("").toUpperCase(), w / 2, 415, 280, 750, muted, true);
  }
  ctx.restore();
  rect(w, 166, 216, h, "#103566");
  ctx.textAlign = "center";
  text("SỐ ÁO", 972, 240, 26, 180, muted);
  text(card.number || "—", 972, 426, 204, 186, gold, true);
  rect(905, 482, 134, 3, "#54779c");
  const accent = colors[card.position.code];
  text(card.position.code, 972, 620, 106, 174, accent, true);
  text(card.position.label, 972, 676, 26, 184);
  ctx.textAlign = "left";
  rect(0, 816, 1080, 8, gold);
  text(card.name.toUpperCase(), 42, 952, 104, 995, white, true);
  text([card.hometown, card.birth && "Sinh năm " + card.birth].filter(Boolean).join("   •   "), 48, 1015, 36, 984, muted);
  rect(0, 1060, 1080, 187, "#0d2c52");
  rect(540, 1090, 2, 126, "#486483");
  for (const [i, value] of [card.appearances, card.rate].entries()) {
    const x = 48 + i * 540;
    text(i ? "CHUYÊN CẦN" : "RA SÂN", x, 1118, 26, 435, muted);
    text(value, x, 1210, 76, 435, i ? gold : white, true);
  }
  text(card.profile, 48, 1313, 29, 825, muted);
  ctx.transform(1, 0, -0.42, 1, 0, 0);
  [gold, gold, white].forEach((color, i) => rect(1480 + i * 34, 1276, 22, 54, color));
  return new Promise<Blob>((resolve, reject) => canvas.toBlob(blob =>
    blob ? resolve(blob) : reject(new Error("PNG unavailable")), "image/png"));
}
