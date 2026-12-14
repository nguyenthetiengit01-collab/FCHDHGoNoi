"use client";

import React, { useId, useRef } from "react";
import { X } from "lucide-react";
import { useDialogA11y } from "./useDialogA11y";

export type ModalDialogSize = "sm" | "md" | "lg" | "xl";

interface ModalDialogProps {
  isOpen: boolean;
  onClose: () => void;
  dismissDisabled?: boolean;
  title: string;
  subtitle?: string;
  size?: ModalDialogSize;
  surface?: "light" | "dark";
  children: React.ReactNode;
}

const SIZE_DIALOG_CLASS: Record<ModalDialogSize, string> = {
  sm: "ds-dialog-sm",
  md: "",
  lg: "ds-dialog-lg",
  xl: "ds-dialog-xl",
};

export function ModalDialog({
  isOpen,
  onClose,
  dismissDisabled = false,
  title,
  subtitle,
  size = "md",
  surface = "light",
  children,
}: ModalDialogProps) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  const pressedOutsideRef = useRef(false);
  const isDark = surface === "dark";
  const dialogClasses = [
    SIZE_DIALOG_CLASS[size],
    isDark ? "ds-dialog-dark" : "",
  ]
    .filter(Boolean)
    .join(" ");

  useDialogA11y({
    isOpen,
    onClose,
    dismissDisabled,
    containerRef: dialogRef,
  });

  const isOutsideDialog = (
    e: React.PointerEvent<HTMLDialogElement>,
    dialog: HTMLDialogElement
  ) => {
    const r = dialog.getBoundingClientRect();
    return (
      e.clientX < r.left ||
      e.clientX > r.right ||
      e.clientY < r.top ||
      e.clientY > r.bottom
    );
  };

  return (
    <dialog
      ref={dialogRef}
      aria-labelledby={titleId}
      className={dialogClasses || undefined}
      {...({ closedby: dismissDisabled ? "none" : "any" } as React.DialogHTMLAttributes<HTMLDialogElement>)}
      onPointerDown={(e) => {
        if (dialogRef.current) {
          pressedOutsideRef.current = isOutsideDialog(e, dialogRef.current);
        }
      }}
      onPointerUp={(e) => {
        if (
          !dismissDisabled &&
          dialogRef.current &&
          pressedOutsideRef.current &&
          isOutsideDialog(e, dialogRef.current)
        ) {
          dialogRef.current.close();
        }
        pressedOutsideRef.current = false;
      }}
    >
      <div className="flex flex-col max-h-[calc(100dvh-2rem)]">
        <div
          className={`flex items-start justify-between gap-4 border-b px-5 py-4 ${
            isDark
              ? "border-white/15 bg-navy-900/90"
              : "border-slate-200 bg-slate-50/80"
          }`}
        >
          <div>
            <h2
              id={titleId}
              className={`text-lg font-bold ${
                isDark ? "text-ink-on-dark" : "text-slate-900"
              }`}
            >
              {title}
            </h2>
            {subtitle && (
              <p
                className={`text-sm mt-0.5 ${
                  isDark ? "text-slate-300" : "text-slate-600"
                }`}
              >
                {subtitle}
              </p>
            )}
          </div>
          <button
            type="button"
            onClick={() => (dialogRef.current?.open ? dialogRef.current.close() : onClose())}
            aria-label="Đóng hộp thoại"
            disabled={dismissDisabled}
            className={`inline-flex min-h-11 min-w-11 shrink-0 items-center justify-center rounded-lg focus-visible:outline-2 focus-visible:outline-offset-2 ${
              isDark
                ? "text-slate-300 hover:bg-white/10 hover:text-white ds-focus-dark"
                : "text-slate-500 hover:bg-slate-200/70 hover:text-slate-900 focus-visible:outline-focus-on-light"
            }`}
          >
            <X className="h-5 w-5" />
          </button>
        </div>
        <div className="overflow-y-auto p-5">{children}</div>
      </div>
    </dialog>
  );
}

