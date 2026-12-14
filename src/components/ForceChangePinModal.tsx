"use client";

import React, { useEffect, useRef, useState } from "react";
import { useDialogA11y } from "./useDialogA11y";
import { Eye, EyeOff, KeyRound, Loader2, LogOut, ShieldAlert } from "lucide-react";

interface ForceChangePinModalProps {
  isOpen: boolean;
  playerName: string;
  username?: string;
  onSubmit: (oldPin: string, newPin: string) => Promise<{ ok: boolean; error?: string }>;
  onLogout: () => void;
}

export function ForceChangePinModal({
  isOpen,
  playerName,
  username,
  onSubmit,
  onLogout,
}: ForceChangePinModalProps) {
  const [oldPin, setOldPin] = useState("");
  const [newPin, setNewPin] = useState("");
  const [confirmPin, setConfirmPin] = useState("");
  const [showOld, setShowOld] = useState(false);
  const [showNew, setShowNew] = useState(false);
  const [showConfirm, setShowConfirm] = useState(false);
  const [errorMessage, setErrorMessage] = useState("");
  const [isSubmitting, setIsSubmitting] = useState(false);
  const oldPinInputRef = useRef<HTMLInputElement>(null);

  const dialogRef = useRef<HTMLDialogElement>(null);
  const alertRef = useRef<HTMLDivElement>(null);

  useDialogA11y({
    isOpen,
    containerRef: dialogRef,
    initialFocusRef: oldPinInputRef,
    dismissDisabled: true,
    onClose: () => {},
  });

  useEffect(() => {
    if (errorMessage) alertRef.current?.focus();
  }, [errorMessage]);

  if (!isOpen) return null;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isSubmitting) return;
    const cleanOld = oldPin.trim();
    const cleanNew = newPin.trim();
    const cleanConfirm = confirmPin.trim();

    if (!cleanOld) {
      setErrorMessage("Vui lòng nhập mật khẩu / mã PIN hiện tại.");
      return;
    }
    if (cleanNew.length < 6) {
      setErrorMessage("Mật khẩu / mã PIN mới phải có ít nhất 6 ký tự.");
      return;
    }
    if (
      cleanNew === "1234" ||
      cleanNew === "123456" ||
      cleanNew === "000000" ||
      cleanNew === "111111"
    ) {
      setErrorMessage("Không thể sử dụng mật khẩu mặc định hoặc quá đơn giản.");
      return;
    }
    if (cleanNew === cleanOld) {
      setErrorMessage("Vui lòng chọn mã PIN mới khác mã hiện tại.");
      return;
    }
    if (username && cleanNew.toLowerCase() === username.trim().toLowerCase()) {
      setErrorMessage("Mật khẩu mới không được trùng với tên đăng nhập.");
      return;
    }
    if (cleanNew !== cleanConfirm) {
      setErrorMessage("Xác nhận mật khẩu / mã PIN mới chưa khớp.");
      return;
    }

    setShowOld(false);
    setShowNew(false);
    setShowConfirm(false);
    setIsSubmitting(true);
    setErrorMessage("");
    try {
      const result = await onSubmit(cleanOld, cleanNew);
      if (!result.ok) {
        setErrorMessage(
          result.error || "Không thể đổi mật khẩu. Vui lòng kiểm tra lại thông tin."
        );
        return;
      }
      setOldPin("");
      setNewPin("");
      setConfirmPin("");
      setShowOld(false);
      setShowNew(false);
      setShowConfirm(false);
    } catch {
      setErrorMessage("Lỗi kết nối máy chủ khi đổi mật khẩu. Vui lòng thử lại.");
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <dialog
      ref={dialogRef}
      aria-modal="true"
      aria-labelledby="force-change-pin-title"
      aria-describedby="force-change-pin-desc"
      data-testid="force-change-pin-modal"
      className="ds-dialog-sm ds-dialog-dark overflow-y-auto"
    >
      <div className="w-full max-w-md rounded-xl border border-gold-400/30 bg-navy-900 text-slate-100 shadow-2xl overflow-hidden">
        <div className="border-b border-white/10 bg-navy-950/80 px-5 py-4 flex items-start gap-3">
          <div className="p-2.5 rounded-lg bg-amber-500/15 border border-amber-400/30 text-gold-400 shrink-0">
            <ShieldAlert className="h-5 w-5" aria-hidden="true" />
          </div>
          <div className="min-w-0">
            <h2
              id="force-change-pin-title"
              className="text-base sm:text-lg font-extrabold tracking-tight text-white"
            >
              Bắt buộc đổi mật khẩu / mã PIN
            </h2>
            <p
              id="force-change-pin-desc"
              className="mt-1 text-xs sm:text-sm text-slate-300 leading-relaxed"
            >
              Tài khoản <span className="font-bold text-gold-400">{playerName}</span> đang sử dụng mã PIN tạm thời hoặc mặc định. Vui lòng đổi mã PIN mới để tiếp tục sử dụng hệ thống.
            </p>
          </div>
        </div>

        <form onSubmit={handleSubmit} className="p-5 space-y-4">
          {errorMessage && (
            <div
              ref={alertRef}
              tabIndex={-1}
              role="alert"
              className="rounded-lg border border-rose-400/40 bg-rose-950/60 px-3.5 py-2.5 text-xs sm:text-sm font-medium text-rose-200"
            >
              {errorMessage}
            </div>
          )}

          <div>
            <label
              htmlFor="force-old-pin"
              className="block text-xs font-bold uppercase tracking-wider text-slate-300 mb-1.5"
            >
              Mật khẩu / PIN hiện tại
            </label>
            <div className="relative">
              <input
                ref={oldPinInputRef}
                id="force-old-pin"
                name="oldPin"
                type={showOld ? "text" : "password"}
                autoComplete="current-password"
                required
                value={oldPin}
                onChange={(e) => setOldPin(e.target.value)}
                disabled={isSubmitting}
                className="w-full min-h-11 rounded-lg border border-white/15 bg-navy-950/80 px-3.5 pr-11 text-base sm:text-sm text-white placeholder:text-slate-500 focus:border-gold-400 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-gold-400"
                placeholder="Nhập PIN tạm thời hoặc PIN hiện tại"
              />
              <button
                type="button"
                onClick={() => setShowOld((v) => !v)}
                aria-label={showOld ? "Ẩn mật khẩu hiện tại" : "Hiện mật khẩu hiện tại"}
                className="absolute right-0.5 top-1/2 -translate-y-1/2 inline-flex min-h-11 min-w-11 items-center justify-center rounded-md text-slate-400 hover:text-white"
              >
                {showOld ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
              </button>
            </div>
          </div>

          <div>
            <label
              htmlFor="force-new-pin"
              className="block text-xs font-bold uppercase tracking-wider text-slate-300 mb-1.5"
            >
              Mật khẩu / PIN mới
            </label>
            <div className="relative">
              <input
                id="force-new-pin"
                name="newPin"
                type={showNew ? "text" : "password"}
                autoComplete="new-password"
                required
                minLength={6}
                value={newPin}
                onChange={(e) => setNewPin(e.target.value)}
                disabled={isSubmitting}
                className="w-full min-h-11 rounded-lg border border-white/15 bg-navy-950/80 px-3.5 pr-11 text-base sm:text-sm text-white placeholder:text-slate-500 focus:border-gold-400 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-gold-400"
                placeholder="Tối thiểu 6 ký tự"
              />
              <button
                type="button"
                onClick={() => setShowNew((v) => !v)}
                aria-label={showNew ? "Ẩn mật khẩu mới" : "Hiện mật khẩu mới"}
                className="absolute right-0.5 top-1/2 -translate-y-1/2 inline-flex min-h-11 min-w-11 items-center justify-center rounded-md text-slate-400 hover:text-white"
              >
                {showNew ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
              </button>
            </div>
          </div>

          <div>
            <label
              htmlFor="force-confirm-pin"
              className="block text-xs font-bold uppercase tracking-wider text-slate-300 mb-1.5"
            >
              Xác nhận mật khẩu / PIN mới
            </label>
            <div className="relative">
              <input
                id="force-confirm-pin"
                name="confirmPin"
                type={showConfirm ? "text" : "password"}
                autoComplete="new-password"
                required
                minLength={6}
                value={confirmPin}
                onChange={(e) => setConfirmPin(e.target.value)}
                disabled={isSubmitting}
                className="w-full min-h-11 rounded-lg border border-white/15 bg-navy-950/80 px-3.5 pr-11 text-base sm:text-sm text-white placeholder:text-slate-500 focus:border-gold-400 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-gold-400"
                placeholder="Nhập lại mật khẩu / PIN mới"
              />
              <button
                type="button"
                onClick={() => setShowConfirm((v) => !v)}
                aria-label={showConfirm ? "Ẩn xác nhận mật khẩu" : "Hiện xác nhận mật khẩu"}
                className="absolute right-0.5 top-1/2 -translate-y-1/2 inline-flex min-h-11 min-w-11 items-center justify-center rounded-md text-slate-400 hover:text-white"
              >
                {showConfirm ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
              </button>
            </div>
          </div>

          <div className="pt-2 flex flex-col-reverse sm:flex-row sm:items-center sm:justify-between gap-2.5">
            <button
              type="button"
              onClick={onLogout}
              disabled={isSubmitting}
              className="inline-flex items-center justify-center gap-2 min-h-11 px-4 py-2.5 rounded-lg border border-white/15 bg-white/5 hover:bg-white/10 text-xs sm:text-sm font-semibold text-slate-200 transition cursor-pointer disabled:opacity-50"
            >
              <LogOut className="h-4 w-4" aria-hidden="true" />
              <span>Đăng xuất</span>
            </button>

            <button
              type="submit"
              disabled={isSubmitting}
              className="inline-flex items-center justify-center gap-2 min-h-11 px-5 py-2.5 rounded-lg bg-gold-400 hover:bg-gold-300 text-navy-950 text-xs sm:text-sm font-extrabold uppercase tracking-wider shadow-lg transition cursor-pointer disabled:opacity-60"
            >
              {isSubmitting ? (
                <>
                  <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                  <span>Đang cập nhật...</span>
                </>
              ) : (
                <>
                  <KeyRound className="h-4 w-4" aria-hidden="true" />
                  <span>Đổi mã PIN &amp; Tiếp tục</span>
                </>
              )}
            </button>
          </div>
        </form>
      </div>
    </dialog>
  );
}
