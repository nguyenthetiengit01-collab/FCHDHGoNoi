"use client";

import React from "react";

interface CardProps extends React.HTMLAttributes<HTMLDivElement> {
  padded?: boolean;
  tone?: "default" | "navy" | "subtle";
}

const TONE_CLASSES: Record<NonNullable<CardProps["tone"]>, string> = {
  default: "bg-white border border-slate-200/90 text-slate-900 shadow-xs",
  navy: "bg-navy-600 border border-navy-500 text-white shadow-sm",
  subtle: "bg-slate-50/90 border border-slate-200 text-slate-900",
};

export function Card({
  padded = true,
  tone = "default",
  className = "",
  children,
  ...rest
}: CardProps) {
  return (
    <div
      className={`rounded-xl ${TONE_CLASSES[tone]} ${padded ? "p-4 sm:p-5" : ""} ${className}`}
      {...rest}
    >
      {children}
    </div>
  );
}

interface CardHeaderProps extends React.HTMLAttributes<HTMLDivElement> {
  surface?: "light" | "dark";
}

export function CardHeader({
  surface = "light",
  className = "",
  children,
  ...rest
}: CardHeaderProps) {
  const borderClass =
    surface === "dark" ? "border-white/15" : "border-slate-200/80";
  return (
    <div
      className={`flex flex-wrap items-start justify-between gap-3 pb-3 border-b ${borderClass} ${className}`}
      {...rest}
    >
      {children}
    </div>
  );
}

interface CardTitleProps extends React.HTMLAttributes<HTMLHeadingElement> {
  surface?: "light" | "dark";
}

export function CardTitle({
  surface = "light",
  className = "",
  children,
  ...rest
}: CardTitleProps) {
  const textClass =
    surface === "dark" ? "text-ink-on-dark" : "text-ink-primary";
  return (
    <h3
      className={`text-base sm:text-lg font-bold tracking-tight ${textClass} ${className}`}
      {...rest}
    >
      {children}
    </h3>
  );
}

interface StatCardProps {
  label: string;
  value: string | number;
  hint?: string;
  icon?: React.ReactNode;
  accent?: "navy" | "emerald" | "rose" | "amber" | "gold" | "sky";
  surface?: "light" | "dark";
  className?: string;
}

const ACCENT_MAP: Record<
  NonNullable<StatCardProps["accent"]>,
  { border: string; iconBg: string; valueText: string }
> = {
  navy: {
    border: "border-l-4 border-l-navy-600",
    iconBg: "bg-navy-600/10 text-navy-600",
    valueText: "text-ink-primary",
  },
  emerald: {
    border: "border-l-4 border-l-emerald-600",
    iconBg: "bg-emerald-50 text-emerald-700",
    valueText: "text-emerald-700",
  },
  rose: {
    border: "border-l-4 border-l-rose-600",
    iconBg: "bg-rose-50 text-rose-700",
    valueText: "text-rose-700",
  },
  amber: {
    border: "border-l-4 border-l-amber-500",
    iconBg: "bg-amber-50 text-amber-700",
    valueText: "text-amber-700",
  },
  gold: {
    border: "border-l-4 border-l-gold-500",
    iconBg: "bg-amber-50 text-gold-700",
    valueText: "text-ink-primary",
  },
  sky: {
    border: "border-l-4 border-l-sky-600",
    iconBg: "bg-sky-50 text-sky-700",
    valueText: "text-sky-700",
  },
};

export function StatCard({
  label,
  value,
  hint,
  icon,
  accent = "navy",
  surface = "light",
  className = "",
}: StatCardProps) {
  const styles = ACCENT_MAP[accent];
  const isDark = surface === "dark";
  const shellClass = isDark
    ? "bg-surface-dark border border-white/10 text-ink-on-dark shadow-sm"
    : "bg-white border border-slate-200/90 shadow-xs";
  const labelClass = isDark ? "text-ink-on-dark-muted" : "text-slate-500";
  const hintClass = isDark ? "text-slate-300" : "text-slate-500";
  const valueClass = isDark
    ? accent === "gold"
      ? "text-gold-300"
      : accent === "emerald"
        ? "text-emerald-400"
        : accent === "rose"
          ? "text-rose-300"
          : accent === "amber"
            ? "text-amber-300"
            : accent === "sky"
              ? "text-sky-300"
              : "text-white"
    : styles.valueText;
  const iconClass = isDark ? "bg-white/10 text-gold-300" : styles.iconBg;

  return (
    <div className={`rounded-xl p-4 ${shellClass} ${styles.border} ${className}`}>
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0">
          <p className={`text-xs font-semibold uppercase tracking-wider ${labelClass}`}>
            {label}
          </p>
          <p
            className={`mt-1.5 text-xl sm:text-2xl font-extrabold tracking-tight tabular-nums ${valueClass}`}
          >
            {value}
          </p>
          {hint && (
            <p className={`mt-1 text-xs leading-snug ${hintClass}`}>{hint}</p>
          )}
        </div>
        {icon && (
          <div
            className={`inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-lg ${iconClass}`}
            aria-hidden="true"
          >
            {icon}
          </div>
        )}
      </div>
    </div>
  );
}

