import { autoPickEmphasis, normWord } from "@engine/emphasis";
import type { Timeline, TimelineHighlightCue, TimelineSubtitleCue } from "@/lib/api";

/** Bật/tắt nhấn mạnh một từ của một câu phụ đề (so khớp theo từ đã chuẩn hóa) */
export function toggleSubtitleWord(tl: Timeline, index: number, word: string): Timeline {
  const cue = tl.subtitles[index];
  if (!cue) return tl;
  const key = normWord(word);
  if (!key) return tl;
  const cur = Array.isArray(cue.emphasis) ? (cue.emphasis as string[]) : [];
  const has = cur.some((w) => normWord(w) === key);
  const next = has ? cur.filter((w) => normWord(w) !== key) : [...cur, word.replace(/^[^\p{L}\p{N}%]+|[^\p{L}\p{N}%]+$/gu, "")];
  return setSubtitleEmphasis(tl, index, next);
}

export function setSubtitleEmphasis(tl: Timeline, index: number, words: string[]): Timeline {
  const cue = tl.subtitles[index];
  if (!cue) return tl;
  const next: TimelineSubtitleCue = { ...cue };
  if (words.length) next.emphasis = words;
  else delete next.emphasis;
  const subtitles = tl.subtitles.slice();
  subtitles[index] = next;
  return { ...tl, subtitles };
}

/** Phần chữ của hook (overlay) nào nên nhấn: ưu tiên phần có số, rồi phần dài nhất */
function pickHookPart(cue: TimelineHighlightCue): number {
  let best = -1;
  let bestScore = -1;
  cue.parts.forEach((p, i) => {
    const text = String(p.t ?? "");
    const score = (/\d/.test(text) ? 100 : 0) + [...text].length;
    if (score > bestScore) { best = i; bestScore = score; }
  });
  return best;
}

/**
 * Tự chọn trọng điểm cho TOÀN BỘ chữ: phụ đề (emphasis), karaoke (words[].hi) và hook
 * (parts[].hi). `overwrite=false` giữ nguyên những câu người dùng đã tự nhấn.
 */
export function autoEmphasisAll(tl: Timeline, overwrite = false, max = 2): Timeline {
  const subtitles = tl.subtitles.map((c) => {
    if (!overwrite && Array.isArray(c.emphasis) && c.emphasis.length) return c;
    const picks = autoPickEmphasis(c.text, max);
    const next: TimelineSubtitleCue = { ...c };
    if (picks.length) next.emphasis = picks;
    else delete next.emphasis;
    return next;
  });
  const captions = tl.captions.map((c) => {
    if (!overwrite && c.words.some((w) => w.hi)) return c;
    const keys = new Set(autoPickEmphasis(c.words.map((w) => w.text).join(" "), max).map(normWord));
    return { ...c, words: c.words.map((w) => ({ ...w, hi: keys.has(normWord(w.text)) ? true : undefined })) };
  });
  const overlays = tl.overlays.map((o) => {
    if (o.parts.length < 2 || (!overwrite && o.parts.some((p) => p.hi))) return o;
    const best = pickHookPart(o);
    return { ...o, parts: o.parts.map((p, i) => ({ ...p, hi: i === best ? true : undefined })) };
  });
  return { ...tl, subtitles, captions, overlays };
}

/** Xóa mọi nhấn mạnh (phụ đề, karaoke, hook) */
export function clearEmphasisAll(tl: Timeline): Timeline {
  return {
    ...tl,
    subtitles: tl.subtitles.map((c) => { const n = { ...c }; delete n.emphasis; return n; }),
    captions: tl.captions.map((c) => ({ ...c, words: c.words.map((w) => ({ ...w, hi: undefined })) })),
    overlays: tl.overlays.map((o) => ({ ...o, parts: o.parts.map((p) => ({ ...p, hi: undefined })) })),
  };
}
