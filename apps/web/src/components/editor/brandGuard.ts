/**
 * Bộ lọc Brand Guard HANA Wellness (chạy cục bộ, 0 tốn token).
 * Kiểm tra tự động phụ đề / caption trước khi render:
 * - Từ cấm thương hiệu & hứa hẹn y khoa
 * - Mẫu dịch thô từ tiếng Anh
 * - Độ dài dòng (> 40 ký tự) hoặc quá 2 dòng trên 1 màn hình
 */

export interface BrandIssue {
  kind: "banned" | "length";
  message: string;
}

interface BannedRule {
  pattern: RegExp;
  label: string;
  suggestion: string;
}

const BANNED_RULES: readonly BannedRule[] = [
  { pattern: /trị\s+liệu/i, label: "trị liệu", suggestion: "đổi thành: chăm sóc, phục hồi, liệu trình, dưỡng sinh" },
  { pattern: /nhẹ\s+lòng/i, label: "nhẹ lòng", suggestion: "đổi thành việc cụ thể: thở chậm, lắng nghe" },
  { pattern: /hôm\s+nay\s+của\s+bạn/i, label: "hôm nay của bạn", suggestion: "đổi thành: hôm nay bạn..." },
  { pattern: /chữa\s+khỏi|điều\s+trị\s+dứt\s+điểm/i, label: "hứa hẹn y khoa", suggestion: "tả cảm giác thực tế, không hứa chữa khỏi" },
  { pattern: /tinh\s+hoa\s+ẩm\s+thực|thực\s+khách|trải\s+nghiệm\s+vị\s+giác/i, label: "từ sáo rỗng", suggestion: "dùng ngôn ngữ đời thường" },
  { pattern: /hứa\s+hẹn\s+mang\s+đến|khó\s+quên/i, label: "mùi quảng cáo AI", suggestion: "viết cụ thể, tự nhiên hơn" },
];

export const MAX_SUBTITLE_CHARS_PER_LINE = 40;
export const MAX_SUBTITLE_LINES = 2;

export function checkBrandGuard(text: string): BrandIssue[] {
  const trimmed = text.trim();
  if (!trimmed) return [];
  const issues: BrandIssue[] = [];

  for (const rule of BANNED_RULES) {
    if (rule.pattern.test(trimmed)) {
      issues.push({
        kind: "banned",
        message: `Chứa "${rule.label}" — ${rule.suggestion}`,
      });
    }
  }

  const lines = trimmed.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
  if (lines.length > MAX_SUBTITLE_LINES) {
    issues.push({
      kind: "length",
      message: `Có ${lines.length} dòng (khuyến nghị tối đa ${MAX_SUBTITLE_LINES} dòng/màn hình)`,
    });
  }
  const longest = lines.reduce((m, l) => Math.max(m, l.length), 0);
  if (longest > MAX_SUBTITLE_CHARS_PER_LINE) {
    issues.push({
      kind: "length",
      message: `Dòng dài ${longest} ký tự (khuyến nghị <= ${MAX_SUBTITLE_CHARS_PER_LINE} ký tự/dòng)`,
    });
  }

  return issues;
}
