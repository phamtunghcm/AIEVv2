import type { Timeline } from "@/lib/api";

export const SCRIPT_SEPARATOR = "\n\n";

/** Văn bản kịch bản: mỗi phụ đề một đoạn (dòng trống trong cue bị gộp để không vỡ ranh giới). */
export function subtitlesToScript(subtitles: Timeline["subtitles"]): string {
  return subtitles.map((c) => c.text.replace(/\n{2,}/g, "\n").trim()).join(SCRIPT_SEPARATOR);
}

/** Tách kịch bản về các đoạn. Bỏ dòng trống đầu/cuối, giữ dòng đơn trong đoạn. */
export function scriptToParagraphs(script: string): string[] {
  const trimmed = script.replace(/\r\n/g, "\n").trim();
  return trimmed === "" ? [] : trimmed.split(/\n{2,}/).map((p) => p.trim());
}
