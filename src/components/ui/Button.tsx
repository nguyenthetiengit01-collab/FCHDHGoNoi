"use client";

import React from "react";
import { Loader2 } from "lucide-react";

export type ButtonVariant =
  | "primary"
  | "secondary"
  | "gold"
  | "outline"
  | "ghost"
  | "danger";

export type ButtonSize = "sm" | "md" | "lg";
export type ButtonSurface = "light" | "dark";

export interface ButtonProps
  extends React.ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: ButtonVariant;
  size?: ButtonSize;
  surface?: ButtonSurface;
  loading?: boolean;
  leftIcon?: React.ReactNode;
  rightIcon?: React.ReactNode;
}

const VARIANT_CLASSES_LIGHT: Record<ButtonVariant, string> = {
  primary:
    "bg-navy-600 text-white border border-navy-600 hover:bg-navy-500 hover:border-navy-500 shadow-sm",
  secondary:
    "bg-slate-100 text-slate-900 border border-slate-200 hover:bg-slate-200/80",
  gold:
    "bg-gold-500 text-ink-primary border border-gold-600 hover:bg-gold-500/90 font-bold shadow-sm",
  outline:
    "bg-white text-slate-800 border border-slate-300 hover:bg-slate-50 hover:border-slate-400",
  ghost:
    "bg-transparent text-slate-700 border border-transparent hover:bg-slate-100 hover:text-slate-900",
  danger:
    "bg-rose-600 text-white border border-rose-600 hover:bg-rose-700 shadow-sm",
};

const VARIANT_CLASSES_DARK: Record<ButtonVariant, string> = {
  primary:
    "bg-navy-600 text-white border border-white/20 hover:bg-navy-500 hover:border-white/30 shadow-sm",
  secondary:
    "bg-white/10 text-slate-100 border border-white/15 hover:bg-white/15",
  gold:
    "bg-gold-500 text-ink-primary border border-gold-400 hover:bg-gold-450 font-bold shadow-sm",
  outline:
    "bg-transparent text-slate-100 border border-white/25 hover:bg-white/10 hover:border-gold-400/60",
  ghost:
    "bg-transparent text-slate-200 border border-transparent hover:bg-white/10 hover:text-white",
  danger:
    "bg-rose-600 text-white border border-rose-500 hover:bg-rose-500 shadow-sm",
};

const SIZE_CLASSES: Record<ButtonSize, string> = {
  sm: "min-h-11 md:min-h-9 px-3 py-1.5 text-xs rounded-lg gap-1.5",
  md: "min-h-11 px-4 py-2 text-sm rounded-[10px] gap-2",
  lg: "min-h-12 px-5 py-2.5 text-base rounded-[10px] gap-2",
};

export const Button = React.forwardRef<HTMLButtonElement, ButtonProps>(
  function Button(
    {
      variant = "primary",
      size = "md",
      surface = "light",
      loading = false,
      disabled,
      leftIcon,
      rightIcon,
      className = "",
      children,
      type = "button",
      ...rest
    },
    ref
  ) {
    const isDisabled = disabled || loading;
    const variantClass =
      surface === "dark"
        ? VARIANT_CLASSES_DARK[variant]
        : VARIANT_CLASSES_LIGHT[variant];
    const focusClass =
      surface === "dark"
        ? "ds-focus-dark"
        : "focus-visible:outline-focus-on-light";

    return (
      <button
        ref={ref}
        type={type}
        disabled={isDisabled}
        aria-busy={loading || undefined}
        className={`inline-flex items-center justify-center font-semibold tracking-tight transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 ${focusClass} disabled:cursor-not-allowed disabled:opacity-55 ${variantClass} ${SIZE_CLASSES[size]} ${className}`}
        {...rest}
      >
        {loading ? (
          <Loader2 className="h-4 w-4 animate-spin shrink-0" aria-hidden="true" />
        ) : (
          leftIcon && (
            <span className="shrink-0" aria-hidden="true">
              {leftIcon}
            </span>
          )
        )}
        {children}
        {!loading && rightIcon && (
          <span className="shrink-0" aria-hidden="true">
            {rightIcon}
          </span>
        )}
      </button>
    );
  }
);

