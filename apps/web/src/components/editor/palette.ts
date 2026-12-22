/**
 * Bảng màu dùng chung cho mọi ô chọn màu trong editor (chữ, nền, viền, phụ đề).
 * Đây là DỮ LIỆU màu để người dùng chọn, không phải token màu của UI.
 * Hàng "Brand" lấy từ Style Design của project; các nhóm còn lại cố định.
 */

export type PaletteGroup = { id: "fresh" | "pastel" | "neutral" | "deep"; colors: string[] };

export const TEXT_PALETTE: PaletteGroup[] = [
  { id: "fresh", colors: ["#FF0033", "#FF3D00", "#FF8A00", "#FFEA00", "#C6FF00", "#00FF66", "#00FFD5", "#00E5FF", "#0A84FF", "#5B2BFF", "#D500F9", "#FF00A8"] },
  { id: "pastel", colors: ["#FFC2D1", "#FFD9A0", "#FFF29A", "#C8F7A5", "#A8F0E4", "#AEE3FF", "#CDBEFF", "#F5E6C8"] },
  { id: "neutral", colors: ["#FFFFFF", "#F1F5F9", "#CBD5E1", "#64748B", "#1F2937", "#0A1020", "#000000"] },
  { id: "deep", colors: ["#B00020", "#D84300", "#E69500", "#00A651", "#00838F", "#0039E6", "#5E17EB", "#C2185B"] },
];

/** Nền chữ/khung: màu đậm đọc được chữ sáng + màu tươi nổi bật. */
export const BACKDROP_PALETTE: PaletteGroup[] = [
  { id: "fresh", colors: ["#FF0033", "#FF3D00", "#FF8A00", "#FFEA00", "#00FF66", "#00E5FF", "#0A84FF", "#5B2BFF", "#D500F9", "#FF00A8"] },
  { id: "deep", colors: ["#3B0A9E", "#8A0F4D", "#B00020", "#8A2A00", "#00662F", "#005F66", "#0026A8", "#00508A"] },
  { id: "neutral", colors: ["#000000", "#0A1020", "#1F2937", "#475569", "#FFFFFF"] },
  { id: "pastel", colors: ["#FFC2D1", "#FFD9A0", "#C8F7A5", "#AEE3FF", "#CDBEFF", "#F5E6C8"] },
];

/** Hàng gọn hiển thị sẵn; phần còn lại nằm sau "Thêm màu". */
export const QUICK_TEXT = ["#FFFFFF", "#000000", "#FFEA00", "#FF8A00", "#FF3D00", "#FF0033", "#FF00A8", "#D500F9", "#5B2BFF", "#0A84FF", "#00E5FF", "#00FFD5", "#00FF66", "#C6FF00"];
export const QUICK_BACKDROP = ["#000000", "#0A1020", "#3B0A9E", "#8A0F4D", "#B00020", "#00662F", "#0026A8", "#FFFFFF", "#FF0033", "#FF8A00", "#FFEA00", "#00FF66", "#00E5FF", "#D500F9"];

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
