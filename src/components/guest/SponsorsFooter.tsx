"use client";

import React from "react";
import Image from "next/image";
import Link from "next/link";
import {
  ArrowRight,
  ArrowUpRight,
  Award,
  LogIn,
} from "lucide-react";
import { OFFICIAL_LOGO_URL, type FullAppData } from "@/types/app";
import { SPONSOR_TIERS, groupSponsorsByTier, getPublicActiveSponsors, sanitizeExternalUrl } from "@/lib/sponsors";
import { Button, PageContainer, SectionHeader } from "@/components/ui";
import { Reveal } from "./shared";

export interface SponsorsFooterProps {
  data: FullAppData;
  fanpageUrl: string;
  totalPlayerCount: number;
  onOpenLogin: () => void;
}

export function SponsorsFooter({ data, fanpageUrl, totalPlayerCount, onOpenLogin }: SponsorsFooterProps) {
  const allSponsors = getPublicActiveSponsors(data.sponsors || []).map(sp => ({
    ...sp, website_url: sanitizeExternalUrl(sp.website_url) || "",
  }));
  return (
    <>
      <section
        id="partners-section"
        className="relative bg-white text-slate-900 py-16 sm:py-20 border-t border-slate-200"
      >
        <PageContainer variant="broadcast">
          <Reveal>
            <div className="pb-8 border-b border-slate-200">
              <SectionHeader
                eyebrow="Tri Ân & Đồng Hành Phong Trào"
                title="Đồng Hành Cùng FC HĐH Gò Nổi"
                description="Xin chân thành cảm ơn các cơ quan đoàn thể, doanh nghiệp, mạnh thường quân và những người con Gò Nổi xa quê đã chung tay tiếp lửa cho màu cờ sắc áo của đội bóng."
                surface="light"
                displayFont
                actions={
                  <Link
                    href="/nha-tai-tro"
                    className="inline-flex min-h-11 items-center gap-2 rounded-[10px] bg-navy-950 hover:bg-navy-800 text-white font-bold px-4 py-2 text-xs uppercase tracking-wider transition"
                  >
                    <span>Trang Nhà Tài Trợ &amp; Đối Tác</span>
                    <ArrowRight className="h-3.5 w-3.5 text-gold-400" aria-hidden="true" />
                  </Link>
                }
              />
            </div>

            {/* Phân tầng danh sách đơn vị tài trợ */}
            {(() => {
              const grouped = groupSponsorsByTier(allSponsors);
              const hasAny = allSponsors.length > 0;

              if (!hasAny) {
                return (
                  <div className="mt-12 rounded-xl bg-slate-50 border border-slate-200 p-10 text-center max-w-xl mx-auto">
                    <p className="text-sm text-slate-600">
                      CLB luôn trân trọng chào đón các đơn vị tài trợ và quý mạnh thường quân đồng hành cùng giải đấu và hoạt động phong trào thường niên.
                    </p>
                  </div>
                );
              }

              return (
                <div className="mt-14 space-y-12">
                  {/* Hạng Tài Trợ Chính / Kim Cương */}
                  {grouped.title.length > 0 && (
                    <div className="space-y-4">
                      <div className="text-center">
                        <span className="text-xs font-bold uppercase tracking-[0.2em] text-amber-700">
                          Đơn vị bảo trợ &amp; Tài trợ Kim Cương
                        </span>
                      </div>
                      <div className="grid grid-cols-1 md:grid-cols-2 gap-6 max-w-4xl mx-auto">
                        {grouped.title.map((sp) => (
                          <div
                            key={sp.id}
                            className="rounded-xl bg-slate-50 border border-amber-300/80 hover:border-amber-400 p-6 flex flex-col sm:flex-row items-center gap-5 text-center sm:text-left transition-colors"
                          >
                            {sp.logo_url && (
                              <div className="relative h-20 w-20 shrink-0 rounded-xl bg-white p-2 border border-slate-200 overflow-hidden">
                                <Image
                                  src={sp.logo_url}
                                  alt={sp.name}
                                  fill
                                  sizes="80px"
                                  unoptimized={!sp.logo_url.startsWith("/")}
                                  className="object-contain p-1.5"
                                />
                              </div>
                            )}
                            <div className="space-y-1 min-w-0">
                              <h3 className="font-display font-extrabold uppercase text-lg sm:text-xl text-navy-950">
                                {sp.name}
                              </h3>
                              {sp.description && (
                                <p className="text-xs text-slate-600 line-clamp-3">
                                  {sp.description}
                                </p>
                              )}
                              {sp.website_url && (
                                <a
                                  href={sp.website_url}
                                  target="_blank"
                                  rel="noreferrer"
                                  className="inline-flex items-center gap-1 text-xs font-bold text-amber-700 hover:underline pt-1"
                                >
                                  <span>Tìm hiểu thêm</span>
                                  <ArrowUpRight className="h-3 w-3" />
                                </a>
                              )}
                            </div>
                          </div>
                        ))}
                      </div>
                    </div>
                  )}

                  {/* Hạng Tài Trợ Vàng & Bạc */}
                  {(grouped.gold.length > 0 || grouped.silver.length > 0) && (
                    <div className="space-y-4">
                      <div className="text-center">
                        <span className="text-xs font-bold uppercase tracking-widest text-slate-500">
                          Nhà Tài Trợ Vàng &amp; Bạc
                        </span>
                      </div>
                      <div className="flex flex-wrap items-center justify-center gap-4 max-w-5xl mx-auto">
                        {[...grouped.gold, ...grouped.silver].map((sp) => (
                          <div
                            key={sp.id}
                            className="rounded-xl bg-white border border-slate-200 hover:border-slate-300 p-4 flex items-center gap-3.5 transition-colors min-w-[240px] max-w-sm"
                          >
                            {sp.logo_url ? (
                              <div className="relative h-12 w-12 shrink-0 rounded-lg bg-white p-1 border border-slate-200 overflow-hidden">
                                <Image
                                  src={sp.logo_url}
                                  alt={sp.name}
                                  fill
                                  sizes="48px"
                                  unoptimized={!sp.logo_url.startsWith("/")}
                                  className="object-contain p-1"
                                />
                              </div>
                            ) : (
                              <div className="h-12 w-12 shrink-0 rounded-lg bg-slate-100 flex items-center justify-center font-black text-xs text-slate-500">
                                LOGO
                              </div>
                            )}
                            <div className="min-w-0">
                              <span
                                className={`rounded px-1.5 py-0.5 text-[9px] font-bold uppercase border ${(SPONSOR_TIERS[sp.tier] || SPONSOR_TIERS.gold).badgeClass
                                  }`}
                              >
                                {(SPONSOR_TIERS[sp.tier] || SPONSOR_TIERS.gold).label}
                              </span>
                              <h3 className="font-bold text-sm text-navy-950 truncate mt-0.5">
                                {sp.name}
                              </h3>
                            </div>
                          </div>
                        ))}
                      </div>
                    </div>
                  )}

                  {/* Đối Tác & Đơn Vị Hỗ Trợ */}
                  {(grouped.partner.length > 0 || grouped.supporter.length > 0) && (
                    <div className="space-y-4 pt-4 border-t border-slate-200 max-w-5xl mx-auto">
                      <div className="text-center">
                        <span className="text-xs font-semibold uppercase tracking-wider text-slate-500">
                          Đối Tác Đồng Hành &amp; Đơn Vị Hỗ Trợ
                        </span>
                      </div>
                      <div className="flex flex-wrap items-center justify-center gap-3">
                        {[...grouped.partner, ...grouped.supporter].map((sp) => (
                          <div
                            key={sp.id}
                            className="rounded-lg bg-slate-50 border border-slate-200 px-3.5 py-2 flex items-center gap-2.5 transition hover:bg-slate-100"
                          >
                            {sp.logo_url && (
                              <div className="relative h-6 w-6 rounded bg-white p-0.5 shrink-0 overflow-hidden border border-slate-200">
                                <Image
                                  src={sp.logo_url}
                                  alt=""
                                  fill
                                  sizes="24px"
                                  unoptimized={!sp.logo_url.startsWith("/")}
                                  className="object-contain"
                                />
                              </div>
                            )}
                            <span className="text-xs font-semibold text-slate-700">
                              {sp.name}
                            </span>
                          </div>
                        ))}
                      </div>
                    </div>
                  )}
                </div>
              );
            })()}
          </Reveal>
        </PageContainer>
      </section>

      {/* ===================== CTA + FOOTER TĨNH LẶNG THEO TINH THẦN TÓRSHAVN ===================== */}
      <footer className="relative bg-navy-950 text-slate-100 border-t border-white/10 overflow-hidden">
        <PageContainer variant="broadcast" className="pt-14 sm:pt-20 pb-10">
          <Reveal>
            <div className="rounded-xl border border-white/10 bg-navy-900 p-6 sm:p-10">
              <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-center">
                <div className="lg:col-span-8 space-y-3">
                  <span className="inline-flex items-center gap-2 text-xs font-bold uppercase tracking-[0.22em] text-gold-300">
                    <Award className="h-4 w-4 text-gold-400" aria-hidden="true" />
                    <span>Kết nối đồng hương Gò Nổi tại TP.HCM</span>
                  </span>
                  <h2 className="font-display font-extrabold uppercase leading-[0.92] text-4xl sm:text-5xl lg:text-6xl text-white">
                    Ra sân cùng{" "}
                    <span className="text-gold-400">
                      {totalPlayerCount}+ anh em Gò Nổi
                    </span>
                  </h2>
                  <p className="text-sm sm:text-base text-slate-300 max-w-2xl leading-relaxed">
                    Cánh cửa đội bóng luôn rộng mở chào đón tất cả anh em con em{" "}
                    <strong className="text-white">
                      Điện Quang – Điện Trung – Điện Phong
                    </strong>{" "}
                    đang sinh sống, học tập và làm việc tại TP.HCM.
                  </p>
                </div>

                <div className="lg:col-span-4 flex flex-col sm:flex-row lg:flex-col gap-3">
                  <Button
                    type="button"
                    variant="gold"
                    size="lg"
                    surface="dark"
                    onClick={onOpenLogin}
                    leftIcon={<LogIn className="h-4 w-4" />}
                    className="w-full uppercase tracking-wider"
                  >
                    Đăng nhập thành viên
                  </Button>
                  <a
                    href={fanpageUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex min-h-12 w-full items-center justify-center gap-2 rounded-[10px] border border-white/25 bg-white/5 hover:bg-white/10 hover:border-gold-400/60 px-5 py-2.5 text-sm font-bold uppercase tracking-wider text-white transition ds-focus-dark"
                  >
                    <span>Nhắn tin Fanpage</span>
                    <ArrowUpRight className="h-4 w-4 text-gold-300" aria-hidden="true" />
                  </a>
                </div>
              </div>
            </div>
          </Reveal>

          {/* Hàng Logo Đối Tác Chân Trang */}
          {allSponsors.length > 0 && (
            <div className="mt-10 pt-6 border-t border-white/10">
              <span className="text-[11px] uppercase font-bold tracking-widest text-slate-400 block mb-3 text-center sm:text-left">
                Đơn Vị Đồng Hành Cùng FC HĐH Gò Nổi:
              </span>
              <div className="flex flex-wrap items-center justify-center sm:justify-start gap-2.5">
                {allSponsors.map((sp) => (
                  <div
                    key={sp.id}
                    title={sp.name}
                    className="flex items-center gap-2 rounded-lg border border-white/10 bg-white/5 px-3 py-1.5"
                  >
                    {sp.logo_url && (
                      <div className="relative h-5 w-5 rounded bg-white p-0.5 shrink-0 overflow-hidden">
                        <Image
                          src={sp.logo_url}
                          alt=""
                          fill
                          sizes="20px"
                          unoptimized={!sp.logo_url.startsWith("/")}
                          className="object-contain"
                        />
                      </div>
                    )}
                    <span className="text-xs font-semibold text-slate-200">
                      {sp.name}
                    </span>
                  </div>
                ))}
              </div>
            </div>
          )}

          <div className="mt-8 pt-6 border-t border-white/10 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4 text-xs sm:text-sm text-slate-300">
            <div className="flex items-center gap-3">
              <Image
                src={OFFICIAL_LOGO_URL}
                alt="Logo FC HĐH Gò Nổi"
                width={40}
                height={40}
                className="h-10 w-10 rounded-full object-contain bg-white p-0.5 ring-2 ring-gold-500/70 shrink-0"
              />
              <div>
                <p className="font-bold text-white">
                  FC HĐH Gò Nổi tại TP.HCM • Xã Gò Nổi • TP. Đà Nẵng
                </p>
                <p className="text-xs text-slate-400">
                  Gắn kết con em 3 xã Điện Quang, Điện Trung, Điện Phong cũ
                </p>
              </div>
            </div>
            <span className="text-slate-400 font-semibold">
              © {new Date().getFullYear()} FC HĐH Gò Nổi
            </span>
          </div>
        </PageContainer>
      </footer>
    </>
  );
}
