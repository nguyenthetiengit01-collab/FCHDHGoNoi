"use client";

import { getPlayerProfilePath } from "@/lib/athleteProfile";
import React, { useRef } from "react";
import Image from "next/image";
import Link from "next/link";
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
import { Reveal, type ExpandedPlayerDetailProps } from "./shared";

function ExpandedPlayerDetail({
  player,
  matches,
  attendances,
  onOpenImage,
}: ExpandedPlayerDetailProps) {
  if (!player) return null;

  return (
    <BroadcastAthleteCard
      player={player}
      matches={matches}
      attendances={attendances}
      layout="stacked"
      key={player.id}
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

const LIGHT_POSITION_BADGE_CLASS: Record<string, string> = {
  GK: "bg-emerald-50 text-emerald-800 border-emerald-200",
  DF: "bg-blue-50 text-blue-800 border-blue-200",
  MF: "bg-amber-50 text-amber-800 border-amber-200",
  FW: "bg-rose-50 text-rose-800 border-rose-200",
  ĐN: "bg-purple-50 text-purple-800 border-purple-200",
};

function CompactPlayerRow({
  player,
  isSelected,
  onSelect,
}: CompactPlayerRowProps) {
  const posBadge = getPlayerPositionBadge(player);
  const hamlet = getPlayerHamlet(player);
  const effectiveBadgeClass = isSelected
    ? posBadge.badgeClass
    : LIGHT_POSITION_BADGE_CLASS[posBadge.code] ||
      "bg-slate-100 text-slate-800 border-slate-300";

  return (
    <button
      type="button"
      onClick={onSelect}
      aria-pressed={isSelected}
      aria-label={`Xem thẻ cầu thủ ${player.full_name}`}
      aria-controls="selected-player-profile"
      className={`group w-full text-left flex items-center justify-between p-3 rounded-lg transition-colors border focus-visible:outline-2 focus-visible:outline-offset-2 ${isSelected
        ? "bg-navy-950 text-white border-l-4 border-l-gold-400 border-y-white/20 border-r-white/20 focus-visible:outline-focus-on-dark"
        : "bg-white text-navy-950 border-slate-200 hover:border-slate-300 hover:bg-slate-50 focus-visible:outline-navy-900"
        }`}
    >
      <div className="flex items-center gap-3 min-w-0">
        <div className={`h-10 w-10 rounded-md border flex items-center justify-center shrink-0 font-display font-black text-base tabular-nums ${isSelected ? "bg-navy-900 border-white/15 text-gold-300" : "bg-slate-50 border-slate-200 text-navy-950"}`}>
          #{player.jersey_number ?? "--"}
        </div>

        <div className={`relative h-11 w-11 rounded-md overflow-hidden border shrink-0 ${isSelected ? "bg-navy-900 border-white/15" : "bg-slate-100 border-slate-200"}`}>
          {player.avatar_url ? (
            <Image
              src={player.avatar_url}
              alt=""
              fill
              sizes="44px"
              unoptimized={!player.avatar_url.startsWith("/")}
              className="object-cover object-top"
            />
          ) : (
            <div className={`h-full w-full flex items-center justify-center text-[10px] font-bold ${isSelected ? "text-slate-200" : "text-slate-600"}`}>
              {posBadge.code}
            </div>
          )}
        </div>

        <div className="min-w-0">
          <div className="flex items-center gap-1.5 truncate">
            <span className={`font-display font-bold uppercase text-sm truncate ${isSelected ? "text-white" : "text-navy-950"}`}>
              {player.full_name}
            </span>
            {player.nickname && (
              <span className={`text-xs font-semibold shrink-0 ${isSelected ? "text-gold-300" : "text-amber-700"}`}>
                ({player.nickname})
              </span>
            )}
          </div>
          <div className="flex items-center gap-2 mt-0.5">
            <span
              className={`text-[10px] font-black uppercase tracking-wider px-1.5 py-0.2 rounded border ${effectiveBadgeClass}`}
            >
              {posBadge.code}
            </span>
            <span className={`text-[11px] truncate ${isSelected ? "text-slate-300" : "text-slate-500"}`}>
              Xã {hamlet}
            </span>
          </div>
        </div>
      </div>

      <div className="text-right shrink-0 pl-2">
        {isSelected ? (
          <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded bg-gold-400 text-slate-950 text-[10px] font-black uppercase tracking-wider">
            <span>ĐANG XEM</span>
          </span>
        ) : (
          <span className="text-[11px] font-semibold text-slate-500 group-hover:text-navy-950 transition inline-flex items-center gap-1">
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
  const searchRef = useRef<HTMLInputElement>(null);
  const profileLinkRef = useRef<HTMLAnchorElement>(null);

  const selectPlayer = (id: number) => {
    setSelectedPlayerId(id);
    if (!window.matchMedia("(min-width: 64rem)").matches) {
      window.requestAnimationFrame(() => {
        const link = profileLinkRef.current;
        if (!link) return;
        link.focus({ preventScroll: true });
        link.scrollIntoView({ block: "start", behavior: "instant" });
      });
    }
  };

  return (
      <section
        id="squad-section"
        className="relative bg-sky-50 text-navy-950 py-16 sm:py-24 overflow-hidden border-y border-white/10"
      >
        <PageContainer variant="broadcast">
          <Reveal>
            <div className="pb-6 border-b border-slate-300">
              <SectionHeader
                eyebrow={`03 // ĐỘI HÌNH & HỒ SƠ ${totalPlayerCount}+ CẦU THỦ`}
                title={`Đội hình ${totalPlayerCount}+ chiến binh`}
                description="Chọn cầu thủ để xem thẻ VĐV, hồ sơ và thành tích theo năm thi đấu."
                surface="light"
                displayFont
                actions={
                  <Badge variant="gold" surface="light" size="md">
                    {totalPlayerCount}+ Cầu thủ chính thức
                  </Badge>
                }
              />
            </div>
          </Reveal>

          <div className="mt-8 grid grid-cols-1 items-start gap-6 lg:grid-cols-12 lg:gap-8">
            <div role="region" aria-label="Tìm và chọn cầu thủ" className="min-w-0 space-y-4 lg:col-span-6 lg:col-start-7 lg:row-start-1">
              <FilterBar surface="light" className="flex-col items-stretch gap-3">
                <div className="flex w-full flex-col items-stretch gap-3 2xl:flex-row 2xl:items-center">
                  {/* Ô tìm kiếm */}
                  <div className="relative min-w-0 flex-1">
                    <Search className="absolute left-3.5 top-1/2 -translate-y-1/2 h-4 w-4 text-slate-400 pointer-events-none" aria-hidden="true" />
                    <Input
                      ref={searchRef}
                      type="text"
                      role="searchbox"
                      inputMode="search"
                      aria-label="Tìm cầu thủ"
                      surface="light"
                      value={playerSearchQuery}
                      onChange={(e) => setPlayerSearchQuery(e.target.value)}
                      placeholder="Tìm theo tên, số áo, vị trí..."
                      className="min-h-11 pl-10 pr-12 text-base md:text-sm"
                    />
                    {playerSearchQuery && (
                      <button
                        type="button"
                        onClick={() => {
                          setPlayerSearchQuery("");
                          searchRef.current?.focus();
                        }}
                        aria-label="Xóa tìm kiếm"
                        className="absolute right-0 top-1/2 -translate-y-1/2 min-h-11 min-w-11 flex items-center justify-center text-xs text-slate-500 hover:text-navy-950 rounded"
                      >
                        ✕
                      </button>
                    )}
                  </div>

                  {/* Filter tabs */}
                  <div role="group" aria-label="Lọc theo vị trí" className="flex flex-wrap items-center gap-1 rounded-lg border border-slate-200 bg-slate-100 p-1 text-xs font-bold uppercase tracking-wider">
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
                        aria-pressed={squadFilter === key}
                        className={`min-h-11 md:min-h-9 px-2.5 py-1 rounded transition cursor-pointer text-[11px] shrink-0 ${squadFilter === key
                          ? "bg-navy-950 text-white font-bold"
                          : "text-slate-600 hover:text-navy-950"
                          }`}
                      >
                        {label}
                      </button>
                    ))}
                  </div>
                </div>

                <p role="status" className="w-full border-t border-slate-200 px-1 pt-2 text-xs text-slate-600">
                  Hiển thị <strong className="text-navy-950 tabular-nums">{displayedSquad.length}</strong> cầu thủ
                </p>
              </FilterBar>

              {/* Danh sách cuộn thu nhỏ */}
              <div className="max-h-72 space-y-2 overflow-y-auto pr-1 lg:max-h-[640px]">
                {displayedSquad.length === 0 ? (
                  <EmptyState
                    surface="light"
                    compact
                    title="Không tìm thấy cầu thủ"
                    description="Thử đổi từ khóa hoặc bộ lọc vị trí."
                  />
                ) : (
                  displayedSquad.map((p) => (
                    <CompactPlayerRow
                      key={p.id}
                      player={p}
                      isSelected={selectedPlayer?.id === p.id}
                      onSelect={() => selectPlayer(p.id)}
                    />
                  ))
                )}
              </div>
            </div>

            {selectedPlayer && (
              <section
                id="selected-player-profile"
                aria-label="Hồ sơ cầu thủ đang xem"
                className="min-w-0 space-y-3 lg:sticky lg:top-24 lg:col-span-6 lg:col-start-1 lg:row-start-1"
              >
                <Link
                  ref={profileLinkRef}
                  href={getPlayerProfilePath(selectedPlayer)}
                  aria-label={`Mở hồ sơ công khai của ${selectedPlayer.full_name}`}
                  className="inline-flex min-h-11 items-center gap-2 rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-sm font-bold text-navy-950 hover:bg-navy-950 hover:text-white hover:border-navy-950 transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-navy-900"
                >
                  Mở hồ sơ công khai
                  <ArrowRight className="h-4 w-4 shrink-0" aria-hidden="true" />
                </Link>
                <ExpandedPlayerDetail
                  player={selectedPlayer}
                  matches={data.matches}
                  attendances={data.attendances}
                  onOpenImage={handleOpenLightbox}
                />
              </section>
            )}
          </div>
        </PageContainer>
      </section>
  );
}
