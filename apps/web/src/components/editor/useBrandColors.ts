"use client";

/** Màu brand (Style Design) của project đang mở, dùng cho hàng "Brand" của bảng màu. */

import { useParams } from "next/navigation";
import { useEffect, useState } from "react";
import { getProject, getStyles } from "@/lib/api";
import { dedupeNearColors, HEX } from "./palette";

/** Một lần tải / project: nhiều ô chọn màu cùng mở không gọi API lặp lại. */
const brandCache = new Map<string, Promise<string[]>>();

function loadBrand(projectId: string): Promise<string[]> {
  let p = brandCache.get(projectId);
  if (!p) {
    p = (async () => {
      const [project, styles] = await Promise.all([getProject(projectId), getStyles()]);
      const styleId = project.brief?.styleId ?? styles.defaultId;
      const c = styles.styles.find((x) => x.id === styleId)?.colors;
      return c ? dedupeNearColors([c.primary, c.secondary, c.accent, c.text, c.background].filter((v) => HEX.test(v))) : [];
    })();
    brandCache.set(projectId, p);
    p.catch(() => brandCache.delete(projectId));
  }
  return p;
}

/** Màu brand (Style Design) của project đang mở - rỗng nếu chưa có / lỗi mạng. */
export function useBrandColors(): string[] {
  const params = useParams<{ id?: string }>();
  const projectId = typeof params?.id === "string" ? params.id : null;
  const [colors, setColors] = useState<string[]>([]);
  useEffect(() => {
    if (!projectId) return;
    let alive = true;
    loadBrand(projectId).then((c) => alive && setColors(c)).catch(() => {});
    return () => {
      alive = false;
    };
  }, [projectId]);
  return colors;
}
