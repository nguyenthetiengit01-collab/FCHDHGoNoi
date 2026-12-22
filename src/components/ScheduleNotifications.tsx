"use client";

import { useEffect, useState } from "react";
import { Bell, BellOff } from "lucide-react";

export function installGuide() {
  if (
    window.matchMedia("(display-mode: standalone)").matches ||
    (navigator as Navigator & { standalone?: boolean }).standalone
  )
    return "";
  if (
    /iPhone|iPad|iPod/.test(navigator.userAgent) ||
    (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1)
  ) {
    return "Trên iPhone/iPad (iOS 16.4 trở lên), mở bằng Safari → Chia sẻ → Thêm vào Màn hình chính → Thêm. Mở FC Gò Nổi từ biểu tượng vừa tạo để bật thông báo.";
  }
  if (/Android/.test(navigator.userAgent)) {
    return "Trong Chrome, chọn ⋮ → Thêm vào màn hình chính → Cài đặt ứng dụng.";
  }
  return "";
}

async function sync(action: string, device: PushSubscription | null) {
  const response = await fetch("/api/schedule-push", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ action, device }),
  });
  if (!response.ok)
    throw Error(
      response.status === 409
        ? "Bạn đã bật trên 5 thiết bị. Hãy tắt trên một thiết bị cũ trước."
        : "Không thể cập nhật thông báo. Kiểm tra kết nối và đăng nhập lại.",
    );
  return response.json();
}

const blocked =
  "Bạn đã chặn thông báo. Hãy cho phép trong cài đặt thông báo của ứng dụng hoặc trình duyệt rồi mở lại.";
const unsupported =
  "Thiết bị chưa hỗ trợ thông báo. Hãy dùng Chrome trên Android hoặc ứng dụng đã cài trên iPhone.";

export function ScheduleNotifications() {
  const [guide, setGuide] = useState("");
  const [enabled, setEnabled] = useState(false);
  const [key, setKey] = useState("");
  const [busy, setBusy] = useState(true);
  const [message, setMessage] = useState("");
  const [retry, setRetry] = useState(0);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    let disposed = false;
    async function check() {
      const help = installGuide();
      setGuide(help);
      setBusy(true);
      setFailed(false);
      setMessage("");
      if (help.includes("iPhone")) return;
      if (
        !(
          "Notification" in window &&
          "serviceWorker" in navigator &&
          "PushManager" in window
        )
      ) {
        setMessage(unsupported);
        return;
      }
      const registration = await navigator.serviceWorker.getRegistration("/");
      const device =
        (await registration?.pushManager.getSubscription()) ?? null;
      const status = await sync("check", device);
      if (disposed) return;
      setEnabled(status.enabled);
      setKey(status.publicKey || "");
      if (Notification.permission === "denied") setMessage(blocked);
      else if (!status.publicKey)
        setMessage("Thông báo chưa khả dụng cho tài khoản này.");
    }
    check()
      .catch(() => {
        if (!disposed) {
          setMessage("Chưa kiểm tra được trạng thái thông báo.");
          setFailed(true);
        }
      })
      .finally(() => {
        if (!disposed) setBusy(false);
      });
    return () => {
      disposed = true;
    };
  }, [retry]);

  async function toggle() {
    setBusy(true);
    setMessage("");
    try {
      if (!enabled) {
        const permission = await Notification.requestPermission();
        if (permission !== "granted") {
          setMessage(
            permission === "denied"
              ? blocked
              : "Bạn chưa cho phép nhận thông báo.",
          );
          return;
        }
      }
      const registration = await navigator.serviceWorker.getRegistration("/");
      if (!registration?.active || (!enabled && registration.waiting)) {
        setMessage("Hãy cập nhật ứng dụng hoặc tải lại trang rồi thử lại.");
        return;
      }
      const manager = registration.pushManager;
      const existing = await manager.getSubscription();
      if (enabled) {
        if (existing) {
          await sync("disable", existing);
          await existing.unsubscribe().catch(() => false);
        }
        setEnabled(false);
        setMessage("Đã tắt thông báo lịch trên thiết bị này.");
      } else {
        const device =
          existing ||
          (await manager.subscribe({
            userVisibleOnly: true,
            applicationServerKey: key,
          }));
        try {
          await sync("enable", device);
        } catch (error) {
          if (!existing) await device.unsubscribe().catch(() => false);
          throw error;
        }
        setEnabled(true);
        setMessage("Đã bật thông báo lịch thi đấu trên thiết bị này.");
      }
    } catch (error) {
      setMessage(
        error instanceof DOMException
          ? "Không đăng ký được. Hãy kiểm tra quyền thông báo và kết nối mạng."
          : error instanceof Error
            ? error.message
            : "Hãy thử lại sau.",
      );
    } finally {
      setBusy(false);
    }
  }

  return (
    <section
      aria-label="Thông báo lịch thi đấu"
      className="flex flex-wrap items-center gap-3 rounded-xl bg-navy-950 p-4 text-white"
    >
      <div className="min-w-0 flex-1 basis-60">
        <h2 className="flex items-center gap-2 text-sm font-bold">
          {enabled ? (
            <Bell size={17} aria-hidden />
          ) : (
            <BellOff size={17} aria-hidden />
          )}
          Thông báo lịch thi đấu
        </h2>
        <p className="mt-1 text-sm text-slate-200">
          Nhận tin khi có lịch mới, đổi giờ, đổi sân hoặc hủy trận. Thông báo
          vẫn bật trên thiết bị này sau khi đăng xuất.
        </p>
        {guide && <p className="mt-2 text-sm text-gold-300">{guide}</p>}
        <p role="status" className="text-sm text-slate-100">
          {message}
        </p>
      </div>
      {(enabled || key || failed) && (
        <button
          type="button"
          disabled={busy}
          onClick={failed ? () => setRetry((n) => n + 1) : toggle}
          className="min-h-11 rounded-lg bg-gold-300 px-4 text-sm font-bold text-navy-950 disabled:opacity-60"
        >
          {busy
            ? "Đang xử lý…"
            : failed
              ? "Thử lại"
              : enabled
                ? "Tắt thông báo"
                : "Bật thông báo"}
        </button>
      )}
    </section>
  );
}
