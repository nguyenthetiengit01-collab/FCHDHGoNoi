"use client";

import React from "react";
import { AlertCircle, AlertTriangle, CheckCircle2, Info, X } from "lucide-react";

export type ToastVariant = "success" | "error" | "warning" | "info";

export interface ToastProps {
  message: string;
  variant?: ToastVariant;
  onClose: () => void;
  className?: string;
}

const TOAST_STYLES: Record<
  ToastVariant,
  { container: string; icon: React.ReactNode; assertive: boolean }
> = {
  success: {
    container: "bg-navy-800 text-white border-gold-500",
    icon: <CheckCircle2 className="h-4 w-4 text-gold-400 shrink-0" aria-hidden="true" />,
    assertive: false,
  },
  info: {
    container: "bg-navy-800 text-white border-sky-400",
    icon: <Info className="h-4 w-4 text-sky-300 shrink-0" aria-hidden="true" />,
    assertive: false,
  },
  warning: {
    container: "bg-amber-950 text-amber-50 border-amber-400",
    icon: <AlertTriangle className="h-4 w-4 text-amber-300 shrink-0" aria-hidden="true" />,
    assertive: true,
  },
  error: {
    container: "bg-rose-950 text-rose-50 border-rose-400",
    icon: <AlertCircle className="h-4 w-4 text-rose-300 shrink-0" aria-hidden="true" />,
    assertive: true,
  },
};

export function Toast({
  message,
  variant = "success",
  onClose,
  className = "",
}: ToastProps) {
  const style = TOAST_STYLES[variant];
  const isError = style.assertive;

  return (
    <div
      role={isError ? "alert" : "status"}
      aria-live={isError ? "assertive" : "polite"}
      aria-atomic="true"
      className={`fixed bottom-20 md:bottom-6 right-4 z-50 rounded-xl px-4 py-2.5 text-sm font-bold shadow-lg border flex items-center gap-2.5 max-w-md ${style.container} ${className}`}
    >
      {style.icon}
      <span className="flex-1">{message}</span>
      <button
        type="button"
        onClick={onClose}
        aria-label="Đóng thông báo"
        className="inline-flex min-h-11 min-w-11 items-center justify-center rounded-lg hover:bg-white/15 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus-on-dark shrink-0"
      >
        <X className="h-4 w-4" aria-hidden="true" />
      </button>
    </div>
  );
}
