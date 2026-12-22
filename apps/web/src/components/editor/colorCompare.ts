import { useSyncExternalStore } from "react";

/**
 * "Giữ để xem bản gốc": khi nhấn giữ nút so sánh trong mục Chỉnh màu, trình xem trước
 * tạm vẽ timeline KHÔNG có chỉnh màu để người dùng thấy ngay chênh lệch. Chỉ là trạng
 * thái xem - không đụng timeline thật, không vào lịch sử hoàn tác.
 */
let on = false;
const listeners = new Set<() => void>();

export function setColorCompare(v: boolean): void {
  if (on === v) return;
  on = v;
  listeners.forEach((l) => l());
}

export function useColorCompare(): boolean {
  return useSyncExternalStore(
    (cb) => {
      listeners.add(cb);
      return () => listeners.delete(cb);
    },
    () => on,
    () => false,
  );
}

/** Bản timeline bỏ chỉnh màu của mọi scene + layer (chỉ dùng để vẽ xem trước) */
export function withoutColor<T extends { scenes?: unknown; layers?: unknown }>(tl: T): T {
  const strip = (arr: unknown) =>
    Array.isArray(arr) ? arr.map((x) => (x && typeof x === "object" ? { ...(x as object), color: undefined } : x)) : arr;
  return { ...tl, scenes: strip(tl.scenes), layers: strip(tl.layers) };
}
