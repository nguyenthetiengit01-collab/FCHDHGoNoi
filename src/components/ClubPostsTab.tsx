"use client";

import { normalizeRosterTerm } from "@/lib/format";
import React, { useState } from "react";
import type { FullAppData, AuthSession, MutateActionFn } from "@/types/app";
import {
  ClubActivityPost,
  CLUB_ACTIVITIES_POSTS,
  ACTIVITY_CATEGORIES,
} from "@/data/clubActivities";
import {
  Newspaper,
  Plus,
  Edit3,
  Trash2,
  Upload,
  CheckCircle2,
  Image as ImageIcon,
  Calendar,
  User,
  ExternalLink,
  X,
  Sparkles,
} from "lucide-react";
import { ModalDialog } from "./ModalDialog";
import {
  Button,
  ConfirmDialog,
  EmptyState,
  FilterBar,
  FormField,
  Input,
  Select,
  Textarea,
} from "./ui";
import {
  convertFileToWebp,
  convertMultipleFilesToWebp,
} from "@/lib/imageToWebp";
import { uploadGalleryImages } from "@/lib/media/galleryUpload";
import { resolvePublicMediaUpload } from "@/lib/media/clientUpload";

interface Props {
  data: FullAppData;
  session: AuthSession;
  onMutate: MutateActionFn;
  isSaving: boolean;
}

const CATEGORY_META: Record<
  ClubActivityPost["category"],
  { label: string; badgeClass: string }
> = {
  giaidau: {
    label: "Giải Đấu & Phong Trào",
    badgeClass: "bg-amber-500/20 text-amber-300 border-amber-500/40",
  },
  giaoluu: {
    label: "Giao Lưu Kết Nối",
    badgeClass: "bg-emerald-500/20 text-emerald-300 border-emerald-500/40",
  },
  cauthu: {
    label: "Cầu Thủ Gò Nổi",
    badgeClass: "bg-sky-500/20 text-sky-300 border-sky-500/40",
  },
  taitro: {
    label: "Đồng Hành & Tài Trợ",
    badgeClass: "bg-purple-500/20 text-purple-300 border-purple-500/40",
  },
  anhbia: {
    label: "Ảnh Bìa & Khí Thế",
    badgeClass: "bg-blue-500/20 text-blue-300 border-blue-500/40",
  },
};

