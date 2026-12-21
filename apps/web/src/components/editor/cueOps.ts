/**
 * Thao tác trên cue chữ (karaoke, phụ đề, highlight) và nhóm kiểm tra "dữ liệu có hình dạng
 * editor sửa được không". Tách khỏi ops.ts; ops.ts re-export nên nơi gọi vẫn import từ "./ops".
 */
import type { Timeline, TimelineCaptionCue, TimelineHighlightCue, TimelineHighlightPart, TimelineSubtitleCue, TimelineSubtitleStyle, TimelineCaptionWord, TimelineCueTransform } from "@/lib/api";
import { CUE_SCALE_MAX, CUE_SCALE_MIN } from "@engine/manifest";
import { applyPatch, clampInt, isFiniteNum, replaceAt, sceneIndexById, type Selection, type CueKind } from "./opsCore";
import { isLayerWellFormed, layerIndexById, layersOf } from "./layerOps";

// ================================================================ cue

export type BaseCue = { from: number; durationInFrames: number };

export const cueEnd = (cue: BaseCue): number => cue.from + cue.durationInFrames;

/**
 * `words` của cue karaoke nếu đúng là mảng, không thì null. meta.json do AI ghi
 * tay có thể sai kiểu - thao tác nào chạm tới từ thì bỏ qua cue đó thay vì ném
 * lỗi (ném trong reducer là sập cả trình chỉnh sửa).
 */
export const captionWordsOf = (cue: TimelineCaptionCue | undefined): TimelineCaptionWord[] | null =>
  cue && Array.isArray(cue.words) ? cue.words : null;

/** `parts` của highlight nếu đúng là mảng (xem captionWordsOf). */
export const highlightPartsOf = (cue: TimelineHighlightCue | undefined): TimelineHighlightPart[] | null =>
  cue && Array.isArray(cue.parts) ? cue.parts : null;


/**
 * Cue/phần tử có hình dạng editor vẽ & sửa được không - false = dữ liệu lạ
 * (thường do AI ghi sai kiểu). Timeline vẫn vẽ nó (khối đánh dấu lỗi) và
 * inspector hiện banner thay vì form; người dùng xóa hoặc nhờ AI sửa.
 */
export function isWellFormed(tl: Timeline, sel: Selection): boolean {
  const timed = (c: { from?: unknown; durationInFrames?: unknown } | undefined | null): boolean =>
    !!c && typeof c === "object" && isFiniteNum(c.from) && isFiniteNum(c.durationInFrames);
  switch (sel.kind) {
    case "caption": {
      const cue = tl.captions[sel.index];
      const words = captionWordsOf(cue);
      return (
        timed(cue) &&
        !!words &&
        words.length > 0 &&
        words.every(
          (w) => !!w && typeof w === "object" && typeof w.text === "string" && isFiniteNum(w.start) && isFiniteNum(w.end),
        )
      );
    }
    case "subtitle": {
      const cue = tl.subtitles[sel.index];
      return timed(cue) && typeof cue.text === "string";
    }
    case "overlay": {
      const cue = tl.overlays[sel.index];
      const parts = highlightPartsOf(cue);
      return (
        timed(cue) &&
        !!parts &&
        parts.length > 0 &&
        parts.every((p) => !!p && typeof p === "object" && typeof p.t === "string") &&
        (cue.kicker === undefined || cue.kicker === null || typeof cue.kicker === "string")
      );
    }
    case "sfx": {
      const sfx = tl.audio.sfx[sel.index];
      return !!sfx && typeof sfx === "object" && typeof sfx.file === "string" && isFiniteNum(sfx.atFrame);
    }
    case "music": {
      const music = tl.audio.music;
      return !!music && typeof music === "object" && typeof music.file === "string";
    }
    case "voice":
      return tl.audio.voice === null || typeof tl.audio.voice === "string";
    case "scene": {
      const scene = tl.scenes[sceneIndexById(tl, sel.id)];
      return !!scene && typeof scene === "object" && typeof scene.id === "string";
    }
    case "layer":
      return isLayerWellFormed(layersOf(tl)[layerIndexById(tl, sel.id)]);
  }
}

export function shiftWords(cue: TimelineCaptionCue, delta: number): TimelineCaptionCue {
  if (delta === 0 || !captionWordsOf(cue)) return cue;
  return {
    ...cue,
    words: cue.words.map((w) => ({
      ...w,
      start: Math.max(0, w.start + delta),
      end: Math.max(0, w.end + delta),
    })),
  };
}

