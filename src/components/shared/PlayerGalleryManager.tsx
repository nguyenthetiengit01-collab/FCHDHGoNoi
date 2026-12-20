"use client";

import { photoGridClass } from "./photoGridClass";
import React from "react";
import { Check, Crop, Image as ImageIcon, Star, Trash2, Upload } from "lucide-react";
import {
  getFeaturedGallery,
  getPlayerProfileImage,
  PLAYER_FEATURED_PHOTO_LIMIT,
  type PlayerPhotos,
} from "@/lib/athleteProfile";

export interface PlayerGalleryManagerProps {
  title: string;
  galleryUrls: string[];
  profileImageUrl: string;
  avatarUrl: string;
  savedPhotos: PlayerPhotos | null;
  isSaving: boolean;
  saveFailed: boolean;
  isConvertingGallery: boolean;
  galleryWebpInfo: string;
  emptyHint?: string;
  onUploadFiles: (e: React.ChangeEvent<HTMLInputElement>) => void;
  onSelectAsProfile: (url: string, idx: number) => void;
  onCropForProfile: (url: string) => void;
  onRemoveImage: (idx: number) => void;
  onReplacePhoto: (slot: number, reserve: number) => void;
  onPrioritizeImage: (idx: number) => void;
}

export function PlayerGalleryManager({
  title,
  galleryUrls,
  profileImageUrl,
  avatarUrl,
  savedPhotos,
  isSaving,
  saveFailed,
  isConvertingGallery,
  galleryWebpInfo,
  emptyHint,
  onUploadFiles,
  onSelectAsProfile,
  onCropForProfile,
  onRemoveImage,
  onReplacePhoto,
  onPrioritizeImage,
}: PlayerGalleryManagerProps) {
  const draft = { profile_image_url: profileImageUrl, avatar_url: avatarUrl, gallery_urls: galleryUrls };
  const cover = getPlayerProfileImage(draft);
  const featured = getFeaturedGallery(galleryUrls);
  const savedGallery = savedPhotos?.gallery_urls ?? [];
  const photosChanged = !savedPhotos ||
    profileImageUrl !== (savedPhotos.profile_image_url || "") ||
    avatarUrl !== (savedPhotos.avatar_url || "/uploads/avatars/member-1.jpg") ||
    galleryUrls.length !== savedGallery.length ||
    galleryUrls.some((src, index) => src !== savedGallery[index]);

  return (
    <div className="space-y-4">
      <fieldset disabled={isSaving} aria-label={title} className="min-w-0 space-y-2 rounded-xl border border-slate-200 bg-slate-50/80 p-3.5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <span className="block text-sm font-semibold text-slate-700">{title}</span>
          <label className="inline-flex min-h-11 md:min-h-8 items-center gap-1.5 rounded-lg bg-navy-500 hover:bg-royal-500 text-white px-3 py-1.5 text-xs font-bold cursor-pointer transition">
            <Upload className="h-3.5 w-3.5" aria-hidden="true" />
            <span>{isConvertingGallery ? "Đang xử lý..." : "Thêm ảnh (WebP)"}</span>
            <input
              type="file"
              accept="image/*"
              multiple
              onChange={onUploadFiles}
              disabled={isConvertingGallery}
              className="sr-only"
            />
          </label>
        </div>
        <p className="text-xs leading-relaxed text-slate-700">
          Gợi ý chọn 5–{PLAYER_FEATURED_PHOTO_LIMIT} ảnh. Hồ sơ hiển thị tối đa {PLAYER_FEATURED_PHOTO_LIMIT} ảnh khác nhau theo thứ tự album.
          Nhấn ★ để đưa ảnh lên đầu. Với ảnh dự phòng, chọn số ảnh muốn thay rồi lưu hồ sơ.
        </p>
        {galleryWebpInfo && (
          <p role="status" className="text-xs text-sky-800 font-medium">{galleryWebpInfo}</p>
        )}
        {galleryUrls.length > 0 ? (
          <div className="grid grid-cols-2 sm:grid-cols-3 gap-2 pt-1">
            {galleryUrls.map((url, idx) => {
              const isProfile = cover === url;
              const rank = featured.findIndex(photo => photo.kind === "gallery" && photo.index === idx);
              const duplicate = rank < 0 && featured.some(photo => photo.src === url.trim());
              return (
                <div
                  key={idx}
                  className={`relative overflow-hidden rounded-lg border-2 bg-navy-800 ${
                    isProfile
                      ? "border-gold-400 ring-2 ring-sky-500 shadow-md"
                      : "border-slate-300"
                  }`}
                >
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img
                    src={url}
                    alt={`Ảnh ${idx + 1}`}
                    loading="lazy"
                    className="aspect-[4/3] w-full object-cover"
                  />

                  <span className="absolute right-1 top-1 rounded bg-navy-950/90 px-1.5 py-1 text-xs font-bold text-gold-300">
                    {duplicate ? "Ảnh trùng" : rank < 0 ? "Dự phòng" : `#${rank + 1}`}
                  </span>
                  {isProfile && (
                    <div className="absolute top-1 left-1 bg-navy-800/90 text-[9px] font-black text-gold-400 px-1.5 py-0.5 rounded border border-white/20 shadow flex items-center gap-0.5">
                      <Check className="h-2.5 w-2.5" aria-hidden="true" />
                      <span>Ảnh bìa</span>
                    </div>
                  )}

                  <div className="grid grid-cols-2 gap-1 bg-navy-800 p-1 sm:grid-cols-4">
                    <button
                      type="button"
                      onClick={() => onPrioritizeImage(idx)}
                      disabled={idx === 0}
                      aria-label={idx === 0 ? "Ảnh đang đứng đầu album" : `Ưu tiên ảnh ${idx + 1}`}
                      className="grid min-h-11 min-w-11 md:min-h-8 md:min-w-8 place-items-center rounded-md bg-navy-600 text-gold-300 hover:bg-navy-500 focus-visible:outline-2 focus-visible:outline-white disabled:bg-gold-400 disabled:text-slate-950"
                      title={idx === 0 ? "Ảnh đang đứng đầu album" : "Đưa ảnh lên đầu album"}
                    >
                      <Star className="h-4 w-4" aria-hidden="true" />
                    </button>
                    <button
                      type="button"
                      onClick={() => onSelectAsProfile(url, idx)}
                      aria-label={`Đặt ảnh #${idx + 1} làm ảnh Profile rộng`}
                      className="grid min-h-11 min-w-11 md:min-h-8 md:min-w-8 place-items-center rounded-md bg-sky-700 text-white hover:bg-sky-600 focus-visible:outline-2 focus-visible:outline-white"
                      title="Đặt ảnh này làm ảnh Giới thiệu Profile rộng"
                    >
                      <ImageIcon className="h-4 w-4 md:h-3.5 md:w-3.5" aria-hidden="true" />
                    </button>
                    <button
                      type="button"
                      onClick={() => onCropForProfile(url)}
                      aria-label={`Cắt ảnh #${idx + 1} làm ảnh Profile rộng`}
                      className="grid min-h-11 min-w-11 md:min-h-8 md:min-w-8 place-items-center rounded-md bg-amber-400 text-slate-950 hover:bg-amber-300 focus-visible:outline-2 focus-visible:outline-white"
                      title="Canh chỉnh & cắt ảnh này làm Profile rộng"
                    >
                      <Crop className="h-4 w-4 md:h-3.5 md:w-3.5" aria-hidden="true" />
                    </button>
                    <button
                      type="button"
                      onClick={() => onRemoveImage(idx)}
                      aria-label={`Xoá ảnh #${idx + 1} khỏi Album`}
                      className="grid min-h-11 min-w-11 md:min-h-8 md:min-w-8 place-items-center rounded-md bg-rose-700 text-white hover:bg-rose-600 focus-visible:outline-2 focus-visible:outline-white"
                      title="Xoá ảnh này khỏi Album"
                    >
                      <Trash2 className="h-4 w-4 md:h-3.5 md:w-3.5" aria-hidden="true" />
                    </button>
                  </div>
                  {!duplicate && rank < 0 && featured.length === PLAYER_FEATURED_PHOTO_LIMIT && (
                    <select
                      aria-label={`Chọn vị trí cho ảnh dự phòng ${idx + 1}`}
                      className="min-h-11 w-full bg-navy-950 px-2 text-xs font-semibold text-gold-300"
                      value=""
                      onChange={event => {
                        if (event.target.value) onReplacePhoto(Number(event.target.value) - 1, idx);
                      }}
                    >
                      <option value="">Thay ảnh…</option>
                      {featured.map((_, slot) => (
                        <option key={slot} value={slot + 1}>Thay ảnh #{slot + 1}</option>
                      ))}
                    </select>
                  )}
                </div>
              );
            })}
          </div>
        ) : (
          emptyHint && <p className="text-xs text-slate-500 italic">{emptyHint}</p>
        )}
      </fieldset>

      <section aria-label="Xem trước bộ ảnh công khai" className="space-y-3 rounded-xl border border-slate-200 bg-navy-950 p-3.5 text-slate-100">
        <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
          <h3 className="text-sm font-bold">Xem trước bộ ảnh công khai</h3>
          <p role="status" className="text-xs font-semibold text-gold-300">
            {isSaving ? "Đang lưu hồ sơ…" : photosChanged ? "Thay đổi ảnh chưa lưu" : "Ảnh hồ sơ đã lưu"}
          </p>
        </div>
        {saveFailed && !isSaving && (
          <p role="alert" className="rounded-lg border border-rose-400/60 bg-rose-950 px-3 py-2 text-sm text-rose-100">
            Chưa lưu được hồ sơ. Các lựa chọn vẫn còn, bạn có thể thử lưu lại.
          </p>
        )}
        {cover ? (
          <figure className="space-y-1">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={cover} alt="Ảnh bìa công khai" className="aspect-[3/2] w-full rounded-lg bg-navy-800 object-cover object-top sm:aspect-[2/1]" />
            <figcaption className="text-xs font-medium text-slate-200">Ảnh bìa</figcaption>
          </figure>
        ) : (
          <p className="text-xs text-slate-300">Chưa có ảnh bìa.</p>
        )}
        {featured.length > 0 ? (
          <div className="space-y-2">
            <p className="text-xs font-medium text-slate-200">Ảnh nổi bật ({featured.length} ảnh)</p>
            <ol aria-label="Thứ tự ảnh nổi bật" className={photoGridClass(featured.length)}>
              {featured.map(({ src }, index) => (
                <li key={src} className="relative overflow-hidden rounded-lg border border-white/20 bg-navy-800">
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img src={src} alt={`Ảnh nổi bật ${index + 1}`} className="aspect-[4/3] w-full object-cover object-[center_32%]" />
                  <span aria-hidden="true" className="absolute bottom-0 left-0 rounded-tr-md bg-navy-950 px-1.5 text-xs font-semibold text-white">
                    {index + 1}
                  </span>
                </li>
              ))}
            </ol>
          </div>
        ) : (
          <p className="text-xs text-slate-300">Thêm ảnh vào album để hiện mục Ảnh nổi bật.</p>
        )}
      </section>
    </div>
  );
}
