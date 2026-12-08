"use client";

import React from "react";
import Image from "next/image";
import { ArrowUpRight, LogIn, Menu, X } from "lucide-react";
import { OFFICIAL_LOGO_URL } from "@/types/app";
import { Badge, Button, PageContainer } from "@/components/ui";
import { type GuestNavLink } from "./shared";

export interface GuestHeaderNavProps {
  scrolled: boolean;
  navLinks: GuestNavLink[];
  mobileNavOpen: boolean;
  setMobileNavOpen: React.Dispatch<React.SetStateAction<boolean>>;
  mobileNavRef: React.RefObject<HTMLDivElement | null>;
  mobileNavCloseRef: React.RefObject<HTMLButtonElement | null>;
  mobileNavTitleId: string;
  mobileNavDrawerId: string;
  fanpageUrl: string;
  totalPlayerCount: number;
  go: (id: string) => void;
  onOpenLogin: () => void;
}

export function GuestHeaderNav({
  scrolled,
  navLinks,
  mobileNavOpen,
  setMobileNavOpen,
  mobileNavRef,
  mobileNavCloseRef,
  mobileNavTitleId,
  mobileNavDrawerId,
  fanpageUrl,
  go,
  onOpenLogin,
}: GuestHeaderNavProps) {
  return (
      <header
        className={`fixed inset-x-0 top-0 z-40 transition-all duration-300 ${scrolled
          ? "bg-navy-950/95 backdrop-blur-lg pb-3 pt-[max(0.75rem,env(safe-area-inset-top))] border-b border-gold-500/25 shadow-lg"
          : "bg-gradient-to-b from-navy-950/90 via-navy-950/55 to-transparent pb-4 pt-[max(1rem,env(safe-area-inset-top))]"
          }`}
      >
        <PageContainer variant="broadcast" className="flex items-center justify-between gap-4">
          <button
            type="button"
            onClick={() => go("banner-hero")}
            className="flex items-center gap-3 cursor-pointer group focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus-on-dark rounded-lg"
            aria-label="Về đầu trang"
          >
            <Image
              src={OFFICIAL_LOGO_URL}
              alt="Logo FC HĐH Gò Nổi"
              width={44}
              height={44}
              priority
              className="h-11 w-11 rounded-full object-contain bg-white p-0.5 ring-2 ring-gold-500/80 group-hover:ring-gold-300 transition shadow-md"
            />
            <div className="text-left hidden sm:block">
              <span className="font-display font-extrabold uppercase text-xl sm:text-2xl tracking-wide leading-none text-white block whitespace-nowrap">
                FC HĐH Gò Nổi
              </span>
              <span className="text-[10px] uppercase tracking-[0.2em] text-gold-300 font-bold block mt-0.5 whitespace-nowrap">
                Xã Gò Nổi • TP. Đà Nẵng
              </span>
            </div>
          </button>

          <nav
            aria-label="Điều hướng trang khách"
            className="hidden lg:flex items-center gap-4 xl:gap-6 text-xs uppercase font-bold tracking-[0.08em] xl:tracking-[0.12em] text-slate-200"
          >
            {navLinks.map((l) => (
              <button
                key={l.id}
                type="button"
                onClick={() => go(l.id)}
                className="relative py-1.5 hover:text-gold-300 cursor-pointer inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 transition after:absolute after:inset-x-0 after:bottom-0 after:h-0.5 after:scale-x-0 hover:after:scale-x-100 after:bg-gold-400 after:transition-transform focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus-on-dark rounded"
              >
                <span>{l.label}</span>
              </button>
            ))}
            <a
              href={fanpageUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="hover:text-gold-300 inline-flex items-center gap-1 text-slate-300 whitespace-nowrap shrink-0 transition focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus-on-dark rounded py-1.5"
            >
              Fanpage <ArrowUpRight className="h-3.5 w-3.5" aria-hidden="true" />
            </a>
          </nav>

          <div className="flex items-center gap-2 sm:gap-3 shrink-0">
            <Button
              type="button"
              variant="gold"
              size="sm"
              surface="dark"
              onClick={onOpenLogin}
              leftIcon={<LogIn className="h-4 w-4" />}
              className="inline-flex min-h-11 items-center uppercase tracking-wider md:min-h-10 md:px-4"
            >
              Đăng nhập
            </Button>

            {/* Nút Hamburger mở menu trên Mobile */}
            <button
              type="button"
              onClick={() => setMobileNavOpen((prev) => !prev)}
              aria-label={mobileNavOpen ? "Đóng menu điều hướng" : "Mở menu điều hướng"}
              aria-expanded={mobileNavOpen}
              aria-controls={mobileNavDrawerId}
              className="lg:hidden inline-flex min-h-11 min-w-11 items-center justify-center rounded-xl bg-white/10 hover:bg-white/20 text-white border border-white/15 transition cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus-on-dark"
            >
              {mobileNavOpen ? <X className="h-5 w-5" aria-hidden="true" /> : <Menu className="h-5 w-5" aria-hidden="true" />}
            </button>
          </div>
        </PageContainer>

        {/* ===================== MOBILE NAVIGATION DRAWER ===================== */}
        {mobileNavOpen && (
          <div
            id={mobileNavDrawerId}
            ref={mobileNavRef}
            role="dialog"
            aria-modal="true"
            aria-labelledby={mobileNavTitleId}
            tabIndex={-1}
            className="lg:hidden fixed inset-x-0 top-[60px] sm:top-[68px] bottom-0 bg-navy-950/98 backdrop-blur-xl z-50 overflow-y-auto border-t border-gold-500/30 shadow-2xl p-5 flex flex-col justify-between focus-visible:outline-2 focus-visible:outline-focus-on-dark"
          >
            <div className="space-y-4">
              <div className="flex items-center justify-between gap-2 pb-3 border-b border-white/15">
                <div>
                  <span
                    id={mobileNavTitleId}
                    className="text-[11px] font-black uppercase tracking-[0.22em] text-gold-300 block"
                  >
                    DANH MỤC TRANG CHỦ
                  </span>
                  <span className="text-xs text-slate-300">
                    FC HĐH Gò Nổi tại TP.HCM
                  </span>
                </div>
                <button
                  ref={mobileNavCloseRef}
                  type="button"
                  onClick={() => setMobileNavOpen(false)}
                  aria-label="Đóng menu điều hướng"
                  className="inline-flex min-h-11 min-w-11 items-center justify-center rounded-lg bg-white/10 hover:bg-white/20 text-white border border-white/15 transition cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus-on-dark"
                >
                  <X className="h-5 w-5" aria-hidden="true" />
                </button>
              </div>

              <div className="grid grid-cols-1 gap-2">
                {navLinks.map((l) => {
                  const Icon = l.icon;
                  return (
                    <button
                      key={l.id}
                      type="button"
                      onClick={() => go(l.id)}
                      className="min-h-11 flex items-center justify-between p-3.5 rounded-xl bg-surface-dark hover:bg-navy-600 border border-white/10 text-left transition cursor-pointer group focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus-on-dark"
                    >
                      <div className="flex items-center gap-3">
                        <div className="p-2 rounded-lg bg-navy-950 text-gold-300 border border-gold-500/30">
                          <Icon className="h-4 w-4" aria-hidden="true" />
                        </div>
                        <span className="font-bold text-sm text-white group-hover:text-gold-300 transition">
                          {l.label}
                        </span>
                      </div>
                      {l.badge && (
                        <Badge variant="gold" surface="dark" size="sm">
                          {l.badge}
                        </Badge>
                      )}
                    </button>
                  );
                })}

                <a
                  href={fanpageUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="min-h-11 flex items-center justify-between p-3.5 rounded-xl bg-surface-dark hover:bg-navy-600 border border-white/15 text-left transition group focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus-on-dark"
                >
                  <div className="flex items-center gap-3">
                    <div className="p-2 rounded-lg bg-sky-600 text-white">
                      <ArrowUpRight className="h-4 w-4" aria-hidden="true" />
                    </div>
                    <div>
                      <span className="font-bold text-sm text-white block">
                        Fanpage Facebook Chính Thức
                      </span>
                      <span className="text-[11px] text-slate-300 block">
                        Cập nhật hình ảnh, video &amp; tỉ số trận
                      </span>
                    </div>
                  </div>
                </a>
              </div>
            </div>

            <div className="pt-6 border-t border-white/15 mt-6 space-y-3">
              <Button
                type="button"
                variant="gold"
                size="lg"
                surface="dark"
                onClick={() => {
                  setMobileNavOpen(false);
                  onOpenLogin();
                }}
                leftIcon={<LogIn className="h-4 w-4" />}
                className="w-full uppercase text-xs tracking-wider"
              >
                Đăng Nhập Thành Viên &amp; Ban Quản Lý
              </Button>
              <p className="text-center text-[11px] text-slate-300">
                Xã Gò Nổi • TP. Đà Nẵng (Điện Quang - Điện Trung - Điện Phong cũ)
              </p>
            </div>
          </div>
        )}
      </header>
  );
}
