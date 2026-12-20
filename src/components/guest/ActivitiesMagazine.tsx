"use client";

import React from "react";
import Image from "next/image";
import Link from "next/link";
import { ArrowRight, ArrowUpRight, BookOpen, Calendar, Camera, Clock } from "lucide-react";
import {
  ACTIVITY_CATEGORIES,
  CLUB_TIMELINE_YEARS,
  type ActivityCategory,
  type ClubActivityPost,
} from "@/data/clubActivities";
import type { LightboxImage } from "../ImageLightboxModal";
import { FilterBar, PageContainer, SectionHeader } from "@/components/ui";
import { TEAM_PHOTOS, Reveal } from "./shared";

export interface ActivitiesMagazineProps {
  fanpageUrl: string;
  encodedFanpage: string;
  activeActivityCategory: ActivityCategory;
  setActiveActivityCategory: React.Dispatch<React.SetStateAction<ActivityCategory>>;
  selectedTimelineYear: string;
  setSelectedTimelineYear: React.Dispatch<React.SetStateAction<string>>;
  allActivityPosts: ClubActivityPost[];
  filteredActivityPosts: ClubActivityPost[];
  handleOpenLightbox: (images: LightboxImage[], startIndex?: number) => void;
}

export function ActivitiesMagazine({
  fanpageUrl,
  encodedFanpage,
  activeActivityCategory,
  setActiveActivityCategory,
  selectedTimelineYear,
  setSelectedTimelineYear,
  allActivityPosts,
  filteredActivityPosts,
  handleOpenLightbox,
}: ActivitiesMagazineProps) {
  const [showFeed, setShowFeed] = React.useState(false);
  const years = new Set(allActivityPosts.map(post => post.eventYear || "unknown"));
  const seasons = [...years].filter(year => /^\d{4}$/.test(year)).sort().reverse();
  const yearOptions = ["all", ...seasons, ...(years.has("unknown") ? ["unknown"] : [])];
  const inYear = allActivityPosts.filter(post =>
    selectedTimelineYear === "all" || (post.eventYear || "unknown") === selectedTimelineYear
  );
  const params = new URLSearchParams();
  if (selectedTimelineYear !== "all") params.set("year", selectedTimelineYear);
  if (activeActivityCategory !== "all") params.set("category", activeActivityCategory);
  const archiveHref = params.size
    ? "/hoat-dong?" + params + "#hoat-dong-cong-dong"
    : "/hoat-dong#ban-tin";
  return (
    <>
      <section
        id="activities"
        className="relative bg-navy-900 text-slate-100 py-16 sm:py-24 border-b border-white/10"
      >
        <PageContainer variant="broadcast">
          <Reveal>
            <div className="pb-6 border-b border-white/10">
              <SectionHeader
                eyebrow="02 // TIN TỨC • SỰ KIỆN • CỘNG ĐỒNG"
                title="Hoạt động & Ký ức sân cỏ"
                description="Nơi ghi dấu những trận cầu nảy lửa, giải đấu truyền thống, khoảnh khắc giao lưu anh em đồng hương Điện Quang, Điện Trung, Điện Phong và tình cảm của các nhà tài trợ."
                surface="dark"
                displayFont
                actions={
                  <Link
                    href={archiveHref}
                    className="inline-flex min-h-11 items-center gap-2 text-xs font-extrabold uppercase tracking-wider text-white border border-gold-500/50 bg-navy-950 hover:bg-navy-800 px-5 py-2.5 rounded-[10px] transition shrink-0"
                  >
                    <BookOpen className="h-4 w-4 text-gold-400" aria-hidden="true" />
                    <span>{params.size ? "Xem trong kho bài viết" : "Xem kho bài viết hoàn chỉnh"}</span>
                    <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
                  </Link>
                }
              />
            </div>

            {/* Bộ lọc Năm & 5 Chuyên mục */}
            <FilterBar surface="light" className="mt-6 flex-col items-stretch gap-3">
              {/* Dòng thời gian CLB theo năm */}
              <div className="flex items-center gap-2 overflow-x-auto pb-1 text-xs font-bold uppercase tracking-wider w-full">
                <span className="text-slate-600 font-extrabold text-[10px] uppercase mr-1 shrink-0 flex items-center gap-1">
                  <Calendar className="h-3.5 w-3.5 text-amber-600" aria-hidden="true" />
                  <span>Năm</span>
                </span>
                {yearOptions.map(year => (
                  <button
                    key={year}
                    aria-pressed={selectedTimelineYear === year}
                    type="button"
                    onClick={() => setSelectedTimelineYear(year)}
                    className={`min-h-11 px-3 py-1.5 rounded-lg whitespace-nowrap transition cursor-pointer border text-xs flex items-center gap-1.5 ${selectedTimelineYear === year
                      ? "bg-navy-950 text-white font-bold border-navy-950"
                      : "bg-white text-slate-700 border-slate-200 hover:border-slate-300 hover:text-navy-950"
                      }`}
                  >
                    {CLUB_TIMELINE_YEARS.find(y => y.id === year)?.label ?? (year === "unknown" ? "Chưa rõ năm" : year)}
                  </button>
                ))}
              </div>

              {/* Bộ lọc 5 chuyên mục hoạt động */}
              <div className="flex gap-2 overflow-x-auto pb-1 gn-hide-scroll text-xs font-bold uppercase tracking-wider w-full">
                {ACTIVITY_CATEGORIES.map((cat) => (
                  <button
                    key={cat.id}
                    aria-pressed={activeActivityCategory === cat.id}
                    type="button"
                    onClick={() => setActiveActivityCategory(cat.id)}
                    className={`min-h-11 px-3.5 py-1.5 rounded-lg whitespace-nowrap transition cursor-pointer border ${activeActivityCategory === cat.id
                      ? "bg-amber-50 text-amber-900 border-amber-300 font-extrabold"
                      : "bg-white text-slate-700 border-slate-200 hover:border-slate-300 hover:text-navy-950"
                      }`}
                  >
                    {cat.label}
                    <span className="ml-1 opacity-70 text-[11px] tabular-nums">
                      (
                      {cat.id === "all"
                        ? inYear.length
                        : inYear.filter((p) => p.category === cat.id).length}
                      )
                    </span>
                  </button>
                ))}
              </div>
            </FilterBar>
          </Reveal>

          {/* EDITORIAL MAGAZINE GRID (7 COLS BÀI TIÊU ĐIỂM + 5 COLS DÒNG TIN HOẠT ĐỘNG) */}
          {filteredActivityPosts.length === 0 ? (
            <div className="mt-10 p-12 text-center rounded-xl bg-slate-50 border border-slate-200 text-slate-600 text-sm">
              <p role="status">Chưa có bài viết nào trong chuyên mục hoặc năm đã chọn.</p>
              <button type="button" className="mt-3 min-h-11 rounded-lg bg-navy-950 px-5 font-bold text-white"
                onClick={() => { setActiveActivityCategory("all"); setSelectedTimelineYear("all"); }}>
                Xóa bộ lọc hoạt động
              </button>
            </div>
          ) : (
            <div className="mt-8 space-y-8">
              {/* Asymmetric 7 / 5 Layout */}
              <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-start">
                {/* 7 COLS: BÀI VIẾT TIÊU ĐIỂM (LEAD STORY) */}
                {filteredActivityPosts[0] && (
                  <div className="lg:col-span-7">
                    <Link
                      href={`/hoat-dong/${encodeURIComponent(filteredActivityPosts[0].id)}`}
                      className="group block bg-slate-50 rounded-xl overflow-hidden border border-slate-200 hover:border-slate-300 transition-colors"
                    >
                      {/* Ảnh đại diện tỷ lệ 16:9 thoáng sạch theo tinh thần Tórshavn */}
                      <div className="relative aspect-[16/9] w-full overflow-hidden bg-slate-200">
                        <Image
                          src={filteredActivityPosts[0].featuredImage}
                          alt={filteredActivityPosts[0].title}
                          fill
                          sizes="(max-width: 1024px) 100vw, 58vw"
                          unoptimized={!filteredActivityPosts[0].featuredImage.startsWith("/")}
                          className="object-cover group-hover:scale-[1.03] transition duration-500"
                        />
                      </div>

                      {/* Thân bài viết tiêu điểm */}
                      <div className="p-6 sm:p-7 space-y-3.5 border-t border-slate-200 bg-white">
                        <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs font-semibold text-slate-600">
                          <span className="uppercase tracking-[0.14em] text-amber-700 font-bold">
                            {filteredActivityPosts[0].categoryLabel}
                          </span>
                          {filteredActivityPosts[0].eventYear && (
                            <>
                              <span className="text-slate-300" aria-hidden="true">•</span>
                              <span className="tabular-nums text-slate-700">{filteredActivityPosts[0].eventYear}</span>
                            </>
                          )}
                          <span className="text-slate-300" aria-hidden="true">•</span>
                          <span className="inline-flex items-center gap-1 text-slate-500">
                            <Camera className="h-3.5 w-3.5" aria-hidden="true" />
                            <span>{1 + (filteredActivityPosts[0].galleryImages?.length || 0)} ảnh</span>
                          </span>
                          <span className="inline-flex items-center gap-1 text-slate-500">
                            <Clock className="h-3.5 w-3.5" aria-hidden="true" />
                            <span>{filteredActivityPosts[0].readingTime}</span>
                          </span>
                        </div>

                        <div className="flex items-center gap-2 text-xs text-slate-500">
                          <Calendar className="h-3.5 w-3.5 text-slate-400" aria-hidden="true" />
                          <span>{filteredActivityPosts[0].publishedDate}</span>
                          <span>•</span>
                          <span>Tác giả: {filteredActivityPosts[0].author}</span>
                        </div>

                        <h3 className="font-display font-extrabold uppercase text-2xl sm:text-3xl text-navy-950 group-hover:text-amber-700 transition leading-snug">
                          {filteredActivityPosts[0].title}
                        </h3>

                        <p className="text-slate-600 text-sm leading-relaxed">
                          {filteredActivityPosts[0].summary}
                        </p>

                        {filteredActivityPosts[0].quote && (
                          <div className="p-3.5 rounded-lg bg-slate-50 border-l-2 border-gold-500 text-xs italic text-slate-700">
                            &ldquo;{filteredActivityPosts[0].quote}&rdquo;
                          </div>
                        )}

                        {filteredActivityPosts[0].taggedPlayerNames &&
                          filteredActivityPosts[0].taggedPlayerNames.length >
                          0 && (
                            <div className="flex flex-wrap items-center gap-1.5 pt-2 border-t border-white/10">
                              <span className="text-[10px] uppercase font-bold text-slate-600 mr-1">
                                Cầu thủ:
                              </span>
                              {filteredActivityPosts[0].taggedPlayerNames.map(
                                (name) => (
                                  <span
                                    key={name}
                                    className="px-2 py-0.5 rounded bg-slate-100 text-slate-700 text-[10px] font-semibold border border-slate-200"
                                  >
                                    {name}
                                  </span>
                                )
                              )}
                            </div>
                          )}

                        <div className="pt-4 border-t border-slate-200 flex items-center justify-between text-xs font-bold text-navy-950">
                          <span className="group-hover:translate-x-1 transition inline-flex items-center gap-1.5">
                            <span>Đọc bài viết chi tiết &amp; xem album ảnh</span>
                            <ArrowRight className="h-4 w-4 text-amber-600" />
                          </span>
                          <span className="text-slate-500 group-hover:text-navy-950">
                            Chi tiết bài viết →
                          </span>
                        </div>
                      </div>
                    </Link>
                  </div>
                )}

                {/* 5 COLS: DÒNG TIN HOẠT ĐỘNG (SECONDARY EDITORIAL FEED) */}
                <div className="lg:col-span-5 bg-slate-50 rounded-xl border border-slate-200 p-5 sm:p-6 space-y-4">
                  <div className="flex items-center justify-between pb-3 border-b border-slate-200">
                    <span className="text-xs uppercase font-extrabold tracking-widest text-navy-950 flex items-center gap-1.5">
                      <BookOpen className="h-4 w-4 text-amber-600" />
                      <span>Dòng tin hoạt động gần đây</span>
                    </span>
                    <span className="text-[11px] text-slate-500">
                      {filteredActivityPosts.length} bài viết
                    </span>
                  </div>

                  <div className="divide-y divide-slate-200">
                    {filteredActivityPosts.slice(1, 4).map((post) => (
                      <Link
                        key={post.id}
                        href={`/hoat-dong/${encodeURIComponent(post.id)}`}
                        className="group py-3.5 flex gap-3.5 items-center cursor-pointer"
                      >
                        <div className="relative h-20 w-24 sm:h-22 sm:w-28 rounded-lg overflow-hidden shrink-0 bg-slate-200 border border-slate-200">
                          <Image
                            src={post.featuredImage}
                            alt={post.title}
                            fill
                            sizes="112px"
                            unoptimized={!post.featuredImage.startsWith("/")}
                            className="object-cover group-hover:scale-105 transition duration-300"
                          />
                          {post.eventYear && (
                            <span className="absolute bottom-1 right-1 text-[9px] font-bold px-1.5 py-0.2 rounded bg-navy-950/85 text-white">
                              {post.eventYear}
                            </span>
                          )}
                        </div>

                        <div className="min-w-0 flex-1">
                          <div className="flex items-center gap-2 text-[10px] text-slate-500 font-semibold mb-0.5">
                            <span className="text-amber-700 uppercase font-bold">
                              {post.categoryLabel}
                            </span>
                            <span>•</span>
                            <span>{post.publishedDate}</span>
                          </div>

                          <h4 className="font-display font-bold uppercase text-xs sm:text-sm text-navy-950 group-hover:text-amber-700 transition line-clamp-2 leading-snug">
                            {post.title}
                          </h4>

                          <p className="mt-1 line-clamp-1 text-slate-600 text-[11px]">
                            {post.summary}
                          </p>
                        </div>
                      </Link>
                    ))}
                  </div>

                  <div className="pt-3 border-t border-slate-200 text-center">
                    <Link
                      href={params.size ? archiveHref : "/hoat-dong#hoat-dong-cong-dong"}
                      className="inline-flex items-center gap-1.5 text-xs font-bold uppercase tracking-wider text-navy-950 hover:text-amber-700"
                    >
                      <span>{params.size ? "Xem thêm theo bộ lọc" : "Xem toàn bộ chuyên mục hoạt động"}</span>
                      <ArrowRight className="h-3.5 w-3.5" />
                    </Link>
                  </div>
                </div>
              </div>

              {/* CÁC BÀI VIẾT BỔ SUNG (NẾU CÒN) TRÌNH BÀY DẠNG 3 CỘT GỌN GÀNG */}
              {filteredActivityPosts.length > 4 && (
                <div className="pt-6 border-t border-white/10">
                  <h4 className="text-xs uppercase font-extrabold tracking-widest text-slate-300 mb-4">
                    Bài viết lưu trữ khác ({filteredActivityPosts.length - 4})
                  </h4>
                  <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
                    {filteredActivityPosts.slice(4).map((post) => (
                      <Link
                        key={post.id}
                        href={`/hoat-dong/${encodeURIComponent(post.id)}`}
                        className="group bg-white rounded-xl overflow-hidden border border-slate-200 hover:border-slate-300 transition flex flex-col justify-between p-5"
                      >
                        <div>
                          <div className="flex items-center justify-between text-[11px] text-slate-500 mb-2">
                            <span className="font-bold uppercase text-amber-700">
                              {post.categoryLabel}
                            </span>
                            <span>{post.publishedDate}</span>
                          </div>
                          <h5 className="font-display font-bold uppercase text-sm sm:text-base text-navy-950 group-hover:text-amber-700 transition line-clamp-2">
                            {post.title}
                          </h5>
                          <p className="mt-2 text-xs text-slate-600 line-clamp-2">
                            {post.summary}
                          </p>
                        </div>
                        <div className="mt-4 pt-3 border-t border-slate-100 flex items-center justify-between text-xs font-bold text-navy-950">
                          <span>Xem chi tiết</span>
                          <ArrowRight className="h-3.5 w-3.5 group-hover:translate-x-1 transition text-amber-600" />
                        </div>
                      </Link>
                    ))}
                  </div>
                </div>
              )}
            </div>
          )}
        </PageContainer>
      </section>
      <section id="gallery" className="bg-navy-950 text-slate-100">
        <PageContainer variant="broadcast" className="pt-16 sm:pt-24 pb-10">
          <Reveal>
            <SectionHeader
              eyebrow="06 // TƯ LIỆU SÂN CỎ • HÌNH ẢNH THỰC TẾ"
              title="Khoảnh khắc của đội"
              surface="dark"
              displayFont
            />
            <Link href="/hoat-dong#ky-niem" className="mt-5 inline-flex min-h-11 items-center rounded-lg bg-navy-950 px-4 text-sm font-bold text-gold-300 hover:bg-navy-700">
              Xem kho ảnh và dòng thời gian →
            </Link>
          </Reveal>
          <div className="mt-6 grid grid-cols-2 gap-3 md:grid-cols-3 md:gap-5">
            {TEAM_PHOTOS.map(({ src, title }, i) => (
              <button
                type="button"
                key={src}
                aria-label={`Phóng to ảnh • ${title}`}
                onClick={() => handleOpenLightbox(TEAM_PHOTOS, i)}
                className="group overflow-hidden rounded-xl border border-white/10 bg-navy-900 text-left transition-colors hover:border-gold-300/60 ds-focus-dark"
              >
                <span className="relative block aspect-[4/3] overflow-hidden">
                  <Image
                    src={src}
                    alt={title}
                    fill
                    sizes="(max-width: 767px) 50vw, (max-width: 1600px) 33vw, 480px"
                    className="object-cover motion-safe:transition-transform motion-safe:duration-500 motion-safe:group-hover:scale-[1.03]"
                  />
                </span>
                <span className="flex items-center justify-between gap-1 px-3 py-3 text-sm font-semibold sm:px-4 sm:text-base">
                  {title}
                  <Camera aria-hidden size={16} className="hidden shrink-0 text-gold-300 sm:block" />
                </span>
              </button>
            ))}
          </div>
        </PageContainer>

        {/* Fanpage Facebook */}
        <div className="bg-navy-900 border-t border-white/10">
          <PageContainer
            variant="broadcast"
            className="py-16 sm:py-20 grid grid-cols-1 lg:grid-cols-2 gap-12 items-center"
          >
            <Reveal>
              <h3 className="font-display font-bold uppercase leading-[0.88] text-5xl sm:text-7xl text-white">
                Theo dõi <span className="text-gold-300">Fanpage</span>
              </h3>
              <p className="mt-5 max-w-md text-base sm:text-lg text-slate-300 leading-relaxed">
                Ảnh, video bàn thắng và tin nóng của đội bóng được cập nhật sau mỗi trận. Anh em đồng hương muốn giao lưu hoặc gia nhập đội thì nhắn thẳng cho chúng mình nhé!
              </p>
              <a
                href={fanpageUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="mt-8 inline-flex items-center gap-3 bg-navy-950 hover:bg-navy-800 text-white font-bold px-7 py-4 text-sm uppercase tracking-widest rounded-xl transition"
              >
                Mở Facebook <ArrowUpRight className="h-5 w-5 text-gold-400" />
              </a>
            </Reveal>
            <div className="flex lg:justify-end">
              {showFeed ? <iframe
                title="Fanpage FC HĐH Gò Nổi"
                src={`https://www.facebook.com/plugins/page.php?href=${encodedFanpage}&tabs=timeline&width=360&height=420&small_header=true&adapt_container_width=true&hide_cover=false&show_facepile=true`}
                width="360"
                height="420"
                style={{ border: "none", overflow: "hidden", maxWidth: "100%" }}
                scrolling="no"
                loading="lazy"
                allow="autoplay; clipboard-write; encrypted-media; picture-in-picture; web-share"
              /> : (
                <div className="w-full rounded-xl border border-white/10 bg-navy-950 p-6 text-white sm:p-8">
                  <p className="text-xs font-bold uppercase tracking-widest text-gold-300">Xã Gò Nổi • TP. Đà Nẵng</p>
                  <p className="mt-3 text-xl font-bold">FC HĐH Gò Nổi tại TP.HCM</p>
                  <p className="mt-2 text-sm text-slate-300">Khi bạn mở bảng tin, trình duyệt sẽ kết nối với Facebook.</p>
                  <button type="button" onClick={() => setShowFeed(true)}
                    className="mt-5 inline-flex min-h-11 items-center gap-2 rounded-lg bg-gold-300 px-4 text-sm font-bold text-navy-950 hover:bg-gold-500">
                    Xem bảng tin tại đây <ArrowRight className="size-4" />
                  </button>
                </div>
              )}
            </div>
          </PageContainer>
        </div>
      </section>
    </>
  );
}
