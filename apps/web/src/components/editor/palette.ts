"use client";

/**
 * Bảng màu dùng chung cho mọi ô chọn màu trong editor (chữ, nền, viền, phụ đề).
 * Đây là DỮ LIỆU màu để người dùng chọn, không phải token màu của UI.
 * Hàng "Brand" lấy từ Style Design của project; các nhóm còn lại cố định.
 */

import { useParams } from "next/navigation";
import { useEffect, useState } from "react";
import { getProject, getStyles } from "@/lib/api";

export type PaletteGroup = { id: "fresh" | "pastel" | "neutral" | "deep"; colors: string[] };

export const TEXT_PALETTE: PaletteGroup[] = [
  { id: "fresh", colors: ["#FF3B5C", "#FF6B35", "#FFB800", "#FFE14D", "#B6F500", "#2EE59D", "#00D4FF", "#3D8BFF", "#7C5CFF", "#D946EF", "#FF5CAA"] },
  { id: "pastel", colors: ["#FFD6E0", "#FFE5B4", "#FFF6A8", "#D4F8C4", "#BDF2E8", "#C6E6FF", "#DCD3FF", "#F5E6C8"] },
  { id: "neutral", colors: ["#FFFFFF", "#F1F5F9", "#CBD5E1", "#64748B", "#1F2937", "#0A1020", "#000000"] },
  { id: "deep", colors: ["#E11D48", "#EA580C", "#CA8A04", "#16A34A", "#0E7490", "#1D4ED8", "#6D28D9", "#9D174D", "#7C2D12", "#14532D"] },
];

/** Nền chữ/khung: thiên về màu đậm đọc được chữ sáng, kèm vài màu tươi nổi bật. */
export const BACKDROP_PALETTE: PaletteGroup[] = [
  { id: "neutral", colors: ["#000000", "#0A1020", "#1F2937", "#475569", "#FFFFFF"] },
  { id: "deep", colors: ["#4C1D95", "#831843", "#7C2D12", "#14532D", "#134E4A", "#1E3A8A", "#9F1239"] },
  { id: "fresh", colors: ["#FF3B5C", "#FF6B35", "#FFB800", "#2EE59D", "#00D4FF", "#3D8BFF", "#7C5CFF", "#D946EF"] },
  { id: "pastel", colors: ["#FFD6E0", "#FFE5B4", "#D4F8C4", "#C6E6FF", "#DCD3FF", "#F5E6C8"] },
];

/** Hàng gọn hiển thị sẵn; phần còn lại nằm sau "Thêm màu". */
export const QUICK_TEXT = ["#FFFFFF", "#000000", "#FFE14D", "#FFB800", "#FF6B35", "#FF3B5C", "#D946EF", "#7C5CFF", "#3D8BFF", "#00D4FF", "#2EE59D", "#F5E6C8"];
export const QUICK_BACKDROP = ["#000000", "#0A1020", "#1F2937", "#4C1D95", "#831843", "#7C2D12", "#14532D", "#1E3A8A", "#FFFFFF", "#FF3B5C", "#FFB800", "#00D4FF"];

const HEX = /^#[0-9a-fA-F]{6}$/;
/** Một lần tải / project: nhiều ô chọn màu cùng mở không gọi API lặp lại. */
const brandCache = new Map<string, Promise<string[]>>();

function loadBrand(projectId: string): Promise<string[]> {
  let p = brandCache.get(projectId);
  if (!p) {
    p = (async () => {
      const [project, styles] = await Promise.all([getProject(projectId), getStyles()]);
      const styleId = project.brief?.styleId ?? styles.defaultId;
      const c = styles.styles.find((x) => x.id === styleId)?.colors;
      return c ? [c.primary, c.secondary, c.accent, c.text, c.background].filter((v, i, a) => HEX.test(v) && a.indexOf(v) === i) : [];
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
