/**
 * Bảng màu dùng chung cho mọi ô chọn màu trong editor (chữ, nền, viền, phụ đề).
 * Đây là DỮ LIỆU màu để người dùng chọn, không phải token màu của UI.
 * Hàng "Brand" lấy từ Style Design của project; các nhóm còn lại cố định.
 */

export type PaletteGroup = { id: "fresh" | "pastel" | "neutral" | "deep"; colors: string[] };

export const TEXT_PALETTE: PaletteGroup[] = [
  { id: "fresh", colors: ["#FF2D55", "#FF5A1F", "#FF9F0A", "#FFD60A", "#A6F000", "#30E86E", "#00E5C7", "#00C2FF", "#2F7BFF", "#7A4DFF", "#E040FB", "#FF4FD8"] },
  { id: "pastel", colors: ["#FFC2D1", "#FFD9A0", "#FFF29A", "#C8F7A5", "#A8F0E4", "#AEE3FF", "#CDBEFF", "#F5E6C8"] },
  { id: "neutral", colors: ["#FFFFFF", "#F1F5F9", "#CBD5E1", "#64748B", "#1F2937", "#0A1020", "#000000"] },
  { id: "deep", colors: ["#D90429", "#E8590C", "#D99100", "#12B76A", "#0891B2", "#1D4ED8", "#6D28D9", "#BE185D"] },
];

/** Nền chữ/khung: màu đậm đọc được chữ sáng + màu tươi nổi bật. */
export const BACKDROP_PALETTE: PaletteGroup[] = [
  { id: "fresh", colors: ["#FF2D55", "#FF5A1F", "#FF9F0A", "#FFD60A", "#30E86E", "#00C2FF", "#2F7BFF", "#7A4DFF", "#E040FB", "#FF4FD8"] },
  { id: "deep", colors: ["#4C1D95", "#831843", "#9F1239", "#7C2D12", "#14532D", "#134E4A", "#1E3A8A", "#0E7490"] },
  { id: "neutral", colors: ["#000000", "#0A1020", "#1F2937", "#475569", "#FFFFFF"] },
  { id: "pastel", colors: ["#FFC2D1", "#FFD9A0", "#C8F7A5", "#AEE3FF", "#CDBEFF", "#F5E6C8"] },
];

/** Hàng gọn hiển thị sẵn; phần còn lại nằm sau "Thêm màu". */
export const QUICK_TEXT = ["#FFFFFF", "#000000", "#FFD60A", "#FF9F0A", "#FF5A1F", "#FF2D55", "#FF4FD8", "#E040FB", "#7A4DFF", "#2F7BFF", "#00C2FF", "#00E5C7", "#30E86E", "#A6F000"];
export const QUICK_BACKDROP = ["#000000", "#0A1020", "#1F2937", "#4C1D95", "#831843", "#14532D", "#1E3A8A", "#FFFFFF", "#FF2D55", "#FF9F0A", "#FFD60A", "#30E86E", "#00C2FF", "#7A4DFF"];

export const HEX = /^#[0-9a-fA-F]{6}$/;

const rgbOf = (hex: string): [number, number, number] => {
  const n = parseInt(hex.slice(1), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
};

/** Bỏ màu gần giống màu đã có (khoảng cách RGB < 40) - Style Design hay có nhiều sắc cam/đỏ sát nhau. */
export function dedupeNearColors(colors: string[], minDist = 40): string[] {
  const out: string[] = [];
  for (const c of colors) {
    const [r, g, b] = rgbOf(c);
    const near = out.some((o) => {
      const [r2, g2, b2] = rgbOf(o);
      return Math.hypot(r - r2, g - g2, b - b2) < minDist;
    });
    if (!near) out.push(c);
  }
  return out;
}
