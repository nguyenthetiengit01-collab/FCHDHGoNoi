"use client";

import React from "react";
import Image from "next/image";
import { ArrowRight, Search } from "lucide-react";
import type { FullAppData, Player } from "@/types/app";
import {
  Badge,
  EmptyState,
  FilterBar,
  Input,
  PageContainer,
  SectionHeader,
} from "@/components/ui";
import {
  BroadcastAthleteCard,
  getPlayerHamlet,
  getPlayerPositionBadge,
} from "../BroadcastAthleteCard";
import type { LightboxImage } from "../ImageLightboxModal";
import { FALLBACK_ACTION_PHOTOS, Reveal, type ExpandedPlayerDetailProps } from "./shared";

function ExpandedPlayerDetail({
  player,
  attendances,
  onOpenImage,
}: ExpandedPlayerDetailProps) {
  if (!player) return null;

  return (
    <BroadcastAthleteCard
      player={player}
      attendances={attendances}
      layout="stacked"
      fallbackPhotos={FALLBACK_ACTION_PHOTOS}
      onOpenLightbox={(imgs, idx) => {
        if (onOpenImage) onOpenImage(imgs, idx);
      }}
    />
  );
}



/* =========================================================================
   THẺ CẦU THỦ THU NHỎ XẾP GỌN (MATCHDAY TEAM SHEET ROSTER)
   ========================================================================= */
interface CompactPlayerRowProps {
  player: Player;
  isSelected: boolean;
  onSelect: () => void;
}

function CompactPlayerRow({
  player,
  isSelected,
  onSelect,
}: CompactPlayerRowProps) {
  const posBadge = getPlayerPositionBadge(player);
  const hamlet = getPlayerHamlet(player);

  return (
    <button
      type="button"
      onClick={onSelect}
      aria-pressed={isSelected}
      className={`group w-full text-left flex items-center justify-between p-3 rounded-lg transition-all border focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus-on-dark ${isSelected
        ? "bg-navy-500 border-l-4 border-l-gold-400 border-y-gold-400/70 border-r-gold-400/70 shadow-[0_4px_25px_rgba(20,70,140,0.5)]"
        : "bg-navy-700 border border-white/15 hover:border-sky-300/40 hover:bg-navy-500"
        }`}
    >
      <div className="flex items-center gap-3 min-w-0">
        <div className="h-10 w-10 rounded-md bg-navy-800 border border-gold-400/60 flex items-center justify-center shrink-0 font-display font-black text-base text-gold-400">
          #{player.jersey_number ?? "--"}
        </div>

        <div className="relative h-11 w-11 rounded-md overflow-hidden bg-navy-800 border border-white/20 shrink-0">
          {player.avatar_url ? (
            <Image
              src={player.avatar_url}
              alt={player.full_name}
              fill
              sizes="44px"
              unoptimized={!player.avatar_url.startsWith("/")}
              className="object-cover object-top filter brightness-105 contrast-105"
            />
          ) : (
            <div className="h-full w-full flex items-center justify-center text-[10px] font-bold text-sky-200">
              {posBadge.code}
            </div>
          )}
        </div>

        <div className="min-w-0">
          <div className="flex items-center gap-1.5 truncate">
            <span className="font-display font-bold uppercase text-sm text-white truncate">
              {player.full_name}
            </span>
            {player.nickname && (
              <span className="text-xs text-gold-400 font-semibold shrink-0">
                ({player.nickname})
              </span>
            )}
          </div>
          <div className="flex items-center gap-2 mt-0.5">
            <span
              className={`text-[10px] font-black uppercase tracking-wider px-1.5 py-0.2 rounded border ${posBadge.badgeClass}`}
            >
              {posBadge.code}
            </span>
            <span className="text-[11px] text-sky-200/80 truncate">
              Xã {hamlet}
            </span>
          </div>
        </div>
      </div>

      <div className="text-right shrink-0 pl-2">
        {isSelected ? (
          <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded bg-gold-400 text-slate-950 text-[10px] font-black uppercase tracking-wider shadow-sm">
            <span>ĐANG XEM</span>
          </span>
        ) : (
          <span className="text-[11px] font-semibold text-sky-200 group-hover:text-white transition inline-flex items-center gap-1">
            <span>Xem</span>
            <ArrowRight className="h-3 w-3" />
          </span>
        )}
      </div>
    </button>
  );
}


export interface RosterShowcaseProps {
  data: FullAppData;
  totalPlayerCount: number;
  squadFilter: "all" | "GK" | "DF" | "MF" | "FW" | "ĐN";
  setSquadFilter: React.Dispatch<
    React.SetStateAction<"all" | "GK" | "DF" | "MF" | "FW" | "ĐN">
  >;
  playerSearchQuery: string;
  setPlayerSearchQuery: React.Dispatch<React.SetStateAction<string>>;
  displayedSquad: Player[];
  selectedPlayer: Player | null;
  setSelectedPlayerId: React.Dispatch<React.SetStateAction<number | null>>;
  handleOpenLightbox: (images: LightboxImage[], startIndex?: number) => void;
}

