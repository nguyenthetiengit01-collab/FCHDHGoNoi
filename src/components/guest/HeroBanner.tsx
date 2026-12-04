"use client";

import React from "react";
import Image from "next/image";
import Link from "next/link";
import { ArrowRight, BookOpen, ChevronDown, HeartHandshake, MapPin } from "lucide-react";
import { Badge, Button, PageContainer } from "@/components/ui";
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
  const activePhoto = HERO_PHOTOS[heroIdx] || HERO_PHOTOS[0];

  return (
    <section
      id="banner-hero"
      className="relative min-h-[100svh] flex flex-col justify-between overflow-hidden bg-navy-950"
    >
      {/* Nền ảnh sân cỏ trầm sâu có kiểm soát */}
      {HERO_PHOTOS.map((src, i) => (
        <Image
          key={src}
          src={src}
          alt={i === 0 ? "Tập thể FC HĐH Gò Nổi tại TP.HCM" : ""}
          aria-hidden={heroIdx !== i}
          fill
          sizes="100vw"
          priority={i === 0}
          loading={i === 0 ? "eager" : "lazy"}
          unoptimized={!src.startsWith("/")}
          className={`object-cover object-center transition-opacity duration-1000 ${
            heroIdx === i ? "opacity-35 scale-100" : "opacity-0 scale-105"
          }`}
        />
      ))}

      {/* Lớp phủ Navy sâu 70-25-5 bảo đảm tương phản chữ tối ưu */}
      <div
        aria-hidden="true"
        className="absolute inset-0 bg-gradient-to-b from-navy-950/90 via-navy-900/80 to-navy-950"
      />
      <div
        aria-hidden="true"
        className="absolute inset-0 bg-gradient-to-r from-navy-950 via-navy-950/75 to-navy-900/50"
      />

      <PageContainer
        variant="broadcast"
        className="relative z-10 flex-1 flex items-center pt-28 sm:pt-32 pb-28 sm:pb-20"
      >
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 lg:gap-12 items-center w-full">
          {/* Cột trái (7 cols): Editorial Headline + Story + CTA */}
          <div className="lg:col-span-7 space-y-6">
            <div className="flex flex-wrap items-center gap-2.5">
              <Badge variant="gold" surface="dark" size="md">
                <MapPin className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Xã Gò Nổi • TP. Đà Nẵng</span>
              </Badge>
              <span className="inline-flex items-center gap-2 rounded-md border border-white/15 bg-white/5 px-3 py-1 text-xs font-semibold text-slate-200">
                <span className="h-2 w-2 rounded-full bg-emerald-400" aria-hidden="true" />
                <span>{totalPlayerCount}+ cầu thủ đang sinh hoạt tại TP.HCM</span>
              </span>
            </div>

            <div className="space-y-2">
              <p className="text-xs sm:text-sm font-bold uppercase tracking-[0.26em] text-gold-300 flex items-center gap-2">
                <SoccerBallIcon className="h-4 w-4 text-gold-400" />
                <span>CLB Bóng Đá Đồng Hương Gò Nổi Tại TP.HCM</span>
              </p>
              <h1 className="font-display font-extrabold uppercase leading-[0.88] tracking-tight text-white">
                <span className="block text-6xl sm:text-7xl lg:text-8xl xl:text-[6.75rem]">
                  Đá Phủi
                </span>
                <span className="block text-6xl sm:text-7xl lg:text-8xl xl:text-[6.75rem] text-gold-400">
                  Hết Mình
                </span>
              </h1>
            </div>

            <p className="max-w-xl text-base sm:text-lg text-slate-200 leading-relaxed">
              Ngôi nhà chung của{" "}
              <strong className="text-gold-300 font-bold">
                {totalPlayerCount}+ anh em chiến binh
              </strong>{" "}
              con em{" "}
              <strong className="text-white font-semibold">
                Điện Quang – Điện Trung – Điện Phong
              </strong>{" "}
              tại TP.HCM. Minh bạch quỹ đội, gắn kết tình đồng hương và giữ lửa đam mê sân cỏ mỗi tuần.
            </p>

            <div className="flex flex-wrap items-center gap-3 pt-1">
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
              <Link
                href="/cau-chuyen-go-noi"
                className="inline-flex min-h-12 items-center gap-2 rounded-[10px] border border-white/15 bg-white/5 hover:bg-white/10 hover:border-gold-400/50 px-4 py-2.5 text-sm font-semibold text-slate-100 transition ds-focus-dark"
              >
                <BookOpen className="h-4 w-4 text-gold-300" aria-hidden="true" />
                <span>Câu chuyện Gò Nổi</span>
              </Link>
            </div>
          </div>

          {/* Cột phải (5 cols): Editorial Framed Club Photo + 3-Stat KPI Strip */}
          <div className="lg:col-span-5 space-y-4">
            <div className="rounded-xl border border-gold-500/35 bg-surface-dark overflow-hidden shadow-2xl">
              <div className="relative aspect-[16/10] w-full overflow-hidden bg-navy-900">
                <Image
                  src={activePhoto}
                  alt="Hình ảnh tập thể FC HĐH Gò Nổi tại TP.HCM"
                  fill
                  sizes="(max-width: 1024px) 100vw, 42vw"
                  priority
                  unoptimized={!activePhoto.startsWith("/")}
                  className="object-cover object-center"
                />
                <div
                  aria-hidden="true"
                  className="absolute inset-0 bg-gradient-to-t from-navy-950/90 via-transparent to-transparent"
                />
                <div className="absolute bottom-3 left-3 right-3 flex items-center justify-between gap-2 text-xs">
                  <span className="font-bold text-white truncate">
                    FC HĐH Gò Nổi • Tập thể sân cỏ
                  </span>
                  <span className="rounded-md bg-navy-950/85 border border-gold-500/40 px-2 py-0.5 font-bold text-gold-300 tabular-nums shrink-0">
                    {heroIdx + 1} / {HERO_PHOTOS.length}
                  </span>
                </div>
              </div>

              <dl className="grid grid-cols-3 divide-x divide-white/10 border-t border-white/10 bg-navy-900/90">
                {[
                  { n: `${totalPlayerCount}+`, l: "Cầu thủ" },
                  { n: matchStats.total, l: "Trận đấu" },
                  { n: wins, l: "Chiến thắng" },
                ].map((s) => (
                  <div key={s.l} className="px-3 py-3.5 text-center">
                    <dd className="font-display text-3xl sm:text-4xl font-extrabold text-gold-300 leading-none tabular-nums">
                      {s.n}
                    </dd>
                    <dt className="mt-1 text-[11px] font-bold uppercase tracking-wider text-slate-300">
                      {s.l}
                    </dt>
                  </div>
                ))}
              </dl>
            </div>

            <button
              type="button"
              onClick={() => go("match-center")}
              className="hidden sm:inline-flex items-center gap-2 text-xs font-bold uppercase tracking-[0.2em] text-slate-300 hover:text-gold-300 transition cursor-pointer ds-focus-dark rounded px-1 py-1"
            >
              <ChevronDown className="h-4 w-4 text-gold-400" aria-hidden="true" />
              <span>Xem lịch thi đấu &amp; đội hình bên dưới</span>
            </button>
          </div>
        </div>
      </PageContainer>

      {/* Dải ticker tối thanh lịch, tiết chế 70-25-5 */}
      <div className="relative z-10 bg-navy-900/95 border-t border-gold-500/30 text-gold-300 overflow-hidden">
        <div className="gn-marquee flex w-max gap-10 py-2.5 font-display font-bold uppercase text-sm sm:text-base tracking-[0.18em]">
          {[...ticker, ...ticker, ...ticker, ...ticker].map((t, i) => (
            <span key={i} className="inline-flex items-center gap-10">
              <span>{t}</span>
              <SoccerBallIcon className="h-4 w-4 inline text-gold-500" />
            </span>
          ))}
        </div>
      </div>
    </section>
  );
}