/**
 * Kẹp mọi từ vào [from, end] của cue (mép cue vừa đổi) mà mỗi từ vẫn còn ≥ 1
 * frame, theo đúng thứ tự: kẹp thẳng thì các từ rơi ra ngoài dồn hết về một
 * frame - karaoke sáng cả cụm cùng lúc. resizeCue đã giữ cue dài ≥ số từ nên
 * luôn đủ chỗ. Từ nằm gọn bên trong và không chồng nhau thì giữ nguyên.
 */
function clampWords(cue: TimelineCaptionCue): TimelineCaptionCue {
  if (!captionWordsOf(cue)) return cue;
  const lo = cue.from;
  const hi = cueEnd(cue);
  const n = cue.words.length;
  if (hi - lo < n) {
    // Không đủ chỗ (dữ liệu cũ) - kẹp thẳng như trước, không chia được
    let changed = false;
    const words = cue.words.map((w) => {
      const start = Math.min(hi, Math.max(lo, w.start));
      const end = Math.min(hi, Math.max(start, w.end));
      if (start === w.start && end === w.end) return w;
      changed = true;
      return { ...w, start, end };
    });
    return changed ? { ...cue, words } : cue;
  }
  let changed = false;
  let cursor = lo;
  const words = cue.words.map((w, i) => {
    // chừa đúng 1 frame cho mỗi từ còn lại phía sau
    const start = Math.min(hi - (n - i), Math.max(cursor, lo, w.start));
    const end = Math.max(start + 1, Math.min(hi - (n - i - 1), w.end));
    cursor = end;
    if (start === w.start && end === w.end) return w;
    changed = true;
    return { ...w, start, end };
  });
  return changed ? { ...cue, words } : cue;
}

/** Độ dài tối thiểu của cue: karaoke cần ≥ 1 frame cho mỗi từ. */
function minCueFrames(tl: Timeline, kind: CueKind, index: number): number {
  if (kind !== "captions") return 1;
  return Math.max(1, captionWordsOf(tl.captions[index])?.length ?? 1);
}

/**
 * Sửa một cue theo loại - mỗi nhánh giữ đúng kiểu của mảng mình. `fn` trả về
 * chính cue cũ = không đổi; `captionFix` chạy thêm cho karaoke (từ đi theo cue).
 */
function editCue(
  tl: Timeline,
  kind: CueKind,
  index: number,
  fn: <C extends BaseCue>(cue: C) => C,
  captionFix?: (before: TimelineCaptionCue, after: TimelineCaptionCue) => TimelineCaptionCue,
): Timeline {
  switch (kind) {
    case "captions": {
      const cue = tl.captions[index];
      if (!cue) return tl;
      let next = fn(cue);
      if (next !== cue && captionFix) next = captionFix(cue, next);
      return next === cue ? tl : { ...tl, captions: replaceAt(tl.captions, index, next) };
    }
    case "subtitles": {
      const cue = tl.subtitles[index];
      if (!cue) return tl;
      const next = fn(cue);
      return next === cue ? tl : { ...tl, subtitles: replaceAt(tl.subtitles, index, next) };
    }
    case "overlays": {
      const cue = tl.overlays[index];
      if (!cue) return tl;
      const next = fn(cue);
      return next === cue ? tl : { ...tl, overlays: replaceAt(tl.overlays, index, next) };
    }
  }
}

export function cueList(tl: Timeline, kind: CueKind): BaseCue[] {
  return tl[kind];
}

/** Dời cue `delta` frame (không trước frame 0). Karaoke: từ đi theo cue. */
/**
 * `maxStart` (tùy chọn) = frame bắt đầu muộn nhất được phép (kéo trên timeline
 * truyền tổng frame - 1): kéo quá tay không đẩy cue ra sau hết video. Cue ĐÃ ở
 * ngoài từ trước thì không bị kéo giật về - chỉ không cho đi xa thêm.
 */
export function moveCue(
  tl: Timeline,
  kind: CueKind,
  index: number,
  delta: number,
  maxStart: number = Number.POSITIVE_INFINITY,
): Timeline {
  const d = Math.round(delta);
  if (!Number.isFinite(d) || d === 0) return tl;
  return editCue(
    tl,
    kind,
    index,
    (cue) => {
      const from = Math.min(Math.max(0, cue.from + d), Math.max(cue.from, maxStart));
      return from === cue.from ? cue : { ...cue, from };
    },
    (before, after) => shiftWords(after, after.from - before.from),
  );
}

