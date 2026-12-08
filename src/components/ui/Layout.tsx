"use client";

import React from "react";

export type LayoutVariant = "workspace" | "broadcast";
export type LayoutSurface = "light" | "dark";

export interface PageContainerProps extends React.HTMLAttributes<HTMLElement> {
  variant?: LayoutVariant;
  as?: "div" | "main" | "section";
}

const CONTAINER_CLASSES: Record<LayoutVariant, string> = {
  workspace: "mx-auto w-full max-w-7xl px-3 sm:px-6",
  broadcast: "mx-auto w-full max-w-[1600px] px-5 sm:px-10 lg:px-16",
};

export function PageContainer({
  variant = "workspace",
  as: Component = "div",
  className = "",
  children,
  ...rest
}: PageContainerProps) {
  return (
    <Component
      className={`${CONTAINER_CLASSES[variant]} ${className}`}
      {...rest}
    >
      {children}
    </Component>
  );
}

export interface SectionHeaderProps extends React.HTMLAttributes<HTMLDivElement> {
  eyebrow?: string;
  title: string;
  description?: string;
  actions?: React.ReactNode;
  surface?: LayoutSurface;
  headingAs?: "h1" | "h2" | "h3";
  displayFont?: boolean;
}

export function SectionHeader({
  eyebrow,
  title,
  description,
  actions,
  surface = "light",
  headingAs: Heading = "h2",
  displayFont = false,
  className = "",
  ...rest
}: SectionHeaderProps) {
  const isDark = surface === "dark";
  const headingScale =
    Heading === "h1"
      ? "text-xl sm:text-3xl font-extrabold"
      : Heading === "h2"
        ? "text-lg sm:text-2xl font-bold"
        : "text-base sm:text-lg font-bold";

  return (
    <div
      className={`flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between ${className}`}
      {...rest}
    >
      <div className="min-w-0 space-y-1">
        {eyebrow && (
          <p
            className={`text-xs font-bold uppercase tracking-widest ${
              isDark ? "text-gold-300" : "text-navy-600"
            }`}
          >
            {eyebrow}
          </p>
        )}
        <Heading
          className={`tracking-tight ${headingScale} ${
            displayFont ? "font-display uppercase" : ""
          } ${isDark ? "text-ink-on-dark" : "text-ink-primary"}`}
        >
          {title}
        </Heading>
        {description && (
          <p
            className={`max-w-2xl text-xs sm:text-sm leading-relaxed ${
              isDark ? "text-slate-300" : "text-ink-secondary"
            }`}
          >
            {description}
          </p>
        )}
      </div>
      {actions && (
        <div className="flex flex-wrap items-center gap-2 shrink-0">
          {actions}
        </div>
      )}
    </div>
  );
}

export interface ToolbarProps extends React.HTMLAttributes<HTMLDivElement> {
  surface?: LayoutSurface;
}

export function Toolbar({
  surface = "light",
  className = "",
  children,
  ...rest
}: ToolbarProps) {
  const isDark = surface === "dark";
  return (
    <div
      className={`flex flex-wrap items-center justify-between gap-2.5 rounded-xl border p-3 sm:p-3.5 ${
        isDark
          ? "border-white/10 bg-surface-dark text-ink-on-dark"
          : "border-slate-200 bg-white text-ink-primary shadow-xs"
      } ${className}`}
      {...rest}
    >
      {children}
    </div>
  );
}

export interface FilterBarProps extends React.HTMLAttributes<HTMLDivElement> {
  surface?: LayoutSurface;
}

export function FilterBar({
  surface = "light",
  className = "",
  children,
  ...rest
}: FilterBarProps) {
  const isDark = surface === "dark";
  return (
    <div
      className={`flex flex-wrap items-end gap-3 rounded-xl border p-3 sm:p-4 ${
        isDark
          ? "border-white/10 bg-surface-dark-elevated/80 text-ink-on-dark"
          : "border-slate-200 bg-slate-50/90 text-ink-primary"
      } ${className}`}
      {...rest}
    >
      {children}
    </div>
  );
}
