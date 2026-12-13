"use client";

import { useRef } from "react";
import type { MatchAttendance, Player } from "@/types/app";
import { Badge, Button, PositionBadge } from "../ui";

export type TeamRsvpChoice = "registered" | "absent_notice" | "none";

export interface TeamRsvpRequest {
  choice: TeamRsvpChoice;
  error?: string;
}

interface TeamRsvpRowProps {
  player: Player;
  attendance?: MatchAttendance;
  isMe: boolean;
  canRespond: boolean;
  disabled: boolean;
  request?: TeamRsvpRequest;
  onRespond: (choice: TeamRsvpChoice) => void;
}

export function TeamRsvpRow({
  player,
  attendance,
  isMe,
  canRespond,
  disabled,
  request,
  onRespond,
}: TeamRsvpRowProps) {
  const goingRef = useRef<HTMLButtonElement>(null);
  const absentRef = useRef<HTMLButtonElement>(null);
  const going = attendance?.rsvp_status === "registered";
  const absent = attendance?.rsvp_status === "absent_notice";
  const status = going ? "Đã đăng ký có mặt" : absent ? "Đã báo vắng" : "Chưa phản hồi";

  return (
    <li
      aria-label={player.full_name}
      className={"min-w-0 space-y-2.5 rounded-xl border p-3 " + (isMe ? "border-gold-600 bg-amber-50/70" : "border-slate-200 bg-white")}
    >
      <div className="flex min-w-0 flex-wrap items-start justify-between gap-x-3 gap-y-2">
        <div className="flex min-w-0 flex-1 items-start gap-2.5">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img
            src={player.avatar_url || "/uploads/avatars/member-1.jpg"}
            alt=""
            loading="lazy"
            className="h-10 w-10 shrink-0 rounded-lg border border-slate-200 object-cover object-top"
          />
          <div className="min-w-0 space-y-1">
            <p className="break-words text-sm font-bold text-ink-primary">{player.full_name}</p>
            <div className="flex flex-wrap items-center gap-1.5 text-xs text-slate-700">
              <span className="font-bold tabular-nums">#{player.jersey_number ?? "-"}</span>
              {player.short_name && <span className="break-words">{player.short_name}</span>}
              <PositionBadge position={player.position} />
              {isMe && <Badge variant="gold">Bạn</Badge>}
              {attendance?.attended === 1 && <Badge variant="info">Đã ra sân</Badge>}
              {attendance?.paid === 1 && <Badge variant="success">Đã nộp quỹ</Badge>}
              {attendance?.attended === 1 && attendance.paid !== 1 && <Badge variant="warning">Chưa nộp</Badge>}
            </div>
          </div>
        </div>

        {canRespond && (
          <div className="grid w-full grid-cols-2 gap-2 lg:flex lg:w-auto lg:flex-wrap">
            <Button
              ref={goingRef}
              size="sm"
              variant={going ? "primary" : "outline"}
              className="aria-disabled:cursor-not-allowed aria-disabled:opacity-60"
              aria-disabled={disabled || undefined}
              aria-pressed={going}
              aria-label={"Điểm danh Có mặt cho " + player.full_name}
              onClick={() => {
                if (!disabled) onRespond(going ? "none" : "registered");
              }}
            >
              Có mặt
            </Button>
            <Button
              ref={absentRef}
              size="sm"
              variant={absent ? "primary" : "outline"}
              className="aria-disabled:cursor-not-allowed aria-disabled:opacity-60"
              aria-disabled={disabled || undefined}
              aria-pressed={absent}
              aria-label={"Báo vắng cho " + player.full_name}
              onClick={() => {
                if (!disabled) onRespond(absent ? "none" : "absent_notice");
              }}
            >
              Báo vắng
            </Button>
          </div>
        )}
      </div>

      <p role={canRespond ? "status" : undefined} className="flex flex-wrap gap-x-2 text-xs text-slate-700">
        <span>Phản hồi trước trận: <strong className="text-ink-primary">{status}</strong></span>
        {request && !request.error && <span>Đang lưu…</span>}
      </p>
      {canRespond && request?.error && (
        <div className="flex flex-wrap items-center gap-2 rounded-lg border border-rose-300 bg-rose-50 p-2 text-sm text-rose-900">
          <p role="alert">{request.error}</p>
          <Button
            size="sm"
            variant="outline"
            className="aria-disabled:cursor-not-allowed aria-disabled:opacity-60"
            aria-disabled={disabled || undefined}
            onClick={() => {
              if (disabled) return;
              const useAbsent = request.choice === "absent_notice" || (request.choice === "none" && absent);
              (useAbsent ? absentRef : goingRef).current?.focus();
              onRespond(request.choice);
            }}
          >
            Thử lại
          </Button>
        </div>
      )}
    </li>
  );
}
