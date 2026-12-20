"use client";

import { useEffect, useRef, useState } from "react";
import { Download, Share2, X } from "lucide-react";
import { buildAthleteCardFilename, downloadBlob } from "@/lib/exportImage";
import type { CardDetails } from "@/lib/athleteCardPng";

type Props = { card: CardDetails; portrait: string; avatar: string; compact: boolean };

export function AthleteCardExport({ card, portrait, avatar, compact }: Props) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [open, setOpen] = useState(false);
  const [avatarMode, setAvatarMode] = useState(false);
  const [cover, setCover] = useState(false);
  const [retry, setRetry] = useState(0);
  const [error, setError] = useState(false);
  const [message, setMessage] = useState("");
  const [preview, setPreview] = useState<{ file: File; url: string; canShare: boolean }>();
  const src = avatarMode ? avatar : portrait;
  const filename = buildAthleteCardFilename(card.name, card.number);

  useEffect(() => {
    if (!open) return;
    const modal = dialog.current!;
    modal.showModal();
    return () => modal.close();
  }, [open]);

  useEffect(() => {
    if (!open) return;
    let active = true;
    let url = "";
    import("@/lib/athleteCardPng")
      .then(({ renderAthleteCard }) => renderAthleteCard(card, src, cover))
      .then(blob => {
        if (!active) return;
        const file = new File([blob], filename, { type: "image/png" });
        url = URL.createObjectURL(file);
        let canShare = false;
        try {
          canShare = !!navigator.canShare?.({ files: [file] });
        } catch {
          // File sharing is optional. Keep preview and download available.
        }
        setPreview({ file, url, canShare });
      })
      .catch((cause: unknown) => {
        if (!active) return;
        if (process.env.NODE_ENV === "development") console.error("Athlete PNG export failed", cause);
        setError(true);
      });
    return () => {
      active = false;
      if (url) URL.revokeObjectURL(url);
    };
  }, [open, src, card, cover, filename, retry]);

  function reset() {
    setPreview(undefined);
    setError(false);
    setMessage("");
  }

  async function share(file: File) {
    setMessage("");
    try {
      await navigator.share({ files: [file], title: card.name });
    } catch (err) {
      if (err instanceof Error && err.name === "AbortError") return;
      setMessage("Chưa thể chia sẻ trực tiếp. Hãy tải PNG rồi gửi ảnh từ thiết bị.");
    }
  }

  const button = "inline-flex min-h-11 items-center justify-center gap-2 rounded-lg px-3 text-sm font-bold disabled:opacity-50";
  return (
    <>
      <button type="button" aria-haspopup="dialog" onClick={() => setOpen(true)}
        className={button + " bg-gold-300 text-navy-950 hover:bg-gold-500"}>
        <Download size={16} />{compact ? "Xuất ảnh" : "Tải thẻ cầu thủ (PNG)"}
      </button>
      <dialog ref={dialog} aria-label="Xem trước thẻ vận động viên"
        onClose={e => { if (!e.currentTarget.open) { setOpen(false); reset(); } }}
        className="fixed inset-0 m-auto max-h-[96dvh] w-[min(94vw,480px)] overflow-y-auto rounded-xl border border-white/20 bg-navy-950 p-4 text-left text-white backdrop:bg-black/75">
        <div className="flex items-center justify-between gap-2">
          <div><p className="font-bold">Xem trước thẻ vận động viên</p>
            <p className="text-xs text-slate-300">PNG · 1080 × 1350 px · 4:5</p></div>
          <button type="button" className={button} aria-label="Đóng xem trước" onClick={() => dialog.current?.close()}><X size={20} /></button>
        </div>
        <div className="mx-auto my-3 grid aspect-[4/5] w-[min(100%,46dvh)] place-items-center overflow-hidden rounded-lg bg-navy-900">
          {preview ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={preview.url} width="1080" height="1350" alt={"Thẻ vận động viên " + card.name} />
          ) : error ? <div role="alert" className="p-4 text-center">Không tạo được ảnh thẻ.
            <button type="button" className={button + " underline"} onClick={() => { reset(); setRetry(r => r + 1); }}>Thử lại</button>
          </div> : <p role="status">Đang tạo thẻ…</p>}
        </div>
        <div className="flex flex-wrap justify-between gap-x-3 text-sm">
          {avatar && avatar !== portrait && <label className="flex min-h-11 items-center gap-2"><input type="checkbox" checked={avatarMode}
            onChange={e => { reset(); setAvatarMode(e.target.checked); }} />Dùng ảnh đại diện</label>}
          {src && <label className="flex min-h-11 items-center gap-2"><input type="checkbox" checked={cover}
            onChange={e => { reset(); setCover(e.target.checked); }} />Phủ kín khung</label>}
        </div>
        <div className="flex gap-2">
          <button type="button" disabled={!preview} className={button + " flex-1 bg-gold-300 text-navy-950"}
            onClick={() => { if (preview) downloadBlob(preview.file, filename); }}><Download size={17} />Tải PNG</button>
          {preview?.canShare && <button type="button" className={button + " flex-1 border border-white/30"}
            onClick={() => share(preview.file)}><Share2 size={17} />Chia sẻ ảnh</button>}
        </div>
        <p role="status" className="mt-2 text-xs text-slate-300">{message || (preview && !preview.canShare ? "Tải PNG để đăng lên Facebook hoặc gửi qua Zalo." : "")}</p>
      </dialog>
    </>
  );
}
