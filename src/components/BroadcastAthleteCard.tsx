"use client";

import { ClubLogo } from "@/components/ClubLogo";
import React, { useRef, useState } from "react";
import {
  Camera,
  Check,
  Download,
  Loader2,
  MapPin,
  Maximize2,
  Quote,
} from "lucide-react";
import type { Player, MatchAttendance, MatchRecord } from "@/types/app";
import { seasonFixtures, seasonResults } from "@/lib/seasonStats";
import { formatAttendanceRate } from "@/lib/teamStatistics";
import type { LightboxImage } from "./ImageLightboxModal";
import { photoGridClass } from "./shared/photoGridClass";
import { PlayerProfileShareActions } from "./shared/PlayerProfileShareActions";
import {
  getPlayerPositionBadge,
  getPlayerHamlet,
  buildAthleteLightboxImages,
  getPlayerProfileImage,
  formatBirthYear,
  getPlayerAgeText,
  type PositionBadgeInfo,
} from "@/lib/athleteProfile";
import {
  downloadElementAsPng,
  buildAthleteCardFilename,
} from "@/lib/exportImage";

export type Attendance = MatchAttendance;
export type Match = MatchRecord;

export {
  getPlayerPositionBadge,
  getPlayerHamlet,
  buildAthleteLightboxImages,
  formatBirthYear,
  getPlayerAgeText,
  type PositionBadgeInfo,
};

export interface BroadcastAthleteCardProps {
  player: Player;
  attendances?: Attendance[];
  matches?: Match[];
  primary?: boolean;
  layout?: "stacked" | "split" | "compact";
  actions?: React.ReactNode;
  fallbackPhotos?: string[];
  onOpenLightbox?: (images: LightboxImage[], index: number) => void;
  exportable?: boolean;
  showProfileShareActions?: boolean;
  className?: string;
}