/** Đặt mốc bắt đầu tuyệt đối (frame) - như moveCue. */
export function setCueStart(tl: Timeline, kind: CueKind, index: number, frame: number): Timeline {
  const cue = cueList(tl, kind)[index];
  if (!cue) return tl;
  return moveCue(tl, kind, index, Math.max(0, Math.round(frame)) - cue.from);
}

/**
 * Kéo mép cue. Mép đầu: đổi `from`, giữ mép cuối; mép cuối: đổi độ dài. Luôn
 * còn ≥ 1 frame. Karaoke: từ bị kẹp vào trong cue mới (không có từ nào lọt ra ngoài).
 */
export function resizeCue(
  tl: Timeline,
  kind: CueKind,
  index: number,
  edge: "start" | "end",
  delta: number,
): Timeline {
  const d = Math.round(delta);
  if (!Number.isFinite(d) || d === 0) return tl;
  const minDur = minCueFrames(tl, kind, index);
  return editCue(
    tl,
    kind,
    index,
    (cue) => {
      const end = cueEnd(cue);
      if (edge === "start") {
        // Karaoke: mép đầu dừng sớm để mỗi từ còn ≥ 1 frame (không dồn cụm)
        const from = clampInt(cue.from + d, 0, Math.max(cue.from, end - minDur));
        return from === cue.from ? cue : { ...cue, from, durationInFrames: end - from };
      }
      const durationInFrames = Math.max(Math.min(minDur, cue.durationInFrames), cue.durationInFrames + d, 1);
      return durationInFrames === cue.durationInFrames ? cue : { ...cue, durationInFrames };
    },
    (_before, after) => clampWords(after),
  );
}

/** Đặt độ dài tuyệt đối (frame). */
export function setCueDuration(tl: Timeline, kind: CueKind, index: number, frames: number): Timeline {
  const cue = cueList(tl, kind)[index];
  if (!cue) return tl;
  return resizeCue(tl, kind, index, "end", Math.max(1, Math.round(frames)) - cue.durationInFrames);
}

/**
 * Tách cue tại frame tuyệt đối `frame`. Phụ đề/highlight: hai nửa cùng nội
 * dung (người dùng sửa sau). Karaoke: từ bắt đầu trước điểm tách thuộc nửa đầu
 * (từ vắt qua bị cắt đuôi), phần còn lại sang nửa sau - nửa nào không còn từ
 * nào thì không tách.
 */
export function splitCueAt(tl: Timeline, kind: CueKind, index: number, frame: number): Timeline {
  const list = cueList(tl, kind);
  const cue = list[index];
  if (!cue) return tl;
  const at = Math.round(frame);
  if (at <= cue.from || at >= cueEnd(cue)) return tl;
  const local = at - cue.from;

  const halves = <C extends BaseCue>(c: C): [C, C] => [
    { ...c, durationInFrames: local },
    { ...structuredClone(c), from: at, durationInFrames: c.durationInFrames - local },
  ];

  switch (kind) {
    case "captions": {
      if (!captionWordsOf(tl.captions[index])) return tl;
      const [a, b] = halves(tl.captions[index]);
      const wordsA = a.words.filter((w) => w.start < at).map((w) => (w.end > at ? { ...w, end: at } : w));
      const wordsB = b.words.filter((w) => w.start >= at);
      if (wordsA.length === 0 || wordsB.length === 0) return tl;
      const captions = tl.captions.slice();
      captions.splice(index, 1, { ...a, words: wordsA }, { ...b, words: wordsB });
      return { ...tl, captions };
    }
    case "subtitles": {
      const subtitles = tl.subtitles.slice();
      subtitles.splice(index, 1, ...halves(tl.subtitles[index]));
      return { ...tl, subtitles };
    }
    case "overlays": {
      const overlays = tl.overlays.slice();
      overlays.splice(index, 1, ...halves(tl.overlays[index]));
      return { ...tl, overlays };
    }
  }
}

export function patchSubtitle(
  tl: Timeline,
  index: number,
  patch: Partial<TimelineSubtitleCue>,
): Timeline {
  const cue = tl.subtitles[index];
  if (!cue) return tl;
  const next = applyPatch(cue, patch);
  return next === cue ? tl : { ...tl, subtitles: replaceAt(tl.subtitles, index, next) };
}

export function patchOverlay(
  tl: Timeline,
  index: number,
  patch: Partial<TimelineHighlightCue>,
): Timeline {
  const cue = tl.overlays[index];
  if (!cue) return tl;
  const next = applyPatch(cue, patch);
  return next === cue ? tl : { ...tl, overlays: replaceAt(tl.overlays, index, next) };
}

