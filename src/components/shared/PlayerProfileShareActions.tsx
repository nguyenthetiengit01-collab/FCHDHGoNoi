"use client";

import { getPlayerProfilePath } from "@/lib/athleteProfile";
import { useEffect, useRef, useState, type MouseEvent } from "react";
import { Check, Copy, Share2 } from "lucide-react";
import { Button, Input } from "@/components/ui";
import { getPlayerHamlet, getPlayerPositionBadge } from "@/lib/athleteProfile";
import { SITE_NAME } from "@/lib/seo";
import type { Player } from "@/types/app";

interface PlayerProfileShareActionsProps {
  player: Pick<Player, "id" | "full_name" | "jersey_number" | "position" | "hometown" | "notes">;
}

export function PlayerProfileShareActions({ player }: PlayerProfileShareActionsProps) {
  const [copied, setCopied] = useState(false);
  const [manualUrl, setManualUrl] = useState("");
  const [busy, setBusy] = useState(false);
  const manualInputRef = useRef<HTMLInputElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (manualUrl) manualInputRef.current?.focus();
  }, [manualUrl]);

  const run = async (event: MouseEvent<HTMLButtonElement>, share: boolean) => {
    event.stopPropagation();
    if (busy) return;

    triggerRef.current = event.currentTarget;
    const url = new URL(getPlayerProfilePath(player), window.location.origin).href;
    setBusy(true);
    setCopied(false);

    try {
      if (share && typeof navigator.share === "function") {
        try {
          await navigator.share({
            title: `Hồ sơ cầu thủ ${player.full_name}${player.jersey_number == null ? "" : ` #${player.jersey_number}`}`,
            text: `Xem hồ sơ cầu thủ ${player.full_name} (${getPlayerPositionBadge(player).label} • Xã ${getPlayerHamlet(player)}) • ${SITE_NAME}`,
            url,
          });
          setManualUrl("");
          return;
        } catch (error) {
          if (typeof error === "object" && error !== null && "name" in error && error.name === "AbortError") {
            return;
          }
        }
      }

      await navigator.clipboard.writeText(url);
      setManualUrl("");
      setCopied(true);
    } catch {
      setManualUrl(url);
      manualInputRef.current?.focus();
    } finally {
      setBusy(false);
    }
  };

  return (
    <div data-export-ignore="true" role="group" aria-label="Chia sẻ hồ sơ cầu thủ" className="min-w-0 space-y-2">
      <div className="flex flex-wrap gap-1.5">
        <Button
          variant="outline"
          size="sm"
          surface="dark"
          className="min-w-11 px-2.5"
          aria-label={copied ? "Đã sao chép. Sao chép lại liên kết" : "Sao chép liên kết"}
          aria-disabled={busy}
          onClick={(event) => void run(event, false)}
          leftIcon={copied ? <Check className="h-4 w-4 text-emerald-300" /> : <Copy className="h-4 w-4" />}
        >
          {copied ? "Đã sao chép" : "Sao chép"}
        </Button>
        <Button
          variant="primary"
          size="sm"
          surface="dark"
          className="min-w-11 px-2.5"
          aria-disabled={busy}
          onClick={(event) => void run(event, true)}
          leftIcon={<Share2 className="h-4 w-4" />}
        >
          Chia sẻ
        </Button>
      </div>
      <span role="status" className="sr-only">{copied ? "Đã sao chép liên kết hồ sơ." : ""}</span>
      {manualUrl && (
        <div className="w-60 max-w-full space-y-2 rounded-lg border border-white/20 bg-navy-900 p-2.5 text-slate-100">
          <p role="status" className="text-xs">Không thể sao chép tự động. Hãy sao chép liên kết bên dưới.</p>
          <Input
            ref={manualInputRef}
            surface="dark"
            type="text"
            aria-label="Liên kết hồ sơ để sao chép thủ công"
            readOnly
            value={manualUrl}
            className="min-h-11 text-base"
            onFocus={(event) => event.currentTarget.select()}
            onKeyDown={(event) => {
              if (event.key === "Escape") {
                event.stopPropagation();
                setManualUrl("");
                triggerRef.current?.focus();
              }
            }}
          />
          <Button
            size="sm"
            variant="ghost"
            surface="dark"
            onClick={() => {
              setManualUrl("");
              triggerRef.current?.focus();
            }}
          >
            Đóng
          </Button>
        </div>
      )}
    </div>
  );
}
