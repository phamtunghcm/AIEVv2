/**
 * Nhấn mạnh chữ trọng điểm trong một câu (phụ đề). File thuần, không React:
 * engine (SubtitleTrack), editor (bấm chọn từ, nút "Tự chọn") và test dùng chung.
 *
 * Cue lưu `emphasis: string[]` là CHÍNH CÁC TỪ được nhấn (không lưu chỉ số) nên sửa
 * chữ phụ đề xong từ nào còn trong câu vẫn được nhấn, từ đã mất thì tự rơi ra.
 */

/** Chuẩn hóa để so khớp: bỏ dấu câu hai đầu, chữ thường (giữ nguyên dấu tiếng Việt) */
export const normWord = (w: string): string =>
  w.replace(/^[^\p{L}\p{N}%]+|[^\p{L}\p{N}%]+$/gu, "").toLocaleLowerCase("vi");

export interface EmphasisSegment {
  t: string;
  /** true = từ được nhấn */
  em: boolean;
}

/** Tách câu thành các đoạn (giữ nguyên khoảng trắng/xuống dòng) và đánh dấu từ được nhấn */
export function splitEmphasis(text: string, emphasis: readonly string[] | undefined): EmphasisSegment[] {
  const set = new Set((emphasis ?? []).map(normWord).filter(Boolean));
  if (set.size === 0) return [{ t: text, em: false }];
  const out: EmphasisSegment[] = [];
  for (const part of text.split(/(\s+)/)) {
    if (part === "") continue;
    const em = !/^\s+$/.test(part) && set.has(normWord(part));
    const last = out[out.length - 1];
    if (last && last.em === em) last.t += part;
    else out.push({ t: part, em });
  }
  // Hai từ nhấn liền nhau ("toàn thân") gộp thành MỘT cụm kể cả khoảng trắng giữa chúng: khoảng trắng
  // lẻ nằm giữa hai khối inline-block hay bị nuốt ("toànthân").
  for (let i = 1; i < out.length - 1; i++) {
    if (!out[i].em && /^\s+$/.test(out[i].t) && out[i - 1].em && out[i + 1].em) {
      out[i - 1].t += out[i].t + out[i + 1].t;
      out.splice(i, 2);
      i--;
    }
  }
  return out;
}

/** Từ nối/đại từ/trợ từ tiếng Việt phổ biến - không bao giờ là trọng điểm */
const STOP = new Set(
  (
    "và,của,là,có,không,được,cho,các,những,một,này,đó,khi,thì,mà,để,với,trong,ra,vào,cũng,đã,sẽ,đang,rất,hơn,như,nhưng,hay,hoặc," +
    "nếu,vì,nên,tôi,mình,bạn,anh,chị,em,ạ,nhé,nha,nhỉ,à,ừ,ơi,thế,sao,gì,nào,đâu,lại,còn,cứ,chỉ,đều,từ,tới,đến,về,trên,dưới,sau,trước,bị,làm,theo,mới,cả,mỗi,bởi,tại,do,rồi,luôn,thôi,vậy,đây,kia,ấy"
  ).split(","),
);

/**
 * Đoán từ trọng điểm: số/%/tiền > chữ IN HOA > từ dài, bỏ từ nối. Tối đa `max` từ,
 * ưu tiên từ nằm về cuối câu khi điểm bằng nhau (trọng âm tiếng Việt hay rơi cuối).
 * Câu quá ngắn (<= 3 từ) chỉ nhấn 1 từ để không nhấn cả câu.
 */
export function autoPickEmphasis(text: string, max = 2): string[] {
  const words = text.split(/\s+/).filter(Boolean);
  const cap = words.length <= 3 ? 1 : max;
  const scored: { w: string; score: number; i: number }[] = [];
  words.forEach((raw, i) => {
    const w = normWord(raw);
    if (!w || STOP.has(w)) return;
    // "Bước 1:", "1." ở đầu câu là số thứ tự, không phải trọng điểm
    if (/[:.)]$/.test(raw) && /^\d+$/.test(w)) return;
    if (/^(bước|buoc|step|phần|mục)$/i.test(normWord(words[i - 1] ?? "")) && /^\d+$/.test(w)) return;
    const letters = [...w].length;
    let score = 0;
    if (/\d/.test(w)) score += 10;
    if (/%|k$|tr$|triệu|nghìn|tỷ|đ$/.test(w) && /\d/.test(w)) score += 3;
    const bare = raw.replace(/[^\p{L}]/gu, "");
    if (bare.length >= 2 && bare === bare.toLocaleUpperCase("vi") && bare !== bare.toLocaleLowerCase("vi")) score += 6;
    // Tiếng Việt đơn âm tiết: từ 4 chữ đã là từ nội dung (lưng, đánh, thức); 3 chữ hay là hư từ
    if (letters >= 5) score += letters - 2;
    else if (letters === 4) score += 3;
    else if (letters === 3) score += 1;
    if (score <= 0) return;
    score += i / words.length; // nghiêng về cuối câu khi bằng điểm
    scored.push({ w: raw.replace(/^[^\p{L}\p{N}%]+|[^\p{L}\p{N}%]+$/gu, ""), score, i });
  });
  return scored
    .sort((a, b) => b.score - a.score)
    .slice(0, cap)
    .sort((a, b) => a.i - b.i)
    .map((s) => s.w);
}

/** Kiểu chữ nhấn - cùng một bộ trường ở subtitleStyle và layer.style (xem manifest.ts) */
export interface EmphasisLook {
  emphasisColor?: string;
  emphasisScale?: number;
  emphasisWeight?: number;
  emphasisBg?: string;
  emphasisUnderline?: boolean;
  emphasisGlow?: boolean;
  emphasisPop?: boolean;
}

export const EMPHASIS_DEFAULT_COLOR = "#FFD400";
export const EMPHASIS_DEFAULT_SCALE = 1.12;

/**
 * CSS của một từ được nhấn, dùng chung cho phụ đề/hook/layer chữ để bốn nơi ra HÌNH GIỐNG NHAU.
 * `pop` = hệ số nảy theo frame (1 = đứng yên). `recolor=false` cho lớp viền dưới của sticker
 * (cần cùng cỡ để chồng khít nhưng không đổi màu).
 */
export function emphasisSpanStyle(look: EmphasisLook, pop: number, recolor = true): Record<string, string | number> {
  const scale = look.emphasisScale ?? EMPHASIS_DEFAULT_SCALE;
  const color = look.emphasisColor ?? EMPHASIS_DEFAULT_COLOR;
  const bg = recolor ? look.emphasisBg : undefined;
  return {
    display: "inline-block",
    // transform không đổi bố cục: chừa lề để chữ phóng to không dính chữ bên cạnh
    marginInline: `${(Math.max(0, scale - 1) * 0.5 + (bg ? 0.08 : 0)).toFixed(3)}em`,
    fontWeight: look.emphasisWeight ?? 900,
    transform: `scale(${(scale * pop).toFixed(3)})`,
    transformOrigin: "50% 70%",
    ...(recolor ? { color } : {}),
    ...(bg ? { backgroundColor: bg, borderRadius: "0.18em", padding: "0 0.18em" } : {}),
    ...(look.emphasisUnderline ? { textDecoration: "underline", textDecorationThickness: "0.08em", textUnderlineOffset: "0.12em" } : {}),
    ...(look.emphasisGlow && recolor ? { textShadow: `0 0 0.35em ${color}, 0 0 0.7em ${color}` } : {}),
  };
}
