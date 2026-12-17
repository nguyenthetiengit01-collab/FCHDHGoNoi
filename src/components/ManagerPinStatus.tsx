"use client";

import { useEffect, useState } from "react";
import { ChevronDown, RefreshCw, ShieldCheck } from "lucide-react";
import type { Player } from "@/types/app";

const states = {
  pending: ["Cần đổi PIN", "bg-amber-100 text-amber-900"],
  review: ["Cần kiểm tra", "bg-rose-100 text-rose-900"],
  changed: ["Đã đổi PIN", "bg-emerald-100 text-emerald-900"],
  clear: ["Không bắt buộc", "bg-slate-100 text-slate-700"],
  inactive: ["Ngừng hoạt động", "bg-slate-100 text-slate-700"],
} as const;
type State = keyof typeof states;
type Entry = { id: number; state: State; changedAt: string | null };
const order = Object.keys(states) as State[];
const clock = new Intl.DateTimeFormat("vi-VN", {
  timeZone: "Asia/Ho_Chi_Minh", dateStyle: "short", timeStyle: "short",
});
const normalize = (s: string) => s.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").replaceAll("đ", "d");

export function ManagerPinStatus({ players }: { players: Player[] }) {
  const [open, setOpen] = useState(false);
  return (
    <details className="group overflow-hidden rounded-xl border border-slate-200 bg-white print:hidden"
      onToggle={e => setOpen(e.currentTarget.open)}>
      <summary className="flex cursor-pointer list-none items-center gap-3 bg-[#081a33] px-4 py-3.5 font-bold text-white focus-visible:outline-2 focus-visible:-outline-offset-4 focus-visible:outline-yellow-300">
        <ShieldCheck aria-hidden className="size-5 text-[#fde047]" />
        Theo dõi đổi PIN
        <ChevronDown aria-hidden className="ml-auto size-5 group-open:rotate-180" />
      </summary>
      {open && <PinList players={players} />}
    </details>
  );
}

function PinList({ players }: { players: Player[] }) {
  const [filter, setFilter] = useState<State | "all">("all");
  const [query, setQuery] = useState("");
  const [snapshot, setSnapshot] = useState<{ entries: Entry[]; time: Date } | null>(null);
  const [error, setError] = useState("");
  const [version, setVersion] = useState(0);
  useEffect(() => {
    let controller: AbortController | undefined;
    async function refresh() {
      controller?.abort();
      const request = new AbortController();
      controller = request;
      setError("");
      try {
        const response = await fetch("/api/manager/pin-status", {
          cache: "no-store", signal: request.signal,
        });
        if (!response.ok) throw new Error(String(response.status));
        const { members } = await response.json();
        if (!request.signal.aborted) setSnapshot({ entries: members, time: new Date() });
      } catch (e) {
        if (request.signal.aborted) return;
        setSnapshot(null);
        setError(e instanceof Error && ["401", "403"].includes(e.message)
          ? "Cần đăng nhập lại bằng tài khoản Ban Quản Lý."
          : "Không tải được trạng thái PIN. Kiểm tra kết nối và thử lại.");
      }
    }
    const visible = () => {
      if (document.visibilityState === "visible") void refresh();
      else { controller?.abort(); setSnapshot(null); }
    };
    visible();
    document.addEventListener("visibilitychange", visible);
    return () => { controller?.abort(); document.removeEventListener("visibilitychange", visible); };
  }, [players, version]);

  const byId = new Map(snapshot?.entries.map(e => [e.id, e]));
  const rows = players.map(player => ({ player, entry: byId.get(player.id) }))
    .filter((r): r is { player: Player; entry: Entry } => Boolean(r.entry))
    .sort((a,b) => order.indexOf(a.entry.state) - order.indexOf(b.entry.state)
      || a.player.full_name.localeCompare(b.player.full_name, "vi"));
  const term = normalize(query.trim());
  const shown = rows.filter(({ player, entry }) => (filter === "all" || filter === entry.state)
    && normalize(player.full_name + " #" + (player.jersey_number ?? "")).includes(term));
  return (
    <section aria-label="Trạng thái đổi PIN" className="space-y-3 p-3 text-sm text-slate-800 sm:p-5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p role="status">{error || (snapshot ? "Cập nhật " + clock.format(snapshot.time) + " · giờ Việt Nam" : "Đang tải…")}</p>
        <button type="button" className="flex min-h-11 items-center gap-2 rounded-lg border border-slate-300 px-3 font-semibold hover:bg-slate-50"
          onClick={() => { setSnapshot(null); setVersion(v => v+1); }}>
          <RefreshCw aria-hidden className="size-4" /> Làm mới
        </button>
      </div>
      {snapshot && <>
        <div role="group" aria-label="Lọc trạng thái PIN" className="flex flex-wrap gap-2">
          {(["all" as const, ...order]).map(key => {
            const count = key === "all" ? rows.length : rows.filter(r => r.entry.state === key).length;
            if (!count && key !== filter && ["inactive","review"].includes(key)) return null;
            return <button type="button" key={key} aria-pressed={filter === key} onClick={() => setFilter(key)}
              className="min-h-11 rounded-lg border border-slate-300 px-3 text-xs font-bold aria-pressed:border-[#0b2447] aria-pressed:bg-[#0b2447] aria-pressed:text-white">
              {key === "all" ? "Tất cả" : states[key][0]} · {count}
            </button>;
          })}
        </div>
        <input type="search" aria-label="Tìm thành viên theo tên hoặc số áo" placeholder="Tìm theo tên hoặc số áo"
          className="min-h-11 w-full rounded-lg border border-slate-300 bg-white px-3 text-base text-slate-900"
          value={query} onChange={e => setQuery(e.target.value)} />
        {(rows.length !== players.length || rows.length !== snapshot.entries.length) &&
          <p role="alert">Danh sách đội đã thay đổi. Tải lại trang để đồng bộ hồ sơ.</p>}
        <p className="text-xs leading-5 text-slate-600">“Đã đổi PIN” cần có nhật ký tự đổi mã. “Không bắt buộc” nghĩa là chưa có nhật ký khớp và tài khoản không bị yêu cầu đổi. Danh sách không xác nhận việc đã giao mã.</p>
        <ul className="max-h-96 divide-y divide-slate-200 overflow-y-auto" aria-label="Danh sách trạng thái PIN" tabIndex={0}>
          {shown.map(({player,entry}) => <li key={player.id} className="flex flex-wrap items-center justify-between gap-2 py-3 pr-1">
            <span className="min-w-0 break-words font-semibold">{player.jersey_number != null && <span className="mr-2 text-slate-500">#{player.jersey_number}</span>}{player.full_name}</span>
            <span className="flex flex-wrap items-center gap-2 text-xs">
              {entry.state === "changed" && entry.changedAt && <time dateTime={entry.changedAt}>{clock.format(new Date(entry.changedAt))}</time>}
              <span className={"rounded-lg px-2.5 py-1.5 font-bold "+states[entry.state][1]}>{states[entry.state][0]}</span>
            </span>
          </li>)}
        </ul>
        {!shown.length && <p>Không có thành viên phù hợp.</p>}
      </>}
    </section>
  );
}
