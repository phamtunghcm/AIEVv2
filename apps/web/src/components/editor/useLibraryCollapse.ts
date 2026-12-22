"use client";

import { useCallback, useEffect, useState } from "react";

/** Cột Thư viện gấp/mở - nhớ theo trình duyệt (chỉ là tiện ích, mất thì về mở) */
const LIBRARY_KEY = "aiev-editor-library";
/** Cửa sổ hẹp hơn mức này thì cột Thư viện tự gấp (xem toggleLibrary) */
const LIBRARY_AUTO_COLLAPSE_PX = 1360;

/**
 * Trạng thái gấp/mở cột Thư viện: lựa chọn của người dùng (nhớ theo trình duyệt) + màn hẹp.
 * Dưới LIBRARY_AUTO_COLLAPSE_PX (1280px có panel chat mở), cột thư viện ăn mất chỗ của
 * trình phát → tự gấp, như thanh bên của shell trên route này: lần gấp tự động KHÔNG ghi
 * vào localStorage, người dùng mở lại trong lúc màn hẹp thì chỉ có hiệu lực trong phiên
 * (không đè lựa chọn cho màn rộng).
 */
export function useLibraryCollapse(): {
  libraryCollapsed: boolean;
  toggleLibrary: (collapsed: boolean) => void;
} {
  const [libraryCollapsed, setLibraryCollapsed] = useState(false);
  const [libraryPref, setLibraryPref] = useState<boolean>(false);
  const [narrow, setNarrow] = useState(false);
  const [narrowOverride, setNarrowOverride] = useState<boolean | null>(null);
  useEffect(() => {
    try {
      if (window.localStorage.getItem(LIBRARY_KEY) === "collapsed") setLibraryPref(true);
    } catch {
      // localStorage bị chặn - cột mở như mặc định
    }
    const mq = window.matchMedia(`(max-width: ${LIBRARY_AUTO_COLLAPSE_PX - 1}px)`);
    const update = () => {
      setNarrow(mq.matches);
      setNarrowOverride(null);
    };
    update();
    mq.addEventListener("change", update);
    return () => mq.removeEventListener("change", update);
  }, []);
  useEffect(() => {
    setLibraryCollapsed(narrow ? (narrowOverride ?? true) : libraryPref);
  }, [narrow, narrowOverride, libraryPref]);

  const toggleLibrary = useCallback(
    (collapsed: boolean) => {
      if (narrow) {
        setNarrowOverride(collapsed);
        return;
      }
      setLibraryPref(collapsed);
      try {
        window.localStorage.setItem(LIBRARY_KEY, collapsed ? "collapsed" : "open");
      } catch {
        // không nhớ được - vẫn gấp/mở cho phiên này
      }
    },
    [narrow],
  );

  return { libraryCollapsed, toggleLibrary };
}