export default function ClubPostsTab({
  data,
  session,
  onMutate,
  isSaving,
}: Props) {
  const isManager = session.role === "manager";
  const posts =
    data.posts && data.posts.length > 0 ? data.posts : CLUB_ACTIVITIES_POSTS;

  const [filterCategory, setFilterCategory] = useState<string>("all");
  const [modalOpen, setModalOpen] = useState(false);
  const [editingPost, setEditingPost] = useState<ClubActivityPost | null>(null);

  // Form states
  const [title, setTitle] = useState("");
  const [category, setCategory] =
    useState<ClubActivityPost["category"]>("giaidau");
  const [summary, setSummary] = useState("");
  const [contentText, setContentText] = useState("");
  const [quote, setQuote] = useState("");
  const [highlightsText, setHighlightsText] = useState("");
  const [author, setAuthor] = useState("Ban Truyền Thông FC HĐH Gò Nổi");
  const [publishedDate, setPublishedDate] = useState(
    new Date().toISOString().slice(0, 10)
  );
  const [readingTime, setReadingTime] = useState("4 phút đọc");
  const [featuredImage, setFeaturedImage] = useState("");
  const [galleryImages, setGalleryImages] = useState<string[]>([]);
  const [eventYear, setEventYear] = useState<string>(() => String(new Date().getFullYear()));
  const [taggedPlayerNames, setTaggedPlayerNames] = useState<string[]>([]);

  // WebP conversion state
  const [isConvertingFeatured, setIsConvertingFeatured] = useState(false);
  const [featuredWebpInfo, setFeaturedWebpInfo] = useState("");
  const [isConvertingGallery, setIsConvertingGallery] = useState(false);
  const [galleryWebpInfo, setGalleryWebpInfo] = useState("");
  const [pendingDeletePost, setPendingDeletePost] =
    useState<ClubActivityPost | null>(null);
  const [isDeletingPost, setIsDeletingPost] = useState(false);

  const QUICK_TEMPLATES = [
    {
      id: "match_report",
      label: "⚽ Phóng Sự Trận Đấu",
      apply: () => {
        setCategory("giaidau");
        setTitle("Chiến Thắng Cảm Xúc Sân 7: Tinh Thần Đồng Hương Rực Lửa");
        setSummary(
          "Một trận cầu kịch tính với những pha phối hợp chuẩn xác và màn thể hiện ấn tượng của các chàng trai FC HĐH Gò Nổi."
        );
        setContentText(
          "Tiếng còi khai cuộc vừa vang lên, hai đội đã nhập cuộc đầy hứng khởi với tốc độ cao. Dưới sự cổ vũ nồng nhiệt của bà con đồng hương, các cầu thủ FC HĐH Gò Nổi đã thi đấu kỷ luật và gắn kết.\n\nBước ngoặt trận đấu diễn ra ở hiệp 2 khi các vị trí phối hợp ăn ý, tạo nên bàn thắng quý giá mang về trọn vẹn niềm vui sau những phút cống hiến hết mình trên sân cỏ."
        );
        setQuote(
          "Trên sân cỏ chúng tôi là chiến binh, sau trận đấu chúng tôi là anh em ruột thịt một nhà."
        );
        setHighlightsText(
          "Cầm bóng chủ động và ép sân liên tục\nPha phối hợp tam giác đẹp mắt dẫn đến bàn thắng\nThủ môn có những pha cứu thua xuất sắc"
        );
        setReadingTime("3 phút đọc");
      },
    },
    {
      id: "player_spotlight",
      label: "🌟 Gương Mặt Cầu Thủ",
      apply: () => {
        setCategory("cauthu");
        setTitle("Gương Mặt Cầu Thủ Tiêu Biểu: Trái Tim & Bầu Nhiệt Huyết");
        setSummary(
          "Hồ sơ nhân vật kỳ này vinh danh người con Gò Nổi luôn có mặt đúng giờ, cống hiến thầm lặng và cháy hết mình trong màu áo quê hương."
        );
        setContentText(
          "Không quản ngại đường xa và công việc bộn bề nơi đất khách, anh luôn là một trong những thành viên đầu tiên có mặt tại sân bóng mỗi tuần.\n\nSở hữu lối chơi quyết liệt nhưng chuẩn mực fair-play, anh là chỗ dựa tinh thần vững chắc cho các đồng đội trẻ trên sân cỏ."
        );
        setQuote(
          "Được khoác lên mình màu áo quê nhà Gò Nổi là niềm tự hào lớn nhất của tôi mỗi tuần tại Sài Gòn."
        );
        setHighlightsText(
          "Tỷ lệ chuyên cần ra sân đạt trên 95%\nNgười truyền lửa tích cực trong và ngoài sân cỏ\nLuôn tiên phong hỗ trợ anh em mới gia nhập đội"
        );
        setReadingTime("4 phút đọc");
      },
    },
    {
      id: "sponsor_thanks",
      label: "🤝 Tri Ân Nhà Tài Trợ",
      apply: () => {
        setCategory("taitro");
        setTitle("Tri Ân Nhà Tài Trợ & Mạnh Thường Quân: Điểm Tựa Đồng Hành");
        setSummary(
          "FC HĐH Gò Nổi trân trọng cảm ơn các doanh nghiệp, mạnh thường quân con em quê hương đã luôn đồng hành tiếp lửa cho đội bóng."
        );
        setContentText(
          "Sự phát triển bền vững của FC HĐH Gò Nổi những năm qua luôn có sự chung tay, tiếp sức quý báu từ quý nhà tài trợ và những người con thành đạt của quê nhà.\n\nToàn bộ nguồn lực tài trợ được Ban Điều Hành sử dụng minh bạch, phục vụ trang phục, nước uống, sân bãi và tổ chức các giải đấu ý nghĩa."
        );
        setQuote(
          "Nghĩa tình đồng hương và sự đồng hành của quý vị là nguồn động lực vô giá giúp đội bóng vươn xa."
        );
        setHighlightsText(
          "Tài trợ trang phục thi đấu chính thức mùa giải mới\nHỗ trợ quỹ hoạt động sân bãi và nước uống định kỳ\nĐồng hành cùng đội bóng trong mọi giải đấu lớn"
        );
        setReadingTime("3 phút đọc");
      },
    },
    {
      id: "friendly_reunion",
      label: "🎉 Giao Lưu Kết Nối",
      apply: () => {
        setCategory("giaoluu");
        setTitle("Giao Lưu Kết Nối Đồng Hương: Gắn Kết Tình Thân Đất Khách");
        setSummary(
          "Buổi giao lưu thể thao và liên hoan ấm cúng quy tụ đông đảo anh em Điện Quang, Điện Trung, Điện Phong tại TP.HCM."
        );
        setContentText(
          "Hơn cả một trận bóng đá, buổi giao lưu là dịp để những người con xa xứ cùng ngồi lại bên nhau, thưởng thức hương vị quê nhà và sẻ chia những kinh nghiệm trong cuộc sống mưu sinh.\n\nNhững cái bắt tay siết chặt, những tiếng cười rộn rã đã xoá tan mọi mệt mỏi sau những ngày làm việc vất vả."
        );
        setQuote(
          "Dù đi đâu, làm gì, khi gặp nhau nghe giọng nói Gò Nổi là thấy ấm lòng như đang ở quê nhà."
        );
        setHighlightsText(
          "Hơn 30 anh em đồng hương tham dự tề tựu\nNhiều cơ hội hợp tác nghề nghiệp được kết nối\nTạo sân chơi lành mạnh và bổ ích cho thanh niên quê nhà"
        );
        setReadingTime("4 phút đọc");
      },
    },
  ];

  function openNewPostModal() {
    setEditingPost(null);
    setTitle("");
    setCategory("giaidau");
    setSummary("");
    setContentText("");
    setQuote("");
    setHighlightsText("");
    setAuthor("Ban Truyền Thông FC HĐH Gò Nổi");
    setPublishedDate(new Date().toISOString().slice(0, 10));
    setReadingTime("4 phút đọc");
    setFeaturedImage("/images/hinhanh-webp/giaidau/DSC06522.webp");
    setGalleryImages([]);
    setEventYear(String(new Date().getFullYear()));
    setTaggedPlayerNames([]);
    setFeaturedWebpInfo("");
    setGalleryWebpInfo("");
    setModalOpen(true);
  }

  function openEditPostModal(post: ClubActivityPost) {
    setEditingPost(post);
    setTitle(post.title);
    setCategory(post.category);
    setSummary(post.summary);
    setContentText((post.paragraphs || []).join("\n\n"));
    setQuote(post.quote || "");
    setHighlightsText((post.highlights || []).join("\n"));
    setAuthor(post.author || "Ban Truyền Thông FC HĐH Gò Nổi");
    setPublishedDate(
      post.publishedDate || new Date().toISOString().slice(0, 10)
    );
    setReadingTime(post.readingTime || "4 phút đọc");
    setFeaturedImage(post.featuredImage);
    setGalleryImages(post.galleryImages || []);
    setEventYear(post.eventYear || "unknown");
    setTaggedPlayerNames(post.taggedPlayerNames || []);
    setFeaturedWebpInfo("");
    setGalleryWebpInfo("");
    setModalOpen(true);
  }

  async function handleFeaturedImageUpload(
    e: React.ChangeEvent<HTMLInputElement>
  ) {
    const file = e.target.files?.[0];
    if (!file) return;
    setIsConvertingFeatured(true);
    setFeaturedWebpInfo("Đang tự động chuyển ảnh đại diện bài viết sang chuẩn WebP...");
    try {
      const converted = await convertFileToWebp(file, {
        maxWidth: 1280,
        maxHeight: 960,
        quality: 0.85,
        mode: "contain",
      });
      const finalUrl = await resolvePublicMediaUpload({
        dataUrl: converted.dataUrl,
        entity: "post",
        maxWidth: 1280,
        maxHeight: 960,
        quality: 0.85,
      });
      setFeaturedImage(finalUrl);
      setFeaturedWebpInfo(
        `Đã tự động chuyển sang WebP (${converted.originalSizeKB}KB -> ${converted.webpSizeKB}KB, tiết kiệm ${converted.savedPercent}%)`
      );
    } catch {
      setFeaturedWebpInfo("Không thể chuyển đổi ảnh sang WebP. Vui lòng thử ảnh khác.");
    } finally {
      setIsConvertingFeatured(false);
    }
  }

  async function handleGalleryImagesUpload(
    e: React.ChangeEvent<HTMLInputElement>
  ) {
    const files = e.target.files;
    if (!files || files.length === 0) return;
    setIsConvertingGallery(true);
    setGalleryWebpInfo(
      `Đang tự động chuyển ${files.length} ảnh album sang chuẩn WebP...`
    );
    try {
      const convertedList = await convertMultipleFilesToWebp(files, {
        maxWidth: 1280,
        maxHeight: 960,
        quality: 0.85,
        mode: "contain",
      });
      const newUrls = await uploadGalleryImages(convertedList, galleryImages, dataUrl =>
        resolvePublicMediaUpload({
          dataUrl,
          entity: "post",
          maxWidth: 1280,
          maxHeight: 960,
          quality: 0.85,
        })
      );
      const totalOrig = convertedList.reduce((s, c) => s + c.originalSizeKB, 0);
      const totalWebp = convertedList.reduce((s, c) => s + c.webpSizeKB, 0);
      setGalleryImages((prev) => [...prev, ...newUrls]);
      setGalleryWebpInfo(
        `Đã thêm ${newUrls.length} ảnh, bỏ qua ${convertedList.length - newUrls.length} ảnh trùng. Dung lượng chuyển đổi ${totalOrig} KB → ${totalWebp} KB.`
      );
    } catch {
      setGalleryWebpInfo("Không thể chuyển đổi ảnh album sang WebP.");
    } finally {
      setIsConvertingGallery(false);
    }
  }

  function removeGalleryImage(idx: number) {
    setGalleryImages((prev) => prev.filter((_, i) => i !== idx));
  }

  async function handleSavePost(e: React.FormEvent) {
    e.preventDefault();
    if (!isManager) return;

    const meta = CATEGORY_META[category] || CATEGORY_META.giaidau;
    const paragraphs = contentText
      .split(/\n+/)
      .map((line) => line.trim())
      .filter(Boolean);
    const highlights = highlightsText
      .split(/\n+/)
      .map((line) => line.trim())
      .filter(Boolean);

    const id = editingPost ? editingPost.id : `post-${Date.now()}`;
    const slug =
      editingPost?.slug ||
      title
        .toLowerCase()
        .normalize("NFD")
        .replace(/[\u0300-\u036f]/g, "")
        .replace(/[^a-z0-9]+/g, "-")
        .replace(/(^-|-$)/g, "") ||
      id;

    await onMutate("upsert_club_post", {
      id,
      category,
      categoryLabel: meta.label,
      categoryBadgeClass: meta.badgeClass,
      title: title.trim(),
      slug,
      summary: summary.trim(),
      publishedDate,
      author: author.trim() || "Ban Truyền Thông FC HĐH Gò Nổi",
      featuredImage,
      galleryImages,
      readingTime: readingTime.trim() || "4 phút đọc",
      paragraphs: paragraphs.length > 0 ? paragraphs : [summary.trim()],
      quote: quote.trim(),
      highlights,
      event_year: eventYear,
      tagged_players: taggedPlayerNames,
    });

    setModalOpen(false);
  }

  function handleDeletePost(post: ClubActivityPost) {
    if (!isManager) return;
    setPendingDeletePost(post);
  }

  async function handleConfirmDeletePost() {
    if (!pendingDeletePost || !isManager) return;
    setIsDeletingPost(true);
    try {
      await onMutate("delete_club_post", { id: pendingDeletePost.id });
      setPendingDeletePost(null);
    } finally {
      setIsDeletingPost(false);
    }
  }

  const [query, setQuery] = useState("");
  const [year, setYear] = useState("");
  const years = [...new Set(posts.map(p => p.eventYear).filter(Boolean))].sort().reverse();
  const term = normalizeRosterTerm(query);
  const filteredPosts = posts.filter(p =>
    (filterCategory === "all" || p.category === filterCategory) &&
    (!year || p.eventYear === year) &&
    normalizeRosterTerm([p.title, p.summary, p.author, ...(p.taggedPlayerNames ?? [])].join(" ")).includes(term)
  ).sort((a, b) => b.publishedDate.localeCompare(a.publishedDate));

  return (
    <div className="space-y-6">
      {/* Header Banner */}
      <div className="rounded-xl bg-gradient-to-r from-navy-800 via-navy-500 to-royal-600 p-6 text-white shadow-lg border border-gold-400/30 flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div>
          <div className="inline-flex items-center gap-2 rounded-full bg-gold-400/20 border border-gold-400/40 px-3 py-1 text-xs font-extrabold uppercase tracking-wider text-gold-400 mb-2">
            <Newspaper className="h-3.5 w-3.5" />
            <span>Quản Lý Bài Viết & Hoạt Động CLB</span>
          </div>
          <h2 className="text-xl sm:text-2xl font-black tracking-tight">
            TIN TỨC, GIẢI ĐẤU & HÌNH ẢNH HOẠT ĐỘNG FC GÒ NỔI
          </h2>
          <p className="text-xs sm:text-sm text-blue-100/90 mt-1">
            Mọi hình ảnh đại diện và album bài viết mới đều được tự động nén và
            chuyển sang chuẩn <strong>WebP</strong> tốc độ cao trước khi tải lên
            trang web.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5 shrink-0">
          <a
            href="/hoat-dong"
            target="_blank"
            rel="noreferrer"
            className="inline-flex min-h-11 md:min-h-9 items-center gap-1.5 rounded-xl bg-white/10 hover:bg-white/20 border border-white/20 px-4 py-2.5 text-xs font-bold text-white transition"
          >
            <ExternalLink className="h-4 w-4 text-gold-400" />
            <span>Xem Trang Hoạt Động Công Khai</span>
          </a>

          {isManager && (
            <Button
              variant="gold"
              onClick={openNewPostModal}
              leftIcon={<Plus className="h-4 w-4" />}
            >
              Đăng Bài Viết Mới (Auto WebP)
            </Button>
          )}
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-3 text-sm">
        <input type="search" aria-label="Tìm bài viết" placeholder="Tên bài, tác giả, cầu thủ…"
          className="min-w-0 flex-auto rounded-lg border border-slate-300 bg-white px-3 py-3 text-slate-900"
          value={query} onChange={e => setQuery(e.target.value)} />
        <select aria-label="Năm hoạt động" className="rounded-lg border border-slate-300 bg-white px-3 py-3 text-slate-900"
          value={year} onChange={e => setYear(e.target.value)}>
          <option value="">Tất cả các năm</option>
          {years.map(y => <option key={y} value={y}>{y}</option>)}
        </select>
        <span role="status">{filteredPosts.length} / {posts.length} bài viết</span>
        {(query || year || filterCategory !== "all") &&
          <button className="min-h-11 font-semibold underline" onClick={() => { setQuery(""); setYear(""); setFilterCategory("all"); }}>Xóa bộ lọc</button>}
      </div>

      <FilterBar className="overflow-x-auto flex-nowrap sm:flex-wrap">
        {ACTIVITY_CATEGORIES.map((cat) => (
          <button
            key={cat.id}
            type="button"
            aria-pressed={filterCategory === cat.id}
            onClick={() => setFilterCategory(cat.id)}
            className={`min-h-11 md:min-h-9 px-3.5 py-2 rounded-lg text-xs font-bold whitespace-nowrap transition cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus-on-light ${
              filterCategory === cat.id
                ? "bg-navy-600 text-gold-300 shadow-sm"
                : "bg-white text-slate-700 hover:bg-slate-100 border border-slate-200"
            }`}
          >
            {cat.label}
          </button>
        ))}
      </FilterBar>

      {/* Posts Grid */}
      {filteredPosts.length === 0 ? (
        <EmptyState
          icon={<Newspaper className="h-5 w-5" />}
          title="Không tìm thấy bài viết phù hợp"
          description="Thử thay đổi từ khóa, năm hoặc chuyên mục."
          action={
            isManager ? (
              <Button
                variant="primary"
                size="sm"
                onClick={openNewPostModal}
                leftIcon={<Plus className="h-4 w-4" />}
              >
                Đăng Bài Viết Mới
              </Button>
            ) : undefined
          }
        />
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5">
          {filteredPosts.map((post) => (
          <div
            key={post.id}
            className="rounded-xl bg-white border border-slate-200 shadow-sm overflow-hidden flex flex-col justify-between hover:shadow-md transition"
          >
            <div>
              <div className="relative h-48 bg-slate-900 overflow-hidden">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img
                  src={post.featuredImage}
                  alt={post.title}
                  className="h-full w-full object-cover"
                />
                <div className="absolute top-3 left-3 flex items-center gap-1.5">
                  <span className="inline-flex items-center rounded-full bg-navy-800/85 backdrop-blur-md border border-gold-400/40 px-2.5 py-1 text-[11px] font-bold text-gold-400">
                    {post.categoryLabel}
                  </span>
                  {post.eventYear && (
                    <span className="inline-flex items-center rounded-full bg-gold-400 text-slate-950 px-2 py-0.5 text-[11px] font-black shadow-xs">
                      {post.eventYear}
                    </span>
                  )}
                </div>
                {post.featuredImage.startsWith("data:image/webp") ||
                post.featuredImage.endsWith(".webp") ? (
                  <div className="absolute bottom-2 right-2 rounded-md bg-emerald-600/90 px-2 py-0.5 text-[10px] font-extrabold text-white">
                    WebP Chuẩn
                  </div>
                ) : null}
              </div>

              <div className="p-4 space-y-2.5">
                <div className="flex items-center justify-between text-[11px] text-slate-500 font-medium">
                  <span className="inline-flex items-center gap-1">
                    <Calendar className="h-3 w-3 text-royal-600" />
                    {post.publishedDate}
                  </span>
                  <span className="inline-flex items-center gap-1">
                    <User className="h-3 w-3 text-royal-600" />
                    {post.author}
                  </span>
                </div>

                <h3 className="text-base font-extrabold text-slate-900 line-clamp-2">
                  {post.title}
                </h3>

                <p className="text-xs text-slate-600 line-clamp-3 leading-relaxed">
                  {post.summary}
                </p>

                {post.taggedPlayerNames && post.taggedPlayerNames.length > 0 && (
                  <div className="pt-1 flex flex-wrap items-center gap-1">
                    <span className="text-[10px] text-slate-400 font-bold uppercase">Cầu thủ:</span>
                    {post.taggedPlayerNames.map((name) => (
                      <span key={name} className="px-1.5 py-0.5 rounded bg-slate-100 text-slate-700 text-[10px] font-semibold border border-slate-200">
                        {name}
                      </span>
                    ))}
                  </div>
                )}

                {post.galleryImages && post.galleryImages.length > 0 && (
                  <div className="pt-1 flex items-center gap-1.5 text-[11px] font-semibold text-royal-600">
                    <ImageIcon className="h-3.5 w-3.5" />
                    <span>+{post.galleryImages.length} ảnh trong album</span>
                  </div>
                )}
              </div>
            </div>

            <div className="px-4 py-3 bg-slate-50 border-t border-slate-100 flex items-center justify-between gap-2">
              <a
                href={`/hoat-dong/${encodeURIComponent(post.id)}`}
                target="_blank"
                rel="noreferrer"
                className="text-xs font-bold text-royal-600 hover:underline inline-flex items-center gap-1"
              >
                <span>Đọc bài viết</span>
                <ExternalLink className="h-3 w-3" />
              </a>

              {isManager && (
                <div className="flex items-center gap-1.5">
                  <Button
                    variant="ghost"
                    size="sm"
                    onClick={() => openEditPostModal(post)}
                    leftIcon={<Edit3 className="h-3.5 w-3.5" />}
                    className="bg-blue-50 hover:bg-blue-100 text-royal-600"
                  >
                    Sửa
                  </Button>
                  <Button
                    variant="ghost"
                    size="sm"
                    onClick={() => handleDeletePost(post)}
                    leftIcon={<Trash2 className="h-3.5 w-3.5" />}
                    className="bg-rose-50 hover:bg-rose-100 text-rose-600 hover:text-rose-700"
                  >
                    Xoá
                  </Button>
                </div>
              )}
            </div>
          </div>
          ))}
        </div>
      )}

      {/* Modal Đăng / Chỉnh Sửa Bài Viết Mới */}
      <ModalDialog
        isOpen={modalOpen}
        onClose={() => setModalOpen(false)}
        title={
          editingPost
            ? `Chỉnh Sửa Bài Viết: ${editingPost.title}`
            : "Đăng Bài Viết Hoạt Động Mới (Tự Động Chuẩn Hoá Ảnh WebP)"
        }
        subtitle="Mọi ảnh đại diện và ảnh album bạn chọn từ máy tính/điện thoại sẽ tự động chuyển đổi sang định dạng WebP nhẹ, sắc nét trước khi lưu lên hệ thống."
      >
        <form onSubmit={handleSavePost} className="space-y-4">
          {/* Mẫu bài viết soạn nhanh (Quick Templates) */}
          <div className="rounded-xl bg-gradient-to-r from-amber-50 to-sky-50 p-3.5 border border-amber-200 space-y-2">
            <span className="text-xs font-black uppercase text-royal-600 flex items-center gap-1.5">
              <Sparkles className="h-4 w-4 text-feedback-warning" />
              <span>Mẫu bài viết soạn nhanh (Bấm để điền sẵn bố cục chuẩn):</span>
            </span>
            <div className="flex flex-wrap items-center gap-2">
              {QUICK_TEMPLATES.map((tpl) => (
                <button
                  key={tpl.id}
                  type="button"
                  onClick={tpl.apply}
                  className="min-h-11 md:min-h-9 px-3 py-1.5 rounded-lg bg-white hover:bg-royal-600 text-slate-800 hover:text-white border border-slate-300 hover:border-royal-600 text-xs font-bold transition shadow-xs cursor-pointer"
                >
                  {tpl.label}
                </button>
              ))}
            </div>
          </div>

          {/* Upload Ảnh Đại Diện Bài Viết (Auto WebP) */}
          <div className="rounded-xl bg-slate-50 p-4 border border-slate-200 space-y-3">
            <div className="flex items-center justify-between">
              <label className="text-xs font-extrabold uppercase tracking-wider text-royal-600 flex items-center gap-1.5">
                <Sparkles className="h-4 w-4 text-feedback-warning" />
                <span>Ảnh Đại Diện Bài Viết (Tự động chuyển sang WebP) *</span>
              </label>
              <span className="text-[11px] font-bold text-emerald-700 bg-emerald-50 border border-emerald-200 px-2 py-0.5 rounded">
                Chuẩn WebP Tự Động
              </span>
            </div>

            <div className="flex flex-col sm:flex-row items-center gap-4">
              {featuredImage ? (
                <div className="relative h-28 w-44 rounded-xl overflow-hidden border-2 border-royal-600 bg-slate-900 shrink-0">
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img
                    src={featuredImage}
                    alt="Featured preview"
                    className="h-full w-full object-cover"
                  />
                </div>
              ) : null}

              <div className="space-y-2 flex-1">
                <label className="inline-flex min-h-11 md:min-h-9 items-center gap-2 rounded-xl bg-royal-600 hover:bg-navy-500 px-4 py-2.5 text-xs font-bold text-gold-400 cursor-pointer transition shadow-sm">
                  <Upload className="h-4 w-4" />
                  <span>
                    {isConvertingFeatured
                      ? "Đang chuyển đổi sang WebP..."
                      : "Chọn Ảnh Đại Diện Từ Máy / Điện Thoại"}
                  </span>
                  <input
                    type="file"
                    accept="image/*"
                    disabled={isConvertingFeatured}
                    onChange={handleFeaturedImageUpload}
                    className="sr-only"
                  />
                </label>

                {featuredWebpInfo && (
                  <p className="text-xs font-bold text-emerald-700 bg-emerald-50 border border-emerald-200 rounded-lg px-2.5 py-1.5 flex items-center gap-1.5">
                    <CheckCircle2 className="h-3.5 w-3.5 shrink-0" />
                    <span>{featuredWebpInfo}</span>
                  </p>
                )}
              </div>
            </div>
          </div>

          {/* Tiêu đề, Chuyên mục & Năm sự kiện (Dòng thời gian) */}
          <div className="grid grid-cols-1 sm:grid-cols-4 gap-3">
            <FormField label="Tiêu đề bài viết" required className="sm:col-span-2">
              <Input
                type="text"
                required
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder="VD: Chiến thắng giàu cảm xúc của FC HĐH Gò Nổi..."
                className="text-sm"
              />
            </FormField>

            <FormField label="Chuyên mục" required>
              <Select
                value={category}
                onChange={(e) =>
                  setCategory(e.target.value as ClubActivityPost["category"])
                }
                className="text-sm"
              >
                <option value="giaidau">Giải Đấu & Phong Trào</option>
                <option value="giaoluu">Giao Lưu Kết Nối</option>
                <option value="cauthu">Cầu Thủ Gò Nổi</option>
                <option value="taitro">Đồng Hành & Tài Trợ</option>
                <option value="anhbia">Ảnh Bìa & Khí Thế</option>
              </Select>
            </FormField>

            <FormField label="Năm sự kiện (Timeline)">
              <Select
                value={eventYear}
                onChange={(e) => setEventYear(e.target.value)}
                className="text-sm"
              >
                <option value="unknown">Chưa xác định năm</option>
                {Array.from({ length: 100 }, (_, i) => new Date().getFullYear() + 1 - i).map(year => (
                  <option key={year} value={year}>{year}</option>
                ))}
              </Select>
            </FormField>
          </div>

          {/* Gắn thẻ cầu thủ tham gia */}
          <div>
            <div className="flex items-center justify-between mb-1.5">
              <label className="block text-xs font-bold text-slate-700">
                Gắn thẻ cầu thủ xuất hiện trong bài viết ({taggedPlayerNames.length} đã chọn)
              </label>
              {taggedPlayerNames.length > 0 && (
                <button
                  type="button"
                  onClick={() => setTaggedPlayerNames([])}
                  className="inline-flex items-center min-h-11 md:min-h-9 text-[11px] text-rose-600 hover:underline cursor-pointer"
                >
                  Xoá chọn tất cả
                </button>
              )}
            </div>
            <div className="flex flex-wrap items-center gap-1.5 max-h-28 overflow-y-auto p-2.5 rounded-xl border border-slate-200 bg-slate-50">
              {data.players.map((p) => {
                const isTagged = taggedPlayerNames.includes(p.short_name);
                return (
                  <button
                    key={p.id}
                    type="button"
                    onClick={() => {
                      if (isTagged) {
                        setTaggedPlayerNames((prev) => prev.filter((n) => n !== p.short_name));
                      } else {
                        setTaggedPlayerNames((prev) => [...prev, p.short_name]);
                      }
                    }}
                    className={`min-h-11 md:min-h-9 px-2.5 py-1 rounded-lg text-xs font-bold transition cursor-pointer border ${
                      isTagged
                        ? "bg-royal-600 text-white border-royal-600 shadow-xs"
                        : "bg-white text-slate-700 border-slate-300 hover:bg-slate-100"
                    }`}
                  >
                    #{p.jersey_number ?? "-"} {p.short_name}
                  </button>
                );
              })}
            </div>
          </div>

          {/* Ngày đăng & Tác giả */}
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <FormField label="Ngày đăng">
              <Input
                type="date"
                value={publishedDate}
                onChange={(e) => setPublishedDate(e.target.value)}
                className="text-sm"
              />
            </FormField>
            <FormField label="Tác giả / Người đăng">
              <Input
                type="text"
                value={author}
                onChange={(e) => setAuthor(e.target.value)}
                className="text-sm"
              />
            </FormField>
            <FormField label="Thời lượng đọc">
              <Input
                type="text"
                value={readingTime}
                onChange={(e) => setReadingTime(e.target.value)}
                placeholder="4 phút đọc"
                className="text-sm"
              />
            </FormField>
          </div>

          {/* Tóm tắt ngắn */}
          <FormField
            label="Tóm tắt bài viết (hiển thị ngoài thẻ tin)"
            required
          >
            <Textarea
              required
              rows={2}
              value={summary}
              onChange={(e) => setSummary(e.target.value)}
              placeholder="Mô tả ngắn gọn nội dung chính của bài viết..."
              className="text-sm"
            />
          </FormField>

          {/* Nội dung chi tiết */}
          <FormField
            label="Nội dung chi tiết bài viết (mỗi đoạn cách nhau 1 dòng Enter)"
            required
          >
            <Textarea
              required
              rows={5}
              value={contentText}
              onChange={(e) => setContentText(e.target.value)}
              placeholder="Nhập nội dung bài viết chi tiết..."
              className="text-sm"
            />
          </FormField>

          {/* Câu trích dẫn & Điểm nhấn */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <FormField label="Câu trích dẫn ấn tượng (tuỳ chọn)">
              <Textarea
                rows={2}
                value={quote}
                onChange={(e) => setQuote(e.target.value)}
                placeholder="VD: Ra sân với 200% tinh thần đoàn kết Gò Nổi..."
                className="text-xs"
              />
            </FormField>
            <FormField label="Điểm nhấn chính (mỗi dòng 1 ý, tuỳ chọn)">
              <Textarea
                rows={2}
                value={highlightsText}
                onChange={(e) => setHighlightsText(e.target.value)}
                placeholder={"Tinh thần đoàn kết\nPhối hợp ăn ý"}
                className="text-xs"
              />
            </FormField>
          </div>

          {/* Album Ảnh Trong Bài Viết (Auto WebP) */}
          <div className="rounded-xl bg-slate-50 p-4 border border-slate-200 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-xs font-extrabold uppercase tracking-wider text-slate-700">
                Album Ảnh Đính Kèm Bài Viết ({galleryImages.length} ảnh - Tự
                động WebP)
              </span>
              <label className="inline-flex min-h-11 md:min-h-9 items-center gap-1.5 rounded-lg bg-slate-800 hover:bg-slate-900 px-3 py-1.5 text-xs font-bold text-gold-400 cursor-pointer transition">
                <Upload className="h-3.5 w-3.5" />
                <span>
                  {isConvertingGallery
                    ? "Đang chuyển sang WebP..."
                    : "Thêm Nhiều Ảnh Vào Album"}
                </span>
                <input
                  type="file"
                  accept="image/*"
                  multiple
                  disabled={isConvertingGallery}
                  onChange={handleGalleryImagesUpload}
                  className="sr-only"
                />
              </label>
            </div>

            {galleryWebpInfo && (
              <p className="text-xs font-bold text-emerald-700 bg-emerald-50 border border-emerald-200 rounded-lg px-2.5 py-1.5">
                {galleryWebpInfo}
              </p>
            )}

            {galleryImages.length > 0 && (
              <div className="grid grid-cols-3 sm:grid-cols-5 gap-2.5 pt-1">
                {galleryImages.map((imgUrl, idx) => (
                  <div
                    key={idx}
                    className="relative h-20 rounded-lg overflow-hidden border border-slate-300 bg-slate-900 group"
                  >
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img
                      src={imgUrl}
                      alt={`Gallery ${idx + 1}`}
                      className="h-full w-full object-cover"
                    />
                    <button
                      type="button"
                      onClick={() => removeGalleryImage(idx)}
                      className="absolute top-1 right-1 h-5 w-5 rounded-full bg-rose-600 text-white flex items-center justify-center opacity-90 hover:opacity-100 cursor-pointer"
                      title="Xoá ảnh này"
                    >
                      <X className="h-3 w-3" />
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>

          <div className="flex items-center justify-end gap-2 pt-2 border-t border-slate-200">
            <Button
              variant="outline"
              size="sm"
              onClick={() => setModalOpen(false)}
            >
              Huỷ
            </Button>
            <Button
              type="submit"
              variant="primary"
              size="sm"
              loading={isSaving}
              disabled={isConvertingFeatured || isConvertingGallery}
            >
              {editingPost
                ? "Lưu Cập Nhật Bài Viết"
                : "Đăng Bài Viết Lên Trang Web"}
            </Button>
          </div>
        </form>
      </ModalDialog>

      <ConfirmDialog
        isOpen={Boolean(pendingDeletePost)}
        onClose={() => {
          if (!isDeletingPost) setPendingDeletePost(null);
        }}
        onConfirm={() => void handleConfirmDeletePost()}
        title="Xác nhận xoá bài viết"
        description={`Ban Quản Lý xác nhận xoá bài viết "${pendingDeletePost?.title ?? ""}" khỏi trang Hoạt Động CLB?`}
        confirmLabel="Xoá bài viết"
        danger
        loading={isDeletingPost}
      />
    </div>
  );
}