export function RosterShowcase({
  data,
  totalPlayerCount,
  squadFilter,
  setSquadFilter,
  playerSearchQuery,
  setPlayerSearchQuery,
  displayedSquad,
  selectedPlayer,
  setSelectedPlayerId,
  handleOpenLightbox,
}: RosterShowcaseProps) {
  return (
      <section
        id="squad-section"
        className="relative bg-navy-900 py-16 sm:py-24 overflow-hidden border-y border-white/10"
      >
        <PageContainer variant="broadcast">
          <Reveal>
            <div className="pb-6 border-b border-white/10">
              <SectionHeader
                eyebrow={`03 // ĐỘI HÌNH & HỒ SƠ ${totalPlayerCount}+ CẦU THỦ • ROSTER 2026`}
                title={`Đội hình ${totalPlayerCount}+ chiến binh`}
                description="Bảng danh sách đăng ký thi đấu chính thức mùa giải 2026. Chọn cầu thủ để xem thẻ vận động viên truyền hình và hồ sơ chuyên sâu."
                surface="dark"
                displayFont
                actions={
                  <Badge variant="gold" surface="dark" size="md">
                    {totalPlayerCount}+ Cầu thủ chính thức
                  </Badge>
                }
              />
            </div>
          </Reveal>

          {/* BỐ CỤC 50/50: 1/2 TRÁI PHÓNG TO CHI TIẾT - 1/2 PHẢI THU NHỎ XẾP GỌN */}
          <div className="mt-8 grid grid-cols-1 lg:grid-cols-12 gap-8 items-start">
            {/* CỘT 1/2 BÊN TRÁI: CHI TIẾT CẦU THỦ ĐƯỢC CHỌN */}
            <div className="lg:col-span-6 lg:sticky lg:top-24">
              <Reveal>
                <ExpandedPlayerDetail
                  player={selectedPlayer}
                  attendances={data.attendances}
                  onOpenImage={handleOpenLightbox}
                />
              </Reveal>
            </div>

            {/* CỘT 1/2 BÊN PHẢI: TEAM SHEET ROSTER */}
            <div className="lg:col-span-6 space-y-4">
              <FilterBar surface="dark" className="flex-col items-stretch gap-3">
                <div className="flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-3 w-full">
                  {/* Ô tìm kiếm */}
                  <div className="relative flex-1">
                    <Search className="absolute left-3.5 top-1/2 -translate-y-1/2 h-4 w-4 text-slate-300 pointer-events-none" aria-hidden="true" />
                    <Input
                      type="text"
                      surface="dark"
                      value={playerSearchQuery}
                      onChange={(e) => setPlayerSearchQuery(e.target.value)}
                      placeholder="Tìm theo tên, số áo, vị trí..."
                      className="pl-10 pr-9 text-xs"
                    />
                    {playerSearchQuery && (
                      <button
                        type="button"
                        onClick={() => setPlayerSearchQuery("")}
                        aria-label="Xóa tìm kiếm"
                        className="absolute right-2 top-1/2 -translate-y-1/2 min-h-9 min-w-9 flex items-center justify-center text-xs text-slate-300 hover:text-white focus-visible:outline-2 focus-visible:outline-focus-on-dark rounded"
                      >
                        ✕
                      </button>
                    )}
                  </div>

                  {/* Filter tabs */}
                  <div className="flex items-center gap-1 p-1 rounded-lg bg-navy-950/80 border border-white/15 text-xs font-bold uppercase tracking-wider shrink-0 overflow-x-auto">
                    {(
                      [
                        ["all", "Tất cả"],
                        ["GK", "Thủ môn"],
                        ["DF", "Hậu vệ"],
                        ["MF", "Tiền vệ"],
                        ["FW", "Tiền đạo"],
                        ["ĐN", "Đa năng"],
                      ] as const
                    ).map(([key, label]) => (
                      <button
                        key={key}
                        type="button"
                        onClick={() => setSquadFilter(key)}
                        className={`min-h-9 px-2.5 py-1 rounded transition cursor-pointer text-[11px] shrink-0 focus-visible:outline-2 focus-visible:outline-focus-on-dark ${squadFilter === key
                          ? "bg-gold-400 text-slate-950 font-black shadow-sm"
                          : "text-slate-300 hover:text-white"
                          }`}
                      >
                        {label}
                      </button>
                    ))}
                  </div>
                </div>

                <div className="flex items-center justify-between text-xs text-slate-300 px-1 pt-2 border-t border-white/10 w-full">
                  <span>
                    Hiển thị: <strong className="text-gold-300 tabular-nums">{displayedSquad.length}</strong> cầu thủ
                  </span>
                  <span className="text-[11px] text-slate-400">
                    Chọn cầu thủ để xem hồ sơ bên trái
                  </span>
                </div>
              </FilterBar>

              {/* Danh sách cuộn thu nhỏ */}
              <div className="space-y-2 max-h-[640px] overflow-y-auto pr-1 gn-hide-scroll">
                {displayedSquad.length === 0 ? (
                  <EmptyState
                    surface="dark"
                    compact
                    title="Không tìm thấy cầu thủ"
                    description={`Không có cầu thủ nào phù hợp với "${playerSearchQuery}".`}
                  />
                ) : (
                  displayedSquad.map((p) => (
                    <CompactPlayerRow
                      key={p.id}
                      player={p}
                      isSelected={selectedPlayer?.id === p.id}
                      onSelect={() => setSelectedPlayerId(p.id)}
                    />
                  ))
                )}
              </div>
            </div>
          </div>
        </PageContainer>
      </section>
  );
}
