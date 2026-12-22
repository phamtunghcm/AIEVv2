import { autoPickEmphasis, normWord } from "@engine/emphasis";
import type { Timeline, TimelineHighlightCue, TimelineSubtitleCue } from "@/lib/api";
import { layersOf } from "./layerOps";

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
  const layers = layersOf(tl).map((l) => {
    const ll = l as typeof l & { emphasis?: string[] };
    if (l.kind !== "text" || !l.text) return l;
    if (!overwrite && Array.isArray(ll.emphasis) && ll.emphasis.length) return l;
    const picks = autoPickEmphasis(l.text, max);
    const next = { ...ll };
    if (picks.length) next.emphasis = picks;
    else delete next.emphasis;
    return next;
  });
  return { ...tl, subtitles, captions, overlays, ...(tl.layers ? { layers } : {}) };
}

/** Xóa mọi nhấn mạnh (phụ đề, karaoke, hook) */
export function clearEmphasisAll(tl: Timeline): Timeline {
  return {
    ...tl,
    ...(tl.layers ? { layers: layersOf(tl).map((l) => { const n = { ...l } as typeof l & { emphasis?: string[] }; delete n.emphasis; return n; }) } : {}),
    subtitles: tl.subtitles.map((c) => { const n = { ...c }; delete n.emphasis; return n; }),
    captions: tl.captions.map((c) => ({ ...c, words: c.words.map((w) => ({ ...w, hi: undefined })) })),
    overlays: tl.overlays.map((o) => { const n: TimelineHighlightCue = { ...o, parts: o.parts.map((p) => ({ ...p, hi: undefined })) }; delete n.emphasis; return n; }),
  };
}

// ---------------------------------------------------------------- hook (overlay) và karaoke

const strip = (w: string) => w.replace(/^[^\p{L}\p{N}%]+|[^\p{L}\p{N}%]+$/gu, "");

/** Toàn bộ chữ của thẻ hook (nối các phần) - nguồn để chọn từ trọng điểm */
export const overlayText = (cue: TimelineHighlightCue): string => cue.parts.map((p) => p.t).join(" ");

/**
 * Thẻ hook cũ đánh dấu nhấn theo CỤM (`parts[].hi`, nút bút dạ quang đã bỏ). Gộp các từ của cụm
 * đó vào `emphasis` rồi xóa `hi` để mọi nơi chỉ còn MỘT cách nhấn (bấm từ) - chạy mỗi khi người
 * dùng sửa nhấn của thẻ, nên thẻ cũ tự được chuyển mà hình không đổi.
 */
export function foldPartHi(cue: TimelineHighlightCue): TimelineHighlightCue {
  if (!cue.parts.some((p) => p.hi)) return cue;
  const fromHi = cue.parts.filter((p) => p.hi).flatMap((p) => p.t.split(/\s+/).filter(Boolean).map(strip));
  const cur = Array.isArray(cue.emphasis) ? (cue.emphasis as string[]) : [];
  const keys = new Set(cur.map(normWord));
  const merged = [...cur, ...fromHi.filter((w) => w && !keys.has(normWord(w)))];
  return { ...cue, emphasis: merged, parts: cue.parts.map((p) => ({ ...p, hi: undefined })) };
}

/** Các từ đang được nhấn của thẻ hook, kể cả từ nằm trong cụm `hi` kiểu cũ */
export const overlayEmphasisWords = (cue: TimelineHighlightCue): string[] => {
  const f = foldPartHi(cue);
  return Array.isArray(f.emphasis) ? (f.emphasis as string[]) : [];
};

export function setOverlayEmphasis(tl: Timeline, index: number, words: string[]): Timeline {
  const cue0 = tl.overlays[index];
  if (!cue0) return tl;
  const cue = foldPartHi(cue0);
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
  const cur = overlayEmphasisWords(cue);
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

// ---------------------------------------------------------------- layer chữ

export function setLayerEmphasis(tl: Timeline, layerId: string, words: string[]): Timeline {
  const layers = layersOf(tl).map((l) => {
    if (l.id !== layerId) return l;
    const next = { ...l } as typeof l & { emphasis?: string[] };
    if (words.length) next.emphasis = words;
    else delete next.emphasis;
    return next;
  });
  return { ...tl, layers };
}

export function toggleLayerWord(tl: Timeline, layerId: string, word: string): Timeline {
  const layer = layersOf(tl).find((l) => l.id === layerId) as ({ emphasis?: unknown } | undefined);
  const key = normWord(word);
  if (!layer || !key) return tl;
  const cur = Array.isArray(layer.emphasis) ? (layer.emphasis as string[]) : [];
  const has = cur.some((w) => normWord(w) === key);
  return setLayerEmphasis(tl, layerId, has ? cur.filter((w) => normWord(w) !== key) : [...cur, strip(word)]);
}
