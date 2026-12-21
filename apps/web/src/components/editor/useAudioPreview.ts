"use client";

/**
 * Nghe thử âm thanh dùng chung cho Inspector (nhạc/SFX), Thư viện và Kho online.
 *
 * Trước đây mỗi nơi tự `new Audio()` + `play().catch(() => reset)`: bấm nút mà tải
 * hỏng (401 hết phiên, 404, nguồn ngoài bị khóa, định dạng lạ) thì KHÔNG có gì
 * hiện ra - nút trông như "không làm gì". Hook này cho:
 *  - đúng MỘT bản nghe thử phát cùng lúc trên cả editor (bấm bài khác là bài kia dừng)
 *  - trạng thái đang tải / đang phát / lỗi để hàng nhạc hiển thị
 *  - 401: làm mới phiên (cookie) rồi thử lại đúng một lần
 *  - lỗi: thông báo nói rõ nguyên nhân (hết phiên / không thấy file / nguồn chặn)
 */

import { useCallback, useEffect, useRef, useState } from "react";
import { refreshMediaSession } from "@/lib/api";

export type PreviewStatus = "idle" | "loading" | "playing" | "error";

/** Hàm dừng của bản đang phát (toàn trang) - bấm nơi khác thì dừng bản này */
let stopActive: (() => void) | null = null;

async function explain(url: string): Promise<string> {
  // Chỉ dò được nguồn cùng origin; nguồn ngoài (Internet Archive…) bị CORS chặn dò
  if (!url.startsWith("/")) {
    return "Nguồn online không cho nghe thử (bị khóa hoặc đã gỡ). Thử bài khác, hoặc bấm “Tải vào Project” rồi nghe trong thư viện.";
  }
  try {
    const res = await fetch(url, { headers: { Range: "bytes=0-0" } });
    if (res.status === 401) return "Phiên đăng nhập hết hạn - tải lại trang (Cmd/Ctrl+R) rồi thử lại.";
    if (res.status === 404) return "Không tìm thấy file âm thanh này trên máy.";
    if (!res.ok) return `Máy chủ trả lỗi ${res.status} khi tải file.`;
  } catch {
    return "Không kết nối được backend (cổng 6869). Kiểm tra server đã chạy chưa.";
  }
  return "Trình duyệt không phát được định dạng file này.";
}

export function useAudioPreview() {
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const [activeKey, setActiveKey] = useState<string | null>(null);
  const [status, setStatus] = useState<PreviewStatus>("idle");
  const [error, setError] = useState<string | null>(null);
  // Số thứ tự lượt bấm: sự kiện muộn của lượt cũ không được ghi đè lượt mới
  const seq = useRef(0);

  const stop = useCallback(() => {
    seq.current += 1;
    const el = audioRef.current;
    if (el) {
      el.onplaying = el.onwaiting = el.onended = el.onerror = null;
      el.pause();
      el.removeAttribute("src");
      el.load();
    }
    setActiveKey(null);
    setStatus("idle");
  }, []);

  const toggle = useCallback(
    (key: string, url: string) => {
      if (activeKey === key && (status === "playing" || status === "loading")) {
        stop();
        return;
      }
      stopActive?.();
      stopActive = stop;
      const mine = ++seq.current;
      if (!audioRef.current) audioRef.current = new Audio();
      const el = audioRef.current;
      el.pause();
      setActiveKey(key);
      setStatus("loading");
      setError(null);

      let retried = false;
      const start = (src: string) => {
        el.src = src;
        void el.play().catch(() => undefined); // lỗi thật đi qua onerror bên dưới
      };
      el.onplaying = () => seq.current === mine && setStatus("playing");
      el.onwaiting = () => seq.current === mine && setStatus("loading");
      el.onended = () => {
        if (seq.current !== mine) return;
        setActiveKey(null);
        setStatus("idle");
      };
      el.onerror = async () => {
        if (seq.current !== mine) return;
        // Thẻ media không tự thử lại khi 401 (cookie phiên mất): làm mới phiên 1 lần
        if (!retried && url.startsWith("/")) {
          retried = true;
          if (await refreshMediaSession()) {
            if (seq.current === mine) start(url + (url.includes("?") ? "&" : "?") + "r=" + Date.now());
            return;
          }
        }
        const message = await explain(url);
        if (seq.current !== mine) return;
        setError(message);
        setStatus("error");
      };
      start(url);
    },
    [activeKey, status, stop],
  );

  // Rời màn hình (đổi phần tử chọn → Inspector unmount) là dừng hẳn
  useEffect(
    () => () => {
      const el = audioRef.current;
      if (el) {
        el.onplaying = el.onwaiting = el.onended = el.onerror = null;
        el.pause();
      }
      if (stopActive === stop) stopActive = null;
    },
    [stop],
  );

  return { activeKey, status, error, toggle, stop, clearError: () => setError(null) };
}
