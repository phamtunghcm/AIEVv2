"use client";

import { useEffect, useRef, useState, type KeyboardEvent as ReactKeyboardEvent, type PointerEvent as ReactPointerEvent } from "react";

const TIMELINE_H_KEY = "aiev-editor-timeline-h";
/**
 * Vừa khít 8 track (32px, gồm track Layer một làn) + thước + thanh tiêu đề -
 * không cuộn dọc mà cũng không thừa chỗ: mỗi pixel bớt ở đây là trình phát
 * (khung dọc 9:16 bị giới hạn bởi CHIỀU CAO) to thêm. Màn thấp vẫn bị kẹp theo
 * 34% chiều cao cửa sổ (xem effect đọc TIMELINE_H_KEY).
 */
export const TIMELINE_H_DEFAULT = 336;
export const TIMELINE_H_MIN = 180;

/**
 * Kéo cao timeline: nhớ theo trình duyệt, kẹp trong [TIMELINE_H_MIN, 65% chiều cao cửa sổ],
 * kéo bằng chuột/cảm ứng hoặc phím ↑/↓. `separatorProps` rải thẳng vào tay nắm (role=separator).
 */
export function useTimelineResize() {
  const [timelineHeight, setTimelineHeight] = useState(TIMELINE_H_DEFAULT);
  useEffect(() => {
    let saved = 0;
    try {
      saved = Number(window.localStorage.getItem(TIMELINE_H_KEY) ?? 0);
    } catch {
      // localStorage bị chặn - dùng mặc định
    }
    if (Number.isFinite(saved) && saved >= TIMELINE_H_MIN) {
      setTimelineHeight(saved);
      return;
    }
    // Chưa chỉnh tay: màn THẤP (1280x720…) thì timeline mặc định thấp hơn -
    // 304px cố định ở đó chỉ chừa cho trình phát chưa tới 100px
    setTimelineHeight(
      Math.max(TIMELINE_H_MIN, Math.min(TIMELINE_H_DEFAULT, Math.round(window.innerHeight * 0.34))),
    );
  }, []);

  const maxTimelineHeight = () => Math.max(TIMELINE_H_MIN, Math.round(window.innerHeight * 0.65));
  // Giá trị lớn nhất cho aria-valuemax của tay nắm - theo cửa sổ hiện tại
  const [timelineMaxHeight, setTimelineMaxHeight] = useState(TIMELINE_H_DEFAULT);
  useEffect(() => {
    const update = () => setTimelineMaxHeight(maxTimelineHeight());
    update();
    window.addEventListener("resize", update);
    return () => window.removeEventListener("resize", update);
  }, []);
  const persistHeight = (h: number) => {
    try {
      window.localStorage.setItem(TIMELINE_H_KEY, String(Math.round(h)));
    } catch {
      // không nhớ được - vẫn đổi cho phiên này
    }
  };
  const resizeRef = useRef<{ startY: number; startH: number; lastH: number; pointerId: number } | null>(null);
  const onResizeDown = (e: ReactPointerEvent<HTMLDivElement>) => {
    if (e.button !== 0) return;
    e.preventDefault();
    e.currentTarget.setPointerCapture(e.pointerId);
    resizeRef.current = { startY: e.clientY, startH: timelineHeight, lastH: timelineHeight, pointerId: e.pointerId };
    // Kéo tay nắm mà con trỏ lướt qua chữ là trình duyệt bôi đen cả trang -
    // tắt chọn chữ trên body suốt lượt kéo, trả lại khi nhả
    document.body.style.userSelect = "none";
  };
  const onResizeMove = (e: ReactPointerEvent<HTMLDivElement>) => {
    const r = resizeRef.current;
    if (!r || r.pointerId !== e.pointerId) return;
    const h = Math.min(maxTimelineHeight(), Math.max(TIMELINE_H_MIN, r.startH - (e.clientY - r.startY)));
    r.lastH = h; // nhả chuột có thể tới trước lượt render kế - lưu đúng giá trị cuối, không phải bản cũ
    setTimelineHeight(h);
  };
  const onResizeUp = (e: ReactPointerEvent<HTMLDivElement>) => {
    const r = resizeRef.current;
    if (!r || r.pointerId !== e.pointerId) return;
    resizeRef.current = null;
    document.body.style.userSelect = "";
    persistHeight(r.lastH);
  };

  const onKeyDown = (e: ReactKeyboardEvent<HTMLDivElement>) => {
    if (e.key !== "ArrowUp" && e.key !== "ArrowDown") return;
    e.preventDefault();
    const h = Math.min(
      maxTimelineHeight(),
      Math.max(TIMELINE_H_MIN, timelineHeight + (e.key === "ArrowUp" ? 24 : -24)),
    );
    setTimelineHeight(h);
    persistHeight(h);
  };

  return {
    timelineHeight,
    timelineMaxHeight,
    separatorProps: {
      onPointerDown: onResizeDown,
      onPointerMove: onResizeMove,
      onPointerUp: onResizeUp,
      onPointerCancel: onResizeUp,
      onLostPointerCapture: onResizeUp,
      onKeyDown,
    },
  };
}
