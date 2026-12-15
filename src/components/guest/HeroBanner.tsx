"use client";

import React from "react";
import Image from "next/image";
import Link from "next/link";
import { ArrowRight, BookOpen, ChevronDown, HeartHandshake, MapPin } from "lucide-react";
import { Button, PageContainer } from "@/components/ui";
import { HERO_PHOTOS, SoccerBallIcon } from "./shared";

export interface HeroBannerProps {
  heroIdx: number;
  totalPlayerCount: number;
  matchStats: { total: number; completed: number };
  wins: number;
  ticker: string[];
  go: (id: string) => void;
  onOpenLogin: () => void;
}

export function HeroBanner({
  heroIdx,
  totalPlayerCount,
  matchStats,
  wins,
  ticker,
  go,
  onOpenLogin,
}: HeroBannerProps) {
  return (
    <section
      id="banner-hero"
      className="relative min-h-[100svh] flex flex-col justify-between overflow-hidden bg-navy-950"
    >
      <PageContainer
        variant="broadcast"
        className="relative z-10 flex-1 flex items-center pt-28 sm:pt-32 pb-28 sm:pb-20"
      >
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-10 lg:gap-12 items-center w-full">
          {/* Cột trái (6 cols): Editorial Headline + Story + CTA theo nhịp tự nhiên Tórshavn */}
          <div className="lg:col-span-6 space-y-6">
            <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5 text-xs font-semibold text-slate-300">
              <span className="inline-flex items-center gap-1.5 text-gold-300 uppercase tracking-[0.16em] font-bold">
                <MapPin className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Xã Gò Nổi • TP. Đà Nẵng</span>
              </span>
              <span className="text-white/25" aria-hidden="true">/</span>
              <span className="inline-flex items-center gap-2 text-slate-300">
                <span className="h-1.5 w-1.5 rounded-full bg-emerald-400" aria-hidden="true" />
                <span>{totalPlayerCount}+ cầu thủ đang sinh hoạt tại TP.HCM</span>
              </span>
            </div>

            <div className="space-y-3">
              <p className="text-xs font-semibold uppercase tracking-[0.2em] text-slate-400">
                CLB Bóng Đá Đồng Hương Gò Nổi Tại TP.HCM
              </p>
              <h1 className="font-display font-extrabold uppercase leading-[0.9] tracking-tight text-white">
                <span className="block text-6xl sm:text-7xl lg:text-[5.25rem] xl:text-[6.25rem]">
                  Đá Phủi
                </span>
                <span className="block text-6xl sm:text-7xl lg:text-[5.25rem] xl:text-[6.25rem] text-gold-400">
                  Hết Mình
                </span>
              </h1>
            </div>

            <p className="max-w-lg text-base sm:text-[17px] text-slate-300 leading-relaxed">
              Ngôi nhà chung của{" "}
              <strong className="text-white font-semibold">
                {totalPlayerCount}+ anh em chiến binh
              </strong>{" "}
              con em{" "}
              <strong className="text-white font-semibold">
                Điện Quang – Điện Trung – Điện Phong
              </strong>{" "}
              tại TP.HCM. Minh bạch quỹ đội, gắn kết tình đồng hương và giữ lửa đam mê sân cỏ mỗi tuần.
            </p>

            <div className="flex flex-wrap items-center gap-3 pt-2">
              <Button
                type="button"
                variant="gold"
                size="lg"
                surface="dark"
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
                surface="dark"
                onClick={() => go("join-us")}
                leftIcon={<HeartHandshake className="h-4 w-4 text-gold-300" />}
                className="uppercase tracking-wider"
              >
                Gia nhập đội bóng
              </Button>
            </div>

            <div className="flex flex-wrap items-center gap-x-6 gap-y-2 pt-2 border-t border-white/[0.08]">
              <Link
                href="/cau-chuyen-go-noi"
                className="inline-flex min-h-10 items-center gap-2 text-sm font-medium text-slate-200 hover:text-gold-300 transition ds-focus-dark rounded"
              >
                <BookOpen className="h-4 w-4 text-gold-400" aria-hidden="true" />
                <span>Đọc câu chuyện Gò Nổi</span>
                <ArrowRight className="h-3.5 w-3.5 opacity-70" aria-hidden="true" />
              </Link>
              <button
                type="button"
                onClick={() => go("match-center")}
                className="hidden sm:inline-flex min-h-10 items-center gap-1.5 text-sm font-medium text-slate-400 hover:text-slate-100 transition cursor-pointer ds-focus-dark rounded"
              >
                <ChevronDown className="h-4 w-4 text-slate-400" aria-hidden="true" />
                <span>Lịch thi đấu &amp; đội hình</span>
              </button>
            </div>
          </div>

          {/* Cột phải (6 cols): Tórshavn Photo-First Bento Frame + Clean KPI Strip */}
          <div className="lg:col-span-6">
            <div className="rounded-xl border border-white/10 bg-navy-900 overflow-hidden">
              <div className="relative aspect-[16/10] w-full overflow-hidden bg-navy-950">
                {HERO_PHOTOS.map((src, i) => (
                  <Image
                    key={src}
                    src={src}
                    alt={i === 0 ? "Tập thể FC HĐH Gò Nổi tại TP.HCM" : ""}
                    aria-hidden={heroIdx !== i}
                    fill
                    sizes="(max-width: 1024px) 100vw, 50vw"
                    priority={i === 0}
                    loading={i === 0 ? "eager" : "lazy"}
                    unoptimized={!src.startsWith("/")}
                    className={`object-cover object-center transition-opacity duration-700 ${
                      heroIdx === i ? "opacity-100" : "opacity-0"
                    }`}
                  />
                ))}
              </div>

              <div className="flex items-center justify-between gap-3 px-4 py-3 border-t border-white/[0.08] bg-navy-900 text-xs">
                <span className="font-medium text-slate-200 truncate">
                  Tập thể FC HĐH Gò Nổi trên sân cỏ TP.HCM
                </span>
                <span className="text-slate-400 font-semibold tabular-nums shrink-0">
                  {heroIdx + 1} / {HERO_PHOTOS.length}
                </span>
              </div>

              <dl className="grid grid-cols-3 divide-x divide-white/[0.08] border-t border-white/[0.08] bg-navy-950/60">
                {[
                  { n: `${totalPlayerCount}+`, l: "Cầu thủ" },
                  { n: matchStats.total, l: "Trận đấu" },
                  { n: wins, l: "Chiến thắng" },
                ].map((s) => (
                  <div key={s.l} className="px-4 py-4">
                    <dd className="font-display text-3xl sm:text-4xl font-extrabold text-white leading-none tabular-nums">
                      {s.n}
                    </dd>
                    <dt className="mt-1.5 text-[11px] font-semibold uppercase tracking-[0.14em] text-slate-400">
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
      <div className="relative z-10 bg-navy-950 border-t border-white/[0.08] text-slate-400 overflow-hidden">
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
