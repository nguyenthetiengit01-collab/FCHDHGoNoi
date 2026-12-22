"use client";

import React, { useState, useMemo, useEffect } from "react";
import { normalizeRosterTerm } from "@/lib/format";
import Image from "next/image";
import Link from "next/link";
import {
  CLUB_ACTIVITIES_POSTS,
  ACTIVITY_CATEGORIES,
  CLUB_TIMELINE_YEARS,
  ActivityCategory,
  ClubActivityPost,
} from "@/data/clubActivities";
import {
  buildClubGalleryPhotos,
  buildClubGalleryAlbums,
  filterClubGalleryPhotos,
  INITIAL_GALLERY_LIMIT,
  GALLERY_LOAD_STEP,
  type ClubGalleryPhoto,
} from "@/data/clubPhotoGallery";
import { OFFICIAL_LOGO_URL, FANPAGE_URL } from "@/types/app";
import dynamic from "next/dynamic";
import type { LightboxImage } from "@/components/ImageLightboxModal";
import {
  Badge,
  FilterBar,
  Input,
  PageContainer,
  SectionHeader,
} from "@/components/ui";
import {
  Calendar,
  Clock,
  ArrowRight,
  ArrowLeft,
  Search,
  Trophy,
  HeartHandshake,
  Users,
  Award,
  Camera,
  Flame,
  ExternalLink,
  Images,
  ZoomIn,
  BookOpen,
} from "lucide-react";

const ImageLightboxModal = dynamic(
  () => import("@/components/ImageLightboxModal").then(m => m.ImageLightboxModal),
  { ssr: false }
);
const ARTICLE_STEP = 9;

function formatPostDate(date: string) {
  return date.split("-").reverse().join("/");
}