export function patchHighlightPart(
  tl: Timeline,
  cueIndex: number,
  partIndex: number,
  patch: Partial<TimelineHighlightPart>,
): Timeline {
  const cue = tl.overlays[cueIndex];
  const part = highlightPartsOf(cue)?.[partIndex];
  if (!cue || !part) return tl;
  return patchOverlay(tl, cueIndex, {
    parts: replaceAt(cue.parts, partIndex, applyPatch(part, patch)),
  });
}

export function insertHighlightPart(
  tl: Timeline,
  cueIndex: number,
  afterIndex: number,
  text: string,
): Timeline {
  const cue = tl.overlays[cueIndex];
  if (!cue || !text || !highlightPartsOf(cue)) return tl;
  const parts = cue.parts.slice();
  parts.splice(Math.min(parts.length, Math.max(0, afterIndex + 1)), 0, { t: text });
  return patchOverlay(tl, cueIndex, { parts });
}

/** Bỏ một phần chữ - luôn còn ít nhất một phần (schema đòi parts ≥ 1). */
export function removeHighlightPart(tl: Timeline, cueIndex: number, partIndex: number): Timeline {
  const cue = tl.overlays[cueIndex];
  if (!cue || !highlightPartsOf(cue) || cue.parts.length <= 1 || !cue.parts[partIndex]) return tl;
  return patchOverlay(tl, cueIndex, { parts: cue.parts.filter((_, i) => i !== partIndex) });
}

export function patchCaptionWord(
  tl: Timeline,
  cueIndex: number,
  wordIndex: number,
  patch: Partial<TimelineCaptionWord>,
): Timeline {
  const cue = tl.captions[cueIndex];
  const word = captionWordsOf(cue)?.[wordIndex];
  if (!cue || !word) return tl;
  const next = applyPatch(word, patch);
  if (next === word) return tl;
  return {
    ...tl,
    captions: replaceAt(tl.captions, cueIndex, { ...cue, words: replaceAt(cue.words, wordIndex, next) }),
  };
}

/**
 * Chèn từ mới sau `afterIndex`: chiếm nửa sau khoảng thời gian của từ đứng
 * trước (từ đó co lại), nên karaoke không chồng chéo.
 */
export function insertCaptionWord(
  tl: Timeline,
  cueIndex: number,
  afterIndex: number,
  text: string,
): Timeline {
  const cue = tl.captions[cueIndex];
  if (!cue || !text || !captionWordsOf(cue)) return tl;
  const words = cue.words.slice();
  const at = Math.min(words.length, Math.max(0, afterIndex + 1));
  const prev = words[at - 1];
  let start: number;
  let end: number;
  if (prev) {
    const mid = Math.round((prev.start + prev.end) / 2);
    start = mid;
    end = prev.end;
    words[at - 1] = { ...prev, end: mid };
  } else {
    start = cue.from;
    end = words[0] ? words[0].start : cueEnd(cue);
  }
  words.splice(at, 0, { text, start, end: Math.max(start, end) });
  return { ...tl, captions: replaceAt(tl.captions, cueIndex, { ...cue, words }) };
}

/** Bỏ một từ - luôn còn ít nhất một từ (schema đòi words ≥ 1). */
export function removeCaptionWord(tl: Timeline, cueIndex: number, wordIndex: number): Timeline {
  const cue = tl.captions[cueIndex];
  if (!cue || !captionWordsOf(cue) || cue.words.length <= 1 || !cue.words[wordIndex]) return tl;
  return {
    ...tl,
    captions: replaceAt(tl.captions, cueIndex, {
      ...cue,
      words: cue.words.filter((_, i) => i !== wordIndex),
    }),
  };
}

export function setSubtitleStyle(
  tl: Timeline,
  patch: Partial<TimelineSubtitleStyle> | null,
): Timeline {
  if (patch === null) {
    if (tl.subtitleStyle === undefined) return tl;
    const next = { ...tl };
    delete next.subtitleStyle;
    return next;
  }
  const next = applyPatch(tl.subtitleStyle ?? {}, patch);
  return next === tl.subtitleStyle ? tl : { ...tl, subtitleStyle: next };
}

// ================================================================ vị trí cue

/** `transform` của cue nếu đúng là object (meta do AI ghi có thể sai kiểu). */
export function cueTransformOf(tl: Timeline, kind: CueKind, index: number): TimelineCueTransform {
  const t = (cueList(tl, kind)[index] as { transform?: unknown } | undefined)?.transform;
  return t && typeof t === "object" && !Array.isArray(t) ? (t as TimelineCueTransform) : {};
}

