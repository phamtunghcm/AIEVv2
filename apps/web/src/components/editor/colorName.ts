/** Tên màu tiếng Việt (gần đúng theo sắc độ) để hiện khi rê chuột vào ô màu thay cho mã #hex. */

function hsl(hex: string): { h: number; s: number; l: number } {
  const r = parseInt(hex.slice(1, 3), 16) / 255;
  const g = parseInt(hex.slice(3, 5), 16) / 255;
  const b = parseInt(hex.slice(5, 7), 16) / 255;
  const max = Math.max(r, g, b), min = Math.min(r, g, b);
  const l = (max + min) / 2;
  const d = max - min;
  if (d === 0) return { h: 0, s: 0, l };
  const s = d / (1 - Math.abs(2 * l - 1));
  let h = max === r ? ((g - b) / d) % 6 : max === g ? (b - r) / d + 2 : (r - g) / d + 4;
  h = (h * 60 + 360) % 360;
  return { h, s, l };
}

/** Các dải sắc độ (độ, trên giới hạn) → tên gọi thường dùng */
const HUES: [number, string][] = [
  [12, "Đỏ"], [38, "Cam"], [52, "Vàng cam"], [68, "Vàng"], [85, "Vàng chanh"], [150, "Xanh lá"],
  [172, "Xanh ngọc"], [195, "Xanh lơ"], [255, "Xanh dương"], [285, "Tím"], [318, "Tím hồng"],
  [345, "Hồng"], [361, "Đỏ"],
];

export function colorNameVi(input: string): string {
  const hex = /^#[0-9a-fA-F]{6}$/.test(input) ? input : /^#[0-9a-fA-F]{3}$/.test(input) ? "#" + [...input.slice(1)].map((c) => c + c).join("") : null;
  if (!hex) return input;
  const { h, s, l } = hsl(hex);
  if (l < 0.08) return "Đen";
  if (l > 0.95) return "Trắng";
  if (s < 0.1) return l < 0.3 ? "Xám đậm" : l > 0.75 ? "Xám nhạt" : "Xám";
  let name = HUES.find(([max]) => h < max)![1];
  // Cam/vàng cam tối là màu nâu
  if ((name === "Cam" || name === "Vàng cam") && l < 0.38) name = "Nâu";
  if (name === "Đỏ" && s < 0.45 && l > 0.7) name = "Hồng";
  if (l < 0.28) return `${name} đậm`;
  if (l > 0.78) return `${name} nhạt`;
  if (s < 0.4) return `${name} xám`;
  return name;
}