export default function HoatDongPage() {
  const [selectedCategory, setSelectedCategory] = useState<ActivityCategory>("all");
  const [selectedYear, setSelectedYear] = useState<string>("all");
  const [searchQuery, setSearchQuery] = useState("");
  const [posts, setPosts] = useState<ClubActivityPost[]>(CLUB_ACTIVITIES_POSTS);
  const [galleryCategory, setGalleryCategory] = useState<ActivityCategory>("all");
  const [visiblePhotoCount, setVisiblePhotoCount] = useState<number>(INITIAL_GALLERY_LIMIT);

  // Lightbox
  const [lightboxOpen, setLightboxOpen] = useState(false);
  const [lightboxImages, setLightboxImages] = useState<LightboxImage[]>([]);
  const [lightboxIndex, setLightboxIndex] = useState(0);

  const openLightbox = (imgs: LightboxImage[], idx = 0) => {
    setLightboxImages(imgs);
    setLightboxIndex(idx);
    setLightboxOpen(true);
  };

  const [visibleCount, setVisibleCount] = useState(ARTICLE_STEP);
  const [order, setOrder] = useState("new");
  const [filtersReady, setFiltersReady] = useState(false);
  const [loading, setLoading] = useState(true);
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const year = params.get("year");
    const category = ACTIVITY_CATEGORIES.find(c => c.id === params.get("category"));
    if (year && /^(\d{4}|unknown)$/.test(year)) setSelectedYear(year);
    if (category) setSelectedCategory(category.id);
    const gallery = ACTIVITY_CATEGORIES.find(c => c.id === params.get("gallery"));
    if (gallery) setGalleryCategory(gallery.id);
    if (params.get("order") === "old") setOrder("old");
    setFiltersReady(true);
  }, []);

  useEffect(() => {
    if (!filtersReady) return;
    const url = new URL(window.location.href);
    for (const [key, value] of [["year", selectedYear], ["category", selectedCategory], ["gallery", galleryCategory]]) {
      if (value === "all") url.searchParams.delete(key);
      else url.searchParams.set(key, value);
    }
    if (order === "old") url.searchParams.set("order", order);
    else url.searchParams.delete("order");
    if (url.href !== window.location.href) window.history.replaceState(null, "", url);
  }, [filtersReady, selectedYear, selectedCategory, galleryCategory, order]);

  const [archiveError, setArchiveError] = useState(false);
  const [retry, setRetry] = useState(0);
  useEffect(() => {
    const controller = new AbortController();
    async function loadArchive() {
      const items = new Map<string, ClubActivityPost>();
      for (let offset = 0; ; offset += 25) {
        const response = await fetch("/api/public/activities?archive=1&limit=25&offset=" + offset,
          { signal: controller.signal });
        if (!response.ok) throw new Error("archive");
        const page: { posts: ClubActivityPost[]; more: boolean } = await response.json();
        const previousSize = items.size;
        for (const post of page.posts) items.set(post.id, post);
        if (offset === 0 && page.more && !controller.signal.aborted) setPosts([...items.values()]);
        if (!page.more) break;
        if (items.size === previousSize) throw new Error("pagination");
      }
      if (!controller.signal.aborted) setPosts([...items.values()]);
    }
    loadArchive().catch(() => { if (!controller.signal.aborted) setArchiveError(true); })
      .finally(() => { if (!controller.signal.aborted) setLoading(false); });
    return () => controller.abort();
  }, [retry]);


  const sorted = useMemo(() => [...posts].sort((a, b) => b.publishedDate.localeCompare(a.publishedDate)), [posts]);
  const latest = sorted[0];
  const channels = ([
    { id: "giaidau", label: "Giải đấu & phong trào" },
    { id: "giaoluu", label: "Giao lưu cộng đồng" },
    { id: "taitro", label: "Đồng hành cùng CLB" },
  ] as const).map(channel => ({ ...channel, articles: sorted.filter(p => p.category === channel.id) }));

  const searchIndex = useMemo(() => new Map(posts.map(post => [
    post.id, normalizeRosterTerm([post.title, post.summary, post.author,
      post.categoryLabel, ...(post.taggedPlayerNames ?? [])].join(" ")),
  ])), [posts]);
  const filteredPosts = useMemo(() => {
    const query = normalizeRosterTerm(searchQuery);
    return (order === "new" ? sorted : [...sorted].reverse()).filter((post) => {
      const matchCat =
        selectedCategory === "all" || post.category === selectedCategory;
      const matchYear =
        selectedYear === "all"
          ? true
          : (post.eventYear || "unknown") === selectedYear;
      const matchQuery = !query || searchIndex.get(post.id)?.includes(query);
      return matchCat && matchYear && matchQuery;
    });
  }, [sorted, searchIndex, order, selectedCategory, selectedYear, searchQuery]);

  const allGalleryPhotos = useMemo(
    () => buildClubGalleryPhotos(posts, true),
    [posts]
  );

  const timeline = useMemo(() => {
    const years = new Set(CLUB_TIMELINE_YEARS.map(y => y.id).filter(id => id !== "all"));
    for (const post of posts) if (post.eventYear) years.add(post.eventYear);
    return [...years].sort().reverse().map(year => ({
      year,
      milestone: CLUB_TIMELINE_YEARS.find(y => y.id === year),
      articles: posts.filter(p => p.eventYear === year),
      photos: allGalleryPhotos.filter(p => p.eventYear === year),
    }));
  }, [posts, allGalleryPhotos]);

  function chooseYear(year: string, resetCategories = true) {
    setVisibleCount(ARTICLE_STEP);
    setSelectedYear(year);
    if (resetCategories) {
      setGalleryCategory("all");
      setSelectedCategory("all");
    }
    setVisiblePhotoCount(INITIAL_GALLERY_LIMIT);
  }

  const galleryAlbums = useMemo(
    () => buildClubGalleryAlbums(filterClubGalleryPhotos(allGalleryPhotos, { year: selectedYear, query: searchQuery })),
    [allGalleryPhotos, selectedYear, searchQuery]
  );

  const filteredGalleryPhotos = useMemo(
    () =>
      filterClubGalleryPhotos(allGalleryPhotos, {
        category: galleryCategory,
        year: selectedYear,
        query: searchQuery,
      }),
    [allGalleryPhotos, galleryCategory, selectedYear, searchQuery]
  );

  const visibleGalleryPhotos = useMemo(
    () => filteredGalleryPhotos.slice(0, visiblePhotoCount),
    [filteredGalleryPhotos, visiblePhotoCount]
  );

  const toGalleryLightboxItems = (items: ClubGalleryPhoto[]): LightboxImage[] =>
    items.map((photo) => ({
      src: photo.src,
      title: photo.title,
      caption: photo.caption,
      tag: photo.categoryLabel,
    }));

  const getCategoryIcon = (id: ActivityCategory) => {
    switch (id) {
      case "giaidau":
        return <Trophy className="h-4 w-4" />;
      case "giaoluu":
        return <HeartHandshake className="h-4 w-4" />;
      case "cauthu":
        return <Users className="h-4 w-4" />;
      case "taitro":
        return <Award className="h-4 w-4" />;
      case "anhbia":
        return <Camera className="h-4 w-4" />;
      default:
        return <Flame className="h-4 w-4" />;
    }
  };

  return (
    <div className="min-h-screen bg-navy-950 text-slate-100 flex flex-col selection:bg-gold-500 selection:text-slate-950">
      <a href="#main-content" className="skip-link">
        Bỏ qua điều hướng, tới nội dung chính
      </a>
      {/* ==================== HEADER TRANG HOẠT ĐỘNG ==================== */}
      <header className="sticky top-0 z-40 bg-navy-800/90 backdrop-blur-md border-b border-gold-500/30 py-3.5 px-4 sm:px-8 shadow-lg">
        <div className="max-w-7xl mx-auto flex items-center justify-between gap-4">
          <Link
            href="/"
            className="inline-flex items-center gap-3 group cursor-pointer"
          >
            <Image
              src={OFFICIAL_LOGO_URL}
              alt="FC HĐH Gò Nổi"
              width={40}
              height={40}
              priority
              className="h-10 w-10 rounded-full object-contain bg-white p-0.5 ring-2 ring-gold-500 group-hover:scale-105 transition"
            />
            <div>
              <span className="font-display font-extrabold uppercase text-lg sm:text-xl tracking-wide text-white block">
                FC HĐH Gò Nổi tại TP.HCM
              </span>
              <span className="text-[10px] uppercase tracking-widest text-gold-500 font-bold block">
                Xã Gò Nổi • TP. Đà Nẵng
              </span>
            </div>
          </Link>

          <div className="flex items-center gap-3">
            <Link
              href="/cau-chuyen-go-noi"
              className="hidden md:inline-flex items-center gap-1.5 text-xs font-semibold text-sky-200 hover:text-gold-500 transition"
            >
              <BookOpen className="h-3.5 w-3.5" />
              <span>Câu chuyện Gò Nổi</span>
            </Link>

            <a
              href={FANPAGE_URL}
              target="_blank"
              rel="noopener noreferrer"
              className="hidden sm:inline-flex items-center gap-1.5 text-xs font-semibold text-sky-200 hover:text-gold-500 transition"
            >
              <span>Fanpage CLB</span>
              <ExternalLink className="h-3.5 w-3.5" />
            </a>

            <Link
              href="/"
              className="inline-flex items-center gap-2 rounded-xl bg-gradient-to-r from-navy-500 to-royal-500 hover:from-royal-500 hover:to-[#2563eb] text-white font-bold px-4 py-2 text-xs uppercase tracking-wider border border-sky-300/30 transition shadow-md"
            >
              <ArrowLeft className="h-4 w-4" />
              <span>Về trang chủ</span>
            </Link>
          </div>
        </div>
      </header>

      {/* ==================== HERO TIÊU ĐỀ CHUYÊN TRANG ==================== */}
      <main id="main-content">
      <section className="relative py-12 sm:py-16 overflow-hidden bg-gradient-to-b from-navy-900 via-navy-950 to-navy-950 border-b border-white/10">
        <PageContainer variant="broadcast" className="relative z-10 space-y-6">
          <div className="space-y-3">
            <Badge variant="gold" surface="dark" size="md">
              <Flame className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Phóng Sự • Tin Tức • Khoảnh Khắc Gò Nổi</span>
            </Badge>
            <SectionHeader
              headingAs="h1"
              displayFont
              surface="dark"
              title="Hoạt động và kỷ niệm"
              description="Những trận đấu, buổi giao lưu và câu chuyện của anh em Điện Phong - Điện Trung - Điện Quang trong màu áo FC HĐH Gò Nổi tại TP.HCM."
            />
            <Link href="/hoat-dong/post-kn-1#que-huong" className="mt-3 inline-flex min-h-11 items-center text-sm font-bold text-gold-300 underline underline-offset-4 hover:text-white">
              Tìm hiểu quê hương Gò Nổi
            </Link>
          </div>

          <FilterBar surface="dark" className="justify-between">
            <div className="relative w-full sm:max-w-md">
              <Search className="absolute left-3.5 top-1/2 -translate-y-1/2 h-4 w-4 text-slate-400 pointer-events-none" aria-hidden="true" />
              <Input
                type="search"
                aria-label="Tìm bài viết và kỷ niệm theo tên, tác giả hoặc cầu thủ"
                surface="dark"
                value={searchQuery}
                onChange={(e) => { setVisibleCount(ARTICLE_STEP); setSearchQuery(e.target.value); setVisiblePhotoCount(INITIAL_GALLERY_LIMIT); }}
                placeholder="Tìm kiếm bài viết, tác giả, giải đấu..."
                className="pl-10 pr-12 text-sm"
              />
              {searchQuery && (
                <button
                  type="button"
                  onClick={() => { setVisibleCount(ARTICLE_STEP); setVisiblePhotoCount(INITIAL_GALLERY_LIMIT); setSearchQuery(""); }}
                  className="absolute right-3 top-1/2 -translate-y-1/2 text-xs text-slate-300 hover:text-white ds-focus-dark rounded px-1"
                >
                  Xóa
                </button>
              )}
            </div>

            <div className="flex flex-wrap items-center gap-2.5 text-xs font-bold">
              <a href="#ky-niem" className="inline-flex min-h-11 items-center rounded-lg bg-gold-300 px-4 text-navy-950">Dòng thời gian</a>
              <a
                href="#hoat-dong-cong-dong"
                className="inline-flex min-h-11 items-center gap-1.5 rounded-[10px] bg-white/10 hover:bg-white/15 border border-white/15 px-3.5 py-2 text-slate-100 transition ds-focus-dark"
              >
                <Flame className="h-3.5 w-3.5 text-gold-400" aria-hidden="true" />
                <span>Bài viết ({posts.length})</span>
              </a>
              <a
                href="#thu-vien-hinh-anh"
                className="inline-flex min-h-11 items-center gap-1.5 rounded-[10px] bg-gold-500/15 hover:bg-gold-500/25 border border-gold-500/40 px-3.5 py-2 text-gold-300 transition ds-focus-dark"
              >
                <Images className="h-3.5 w-3.5 text-gold-400" aria-hidden="true" />
                <span>Thư viện hình ảnh ({allGalleryPhotos.length} ảnh)</span>
              </a>
            </div>
          </FilterBar>
        </PageContainer>
      </section>

      {/* ==================== BỘ LỌC DÒNG THỜI GIAN & CHUYÊN MỤC ==================== */}
      <div className="max-w-7xl mx-auto w-full px-4 sm:px-8 py-8 space-y-5">
          {loading && <p role="status" className="border-l-2 border-gold-300 pl-3 text-sm text-slate-200">Đang cập nhật bài viết và ảnh…</p>}
          {archiveError && <p role="alert" className="my-3 text-sm text-amber-200">
            Chưa tải đủ bài viết và ảnh. Kết quả tìm kiếm có thể còn thiếu.{" "}
            <button type="button" className="min-h-11 underline" onClick={() => { setLoading(true); setArchiveError(false); setRetry(n => n + 1); }}>Thử lại</button>
          </p>}
        {filtersReady && !searchQuery && selectedYear === "all" && selectedCategory === "all" && latest && (
          <section id="ban-tin" aria-label="Bản tin FC HĐH Gò Nổi" className="grid gap-4 lg:grid-cols-[1.6fr_1fr] scroll-mt-24">
            <Link href={"/hoat-dong/" + encodeURIComponent(latest.id)} className="group relative isolate flex min-h-80 items-end overflow-hidden rounded-xl bg-navy-800 p-5 sm:p-8 ds-focus-dark">
              {latest.featuredImage && <Image src={latest.featuredImage} alt="" fill sizes="(min-width: 1024px) 60vw, 100vw" unoptimized={!latest.featuredImage.startsWith("/")} className="-z-20 object-cover" />}
              <div className="absolute inset-0 -z-10 bg-gradient-to-t from-navy-950 via-navy-950/85 to-transparent" />
              <div className="min-w-0 break-words">
                <span className="rounded bg-gold-300 px-3 py-1 text-xs font-bold uppercase text-navy-950">Tin mới nhất</span>
                <h2 className="mt-4 text-2xl font-bold text-white group-hover:underline sm:text-3xl">{latest.title}</h2>
                <p className="mt-2 line-clamp-2 text-sm leading-relaxed text-slate-100">{latest.summary}</p>
                <p className="mt-3 text-sm font-semibold text-gold-300">{latest.categoryLabel} · Đăng ngày {formatPostDate(latest.publishedDate)}</p>
              </div>
            </Link>
            <div className="rounded-xl border border-white/15 bg-navy-900 p-5 sm:p-6">
              <h2 className="font-display text-2xl uppercase text-white">Sự kiện & cộng đồng</h2>
              {!channels.some(c => c.articles.length) && <a className="mt-5 block text-gold-300 underline" href="#ky-niem">Khám phá dòng thời gian CLB</a>}
              {channels.filter(c => c.articles.length > 0).map(({ id, label, articles }) => (
                <div key={id} className="mt-3 border-t border-white/15 pt-3">
                  <a href="#hoat-dong-cong-dong" onClick={() => { chooseYear("all"); setSelectedCategory(id); }}
                    className="inline-flex min-h-11 items-center gap-2 text-sm font-bold text-gold-300 hover:underline">
                    {getCategoryIcon(id)} {label} ({articles.length}) →
                  </a>
                  {articles[0].id !== latest.id && <Link className="block break-words text-sm font-medium text-white hover:underline" href={"/hoat-dong/" + encodeURIComponent(articles[0].id)}>{articles[0].title}</Link>}
                </div>
              ))}
            </div>
          </section>
        )}
        <div id="hoat-dong-cong-dong" className="scroll-mt-24 flex flex-wrap items-center justify-between gap-3 pt-3">
          <h2 className="font-display text-3xl uppercase text-white">Tin tức CLB</h2>
          <div className="flex flex-wrap items-center gap-3 text-sm text-slate-100">
            <span role="status">{filteredPosts.length} bài viết</span>
            <select aria-label="Sắp xếp bài viết" className="min-h-11 rounded-lg border border-white/20 bg-navy-900 px-3" value={order} onChange={e => { setVisibleCount(ARTICLE_STEP); setOrder(e.target.value); }}>
              <option value="new">Mới nhất</option>
              <option value="old">Cũ nhất</option>
            </select>
            {(selectedCategory !== "all" || selectedYear !== "all" || searchQuery) &&
              <button className="min-h-11 font-bold text-gold-300 underline" onClick={() => { chooseYear("all", false); setSelectedCategory("all"); setSearchQuery(""); }}>Xóa bộ lọc bài viết</button>}
          </div>
        </div>
        <div role="group" aria-label="Lọc kỷ niệm theo năm" className="flex flex-wrap gap-2">
          {["all", ...timeline.map(t => t.year), "unknown"].map(year => (
            <button key={year} type="button" aria-pressed={selectedYear === year} onClick={() => chooseYear(year, false)}
              className="min-h-11 rounded-lg border border-white/15 bg-navy-800 px-4 text-sm font-semibold text-white aria-pressed:bg-gold-300 aria-pressed:text-navy-950">
              {year === "all" ? "Tất cả các năm" : year === "unknown" ? "Chưa rõ năm" : year}
            </button>
          ))}
        </div>

        {/* 5 Chuyên mục bài viết */}
        <div className="flex flex-wrap items-center justify-center gap-2 sm:gap-3 pt-1 border-t border-white/10">
          {ACTIVITY_CATEGORIES.map((cat) => {
            const isSelected = selectedCategory === cat.id;
            return (
              <button
                key={cat.id}
                type="button"
                aria-pressed={isSelected}
                onClick={() => { setVisibleCount(ARTICLE_STEP); setSelectedCategory(cat.id); }}
                className={`inline-flex items-center gap-2 px-4 py-2 rounded-xl text-xs sm:text-sm font-bold uppercase tracking-wider transition cursor-pointer ${
                  isSelected
                    ? "bg-gold-500 text-slate-950"
                    : "bg-navy-900 text-slate-200 hover:bg-navy-800 hover:text-white border border-white/10"
                }`}
              >
                {getCategoryIcon(cat.id)}
                <span>{cat.label}</span>
              </button>
            );
          })}
        </div>

        {/* ==================== DANH SÁCH BÀI VIẾT ==================== */}
        <div className="mt-8">
          {filteredPosts.length === 0 ? (
            <div className="text-center py-20 bg-navy-800/40 rounded-xl border border-white/10 p-8">
              <p className="text-lg text-slate-400">Không tìm thấy bài viết nào phù hợp.</p>
              <button
                type="button"
                onClick={() => {
                  chooseYear("all", false);
                  setSelectedCategory("all");
                  setSearchQuery("");
                }}
                className="mt-4 px-4 py-2 rounded-xl bg-gold-500 text-slate-950 font-bold text-xs uppercase"
              >
                Xem tất cả bài viết
              </button>
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-8">
              {filteredPosts.slice(0, visibleCount).map((post: ClubActivityPost) => {
                const postLightboxImages: LightboxImage[] = [
                  {
                    src: post.featuredImage,
                    title: post.title,
                    caption: post.summary,
                    tag: post.categoryLabel,
                  },
                  ...(post.galleryImages || []).map((img, idx) => ({
                    src: img,
                    title: `${post.title} • Ảnh #${idx + 1}`,
                    caption: post.title,
                    tag: post.categoryLabel,
                  })),
                ];

                return (
                  <article
                    key={post.id}
                    className="group flex flex-col rounded-xl overflow-hidden bg-navy-900 border border-white/10 hover:border-gold-400/50 transition-colors"
                  >
                    {/* Ảnh bài viết */}
                    <div className="relative aspect-video overflow-hidden">
                      <Image
                        src={post.featuredImage}
                        alt={post.title}
                        fill
                        sizes="(max-width: 768px) 100vw, (max-width: 1200px) 50vw, 33vw"
                        unoptimized={!post.featuredImage.startsWith("/")}
                        className="object-cover group-hover:scale-105 transition duration-500"
                      />
                      <div className="absolute inset-0 bg-gradient-to-t from-navy-900 via-transparent to-transparent opacity-80" />

                      {/* Badge chuyên mục & Năm */}
                      <div className="absolute top-3 left-3 flex items-center gap-1.5">
                        <span
                          className={`inline-flex items-center px-3 py-1 rounded-full text-[11px] font-bold uppercase tracking-wider backdrop-blur-md border ${post.categoryBadgeClass}`}
                        >
                          {post.categoryLabel}
                        </span>
                        {post.eventYear && (
                          <span className="inline-flex items-center px-2.5 py-1 rounded-full text-[11px] font-black uppercase bg-gold-500 text-slate-950 shadow-sm border border-gold-300">
                            {post.eventYear}
                          </span>
                        )}
                      </div>

                      {/* Nút xem ảnh Lightbox */}
                      <button
                        type="button"
                        onClick={() => openLightbox(postLightboxImages, 0)}
                        className="absolute bottom-3 left-3 flex items-center gap-1 text-[11px] font-bold text-white bg-black/60 hover:bg-gold-500 hover:text-slate-950 px-2.5 py-0.5 rounded-full backdrop-blur-md transition border border-white/20 cursor-pointer"
                      >
                        <Camera className="h-3 w-3" />
                        <span>Xem ảnh ({postLightboxImages.length})</span>
                      </button>

                      <div className="absolute bottom-3 right-3 flex items-center gap-1 text-[11px] font-medium text-white/90 bg-black/60 px-2.5 py-0.5 rounded-full backdrop-blur-md">
                        <Clock className="h-3 w-3 text-gold-500" />
                        <span>{post.readingTime}</span>
                      </div>
                    </div>

                    {/* Nội dung bài viết */}
                    <div className="p-6 flex-1 flex flex-col justify-between space-y-4">
                      <div>
                        <div className="flex items-center gap-2 text-xs font-semibold text-sky-200/80 mb-2">
                          <Calendar className="h-3.5 w-3.5 text-gold-500" />
                          <span>Đăng ngày {formatPostDate(post.publishedDate)}</span>
                          <span>•</span>
                          <span className="text-slate-400 truncate">{post.author}</span>
                        </div>

                        <h2 className="font-display font-extrabold uppercase text-xl text-white group-hover:text-gold-300 transition line-clamp-2 leading-snug">
                          {post.title}
                        </h2>

                        <p className="mt-3 text-sm text-sky-100/80 line-clamp-3 leading-relaxed font-light">
                          {post.summary}
                        </p>

                        {/* Cầu thủ được gắn thẻ */}
                        {post.taggedPlayerNames && post.taggedPlayerNames.length > 0 && (
                          <div className="mt-3 flex flex-wrap items-center gap-1.5 pt-2 border-t border-white/10">
                            <span className="text-[10px] text-sky-200/60 font-bold uppercase">
                              Cầu thủ:
                            </span>
                            {post.taggedPlayerNames.map((name, index) => {
                              const profile = post.taggedProfiles?.[index];
                              const className = "px-2 py-0.5 rounded-md bg-white/10 text-sky-200 text-[10px] font-semibold border border-white/10";
                              return profile ? (
                                <Link key={name} href={profile.path} prefetch={false} className={className + " hover:underline"}>
                                  {name}{profile.jersey != null && " #" + profile.jersey}
                                </Link>
                              ) : <span key={name} className={className}>{name}</span>;
                            })}
                          </div>
                        )}
                      </div>

                      {/* Nút đọc bài viết chi tiết - Dẫn sang trang riêng */}
                      <div className="pt-4 border-t border-white/10 flex items-center justify-between text-xs font-bold text-gold-500">
                        <Link
                          href={`/hoat-dong/${encodeURIComponent(post.id)}`}
                          className="group-hover:translate-x-1 transition inline-flex items-center gap-1.5 cursor-pointer text-white hover:text-gold-500"
                        >
                          <span>Đọc bài viết trên trang riêng</span>
                          <ArrowRight className="h-4 w-4 text-gold-500" />
                        </Link>
                        <span className="text-[11px] uppercase tracking-wider text-slate-400">
                          FC HĐH Gò Nổi
                        </span>
                      </div>
                    </div>
                  </article>
                );
              })}
            </div>
          )}
        </div>

        {visibleCount < filteredPosts.length && (
          <div className="flex flex-col items-center gap-2 py-4">
            <span className="text-sm text-slate-300" role="status">Đã hiện {visibleCount} / {filteredPosts.length} bài viết</span>
            <button type="button" onClick={() => setVisibleCount(n => n + ARTICLE_STEP)}
              className="inline-flex min-h-11 items-center gap-2 rounded-lg bg-gold-300 px-5 text-sm font-bold text-navy-950 hover:bg-gold-500">
              <BookOpen className="size-4" /> Xem thêm bài viết
            </button>
          </div>
        )}
        <section id="ky-niem" aria-label="Dòng thời gian đội bóng" className="scroll-mt-24 rounded-xl border border-white/15 bg-navy-950 p-4 sm:p-7">
          <p className="text-xs font-bold uppercase tracking-widest text-gold-300">FC HĐH Gò Nổi tại TP.HCM</p>
          <h2 className="mt-2 font-display text-3xl uppercase text-white sm:text-5xl">Dòng thời gian</h2>
          <ol className="ml-2 mt-5 space-y-6 border-l border-gold-500/50 pl-5">
            {timeline.map(({ year, milestone, articles, photos }) => (
              <li key={year} className="relative grid items-center gap-3 sm:grid-cols-[1fr_11rem]">
                <span aria-hidden="true" className="absolute -left-[27px] top-4 h-3 w-3 rounded-full bg-gold-300" />
                <div>
                  <h3 className="font-display text-xl uppercase text-white"><span className="mr-3 text-2xl text-gold-300">{year}</span>{milestone?.highlight || "Hoạt động của đội"}</h3>
                  <p className="mt-1 text-sm leading-relaxed text-slate-300">{milestone?.description || articles[0]?.title}</p>
                  <div className="mt-1 flex flex-wrap gap-x-4 text-sm font-semibold">
                    {articles.length > 0 && <a href="#hoat-dong-cong-dong" onClick={() => { chooseYear(year); setSearchQuery(""); }} className="inline-flex min-h-11 items-center text-sky-200 underline">Xem {articles.length} bài viết</a>}
                    {photos.length > 0 && <a href="#thu-vien-hinh-anh" onClick={() => { chooseYear(year); setSearchQuery(""); }} className="inline-flex min-h-11 items-center text-gold-300 underline">Xem {photos.length} ảnh</a>}
                  </div>
                </div>
                {photos.length > 0 && <button type="button" aria-label={"Mở album năm " + year}
                  onClick={() => openLightbox(toGalleryLightboxItems(photos))}
                  className="relative aspect-video w-full overflow-hidden rounded-lg border border-white/15 hover:border-gold-300">
                  <Image src={photos[0].src} alt="" fill sizes="(max-width: 640px) 85vw, 176px" unoptimized={!photos[0].src.startsWith("/")} className="object-cover" />
                </button>}
              </li>
            ))}
          </ol>
        </section>
        {/* ==================== THƯ VIỆN HÌNH ẢNH FC HĐH GÒ NỔI ==================== */}
        <section
          id="thu-vien-hinh-anh"
          className="mt-16 pt-12 border-t border-gold-500/25 scroll-mt-24 space-y-6"
        >
          <div className="flex flex-col md:flex-row md:items-end justify-between gap-4">
            <div className="space-y-2">
              <div className="inline-flex items-center gap-2 rounded-full bg-gold-500/15 border border-gold-500/40 px-3.5 py-1 text-[11px] font-extrabold uppercase tracking-wider text-gold-300">
                <Images className="h-3.5 w-3.5 text-gold-500" />
                <span>Kho ảnh kỷ niệm</span>
              </div>
              <h2 className="font-display font-extrabold uppercase text-2xl sm:text-4xl text-white tracking-tight">
                Thư Viện Hình Ảnh <span className="text-gold-500">Gò Nổi</span>
              </h2>
              <p className="text-sm text-sky-200/80 max-w-2xl font-light">
                Tổng hợp hình ảnh sinh hoạt, giải đấu, giao lưu và đồng hành cùng FC HĐH Gò Nổi tại TP.HCM. Nhấn vào từng ảnh để xem kích thước lớn.
              </p>
            </div>

            <div className="flex items-center gap-2 text-xs font-semibold text-sky-200 bg-navy-800/80 border border-white/10 rounded-xl px-4 py-2.5 self-start md:self-auto">
              <Camera className="h-4 w-4 text-gold-500" />
              <span>
                Đang hiển thị{" "}
                <strong className="text-white">{visibleGalleryPhotos.length}</strong> /{" "}
                <strong className="text-gold-300">{filteredGalleryPhotos.length}</strong> ảnh
              </span>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-3">
            <select aria-label="Năm của kho ảnh" value={selectedYear} onChange={e => chooseYear(e.target.value, false)}
              className="min-h-11 rounded-lg border border-white/25 bg-navy-900 px-3 text-white">
              <option value="all">Tất cả các năm</option>
              {timeline.map(t => <option key={t.year} value={t.year}>{t.year}</option>)}
              <option value="unknown">Chưa rõ năm</option>
            </select>
            <a href="#ky-niem" className="inline-flex min-h-11 items-center text-sm font-bold text-gold-300">↑ Dòng thời gian</a>
          </div>
          {/* Album đại diện theo nhóm hoạt động */}
          {galleryAlbums.length > 0 && (
            <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-3 sm:gap-4">
              {galleryAlbums.map((album) => {
                const isSelectedAlbum = galleryCategory === album.id;
                return (
                  <button
                    key={album.id}
                    aria-pressed={isSelectedAlbum}
                    type="button"
                    onClick={() => {
                      setGalleryCategory(isSelectedAlbum ? "all" : album.id);
                      setVisiblePhotoCount(INITIAL_GALLERY_LIMIT);
                    }}
                    className={`group text-left rounded-xl overflow-hidden border transition cursor-pointer bg-navy-800/70 ${
                      isSelectedAlbum
                        ? "border-gold-500 ring-2 ring-gold-500/40"
                        : "border-white/10 hover:border-gold-500/60"
                    }`}
                  >
                    <div className="relative aspect-[16/10] overflow-hidden bg-navy-950">
                      <Image
                        src={album.coverImage}
                        alt={`Album ${album.label} - FC HĐH Gò Nổi`}
                        fill
                        sizes="(max-width: 639px) 50vw, (max-width: 1023px) 33vw, (max-width: 1280px) 20vw, 230px"
                        unoptimized={!album.coverImage.startsWith("/")}
                        className="object-cover group-hover:scale-105 transition duration-500"
                      />
                      <div className="absolute inset-0 bg-gradient-to-t from-navy-950 via-navy-950/20 to-transparent" />
                      <span className="absolute top-2 right-2 rounded-full bg-black/70 border border-white/15 px-2.5 py-0.5 text-[10px] font-bold text-gold-300">
                        {album.photoCount} ảnh
                      </span>
                    </div>
                    <div className="p-3">
                      <p className="text-xs font-extrabold uppercase tracking-wide text-white group-hover:text-gold-300 transition line-clamp-1">
                        {album.label}
                      </p>
                      <p className="mt-1 text-[11px] text-slate-400 line-clamp-2 leading-snug">
                        {album.description}
                      </p>
                    </div>
                  </button>
                );
              })}
            </div>
          )}

          {/* Bộ lọc album cho thư viện ảnh */}
          <div className="flex flex-wrap items-center gap-2">
            {ACTIVITY_CATEGORIES.map((cat) => {
              const isSelected = galleryCategory === cat.id;
              return (
                <button
                  key={`gallery-filter-${cat.id}`}
                  aria-pressed={isSelected}
                  type="button"
                  onClick={() => {
                    setGalleryCategory(cat.id);
                    setVisiblePhotoCount(INITIAL_GALLERY_LIMIT);
                  }}
                  className={`inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-xl text-xs font-bold uppercase tracking-wider transition cursor-pointer border ${
                    isSelected
                      ? "bg-gold-500 text-slate-950 border-gold-500"
                      : "bg-navy-800/70 text-sky-200 hover:bg-navy-500 hover:text-white border-white/10"
                  }`}
                >
                  {getCategoryIcon(cat.id)}
                  <span>{cat.id === "all" ? "Tất cả ảnh" : cat.label}</span>
                </button>
              );
            })}
          </div>

          {/* Lưới ảnh thư viện */}
          {visibleGalleryPhotos.length === 0 ? (
            <div className="text-center py-14 bg-navy-800/40 rounded-xl border border-white/10 p-6">
              <p className="text-base text-slate-300">
                Chưa có hình ảnh phù hợp với bộ lọc hiện tại.
              </p>
              <button
                type="button"
                onClick={() => {
                  setGalleryCategory("all");
                  setSelectedYear("all");
                  setSearchQuery("");
                  setVisiblePhotoCount(INITIAL_GALLERY_LIMIT);
                }}
                className="mt-4 px-4 py-2 rounded-xl bg-gold-500 text-slate-950 font-bold text-xs uppercase cursor-pointer"
              >
                Xem toàn bộ thư viện ảnh
              </button>
            </div>
          ) : (
            <>
              <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-3 sm:gap-4">
                {visibleGalleryPhotos.map((photo, idx) => (
                  <button
                    key={photo.id}
                    aria-label={"Xem ảnh " + (idx + 1) + ": " + photo.title}
                    type="button"
                    onClick={() =>
                      openLightbox(
                        toGalleryLightboxItems(filteredGalleryPhotos),
                        idx
                      )
                    }
                    className="group relative aspect-[4/3] rounded-xl overflow-hidden bg-navy-800 border border-white/10 hover:border-gold-500 transition text-left cursor-pointer shadow-lg"
                  >
                    <Image
                      src={photo.src}
                      alt={photo.alt}
                      fill
                      sizes="(max-width: 639px) 50vw, (max-width: 1023px) 33vw, (max-width: 1280px) 25vw, 292px"
                      unoptimized={!photo.src.startsWith("/")}
                      className="object-cover group-hover:scale-105 transition duration-500"
                    />
                    <div className="absolute inset-0 bg-gradient-to-t from-navy-950/95 via-navy-950/25 to-transparent opacity-80 group-hover:opacity-95 transition" />

                    <div className="absolute inset-x-2 sm:inset-x-2.5 top-2 sm:top-2.5 flex items-center justify-between gap-2">
                      <span className="min-w-0 truncate px-2 sm:px-2.5 py-0.5 rounded-full bg-black/65 border border-white/15 text-[9px] sm:text-[10px] font-bold uppercase tracking-wide sm:tracking-wider text-gold-300 backdrop-blur-sm">
                        {photo.categoryLabel}
                      </span>

                      <span className="shrink-0 p-1.5 rounded-full bg-black/60 text-white opacity-80 group-hover:opacity-100 group-hover:bg-gold-500 group-hover:text-slate-950 transition">
                        <ZoomIn className="h-3.5 w-3.5" />
                      </span>
                    </div>

                    <div className="absolute inset-x-0 bottom-0 p-3 space-y-0.5">
                      <p className="text-xs font-bold text-white line-clamp-1 group-hover:text-gold-300 transition">
                        {photo.title}
                      </p>
                      <p className="text-[11px] text-slate-300 line-clamp-1 font-light">
                        {photo.caption}
                      </p>
                    </div>
                  </button>
                ))}
              </div>

              {/* Điều khiển tải thêm ảnh để tránh tải thừa */}
              {filteredGalleryPhotos.length > INITIAL_GALLERY_LIMIT && (
                <div className="flex flex-wrap items-center justify-center gap-3 pt-2">
                  {visiblePhotoCount < filteredGalleryPhotos.length && (
                    <button
                      type="button"
                      onClick={() =>
                        setVisiblePhotoCount((prev) =>
                          Math.min(
                            prev + GALLERY_LOAD_STEP,
                            filteredGalleryPhotos.length
                          )
                        )
                      }
                      className="inline-flex items-center gap-2 rounded-xl bg-gold-500 hover:bg-gold-300 text-slate-950 font-extrabold px-5 py-2.5 text-xs uppercase tracking-wider transition shadow-md cursor-pointer"
                    >
                      <Images className="h-4 w-4" />
                      <span>
                        Xem thêm ảnh (còn{" "}
                        {filteredGalleryPhotos.length - visiblePhotoCount} ảnh)
                      </span>
                    </button>
                  )}

                  {visiblePhotoCount > INITIAL_GALLERY_LIMIT && (
                    <button
                      type="button"
                      onClick={() => setVisiblePhotoCount(INITIAL_GALLERY_LIMIT)}
                      className="inline-flex items-center gap-2 rounded-xl bg-white/10 hover:bg-white/15 text-slate-200 font-bold px-4 py-2.5 text-xs uppercase tracking-wider border border-white/15 transition cursor-pointer"
                    >
                      Thu gọn
                    </button>
                  )}
                </div>
              )}
            </>
          )}
        </section>
      </div>
      </main>

      {/* Lightbox Modal */}
      {lightboxOpen && <ImageLightboxModal
        isOpen={lightboxOpen}
        onClose={() => setLightboxOpen(false)}
        images={lightboxImages}
        currentIndex={lightboxIndex}
        onNavigate={setLightboxIndex}
      />}

      {/* ==================== FOOTER ==================== */}
      <footer className="mt-auto border-t border-gold-500/20 bg-navy-950 py-8 text-center text-xs text-slate-400">
        <p>FC HĐH Gò Nổi tại TP.HCM · Xã Gò Nổi • TP. Đà Nẵng</p>
      </footer>
    </div>
  );
}

