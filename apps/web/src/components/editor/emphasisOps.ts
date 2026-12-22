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
    if (!overwrite && ((Array.isArray(o.emphasis) && o.emphasis.length) || o.parts.some((p) => p.hi))) return o;
    const picks = autoPickEmphasis(o.parts.map((p) => p.t).join(" "), max);
    const next: TimelineHighlightCue = { ...o };
    if (picks.length) next.emphasis = picks;
    else delete next.emphasis;
    return next;
  });
  return { ...tl, subtitles, captions, overlays };
}

/** Xóa mọi nhấn mạnh (phụ đề, karaoke, hook) */
export function clearEmphasisAll(tl: Timeline): Timeline {
  return {
    ...tl,
    subtitles: tl.subtitles.map((c) => { const n = { ...c }; delete n.emphasis; return n; }),
    captions: tl.captions.map((c) => ({ ...c, words: c.words.map((w) => ({ ...w, hi: undefined })) })),
    overlays: tl.overlays.map((o) => { const n: TimelineHighlightCue = { ...o, parts: o.parts.map((p) => ({ ...p, hi: undefined })) }; delete n.emphasis; return n; }),
  };
}

// ---------------------------------------------------------------- hook (overlay) và karaoke

const strip = (w: string) => w.replace(/^[^\p{L}\p{N}%]+|[^\p{L}\p{N}%]+$/gu, "");

/** Toàn bộ chữ của thẻ hook (nối các phần) - nguồn để chọn từ trọng điểm */
export const overlayText = (cue: TimelineHighlightCue): string => cue.parts.map((p) => p.t).join(" ");

export function setOverlayEmphasis(tl: Timeline, index: number, words: string[]): Timeline {
  const cue = tl.overlays[index];
  if (!cue) return tl;
  const next: TimelineHighlightCue = { ...cue };
  if (words.length) next.emphasis = words;
  else delete next.emphasis;
  const overlays = tl.overlays.slice();
  overlays[index] = next;
  return { ...tl, overlays };
}

export function toggleOverlayWord(tl: Timeline, index: number, word: string): Timeline {
  const cue = tl.overlays[index];
  const key = normWord(word);
  if (!cue || !key) return tl;
  const cur = Array.isArray(cue.emphasis) ? (cue.emphasis as string[]) : [];
  const has = cur.some((w) => normWord(w) === key);
  return setOverlayEmphasis(tl, index, has ? cur.filter((w) => normWord(w) !== key) : [...cur, strip(word)]);
}

/** Karaoke: bật/tắt `hi` của một từ */
export function toggleCaptionWordHi(tl: Timeline, cueIndex: number, wordIndex: number): Timeline {
  const cue = tl.captions[cueIndex];
  if (!cue?.words[wordIndex]) return tl;
  const words = cue.words.map((w, i) => (i === wordIndex ? { ...w, hi: w.hi ? undefined : true } : w));
  const captions = tl.captions.slice();
  captions[cueIndex] = { ...cue, words };
  return { ...tl, captions };
}

/** Karaoke: tự chọn từ trọng điểm cho MỘT cue (ghi đè hi của cue đó) */
export function autoCaptionCue(tl: Timeline, cueIndex: number, max = 2): Timeline {
  const cue = tl.captions[cueIndex];
  if (!cue) return tl;
  const keys = new Set(autoPickEmphasis(cue.words.map((w) => w.text).join(" "), max).map(normWord));
  const captions = tl.captions.slice();
  captions[cueIndex] = { ...cue, words: cue.words.map((w) => ({ ...w, hi: keys.has(normWord(w.text)) ? true : undefined })) };
  return { ...tl, captions };
}