/**
 * Chuẩn hóa transform cue: kẹp trong giới hạn của schema, làm tròn, bỏ field
 * về mặc định (x/y 0, scale 1) - giữ field lạ. Rỗng hẳn thì trả null = xóa khóa.
 */
function normalizeCueTransform(t: TimelineCueTransform): TimelineCueTransform | null {
  const next: TimelineCueTransform = { ...t };
  const set = (key: "x" | "y" | "scale", v: unknown, lo: number, hi: number, digits: number, def: number) => {
    if (typeof v !== "number" || !Number.isFinite(v)) {
      delete next[key];
      return;
    }
    const p = 10 ** digits;
    const r = Math.round(Math.min(hi, Math.max(lo, v)) * p) / p;
    if (r === def) delete next[key];
    else next[key] = r;
  };
  set("x", t.x, -1, 1, 4, 0);
  set("y", t.y, -1, 1, 4, 0);
  set("scale", t.scale, CUE_SCALE_MIN, CUE_SCALE_MAX, 3, 1);
  return Object.keys(next).length > 0 ? next : null;
}

const sameCueTransform = (a: unknown, b: TimelineCueTransform | null): boolean =>
  JSON.stringify(a ?? null) === JSON.stringify(b);

function withCueTransform<C extends BaseCue>(cue: C, t: TimelineCueTransform | null): C {
  if (sameCueTransform((cue as { transform?: unknown }).transform, t)) return cue;
  const next = { ...cue } as C & { transform?: TimelineCueTransform };
  if (t) next.transform = t;
  else delete next.transform;
  return next;
}

/** Đặt transform TRỌN VẸN cho một cue (null = về vị trí mặc định của track). */
export function setCueTransform(
  tl: Timeline,
  kind: CueKind,
  index: number,
  transform: TimelineCueTransform | null,
): Timeline {
  const t = transform ? normalizeCueTransform(transform) : null;
  return editCue(tl, kind, index, (cue) => withCueTransform(cue, t));
}

/** Chép vị trí/cỡ của cue `index` sang MỌI cue cùng loại (cue nguồn ở mặc định = đưa tất cả về mặc định). */
export function applyCueTransformToAll(tl: Timeline, kind: CueKind, index: number): Timeline {
  if (!cueList(tl, kind)[index]) return tl;
  const t = normalizeCueTransform(cueTransformOf(tl, kind, index));
  const list = cueList(tl, kind);
  let changed = false;
  const next = list.map((cue) => {
    if (!cue || typeof cue !== "object") return cue;
    const out = withCueTransform(cue, t);
    if (out !== cue) changed = true;
    return out;
  });
  return changed ? ({ ...tl, [kind]: next } as Timeline) : tl;
}

/**
 * Sửa CẢ CÂU karaoke một lượt. Cùng số từ: chỉ thay chữ, giữ nguyên mốc từng
 * từ (sửa chính tả không làm lệch karaoke). Khác số từ: chia lại mốc trong cả
 * cue theo độ dài từng từ - từ dài được đọc lâu hơn, gần với giọng thật hơn
 * chia đều. Giữ `hi` của từ cùng vị trí; field lạ của cue giữ nguyên.
 */
export function setCaptionText(tl: Timeline, index: number, text: string): Timeline {
  const cue = tl.captions[index];
  const old = captionWordsOf(cue);
  if (!cue || !old) return tl;
  const tokens = text.split(/\s+/).filter(Boolean);
  if (tokens.length === 0) return tl;
  let words: TimelineCaptionWord[];
  if (tokens.length === old.length) {
    words = old.map((w, i) => (w.text === tokens[i] ? w : { ...w, text: tokens[i] }));
    if (words.every((w, i) => w === old[i])) return tl;
  } else {
    const start = cue.from;
    const span = Math.max(tokens.length, cue.durationInFrames);
    const weights = tokens.map((tk) => Math.max(1, tk.length));
    const total = weights.reduce((a, b) => a + b, 0);
    let acc = 0;
    words = tokens.map((tk, i) => {
      const s = start + Math.round((acc / total) * span);
      acc += weights[i];
      const e = i === tokens.length - 1 ? start + span : start + Math.round((acc / total) * span);
      return { ...old[i], text: tk, start: s, end: Math.max(s, e) };
    });
  }
  return {
    ...tl,
    captions: replaceAt(tl.captions, index, { ...cue, words, durationInFrames: Math.max(cue.durationInFrames, tokens.length) }),
  };
}
