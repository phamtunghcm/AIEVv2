"use client";

import { useEffect, type MutableRefObject } from "react";

/** Hỏi lại version của server mỗi khoảng này (tab đang hiện) - bắt thay đổi từ tab khác */
const VERSION_POLL_MS = 15_000;

/**
 * Tab khác (hoặc ai đó sửa meta.json ngoài AI của project) lưu thì SSE không báo gì - tab đang
 * ngồi yên sẽ không bao giờ biết, tới lúc sửa mới đụng xung đột. Hỏi lại server định kỳ (chỉ khi
 * tab đang hiện) và ngay khi quay lại tab: sạch thì nạp bản mới im lặng, đang bẩn thì banner
 * xung đột hiện SỚM (load() lo cả hai). GET /timeline rẻ: thông số ffprobe cache theo mtime.
 */
export function useVersionPoll(
  requestRefetch: () => void,
  saveInFlight: MutableRefObject<Promise<boolean> | null>,
): void {
  useEffect(() => {
    const tick = () => {
      if (document.visibilityState === "visible" && !saveInFlight.current) requestRefetch();
    };
    const timer = window.setInterval(tick, VERSION_POLL_MS);
    const onVisible = () => {
      if (document.visibilityState === "visible") requestRefetch();
    };
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, [requestRefetch, saveInFlight]);
}
