"use client";

import { useRef } from "react";
import { BellRing, CalendarDays, Check, MapPin, X } from "lucide-react";
import { formatDateVN } from "@/lib/format";
import type { MatchRecord, RsvpStatus } from "@/types/app";
import { Button } from "../ui";

export type PlayerRsvpChoice = "registered" | "absent_notice";

export interface PlayerRsvpState {
  selectedMatchId: number | null;
  onSelectMatch: (matchId: number) => void;
  onRespond: (matchId: number, choice: PlayerRsvpChoice) => void;
  request: {
    matchId: number;
    choice: PlayerRsvpChoice;
    error?: string;
  } | null;
}

interface PlayerRsvpCardProps {
  match: MatchRecord;
  matches: MatchRecord[];
  status?: RsvpStatus;
  rsvp: PlayerRsvpState;
  disabled: boolean;
  canRespond?: boolean;
}

export function PlayerRsvpCard({
  match,
  matches,
  status = "none",
  rsvp,
  disabled,
  canRespond = true,
}: PlayerRsvpCardProps) {
  const goingRef = useRef<HTMLButtonElement>(null);
  const absentRef = useRef<HTMLButtonElement>(null);
  const request = rsvp.request?.matchId === match.id ? rsvp.request : null;
  const savedStatus = status === "registered"
    ? "Đã đăng ký có mặt"
    : status === "absent_notice" ? "Đã báo vắng" : "Chưa phản hồi";

  return (
    <section aria-label="Điểm danh trước trận" className="space-y-4 rounded-xl border border-white/10 border-l-4 border-l-gold-500 bg-navy-950 p-4 text-slate-100 sm:p-5">
      <div className="flex items-center gap-2 text-xs uppercase tracking-wider font-bold text-gold-300">
        <BellRing className="h-4 w-4 shrink-0" aria-hidden="true" />
        Điểm danh trước trận
      </div>

      {matches.length > 1 && (
        <div role="group" aria-label="Chọn trận điểm danh" className="flex flex-wrap gap-2">
          {matches.map((option) => (
            <Button
              key={option.id}
              surface="dark"
              size="sm"
              className="max-w-full min-w-11 whitespace-normal break-words text-left aria-disabled:cursor-not-allowed aria-disabled:opacity-60"
              variant={option.id === match.id ? "gold" : "outline"}
              aria-pressed={option.id === match.id}
              aria-disabled={disabled}
              onClick={() => {
                if (!disabled) rsvp.onSelectMatch(option.id);
              }}
            >
              {option.label} · {formatDateVN(option.match_date)}
            </Button>
          ))}
        </div>
      )}

      <div className="space-y-2">
        <h3 className="break-words font-display text-2xl sm:text-3xl font-extrabold text-white">{match.label}</h3>
        <div className="flex flex-col sm:flex-row sm:flex-wrap sm:items-center gap-x-5 gap-y-2 text-sm text-slate-200">
          <span className="inline-flex items-center gap-2 tabular-nums">
            <CalendarDays className="h-4 w-4 shrink-0 text-gold-300" aria-hidden="true" />
            <strong className="text-xl text-gold-300">{match.kickoff_time}</strong>
            {formatDateVN(match.match_date)}
          </span>
          <span className="inline-flex min-w-0 items-center gap-2">
            <MapPin className="h-4 w-4 shrink-0 text-gold-300" aria-hidden="true" />
            <span className="break-words">{match.venue}</span>
          </span>
          {match.opponent && <span className="break-words">Đối thủ: {match.opponent}</span>}
        </div>
      </div>

      {canRespond && (
        <div className="space-y-2 border-t border-white/15 pt-3">
          <p role="status" className="text-sm text-slate-200">
            Phản hồi đã lưu: <strong className={status === "registered" ? "text-emerald-300" : status === "absent_notice" ? "text-rose-300" : "text-white"}>{savedStatus}</strong>
            {request && !request.error && <span className="ml-2 text-gold-300">Đang lưu…</span>}
          </p>
          <div className="grid grid-cols-2 gap-2 sm:max-w-sm">
            <Button
              surface="dark"
              ref={goingRef}
              className="aria-disabled:cursor-not-allowed aria-disabled:opacity-60"
              variant={status === "registered" ? "gold" : "outline"}
              aria-pressed={status === "registered"}
              aria-disabled={disabled}
              leftIcon={<Check className="h-4 w-4" />}
              onClick={() => {
                if (!disabled) rsvp.onRespond(match.id, "registered");
              }}
            >
              Có mặt
            </Button>
            <Button
              surface="dark"
              ref={absentRef}
              className="aria-disabled:cursor-not-allowed aria-disabled:opacity-60"
              variant={status === "absent_notice" ? "gold" : "outline"}
              aria-pressed={status === "absent_notice"}
              aria-disabled={disabled}
              leftIcon={<X className="h-4 w-4" />}
              onClick={() => {
                if (!disabled) rsvp.onRespond(match.id, "absent_notice");
              }}
            >
              Báo vắng
            </Button>
          </div>

          {request?.error && (
            <div className="flex flex-wrap items-center gap-2 rounded-lg border border-rose-400/60 bg-rose-950 p-2 text-sm text-rose-100">
              <p role="alert">{request.error}</p>
              <Button
                surface="dark"
                variant="outline"
                size="sm"
                aria-disabled={disabled}
                onClick={() => {
                  if (disabled) return;
                  const focusTarget = request.choice === "registered" ? goingRef : absentRef;
                  focusTarget.current?.focus();
                  rsvp.onRespond(match.id, request.choice);
                }}
              >
                Thử lại
              </Button>
            </div>
          )}
        </div>
      )}
    </section>
  );
}
