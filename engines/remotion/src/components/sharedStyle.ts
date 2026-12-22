import type { EmphasisLook } from "../emphasis";
import type { SubtitleStyle } from "../manifest";
import type { MediaResolver } from "../media";
import { resolveSubtitleFont, SUBTITLE_DEFAULT_FONT_SIZE } from "./SubtitleTrack";

/**
 * Kiểu chữ CHUNG cho cả ba lớp chữ (phụ đề, karaoke, hook): một bộ lựa chọn duy nhất nằm ở
 * `manifest.subtitleStyle`. Phụ đề đọc đủ mọi trường; karaoke và hook chỉ đọc những trường
 * KHÔNG phụ thuộc vai trò - phông, màu chữ, cỡ chữ (theo tỉ lệ so với cỡ mặc định của phụ đề,
 * vì hook to hơn karaoke), nền, hoa/thường, màu/độ phóng chữ nhấn. Vị trí (bottomPx) là chuyện
 * của từng lớp nên không chia sẻ. Trường nào bỏ trống thì mỗi lớp giữ đúng giá trị cũ của nó.
 */
export interface SharedLook {
  fontStack?: string;
  faceCss?: (resolve: MediaResolver) => string;
  color?: string;
  /** Nhân vào cỡ chữ mặc định của lớp (1 = giữ nguyên) */
  sizeMul: number;
  textTransform?: "uppercase" | "lowercase" | "capitalize";
  /** Chỉ có khi người dùng đổi nền (khác mặc định blur, hoặc đã chọn màu nền) */
  backdrop?: { mode: "blur" | "solid" | "none" | "sticker-hana"; color?: string; blurPx: number };
  emColor?: string;
  emScale?: number;
  /** Toàn bộ kiểu chữ nhấn (màu/độ phóng/đậm/nền/gạch chân/glow) */
  em?: EmphasisLook;
}

export function sharedLook(style: SubtitleStyle | undefined): SharedLook {
  if (!style) return { sizeMul: 1 };
  const font = style.fontFamily ? resolveSubtitleFont(style.fontFamily) : undefined;
  const tc = style.textCase;
  const overridden = style.backdrop !== "blur" || style.backdropColor !== undefined;
  return {
    fontStack: font?.stack,
    faceCss: font?.faceCss,
    color: style.color,
    sizeMul: style.fontSizePx ? style.fontSizePx / SUBTITLE_DEFAULT_FONT_SIZE : 1,
    textTransform: tc === "upper" ? "uppercase" : tc === "lower" ? "lowercase" : tc === "capitalize" ? "capitalize" : undefined,
    backdrop: overridden ? { mode: style.backdrop, color: style.backdropColor, blurPx: style.blurPx } : undefined,
    emColor: style.emphasisColor,
    emScale: style.emphasisScale,
    em: style,
  };
}

/** Phần CSS của hộp nền cho lớp có nền mặc định riêng (karaoke/hook). undefined = giữ nguyên */
export function backdropOverride(look: SharedLook, u: number): Record<string, string | undefined> | undefined {
  const b = look.backdrop;
  if (!b) return undefined;
  const noBox = b.mode === "none" || b.mode === "sticker-hana";
  const blur = b.mode === "blur" ? `blur(${Math.round(b.blurPx * u)}px)` : undefined;
  return {
    ...(b.color || noBox ? { background: noBox ? "transparent" : b.color } : {}),
    backdropFilter: blur,
    WebkitBackdropFilter: blur,
    ...(noBox
      ? {
          boxShadow: "none",
          textShadow: `0 ${Math.round(2 * u)}px ${Math.round(10 * u)}px rgba(0,0,0,0.92), 0 0 ${Math.round(26 * u)}px rgba(0,0,0,0.7)`,
        }
      : {}),
  };
}