export function BroadcastAthleteCard({
  player,
  attendances = [],
  matches,
  primary = false,
  layout = "stacked",
  actions,
  fallbackPhotos = [],
  onOpenLightbox,
  exportable = true,
  showProfileShareActions = true,
  className = "",
}: BroadcastAthleteCardProps) {
  const cardRef = useRef<HTMLDivElement>(null);
  const [isExporting, setIsExporting] = useState(false);
  const [exportSuccess, setExportSuccess] = useState(false);

  const [failed, setFailed] = useState<string[]>([]);
  const [exportError, setExportError] = useState(false);
  const handleExportCard = async () => {
    if (!cardRef.current || isExporting) return;
    setIsExporting(true);
    setExportError(false);
    try {
      const filename = buildAthleteCardFilename(
        player.full_name,
        player.jersey_number
      );
      // Tải trực tiếp file ảnh PNG sắc nét về máy (Downloads)
      await downloadElementAsPng(cardRef.current, filename, {
        pixelRatio: 2.5,
        quality: 0.98,
      });
      setExportSuccess(true);
      setTimeout(() => setExportSuccess(false), 3000);
    } catch (err) {
      setExportError(true);
      console.error("Export athlete card failed:", err);
    } finally {
      setIsExporting(false);
    }
  };

  const posBadge = getPlayerPositionBadge(player);
  const hamlet = getPlayerHamlet(player);

  const [selectedYear, setSelectedYear] = useState<string>();
  const { year, games, years } = seasonFixtures(matches ?? [], selectedYear);
  const { matchesPlayed, eligibleMatchesCount, attendanceRate, wins, draws, losses } =
    player.publicSeasons?.[year] ?? seasonResults(player.id, games, attendances);
  const period = year === "all" ? "Tất cả các năm" : "Mùa " + year;
  const scored = wins + draws + losses;
  const seasonPanel = (
    <section aria-label="Thành tích theo mùa" className="rounded-lg border border-white/15 bg-navy-950 p-3 text-slate-100">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="font-display text-lg font-bold uppercase text-gold-300">{period}</h3>
        {years.length > 0 && (
          <select data-export-ignore="true" aria-label="Mùa thi đấu của cầu thủ"
            className="min-h-11 max-w-full rounded-lg border border-white/25 bg-navy-900 px-3 text-sm text-white"
            value={year} onChange={e => setSelectedYear(e.target.value)}>
            {years.map(y => <option key={y} value={y}>{y}</option>)}
            <option value="all">Tất cả các năm</option>
          </select>
        )}
      </div>
      <div aria-live="polite">
        <dl className="mt-3 grid grid-cols-2 divide-x divide-white/15 border-y border-white/15 py-3 text-center">
          <div>
            <dt className="text-xs text-slate-300">Ra sân</dt>
            <dd className="font-display text-3xl font-bold text-white">{matchesPlayed}<span className="text-lg text-slate-300"> / {eligibleMatchesCount} trận</span></dd>
          </div>
          <div>
            <dt className="text-xs text-slate-300">Chuyên cần</dt>
            <dd className="font-display text-3xl font-bold text-gold-300">{formatAttendanceRate(attendanceRate)}</dd>
          </div>
        </dl>
        {scored > 0 && (
          <dl className="mt-2 grid grid-cols-3 divide-x divide-white/15 text-center">
            {[["Thắng", wins], ["Hòa", draws], ["Thua", losses]].map(([label, count]) => (
              <div key={label}>
                <dt className="text-xs text-slate-300">{label}</dt>
                <dd className="text-xl font-bold tabular-nums">{count}</dd>
              </div>
            ))}
          </dl>
        )}
        <p className="mt-2 text-xs text-slate-300">
          {!games.length ? "Chưa có trận kết thúc." : !matchesPlayed ? "Chưa ghi nhận lần ra sân nào." : !scored ? "Chưa có tỷ số cho các trận đã ra sân." :
            "Kết quả của đội trong " + scored + "/" + matchesPlayed + " trận ra sân đã có tỷ số."}
        </p>
      </div>
    </section>
  );

  const cleanBirthYear = formatBirthYear(player.birth_year);


  const allLightboxImages = buildAthleteLightboxImages(player, fallbackPhotos);

  const profileImageSrc = getPlayerProfileImage(player);

  const handleImageClick = (index = 0) => {
    if (onOpenLightbox && allLightboxImages.length > 0) {
      onOpenLightbox(allLightboxImages, index);
    }
  };

  const featured = buildAthleteLightboxImages({
    ...player, profile_image_url: "", avatar_url: "",
  }, fallbackPhotos);
  const featuredPhotos = featured.length > 0 && (
    <section aria-label="Ảnh nổi bật" className="space-y-3 rounded-xl border border-white/10 bg-navy-900 p-3 sm:p-4" data-export-ignore="true">
      <div className="flex items-center justify-between gap-2">
        <h3 className="flex items-center gap-2 text-sm font-bold text-white">
          <Camera className="h-4 w-4 text-gold-400" aria-hidden="true" />
          Ảnh nổi bật
        </h3>
        <span className="text-xs text-slate-300">{featured.length} ảnh</span>
      </div>
      <ul className={photoGridClass(featured.length)}>
        {featured.map((image, index) => (
          <li key={image.src}>
            <button
              type="button"
              onClick={() => onOpenLightbox?.(featured, index)}
              aria-label={`Xem ảnh ${index + 1} của ${player.full_name}`}
              className="group block aspect-[4/3] min-h-11 w-full overflow-hidden rounded-lg border border-white/20 bg-navy-800 transition hover:border-gold-400 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-gold-400"
            >
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={image.src} alt="" loading="lazy" className="h-full w-full object-cover object-[center_32%] motion-safe:transition-transform motion-safe:duration-300 group-hover:scale-105" />
            </button>
          </li>
        ))}
      </ul>
    </section>
  );

  // LAYOUT 1: COMPACT (Dùng cho Modal chi tiết cầu thủ của Ban Quản Lý)
  if (layout === "compact") {
    return (
      <div
        ref={cardRef}
        className={`relative rounded-xl overflow-hidden border border-gold-500/70 bg-gradient-to-br from-navy-500 via-navy-600 to-navy-800 p-4 text-white shadow-[0_10px_30px_rgba(14,49,100,0.45)] ${className}`}
      >
        {exportable && (
          <div data-export-ignore="true" className="mb-3 flex flex-wrap items-start justify-end gap-2">
            {showProfileShareActions && <PlayerProfileShareActions key={player.id} player={player} />}
            <button
              type="button"
              onClick={handleExportCard}
              disabled={isExporting}
              className="inline-flex items-center gap-1 p-1.5 px-2 rounded-lg bg-white/15 hover:bg-white/25 border border-white/25 text-xs font-bold text-white transition cursor-pointer"
              title="Xuất ảnh thẻ VĐV gửi Zalo"
            >
              {isExporting ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin text-gold-400" />
              ) : exportSuccess ? (
                <Check className="h-3.5 w-3.5 text-emerald-400" />
              ) : (
                <Download className="h-3.5 w-3.5 text-gold-400" />
              )}
              <span className="text-[10px]">Xuất ảnh</span>
            </button>
          </div>
        )}

        <div className="flex flex-col sm:flex-row items-center sm:items-start gap-4">
          <div
            onClick={() => handleImageClick(0)}
            className="relative shrink-0 cursor-pointer group"
          >
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              loading={player.publicSeasons ? "lazy" : undefined}
              decoding="async"
              src={player.avatar_url || "/uploads/avatars/member-1.jpg"}
              alt={player.full_name}
              className="h-28 w-24 rounded-lg object-cover border-2 border-gold-400 shadow-lg bg-slate-800 filter brightness-110 contrast-105 group-hover:scale-105 transition"
            />
            <span className="absolute -bottom-2 -right-2 rounded-md bg-gold-500 text-slate-950 font-black text-xs px-2 py-0.5 shadow-md border border-white/50">
              #{player.jersey_number ?? "--"}
            </span>
          </div>

          <div className="flex-1 text-center sm:text-left min-w-0 pr-16 sm:pr-0">
            <div className="flex flex-wrap items-center justify-center sm:justify-start gap-2 mb-1">
              <span
                className={`inline-flex items-center gap-1 px-2 py-0.5 rounded text-[10px] font-black tracking-wider uppercase border ${posBadge.badgeClass}`}
              >
                <span>{posBadge.code}</span>
                <span>•</span>
                <span>{posBadge.label}</span>
              </span>
              <span className="inline-flex items-center gap-1 rounded bg-white/15 px-2 py-0.5 text-[10px] font-semibold text-slate-200">
                <MapPin className="h-3 w-3 text-gold-400" />
                <span>Xã {hamlet}</span>
              </span>
              {player.nickname && (
                <span className="rounded bg-amber-400/25 px-2 py-0.5 text-[10px] font-bold text-amber-100 border border-amber-400/40">
                  Biệt danh: {player.nickname}
                </span>
              )}
            </div>

            <h3 className="text-lg sm:text-xl font-black text-white uppercase tracking-tight">
              {player.full_name}
            </h3>
            <p className="text-xs text-sky-200 mt-0.5">
              Tên gọi sân:{" "}
              <span className="font-bold text-gold-400">
                {player.short_name}
              </span>
              <span> • Thành viên</span>
              {cleanBirthYear ? ` • Sinh năm ${cleanBirthYear}` : ""}
            </p>

            {player.playing_style && (
              <p className="text-xs text-sky-100 mt-1 italic">
                Phong cách: &ldquo;{player.playing_style}&rdquo;
              </p>
            )}

            {player.bio && (
              <div className="mt-2.5 rounded-lg border-l-2 border-gold-400 bg-navy-900/70 p-2.5 text-xs text-slate-100 italic">
                <Quote className="h-3 w-3 text-gold-400 inline mr-1" />
                {player.bio}
              </div>
            )}
          </div>
        </div>

        {/* Chân trang nhận diện bản quyền khi xuất ảnh */}
        <div className="mt-3 pt-2.5 border-t border-white/15 flex items-center justify-between text-[9px] text-slate-300">
          <div className="flex items-center gap-1.5 font-bold uppercase tracking-wider text-gold-400">
            <ClubLogo
              alt="FC HĐH Gò Nổi"
              className="h-3.5 w-3.5 rounded-full object-contain bg-white shrink-0"
            />
            <span>FC HỘI ĐỒNG HƯƠNG GÒ NỔI • OFFICIAL ATHLETE</span>
          </div>
          <span className="font-mono text-slate-300">fchdhgonoi.vercel.app/cau-thu/{player.id}</span>
        </div>
      </div>
    );
  }

  const Heading = primary ? "h1" : "h2";
  const portrait = [profileImageSrc, player.avatar_url?.trim()].find(src => src && !failed.includes(src));
  const portraitIndex = allLightboxImages.findIndex(photo => photo.src === portrait);
  const canZoom = portraitIndex >= 0 && Boolean(onOpenLightbox);
  const alias = player.nickname?.trim() || player.short_name?.trim();
  const initials = player.full_name.trim().split(/\s+/).slice(-2).map(word => word[0]).join("");
  const wide = layout === "split";

  return (
    <div className={`min-w-0 space-y-5 ${className}`}>
      {actions && <div className="flex flex-wrap gap-2">{actions}</div>}
      <div ref={cardRef} data-player-card className="overflow-hidden rounded-xl border border-white/15 bg-navy-900 text-white shadow-xl">
        <div className={wide ? "grid md:grid-cols-[40%_minmax(0,1fr)]" : ""}>
          <button type="button" disabled={!canZoom}
            aria-label={canZoom ? `Phóng to ảnh của ${player.full_name}` : `Chân dung ${player.full_name}`}
            onClick={() => handleImageClick(portraitIndex)}
            className={`group relative isolate block w-full overflow-hidden bg-navy-800 enabled:cursor-zoom-in focus-visible:outline-2 focus-visible:-outline-offset-4 focus-visible:outline-gold-300 ${wide ? "h-[clamp(17rem,86vw,27rem)] md:h-full md:min-h-[28rem]" : "h-[clamp(16rem,80vw,23rem)]"}`}>
            {portrait ? (
              /* eslint-disable-next-line @next/next/no-img-element */
              <img key={portrait} src={portrait} alt={portrait === player.profile_image_url ? player.full_name + " - Ảnh Giới Thiệu Profile" : player.full_name}
                loading={primary ? "eager" : "lazy"} fetchPriority={primary ? "high" : "auto"}
                onError={() => setFailed(prev => [...prev, portrait])}
                className="absolute inset-0 h-full w-full object-cover object-[center_22%] motion-safe:transition-transform motion-safe:duration-500 group-hover:scale-[1.025]" />
            ) : (
              <span className="absolute inset-0 grid place-items-center bg-gradient-to-br from-navy-500 to-navy-950 font-display text-9xl font-extrabold text-white/75">{initials}</span>
            )}
            <span aria-hidden="true" className="absolute inset-x-0 bottom-0 h-2/5 bg-gradient-to-t from-navy-950 via-navy-950/65 to-transparent" />
            {player.jersey_number != null && (
              <span className="absolute bottom-4 left-5 flex items-baseline gap-1 font-display text-gold-300">
                <span className="sr-only">Số áo </span>
                <span aria-hidden="true" className="text-3xl font-bold">#</span>
                <span className="text-8xl font-extrabold leading-none tracking-tight">{player.jersey_number}</span>
              </span>
            )}
            {canZoom && <span data-export-ignore="true" className="absolute right-4 top-4 grid size-11 place-items-center rounded-lg border border-white/30 bg-navy-950/65 text-white">
              <Maximize2 size={19} />
            </span>}
            <span aria-hidden="true" className="absolute bottom-0 right-6 flex -skew-x-[28deg] gap-1">
              <span className="h-14 w-2 bg-gold-500" /><span className="h-14 w-2 bg-gold-300" /><span className="h-14 w-2 bg-white" />
            </span>
          </button>
          <div className={`flex min-w-0 flex-col justify-center gap-5 bg-gradient-to-br from-navy-700 to-navy-950 p-5 [overflow-wrap:anywhere] ${wide ? "lg:p-9" : ""}`}>
            <div className="flex items-center gap-3">
              <ClubLogo alt="" className="size-11 shrink-0 rounded-full bg-white p-0.5 ring-1 ring-gold-500" />
              <div>
                <p className="text-xs font-bold uppercase tracking-wide text-gold-300">FC HĐH Gò Nổi tại TP.HCM</p>
                <p className="mt-1 text-xs text-slate-300">Xã Gò Nổi • TP. Đà Nẵng</p>
              </div>
            </div>
            <div>
              <Heading className={`font-display text-[2.6rem] font-extrabold uppercase leading-[1.06] text-white ${wide ? "lg:text-6xl" : ""}`}>{player.full_name}</Heading>
              <div className="mt-3 flex flex-wrap items-center gap-3">
                <span className={`rounded border px-2.5 py-1 text-xs font-bold tracking-wide ${posBadge.badgeClass}`}>{posBadge.code} · {posBadge.label}</span>
                {alias && alias !== player.full_name && <span className="text-sm font-semibold text-gold-300">“{alias}”</span>}
              </div>
            </div>
            {(player.hometown?.trim() || cleanBirthYear) && (
              <dl className="flex flex-wrap gap-x-10 gap-y-3 border-t border-white/15 pt-4 text-base font-semibold">
                {player.hometown?.trim() && <div><dt className="text-xs font-normal text-slate-300">Quê quán</dt><dd>{hamlet}</dd></div>}
                {cleanBirthYear && <div><dt className="text-xs font-normal text-slate-300">Năm sinh</dt><dd>{cleanBirthYear}</dd></div>}
              </dl>
            )}
            {player.playing_style?.trim() && <div className="border-l-2 border-gold-500 pl-3">
              <p className="mb-1 text-xs font-bold uppercase tracking-widest text-gold-300">Lối chơi</p>
              <p className="text-sm leading-relaxed text-slate-100">{player.playing_style}</p>
            </div>}
            {seasonPanel}
          </div>
        </div>
        {player.bio?.trim() && <div className="flex gap-4 border-t border-white/10 bg-navy-950 p-5 sm:p-6">
          <Quote aria-hidden="true" className="size-6 shrink-0 text-gold-500" />
          <p className="max-w-prose whitespace-pre-line text-sm leading-relaxed text-slate-200 [overflow-wrap:anywhere] sm:text-base">{player.bio}</p>
        </div>}
      </div>
      <div className="flex flex-wrap items-start gap-2">
        {exportable && <button type="button" onClick={handleExportCard} disabled={isExporting}
          className="inline-flex min-h-11 items-center gap-2 rounded-lg bg-gold-300 px-4 text-sm font-bold text-navy-950 hover:bg-gold-500 disabled:opacity-60">
          {isExporting ? <Loader2 className="size-4 animate-spin" /> : exportSuccess ? <Check size={16} /> : <Download size={16} />}
          {isExporting ? "Đang tạo ảnh…" : exportSuccess ? "Đã tải thẻ" : "Tải thẻ cầu thủ (PNG)"}
        </button>}
        {showProfileShareActions && <PlayerProfileShareActions key={player.id} player={player} />}
        {exportError && <p role="alert" className="text-sm text-rose-200">Chưa thể tải thẻ. Vui lòng thử lại.</p>}
      </div>
      {featuredPhotos}
    </div>
  );
}
