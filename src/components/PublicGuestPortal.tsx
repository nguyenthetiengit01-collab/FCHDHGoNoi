"use client";

import React, { useEffect, useId, useRef, useState } from "react";
import {
  Award,
  CalendarDays,
  Camera,
  Flame,
  HeartHandshake,
  Sparkles,
  Trophy,
  Users,
} from "lucide-react";
import { FANPAGE_URL, type FullAppData, type Player } from "@/types/app";
import {
  getMatchStatistics,
  getPlayerStatistics,
  isActivePlayer,
  isCompletedMatch,
  classifyMatchStatus,
  isUpcomingMatch,
} from "@/lib/teamStatistics";
import { normalizeRosterTerm } from "@/lib/format";
import { shouldShowBannerAt } from "@/lib/sponsors";
import {
  CLUB_ACTIVITIES_POSTS,
  type ActivityCategory,
} from "@/data/clubActivities";
import type { LightboxImage } from "./ImageLightboxModal";
import { getPlayerPositionBadge } from "./BroadcastAthleteCard";

import { useDialogA11y } from "./useDialogA11y";
import dynamic from "next/dynamic";
import { GuestHeaderNav } from "./guest/GuestHeaderNav";
import { HeroBanner } from "./guest/HeroBanner";
import { MatchdaySection } from "./guest/MatchdaySection";
import { RosterShowcase } from "./guest/RosterShowcase";
import { ActivitiesMagazine } from "./guest/ActivitiesMagazine";
import { SponsorsFooter } from "./guest/SponsorsFooter";

const MatchdayRosterPosterModal = dynamic(
  () => import("./MatchdayRosterPoster").then(m => m.MatchdayRosterPosterModal),
  { ssr: false }
);
const ImageLightboxModal = dynamic(
  () => import("./ImageLightboxModal").then(m => m.ImageLightboxModal),
  { ssr: false }
);

interface PublicGuestPortalProps {
  data: FullAppData;
  onOpenLogin: () => void;
}

