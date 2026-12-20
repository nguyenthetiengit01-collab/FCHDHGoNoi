"use client";

import React from "react";
import Image from "next/image";
import Link from "next/link";
import { ChevronLeft, ChevronRight, Pause, Play, ArrowRight, BookOpen, ChevronDown, HeartHandshake, MapPin } from "lucide-react";
import { Button, PageContainer } from "@/components/ui";
import { TEAM_PHOTOS, SoccerBallIcon } from "./shared";

export interface HeroBannerProps {
  menuOpen: boolean;
  totalPlayerCount: number;
  matchStats: { total: number; completed: number };
  wins: number;
  scoredCount: number;
  ticker: string[];
  go: (id: string) => void;
  onOpenLogin: () => void;
}

export function HeroBanner({
  menuOpen,
  totalPlayerCount,
  matchStats,
  wins,
  scoredCount,
  ticker,
  go,
  onOpenLogin,
}: HeroBannerProps) {
  const [heroIdx, setHeroIdx] = React.useState(0);
  const [paused, setPaused] = React.useState(false);
  const [preloadIndex, setPreloadIndex] = React.useState<number | null>(null);
  const [loaded, setLoaded] = React.useState<number[]>([0]);
  const [lastShown, setLastShown] = React.useState(0);
  const displayedIndex = loaded.includes(heroIdx) ? heroIdx : lastShown;
  React.useEffect(() => {
    setLastShown(displayedIndex);
  }, [displayedIndex]);
  const [visible, setVisible] = React.useState(false);
  const heroRef = React.useRef<HTMLElement>(null);

  React.useEffect(() => {
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) setPaused(true);
    const hero = heroRef.current;
    if (!hero || !("IntersectionObserver" in window)) {
      setVisible(true);
      return;
    }
    const observer = new IntersectionObserver(([entry]) => setVisible(entry.isIntersecting));
    observer.observe(hero);
    return () => observer.disconnect();
  }, []);

  React.useEffect(() => {
    if (!visible || paused || menuOpen) return;
    const next = (heroIdx + 1) % TEAM_PHOTOS.length;
    const preload = window.setTimeout(() => setPreloadIndex(next), 6000);
    const advance = window.setTimeout(() => setHeroIdx(next), 8000);
    return () => {
      window.clearTimeout(preload);
      window.clearTimeout(advance);
    };
  }, [heroIdx, visible, paused, menuOpen]);

  function stepPhoto(delta: number) {
    setPaused(true);
    setHeroIdx(i => (i + delta + TEAM_PHOTOS.length) % TEAM_PHOTOS.length);
  }

  return (
    <section
      ref={heroRef}
      id="banner-hero"
      className="relative min-h-[100svh] flex flex-col justify-between overflow-hidden bg-sky-50 text-navy-950"
    >
      <PageContainer
        variant="broadcast"
        className="relative z-10 flex-1 flex items-center pt-24 sm:pt-32 pb-28 sm:pb-20"
      >
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 lg:gap-12 items-center w-full">
          {/* Cột trái (6 cols): Editorial Headline + Story + CTA theo nhịp tự nhiên Tórshavn */}
          <div className="lg:col-span-6 space-y-6">
            <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5 text-xs font-semibold text-slate-700">
              <span className="inline-flex items-center gap-1.5 text-teal-800 uppercase tracking-[0.16em] font-bold">
                <MapPin className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Xã Gò Nổi • TP. Đà Nẵng</span>
              </span>
              <span className="text-slate-400" aria-hidden="true">/</span>
              <span className="inline-flex items-center gap-2 text-slate-700">
                <span className="h-1.5 w-1.5 rounded-full bg-emerald-500" aria-hidden="true" />
                <span>{totalPlayerCount}+ cầu thủ đang sinh hoạt tại TP.HCM</span>
              </span>
            </div>

            <div className="space-y-4">
              <p className="text-xs font-semibold uppercase tracking-[0.2em] text-slate-600">
                CLB Bóng Đá Đồng Hương Gò Nổi Tại TP.HCM
              </p>
              <h1 className="font-display font-extrabold uppercase leading-[0.9] tracking-tight text-navy-950">
                <span className="block text-6xl sm:text-7xl lg:text-[5.25rem] xl:text-[6.25rem]">
                  Đá Phủi
                </span>
                <span className="block w-fit text-6xl sm:text-7xl lg:text-[5.25rem] xl:text-[6.25rem] text-blue-700">
                  Hết Mình
                </span>
              </h1>
            </div>

            <p className="max-w-lg text-base sm:text-[17px] text-slate-700 leading-relaxed">
              Ngôi nhà chung của{" "}
              <strong className="text-navy-950 font-semibold">
                {totalPlayerCount}+ anh em chiến binh
              </strong>{" "}
              con em{" "}
              <strong className="text-navy-950 font-semibold">
                Điện Quang – Điện Trung – Điện Phong
              </strong>{" "}
              tại TP.HCM. Minh bạch quỹ đội, gắn kết tình đồng hương và giữ lửa đam mê sân cỏ mỗi tuần.
            </p>

            <div className="flex flex-wrap items-center gap-3 pt-2">
              <Button
                type="button"
                variant="gold"
                size="lg"
                surface="light"
                onClick={onOpenLogin}
                rightIcon={<ArrowRight className="h-4 w-4" />}
                className="uppercase tracking-wider"
              >
                Vào khu thành viên
              </Button>
              <Button
                type="button"
                variant="outline"
                size="lg"
                surface="light"
                onClick={() => go("join-us")}
                leftIcon={<HeartHandshake className="h-4 w-4 text-teal-800" />}
                className="uppercase tracking-wider"
              >
                Gia nhập đội bóng
              </Button>
            </div>

            <div className="flex flex-wrap items-center gap-x-6 gap-y-2 pt-2 border-t border-blue-900/15">
              <Link
                href="/cau-chuyen-go-noi"
                className="inline-flex min-h-10 items-center gap-2 text-sm font-medium text-navy-900 hover:text-teal-800 transition focus-visible:outline-blue-700 rounded"
              >
                <BookOpen className="h-4 w-4 text-blue-700" aria-hidden="true" />
                <span>Đọc câu chuyện Gò Nổi</span>
                <ArrowRight className="h-3.5 w-3.5 opacity-70" aria-hidden="true" />
              </Link>
              <button
                type="button"
                onClick={() => go("match-center")}
                className="inline-flex min-h-11 items-center gap-1.5 text-sm font-medium text-slate-600 hover:text-blue-700 transition cursor-pointer focus-visible:outline-blue-700 rounded"
              >
                <ChevronDown className="h-4 w-4 text-slate-600" aria-hidden="true" />
                <span>Xem thông tin trận đấu</span>
              </button>
            </div>
          </div>

          {/* Cột phải (6 cols): Tórshavn Photo-First Bento Frame + Clean KPI Strip */}
          <div className="lg:col-span-6">
            <div className="rounded-xl border border-white bg-white shadow-xl shadow-blue-900/15 overflow-hidden">
              <div className="relative aspect-[16/10] w-full overflow-hidden bg-navy-950">
                {TEAM_PHOTOS.map(({ src, title }, i) => (i === heroIdx || i === preloadIndex || loaded.includes(i)) && (
                  <Image
                    key={src}
                    src={src}
                    alt={displayedIndex === i ? title + " • FC HĐH Gò Nổi tại TP.HCM" : ""}
                    aria-hidden={displayedIndex !== i}
                    fill
                    sizes="(max-width: 1024px) 100vw, (max-width: 1440px) 50vw, 680px"
                    onLoad={() => setLoaded(prev => prev.includes(i) ? prev : [...prev, i])}
                    priority={i === 0}
                    loading={i === 0 ? "eager" : "lazy"}
                    unoptimized={!src.startsWith("/")}
                    className={`object-cover object-center transition-opacity duration-700 ${
                      displayedIndex === i ? "opacity-100" : "opacity-0"
                    }`}
                  />
                ))}
              </div>

              <div className="flex flex-wrap items-center justify-between gap-2 px-4 py-3 border-t border-white/[0.08] bg-navy-900 text-xs">
                <span className="font-medium text-slate-200">
                  {TEAM_PHOTOS[displayedIndex].title}
                </span>
                <div className="flex shrink-0 items-center gap-1">
                  <button type="button" className="grid size-11 place-items-center rounded-lg bg-white/10 text-white hover:bg-white/20 ds-focus-dark" aria-label="Ảnh bìa trước" onClick={() => stepPhoto(-1)}><ChevronLeft size={18} /></button>
                  <span className="font-semibold tabular-nums text-white">
                  {displayedIndex + 1} / {TEAM_PHOTOS.length}
                  </span>
                  <button type="button" className="grid size-11 place-items-center rounded-lg bg-white/10 text-white hover:bg-white/20 ds-focus-dark" aria-label="Ảnh bìa tiếp theo" onClick={() => stepPhoto(1)}><ChevronRight size={18} /></button>
                  <button type="button" className="grid size-11 place-items-center rounded-lg bg-gold-300 text-navy-950 ds-focus-dark" aria-label={paused ? "Phát ảnh bìa" : "Dừng chuyển ảnh bìa"} onClick={() => setPaused(p => !p)}>{paused ? <Play size={16} /> : <Pause size={16} />}</button>
                </div>
              </div>

              <dl className="grid grid-cols-3 divide-x divide-blue-900/10 border-t border-blue-900/10 bg-white">
                {[
                  { n: `${totalPlayerCount}+`, l: "Cầu thủ" },
                  { n: matchStats.completed, l: "Đã đá" },
                  { n: scoredCount ? `${wins}/${scoredCount}` : "—", l: "Thắng / Trận có tỷ số" },
                ].map((s) => (
                  <div key={s.l} className="px-4 py-4">
                    <dd className="font-display text-3xl sm:text-4xl font-extrabold text-navy-900 leading-none tabular-nums">
                      {s.n}
                    </dd>
                    <dt className="mt-1.5 text-[11px] font-semibold uppercase tracking-[0.14em] text-slate-600">
                      {s.l}
                    </dt>
                  </div>
                ))}
              </dl>
            </div>
          </div>
        </div>
      </PageContainer>

      {/* Dải tin ngang trầm tĩnh, không gây rối mắt */}
      <div className="relative z-10 bg-navy-900 border-t border-white/[0.08] text-slate-200 overflow-hidden">
        <div className="gn-marquee flex w-max gap-10 py-2.5 text-xs font-semibold uppercase tracking-[0.2em]">
          {[...ticker, ...ticker, ...ticker, ...ticker].map((t, i) => (
            <span key={i} className="inline-flex items-center gap-10">
              <span>{t}</span>
              <SoccerBallIcon className="h-3.5 w-3.5 inline text-gold-500/70" />
            </span>
          ))}
        </div>
      </div>
    </section>
  );
}