export function PublicGuestPortal({
  data,
  onOpenLogin,
}: PublicGuestPortalProps) {
  const [matchTab, setMatchTab] = useState<"fixtures" | "results">("fixtures");
  const [squadFilter, setSquadFilter] = useState<
    "all" | "GK" | "DF" | "MF" | "FW" | "ĐN"
  >("all");
  const [selectedPlayerId, setSelectedPlayerId] = useState<number | null>(null);
  const [playerSearchQuery, setPlayerSearchQuery] = useState("");
  const [activeActivityCategory, setActiveActivityCategory] =
    useState<ActivityCategory>("all");
  const [selectedTimelineYear, setSelectedTimelineYear] =
    useState<string>("all");
  const [lightboxOpen, setLightboxOpen] = useState(false);
  const [lightboxImages, setLightboxImages] = useState<LightboxImage[]>([]);
  const [lightboxIndex, setLightboxIndex] = useState(0);
  const [posterModalOpen, setPosterModalOpen] = useState(false);
  const [mobileNavOpen, setMobileNavOpen] = useState(false);

  const mobileNavRef = useRef<HTMLDivElement>(null);
  const mobileNavCloseRef = useRef<HTMLButtonElement>(null);
  const mobileNavTitleId = useId();
  const mobileNavDrawerId = useId();

  useDialogA11y({
    isOpen: mobileNavOpen,
    onClose: () => setMobileNavOpen(false),
    containerRef: mobileNavRef,
    initialFocusRef: mobileNavCloseRef,
  });

  const handleOpenLightbox = (images: LightboxImage[], startIndex = 0) => {
    setLightboxImages(images);
    setLightboxIndex(startIndex);
    setLightboxOpen(true);
  };

  useEffect(() => {
    const desktop = window.matchMedia("(min-width: 80rem)");
    const closeDrawer = () => { if (desktop.matches) setMobileNavOpen(false); };
    desktop.addEventListener("change", closeDrawer);
    return () => {
      desktop.removeEventListener("change", closeDrawer);
    };
  }, []);


  const players = data.players || [];
  const matches = data.matches || [];
  const attendances = data.attendances || [];
  const fanpageUrl = data.settings?.fanpage_url || FANPAGE_URL;
  const encodedFanpage = encodeURIComponent(fanpageUrl);

  const playerStats = data.statistics?.players ?? getPlayerStatistics(players);
  const matchStats = data.statistics?.matches ?? getMatchStatistics(matches);
  const [selectedMatchId, selectMatch] = useState<number | null>(null);
  const chronological = [...matches].sort((a, b) =>
    a.match_date.localeCompare(b.match_date) ||
    (a.kickoff_time || "99").localeCompare(b.kickoff_time || "99") ||
    a.match_number - b.match_number
  );
  const live = chronological.filter(m => classifyMatchStatus(m.status) === "inProgress");
  const upcomingMatches = [...live, ...chronological.filter(isUpcomingMatch)];
  const pastMatches = chronological.filter(isCompletedMatch).reverse();
  const nextMatch = [...upcomingMatches, ...pastMatches].find(m => m.id === selectedMatchId)
    ?? upcomingMatches[0] ?? pastMatches[0];

  const wins = pastMatches.filter(
    (m) =>
      m.team_score !== null &&
      m.opponent_score !== null &&
      m.team_score > m.opponent_score
  ).length;

  const activePlayers: Player[] = players.filter(isActivePlayer);
  const squad = activePlayers
    .filter((p) => {
      if (squadFilter === "all") return true;
      return getPlayerPositionBadge(p).code === squadFilter;
    })
    .slice()
    .sort((a, b) => (a.jersey_number ?? 999) - (b.jersey_number ?? 999));

  const rosterQuery = normalizeRosterTerm(playerSearchQuery);
  const displayedSquad = squad.filter((player) => {
    if (!rosterQuery) return true;

    const jersey = player.jersey_number?.toString() ?? "";
    if (rosterQuery.startsWith("#")) return jersey !== "" && jersey === rosterQuery.slice(1).trim();

    return jersey.includes(rosterQuery) ||
      [player.full_name, player.short_name, player.nickname, player.position]
        .some((value) => value && normalizeRosterTerm(value).includes(rosterQuery));
  });

  const selectedPlayer =
    displayedSquad.find((player) => player.id === selectedPlayerId) ??
    displayedSquad[0] ??
    null;

  const allActivityPosts =
    data.posts && data.posts.length > 0 ? data.posts : CLUB_ACTIVITIES_POSTS;
  const filteredActivityPosts = allActivityPosts.filter((p) => {
    const matchCat =
      activeActivityCategory === "all" ? true : p.category === activeActivityCategory;
    const matchYear =
      selectedTimelineYear === "all"
        ? true
        : (p.eventYear || p.publishedDate?.slice(0, 4)) === selectedTimelineYear;
    return matchCat && matchYear;
  });

  const go = (id: string) => {
    setMobileNavOpen(false);
    const el = document.getElementById(id === "match-center" && !nextMatch ? "fixtures-section" : id);
    if (!el) return;
    requestAnimationFrame(() => {
      el.tabIndex = -1;
      el.focus({ preventScroll: true });
      el.scrollIntoView({ behavior: window.matchMedia("(prefers-reduced-motion: reduce)").matches ? "instant" : "smooth" });
    });
  };

  const totalPlayerCount = playerStats.total;
  const navLinks = [
    { id: "banner-hero", label: "Trang chủ", icon: Sparkles, badge: "CLB" },
    { id: "match-center", label: "Trận đấu", icon: Trophy, badge: "Chi tiết" },
    { id: "join-us", label: "Gia nhập đội", icon: HeartHandshake, badge: "Thành viên" },
    { id: "fixtures-section", label: "Lịch đấu", icon: CalendarDays, badge: "Kết quả" },
    {
      id: "squad-section",
      label: "Cầu thủ",
      icon: Users,
      badge: String(totalPlayerCount),
    },
    { id: "activities", label: "Hoạt động", icon: Flame, badge: "Tin mới" },
    { id: "gallery", label: "Khoảnh khắc", icon: Camera, badge: "Ảnh" },
    { id: "partners-section", label: "Đồng hành", icon: Award, badge: "Tri ân" },
  ];

  const homeBanners = (data.sponsors || []).filter(
    (sp) => shouldShowBannerAt(sp, "home_banner") && Boolean(sp.banner_url)
  );



  const ticker = [
    `${totalPlayerCount}+ Cầu thủ nòng cốt • Mở rộng chào đón tất cả anh em Gò Nổi`,
    "Điện Quang • Điện Trung • Điện Phong chung một mái nhà",
    "Đá phủi hết mình • Đoàn kết • Nghĩa tình",
    "Hướng đến toàn bộ con em quê hương Gò Nổi tại Sài Gòn",
  ];

  const matchRows =
    matchTab === "fixtures" ? upcomingMatches : pastMatches;

  return (
    <div data-club-portal className="w-full font-sans text-white overflow-x-clip bg-navy-800">
      <GuestHeaderNav
        navLinks={navLinks}
        mobileNavOpen={mobileNavOpen}
        setMobileNavOpen={setMobileNavOpen}
        mobileNavRef={mobileNavRef}
        mobileNavCloseRef={mobileNavCloseRef}
        mobileNavTitleId={mobileNavTitleId}
        mobileNavDrawerId={mobileNavDrawerId}
        fanpageUrl={fanpageUrl}
        totalPlayerCount={totalPlayerCount}
        go={go}
        onOpenLogin={onOpenLogin}
      />

      <HeroBanner
        menuOpen={mobileNavOpen}
        totalPlayerCount={totalPlayerCount}
        matchStats={matchStats}
        wins={wins}
        ticker={ticker}
        go={go}
        onOpenLogin={onOpenLogin}
      />

      <MatchdaySection
        data={data}
        fanpageUrl={fanpageUrl}
        totalPlayerCount={totalPlayerCount}
        homeBanners={homeBanners}
        nextMatch={nextMatch}
        selectMatch={selectMatch}
        upcomingMatches={upcomingMatches}
        pastMatches={pastMatches}
        matchTab={matchTab}
        setMatchTab={setMatchTab}
        matchRows={matchRows}
        go={go}
        setPosterModalOpen={setPosterModalOpen}
        onOpenLogin={onOpenLogin}
      />

      <RosterShowcase
        data={data}
        totalPlayerCount={totalPlayerCount}
        squadFilter={squadFilter}
        setSquadFilter={setSquadFilter}
        playerSearchQuery={playerSearchQuery}
        setPlayerSearchQuery={setPlayerSearchQuery}
        displayedSquad={displayedSquad}
        selectedPlayer={selectedPlayer}
        setSelectedPlayerId={setSelectedPlayerId}
        handleOpenLightbox={handleOpenLightbox}
      />

      <ActivitiesMagazine
        fanpageUrl={fanpageUrl}
        encodedFanpage={encodedFanpage}
        activeActivityCategory={activeActivityCategory}
        setActiveActivityCategory={setActiveActivityCategory}
        selectedTimelineYear={selectedTimelineYear}
        setSelectedTimelineYear={setSelectedTimelineYear}
        allActivityPosts={allActivityPosts}
        filteredActivityPosts={filteredActivityPosts}
        handleOpenLightbox={handleOpenLightbox}
      />

      <SponsorsFooter
        data={data}
        fanpageUrl={fanpageUrl}
        totalPlayerCount={totalPlayerCount}
        onOpenLogin={onOpenLogin}
      />

      {lightboxOpen && <ImageLightboxModal
        isOpen={lightboxOpen}
        images={lightboxImages}
        currentIndex={lightboxIndex}
        onNavigate={setLightboxIndex}
        onClose={() => setLightboxOpen(false)}
      />}

      {posterModalOpen && <MatchdayRosterPosterModal
        isOpen={posterModalOpen}
        onClose={() => setPosterModalOpen(false)}
        match={nextMatch}
        players={players}
        attendances={attendances}
      />}
    </div>
  );
}
