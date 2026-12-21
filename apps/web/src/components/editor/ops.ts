/**
 * Mọi thao tác sửa timeline - HÀM THUẦN trên `Timeline` (không React, không
 * fetch, không Date.now). Store chỉ việc gọi chúng; kéo/thả, phím tắt và
 * inspector đều đi qua đây nên luật (kẹp độ dài, giữ field lạ…) nằm ở MỘT chỗ.
 *
 * Ba luật cho mọi hàm:
 * 1. Không bao giờ sửa object đầu vào - sao nông đúng nhánh bị đổi, phần còn
 *    lại giữ nguyên identity (trình phát và React so identity để biết cái gì đổi).
 * 2. Giữ NGUYÊN field lạ (meta.json là looseObject - agent hay ghi thêm field):
 *    sửa bằng spread trên bản cũ, không dựng object mới từ đầu. Tách đôi thì cả
 *    hai nửa đều mang đủ field lạ (structuredClone).
 * 3. Thao tác vô nghĩa (tách đúng mép, kéo 0 frame, chỉ số sai…) trả về CHÍNH
 *    timeline đầu vào - store dựa vào đó để không đẻ bước hoàn tác rỗng.
 *
 * Đơn vị theo hợp đồng (docs/EDITOR-PLAN.md mục 1): scene `from`/`to` là GIÂY
 * trong file nguồn; cue, `sfx.atFrame`, `words[].start/end` là FRAME TUYỆT ĐỐI.
 */

import type {
  Timeline,
  TimelineCaptionCue,
  TimelineHighlightCue,
  TimelineHighlightPart,
  TimelineMusic,
  TimelinePreview,
  TimelineScene,
  TimelineSfx,
  TimelineSubtitleCue,
  TimelineSubtitleStyle,
  TimelineZoom,
  TimelineZoomKey,
  TimelineCaptionWord,
  TimelineCueTransform,
} from "@/lib/api";
import { SPEED_MAX, SPEED_MIN, sceneSpeedOf as engineSceneSpeedOf } from "@engine/duration";
import { CUE_SCALE_MAX, CUE_SCALE_MIN } from "@engine/manifest";
import { keyframeValue, type LayerKeyframe as EngineLayerKeyframe } from "@engine/layerGeometry";
import { computeSceneSpans, effectiveOverlap, sceneDurationFrames } from "./timing";
import {
  applyPatch,
  clampInt,
  frameToSec,
  isFiniteNum,
  moveItem,
  replaceAt,
  round4,
  sceneIdFromFile,
  uniqueSceneId,
  type OpsContext,
} from "./opsCore";
export { applyPatch, sceneIdFromFile, uniqueSceneId, type OpsContext } from "./opsCore";
import {
  addLayer,
  isLayerWellFormed,
  layerById,
  layerIndexById,
  layersOf,
  removeLayer,
  splitLayerAt,
  uniqueLayerId,
  type TimelineLayer,
} from "./layerOps";
export * from "./layerOps";

// ================================================================ kiểu chung

export type CueKind = "captions" | "subtitles" | "overlays";
export type CueSelKind = "caption" | "subtitle" | "overlay";

/**
 * Phần tử đang chọn. Scene và layer theo `id` (đổi thứ tự / đổi lớp không lạc),
 * phần còn lại theo chỉ số.
 */
export type Selection =
  | { kind: "scene"; id: string }
  | { kind: "layer"; id: string }
  | { kind: CueSelKind; index: number }
  | { kind: "sfx"; index: number }
  | { kind: "music" }
  | { kind: "voice" };

export const CUE_KIND: Record<CueSelKind, CueKind> = {
  caption: "captions",
  subtitle: "subtitles",
  overlay: "overlays",
};

export const isCueSel = (kind: Selection["kind"]): kind is CueSelKind =>
  kind === "caption" || kind === "subtitle" || kind === "overlay";

export const sameSelection = (a: Selection | null, b: Selection | null): boolean => {
  if (a === b) return true;
  if (!a || !b || a.kind !== b.kind) return false;
  if ("id" in a && "id" in b) return a.id === b.id;
  if ("index" in a && "index" in b) return a.index === b.index;
  return true;
};


export function contextFromPreview(preview: TimelinePreview, fps: number): OpsContext {
  return {
    fps,
    mediaDurationSec: (rel) => {
      const d = preview.media[rel]?.durationSec;
      return typeof d === "number" && Number.isFinite(d) && d > 0 ? d : null;
    },
    sceneRender: (scene) => {
      if (isNonEmpty(scene.src)) return preview.sceneRenders[scene.id] ?? null;
      return isNonEmpty(scene.render) ? scene.render : null;
    },
  };
}

const isNonEmpty = (v: unknown): v is string => typeof v === "string" && v.length > 0;

/** Giây ghi vào meta: căn đúng lưới frame, đủ 6 chữ số để round(x*fps) ra lại đúng frame. */





// ================================================================ scene

export type SceneKind = "footage" | "image" | "hyperframes" | "render" | "empty";

/**
 * Scene phát cái gì - đúng thứ tự ưu tiên của SceneClip sau khi
 * buildPreviewManifest đã gắn `render` cho scene HyperFrames.
 */
export function sceneKind(scene: TimelineScene): SceneKind {
  if (isNonEmpty(scene.src)) return "hyperframes";
  if (isNonEmpty(scene.srcVideo)) return "footage";
  if (isNonEmpty(scene.srcImage)) return "image";
  if (isNonEmpty(scene.render)) return "render";
  return "empty";
}

/**
 * File media có trên đĩa không, theo `preview.mediaVersions` (server chỉ ghi
 * khóa cho file TỒN TẠI). Không có mediaVersions (server cũ) = không biết →
 * coi như có, đừng báo động giả.
 */
export function isMediaMissing(preview: TimelinePreview, rel: unknown): boolean {
  if (typeof rel !== "string" || !rel) return false;
  const versions = preview.mediaVersions;
  return !!versions && !Object.prototype.hasOwnProperty.call(versions, rel);
}

/**
 * File nguồn của scene bị thiếu (footage/ảnh/render khai tay) - null = đủ.
 * Scene HyperFrames chưa render KHÔNG tính là thiếu (đó là "chưa render").
 */
export function sceneMissingMedia(scene: TimelineScene, preview: TimelinePreview): string | null {
  const kind = sceneKind(scene);
  const rel = kind === "footage" || kind === "image" || kind === "render" ? sceneSourcePath(scene) : null;
  return rel && isMediaMissing(preview, rel) ? rel : null;
}

/** Đường dẫn file mà scene hiển thị (để làm nhãn) - null nếu không có. */
export function sceneSourcePath(scene: TimelineScene): string | null {
  switch (sceneKind(scene)) {
    case "hyperframes":
      return scene.src ?? null;
    case "footage":
      return scene.srcVideo ?? null;
    case "image":
      return scene.srcImage ?? null;
    case "render":
      return scene.render ?? null;
    default:
      return null;
  }
}

/**
 * Độ dài TỐI ĐA (frame) của scene theo file thật: HyperFrames không dài hơn bản
 * render (SceneClip phát render từ frame 0, dài hơn là khung đen). null = không giới hạn.
 */
export function sceneMaxFrames(scene: TimelineScene, ctx: OpsContext): number | null {
  const kind = sceneKind(scene);
  if (kind !== "hyperframes" && kind !== "render") return null;
  const render = ctx.sceneRender(scene);
  const sec = render ? ctx.mediaDurationSec(render) : null;
  return sec === null ? null : Math.max(1, Math.floor(sec * ctx.fps + 1e-6));
}

/** Giới hạn tốc độ phát footage (docs/EDITOR-V2-PLAN.md mục 1.1) - nguồn: @engine/duration. */
export { SPEED_MAX, SPEED_MIN };

/**
 * Tốc độ phát hiệu lực của scene footage - ĐÚNG hàm của engine (vắng/sai kiểu/
 * ngoài khoảng = 1). Thời lượng trên timeline = (to - from) / speed, nên
 * trim/tách đổi frame TIMELINE ra frame FILE bằng hệ số này.
 */
export const sceneSpeedOf = (scene: TimelineScene): number =>
  engineSceneSpeedOf(scene as { speed?: unknown });

/** frame timeline → frame trong file footage (theo tốc độ). */
const toFileFrames = (frames: number, speed: number): number => Math.round(frames * speed);
/**
 * Độ dài trên timeline của đoạn [in, out) frame file - cùng công thức với
 * `footageDurationFrames` của engine (làm tròn từng đầu trước, rồi chia tốc độ).
 */
const toTimelineFrames = (fileFrames: number, speed: number): number =>
  Math.max(1, Math.round(fileFrames / speed));

/** Khung [inFrame, outFrame) trong file footage (frame FILE) - null nếu chưa đủ dữ liệu. */
export function footageWindow(
  scene: TimelineScene,
  fps: number,
): { inFrame: number; outFrame: number } | null {
  if (sceneKind(scene) !== "footage") return null;
  const inFrame = Math.round((scene.from ?? 0) * fps);
  if (typeof scene.to === "number") return { inFrame, outFrame: Math.round(scene.to * fps) };
  if (typeof scene.durationInFrames === "number") {
    return { inFrame, outFrame: inFrame + toFileFrames(scene.durationInFrames, sceneSpeedOf(scene)) };
  }
  return null;
}

export const sceneIndexById = (tl: Timeline, id: string): number =>
  tl.scenes.findIndex((s) => s.id === id);


export function reorderScene(tl: Timeline, from: number, to: number): Timeline {
  const n = tl.scenes.length;
  if (from < 0 || from >= n) return tl;
  const target = clampInt(to, 0, n - 1);
  if (target === from) return tl;
  return { ...tl, scenes: moveItem(tl.scenes, from, target) };
}

/**
 * Dời scene `id` sớm hơn (-1) / muộn hơn (+1) một vị trí - bàn phím thay cho
 * kéo-thả đổi thứ tự (Alt+←/→). Đã ở đầu/cuối thì trả lại chính timeline.
 */
export function moveSceneBy(tl: Timeline, id: string, step: -1 | 1): Timeline {
  const from = sceneIndexById(tl, id);
  if (from < 0) return tl;
  const to = from + step;
  if (to < 0 || to >= tl.scenes.length) return tl;
  return reorderScene(tl, from, to);
}

/**
 * Kéo mép scene `delta` frame. Scene nối tuần tự nên đây là trim "ripple":
 * mọi scene phía sau tự dời theo.
 * - footage: mép đầu đổi `from`, mép cuối đổi `to` (giây, căn lưới frame), kẹp
 *   trong [0, độ dài file]; scene có cả `durationInFrames` thì cập nhật luôn cho
 *   khớp (engine ưu tiên durationInFrames).
 * - ảnh / scene chỉ có durationInFrames: đổi độ dài (mép nào cũng vậy).
 * - HyperFrames: chỉ mép cuối, không dài hơn bản render.
 * Luôn còn ít nhất 1 frame.
 */
export function trimScene(
  tl: Timeline,
  index: number,
  edge: "start" | "end",
  delta: number,
  ctx: OpsContext,
  locked: ReadonlySet<string> = new Set(),
): Timeline {
  const trimmed = withPunchInRetimed(tl, trimSceneRaw(tl, index, edge, delta, ctx), index, ctx.fps);
  if (trimmed === tl || tl.audio.voice) return trimmed;
  // Không có track giọng đọc riêng: lời/âm thanh bám vào từng footage clip.
  // Khi trim thay đổi độ dài scene `index`, dời toàn bộ cue/layer/sfx bắt đầu
  // từ cuối scene đó trở đi theo đúng độ lệch để không bị lệch đồng bộ.
  const oldSpans = computeSceneSpans(tl.scenes, ctx.fps);
  const newSpans = computeSceneSpans(trimmed.scenes, ctx.fps);
  const oldEnd = oldSpans[index]?.end;
  const newEnd = newSpans[index]?.end;
  if (oldEnd === undefined || newEnd === undefined || newEnd === oldEnd) return trimmed;
  return shiftTimedFrom(trimmed, oldEnd, newEnd - oldEnd, locked);
}

function trimSceneRaw(
  tl: Timeline,
  index: number,
  edge: "start" | "end",
  delta: number,
  ctx: OpsContext,
): Timeline {
  const scene = tl.scenes[index];
  if (!scene || !Number.isFinite(delta)) return tl;
  const d = Math.round(delta);
  if (d === 0) return tl;
  const { fps } = ctx;
  const kind = sceneKind(scene);

  if (kind === "footage") {
    const win = footageWindow(scene, fps);
    if (!win) return tl;
    const mediaSec = scene.srcVideo ? ctx.mediaDurationSec(scene.srcVideo) : null;
    const mediaFrames =
      mediaSec === null ? Number.POSITIVE_INFINITY : Math.floor(mediaSec * fps + 1e-6);
    // Kéo d frame TIMELINE = d × tốc độ frame trong FILE (tua nhanh 2x: kéo 1 frame ăn 2 frame file)
    const speed = sceneSpeedOf(scene);
    const fd = toFileFrames(d, speed);
    if (fd === 0) return tl;
    let { inFrame, outFrame } = win;
    const patch: Partial<TimelineScene> = {};
    if (edge === "start") {
      inFrame = clampInt(inFrame + fd, 0, outFrame - 1);
      if (inFrame === win.inFrame) return tl;
      patch.from = frameToSec(inFrame, fps);
      // Chưa có `to` (độ dài lấy từ durationInFrames) thì ghi `to` cũ để mép cuối đứng yên
      if (typeof scene.to !== "number") patch.to = frameToSec(outFrame, fps);
    } else {
      // Đã dài quá file sẵn (dữ liệu cũ) thì không cho dài thêm, nhưng vẫn cho co lại
      const upper = Math.max(outFrame, mediaFrames);
      outFrame = clampInt(outFrame + fd, inFrame + 1, upper);
      if (outFrame === win.outFrame) return tl;
      patch.to = frameToSec(outFrame, fps);
      if (typeof scene.from !== "number") patch.from = 0;
    }
    if (typeof scene.durationInFrames === "number") patch.durationInFrames = toTimelineFrames(outFrame - inFrame, speed);
    return { ...tl, scenes: replaceAt(tl.scenes, index, applyPatch(scene, patch)) };
  }

  if (typeof scene.durationInFrames !== "number") return tl;
  if ((kind === "hyperframes" || kind === "render") && edge === "start") return tl;
  const cur = scene.durationInFrames;
  const max = sceneMaxFrames(scene, ctx);
  const upper = max === null ? Number.POSITIVE_INFINITY : Math.max(max, cur);
  const next = clampInt(edge === "end" ? cur + d : cur - d, 1, upper);
  if (next === cur) return tl;
  return {
    ...tl,
    scenes: replaceAt(tl.scenes, index, applyPatch(scene, { durationInFrames: next })),
  };
}

// ---- zoom (camera move) - mirror của scaleAtFrame trong SceneClip

/**
 * Punch-in ĐƠN GIẢN (đúng 2 mốc: frame 0 và cuối scene - thứ inspector tạo ra)
 * phải đi theo độ dài scene: trim/đổi độ dài mà mốc cuối đứng yên thì scene
 * dài ra là zoom dừng sớm rồi đứng hình, ngắn đi là zoom bị cắt giữa chừng.
 * Mốc cuối "đang ở cuối" = frame dur-1 hoặc dur (bản cũ ghi dur). Zoom tùy
 * biến (nhiều mốc, AI viết) thì không đoán - giữ nguyên.
 */
function retimePunchIn(scene: TimelineScene, oldDur: number | null, newDur: number | null): TimelineScene {
  const keys = scene.zoom?.keys;
  if (!scene.zoom || !Array.isArray(keys) || keys.length !== 2 || oldDur === null || newDur === null) return scene;
  if (oldDur === newDur) return scene;
  const [a, b] = sortKeys(keys);
  if (!a || !b || a.frame !== 0 || (b.frame !== oldDur - 1 && b.frame !== oldDur)) return scene;
  const end = Math.max(1, newDur - 1);
  if (b.frame === end) return scene;
  return { ...scene, zoom: { ...scene.zoom, keys: [a, { ...b, frame: end }] } };
}

/** Bọc một thao tác đổi độ dài scene `index`: punch-in đơn giản đi theo (retimePunchIn). */
function withPunchInRetimed(before: Timeline, after: Timeline, index: number, fps: number): Timeline {
  if (after === before) return after;
  const old = before.scenes[index];
  const cur = after.scenes[index];
  if (!old || !cur) return after;
  const next = retimePunchIn(cur, sceneDurationFrames(old, fps), sceneDurationFrames(cur, fps));
  return next === cur ? after : { ...after, scenes: replaceAt(after.scenes, index, next) };
}

const EASE: Record<string, (t: number) => number> = {
  linear: (t) => t,
  out: (t) => 1 - Math.pow(1 - t, 3),
  inOut: (t) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2),
};

const sortKeys = (keys: TimelineZoomKey[]): TimelineZoomKey[] =>
  [...keys].sort((a, b) => a.frame - b.frame);

/** Scale tại `frame` (tính từ đầu scene) - đúng công thức SceneClip. */
export function zoomScaleAt(zoom: TimelineZoom, frame: number): number {
  const keys = sortKeys(zoom.keys);
  if (keys.length === 0) return 1;
  if (frame <= keys[0].frame) return keys[0].scale;
  for (let i = 0; i < keys.length - 1; i += 1) {
    const a = keys[i];
    const b = keys[i + 1];
    if (frame <= b.frame) {
      const span = b.frame - a.frame;
      if (span <= 0) return b.scale;
      const ease = EASE[a.ease ?? "inOut"] ?? EASE.inOut;
      return a.scale + (b.scale - a.scale) * ease((frame - a.frame) / span);
    }
  }
  return keys[keys.length - 1].scale;
}


/** Sai số scale tối đa (tại frame nguyên) khi thay một đoạn ease bằng các mốc tuyến tính. */
const ZOOM_SAMPLE_TOLERANCE = 0.0015;
/** Bước lấy mẫu thưa nhất (frame) - đoạn zoom phẳng không cần mốc dày hơn. */
const ZOOM_SAMPLE_MAX_STEP = 5;
/** max |ease''(t)| trên [0,1] - dùng để chặn sai số nội suy tuyến tính. */
const EASE_MAX_CURVATURE: Record<string, number> = { out: 6, inOut: 12 };

/**
 * Đoạn a→b có ease cong mà điểm cắt rơi VÀO GIỮA: thay đoạn đó bằng các mốc
 * TUYẾN TÍNH lấy mẫu từ đường cong gốc (gồm cả đúng điểm cắt).
 *
 * Vì sao: ease áp cho cả đoạn từ mốc này tới mốc kế. Cắt đôi đoạn rồi để mỗi
 * nửa tự ease lại là ra HAI đường cong khác hẳn bản gốc - tách scene xong
 * camera giật/đổi nhịp dù người dùng không đụng gì tới zoom. Tuyến tính từng
 * khúc thì cắt ở đâu cũng giữ đúng đường.
 *
 * Bước lấy mẫu h chọn theo chặn sai số nội suy tuyến tính
 * |sai số| ≤ h²/8 · max|f''| với f'' = Δscale · ease'' / span², để mọi frame
 * nguyên lệch ≤ ZOOM_SAMPLE_TOLERANCE (đoạn ngắn/zoom mạnh → mốc từng frame,
 * khi đó khớp tuyệt đối tại mọi frame nguyên).
 */
function linearizeSegmentAt(zoom: TimelineZoom, keys: TimelineZoomKey[], cut: number): TimelineZoomKey[] {
  const i = keys.findIndex((k, j) => j < keys.length - 1 && k.frame < cut && cut < keys[j + 1].frame);
  if (i < 0) return keys;
  const a = keys[i];
  const b = keys[i + 1];
  const ease = a.ease ?? "inOut";
  if (ease === "linear") return keys; // tuyến tính: cắt thẳng đã đúng
  const span = b.frame - a.frame;
  const curvature = (EASE_MAX_CURVATURE[ease] ?? EASE_MAX_CURVATURE.inOut) * Math.abs(b.scale - a.scale);
  let step = ZOOM_SAMPLE_MAX_STEP;
  while (step > 1 && (step * step * curvature) / (8 * span * span) > ZOOM_SAMPLE_TOLERANCE) step -= 1;

  const frames = new Set<number>([cut]);
  for (let f = a.frame; f < b.frame; f += step) frames.add(f);
  const samples: TimelineZoomKey[] = [...frames]
    .sort((x, y) => x - y)
    .map((frame) =>
      // Mốc đầu giữ field lạ của `a`; mọi mốc mẫu đều tuyến tính
      frame === a.frame
        ? { ...a, ease: "linear" as const }
        : { frame, scale: round4(zoomScaleAt(zoom, frame)), ease: "linear" as const },
    );
  return [...keys.slice(0, i), ...samples, ...keys.slice(i + 1)];
}

/** Cắt zoom tại `cut` frame thành hai nửa, mỗi nửa ≥ 2 mốc (schema đòi). */
function splitZoom(
  zoom: TimelineZoom,
  cut: number,
  secondDuration: number,
): [TimelineZoom, TimelineZoom] {
  // Đường cong scale phải giữ nguyên qua điểm cắt (xem linearizeSegmentAt)
  const keys = linearizeSegmentAt(zoom, sortKeys(zoom.keys), cut);
  const scale = round4(zoomScaleAt(zoom, cut));
  const segment = [...keys].reverse().find((k) => k.frame <= cut);
  const firstKeys: TimelineZoomKey[] = [
    ...keys.filter((k) => k.frame < cut),
    { frame: cut, scale },
  ];
  if (firstKeys.length < 2) firstKeys.unshift({ frame: 0, scale });
  const secondKeys: TimelineZoomKey[] = [
    { frame: 0, scale, ...(segment?.ease ? { ease: segment.ease } : {}) },
    ...keys.filter((k) => k.frame > cut).map((k) => ({ ...k, frame: k.frame - cut })),
  ];
  if (secondKeys.length < 2) secondKeys.push({ frame: Math.max(1, secondDuration), scale });
  return [
    { ...zoom, keys: firstKeys },
    { ...structuredClone(zoom), keys: secondKeys },
  ];
}

/** Có tách được scene này không (footage / ảnh / scene chỉ có durationInFrames). */
export function canSplitScene(scene: TimelineScene, fps: number): boolean {
  const kind = sceneKind(scene);
  if (kind === "footage") return footageWindow(scene, fps) !== null;
  if (kind === "image" || kind === "empty") return typeof scene.durationInFrames === "number";
  // HyperFrames/render phát nguyên file từ frame 0 - nửa sau sẽ phát lại từ đầu
  return false;
}

/**
 * Điểm cắt (frame FILE) khi tách footage tại `cut` frame TIMELINE.
 * speed = 1: đúng `cut`. Khác 1: thử các frame file quanh cut × speed, chọn cái
 * cho nửa đầu (round(a / speed), cùng công thức engine) gần `cut` nhất mà nửa
 * sau vẫn đủ hình cho phần còn lại (`duration - nửa đầu`; OffthreadVideo của
 * Remotion phát (endAt - startFrom) / speed frame timeline) - không thì đuôi nửa sau đen.
 * Trả `cut` thực dùng để zoom và độ dài cắt cùng một frame.
 */
function footageCutPoint(
  win: { inFrame: number; outFrame: number },
  cut: number,
  duration: number,
  speed: number,
): { cutFrame: number; cut: number } | null {
  const span = win.outFrame - win.inFrame;
  if (speed === 1) return cut > 0 && cut < span ? { cutFrame: win.inFrame + cut, cut } : null;
  const lo = Math.max(1, Math.floor((cut - 1) * speed) - 1);
  const hi = Math.min(span - 1, Math.ceil((cut + 1) * speed) + 1);
  let best: { rel: number; first: number; score: number } | null = null;
  for (let rel = lo; rel <= hi; rel += 1) {
    const firstDur = toTimelineFrames(rel, speed);
    const secondDur = duration - firstDur;
    if (secondDur <= 0) continue;
    const covered = Math.ceil((span - rel) / speed) >= secondDur;
    const score = Math.abs(firstDur - cut) + (covered ? 0 : duration);
    if (!best || score < best.score) best = { rel, first: firstDur, score };
  }
  return best ? { cutFrame: win.inFrame + best.rel, cut: best.first } : null;
}

/**
 * Tách scene tại `offset` frame tính từ đầu scene. Nửa đầu giữ id cũ, nửa sau
 * nhận `newId`. Cả hai mang đủ field lạ; zoom được cắt liền mạch tại điểm tách;
 * nửa đầu cắt thẳng (overlap 0), nửa sau giữ chuyển cảnh cũ sang scene kế.
 */
export function splitSceneAt(
  tl: Timeline,
  index: number,
  offset: number,
  newId: string,
  ctx: OpsContext,
): Timeline {
  const scene = tl.scenes[index];
  if (!scene || !canSplitScene(scene, ctx.fps)) return tl;
  if (!newId || tl.scenes.some((s) => s.id === newId)) return tl;
  const duration = sceneDurationFrames(scene, ctx.fps);
  let cut = Math.round(offset);
  if (duration === null || cut <= 0 || cut >= duration) return tl;

  const first: TimelineScene = { ...scene };
  const second: TimelineScene = { ...structuredClone(scene), id: newId };

  if (sceneKind(scene) === "footage") {
    const win = footageWindow(scene, ctx.fps);
    if (!win) return tl;
    const speed = sceneSpeedOf(scene);
    // `cut` là frame TIMELINE; điểm cắt trong file chọn qua tốc độ phát, và
    // `cut` có thể nhích tới frame gần nhất cắt được (tua chậm: 1 frame file = nhiều frame timeline)
    const point = footageCutPoint(win, cut, duration, speed);
    if (!point) return tl;
    cut = point.cut;
    const cutFrame = point.cutFrame;
    first.from = frameToSec(win.inFrame, ctx.fps);
    first.to = frameToSec(cutFrame, ctx.fps);
    second.from = first.to;
    second.to = frameToSec(win.outFrame, ctx.fps);
    // Giữ nguyên giá trị gốc của mép không bị cắt (có thể không nằm đúng lưới frame)
    if (typeof scene.from === "number") first.from = scene.from;
    if (typeof scene.to === "number") second.to = scene.to;
    if (typeof scene.durationInFrames === "number") {
      first.durationInFrames = cut;
      second.durationInFrames = duration - cut;
    } else if (toTimelineFrames(win.outFrame - cutFrame, speed) !== duration - cut) {
      // Hai nửa phải cộng lại ĐÚNG độ dài cũ: lệch một frame là mọi scene phía
      // sau trượt khỏi phụ đề/sfx/layer (frame tuyệt đối). Làm tròn (to-from)/speed
      // từng nửa có thể lệch 1 → chốt độ dài nửa sau bằng durationInFrames.
      second.durationInFrames = duration - cut;
    }
  } else {
    first.durationInFrames = cut;
    second.durationInFrames = duration - cut;
  }

  // Điểm tách rơi vào vùng chuyển cảnh (transitionOverlap) với scene trước/sau:
  // nửa nằm trong vùng đó ngắn hơn độ chồng → phép kẹp overlap (trình phát,
  // assemble) co độ chồng lại → mọi scene phía sau trượt khỏi phụ đề/sfx/layer
  // (frame tuyệt đối). Không tách ở đó.
  const overlapIn = index > 0 ? effectiveOverlap(tl.scenes, index - 1, ctx.fps) : 0;
  const overlapOut = index < tl.scenes.length - 1 ? effectiveOverlap(tl.scenes, index, ctx.fps) : 0;
  if (cut < overlapIn || duration - cut < overlapOut) return tl;

  if (scene.zoom && Array.isArray(scene.zoom.keys) && scene.zoom.keys.length > 0) {
    const [z1, z2] = splitZoom(scene.zoom, cut, duration - cut);
    first.zoom = z1;
    second.zoom = z2;
  }
  if (typeof scene.transitionOverlap === "number") first.transitionOverlap = 0;

  const scenes = tl.scenes.slice();
  scenes.splice(index, 1, first, second);
  return { ...tl, scenes };
}

/**
 * Patch NÔNG một scene - theo `id` (hợp đồng v2: inspector/canvas gọi theo id)
 * hoặc theo chỉ số (nơi gọi cũ). Object lồng (transform, color, crop…) được
 * THAY NGUYÊN: nơi gọi tự spread giá trị cũ.
 */
export function patchScene(tl: Timeline, idOrIndex: string | number, patch: Partial<TimelineScene>): Timeline {
  const index = typeof idOrIndex === "number" ? idOrIndex : sceneIndexById(tl, idOrIndex);
  const scene = tl.scenes[index];
  if (!scene) return tl;
  const next = applyPatch(scene, patch);
  return next === scene ? tl : { ...tl, scenes: replaceAt(tl.scenes, index, next) };
}

/** Đặt in/out (frame trong file) cho scene footage - kẹp như trimScene. */
export function setFootageWindow(
  tl: Timeline,
  index: number,
  inFrame: number,
  outFrame: number,
  ctx: OpsContext,
): Timeline {
  const scene = tl.scenes[index];
  if (!scene || sceneKind(scene) !== "footage") return tl;
  const mediaSec = scene.srcVideo ? ctx.mediaDurationSec(scene.srcVideo) : null;
  const max = mediaSec === null ? Number.POSITIVE_INFINITY : Math.floor(mediaSec * ctx.fps + 1e-6);
  const a = clampInt(inFrame, 0, Math.max(0, max - 1));
  const b = clampInt(outFrame, a + 1, Math.max(a + 1, max));
  const patch: Partial<TimelineScene> = {
    from: frameToSec(a, ctx.fps),
    to: frameToSec(b, ctx.fps),
  };
  // in/out là frame FILE; durationInFrames (nếu có) là frame TIMELINE - qua tốc độ
  if (typeof scene.durationInFrames === "number") patch.durationInFrames = toTimelineFrames(b - a, sceneSpeedOf(scene));
  return withPunchInRetimed(tl, patchScene(tl, index, patch), index, ctx.fps);
}

/**
 * Đổi tốc độ phát scene footage (1 = xóa khóa). Engine ƯU TIÊN `durationInFrames`
 * và bỏ qua `speed` khi tính độ dài, nên scene có sẵn durationInFrames phải tính
 * lại cùng lúc = (out - in) / tốc độ mới - không thì Sequence giữ độ dài cũ
 * trong khi video kết thúc sớm (tua nhanh → đuôi đen) hoặc bị cắt (tua chậm).
 * Chưa có `to` (độ dài đang lấy từ durationInFrames × tốc độ cũ) thì chốt `to`
 * từ khung hiện tại trước, để đoạn file đã chọn đứng yên.
 */
export function setSceneSpeed(tl: Timeline, index: number, speed: number, ctx: OpsContext): Timeline {
  const scene = tl.scenes[index];
  if (!scene || sceneKind(scene) !== "footage" || !Number.isFinite(speed)) return tl;
  const v = Math.min(SPEED_MAX, Math.max(SPEED_MIN, speed));
  const patch: Partial<TimelineScene> = { speed: v === 1 ? undefined : v };
  if (typeof scene.durationInFrames === "number") {
    const win = footageWindow(scene, ctx.fps);
    if (win) {
      if (typeof scene.from !== "number") patch.from = 0;
      if (typeof scene.to !== "number") patch.to = frameToSec(win.outFrame, ctx.fps);
      patch.durationInFrames = toTimelineFrames(win.outFrame - win.inFrame, v);
    }
  }
  return withPunchInRetimed(tl, patchScene(tl, index, patch), index, ctx.fps);
}

/** Đổi độ dài (frame) của scene ảnh/HyperFrames - kẹp [1, bản render]. */
export function setSceneDuration(
  tl: Timeline,
  index: number,
  frames: number,
  ctx: OpsContext,
): Timeline {
  const scene = tl.scenes[index];
  if (!scene || sceneKind(scene) === "footage") return tl;
  const max = sceneMaxFrames(scene, ctx);
  const cur = typeof scene.durationInFrames === "number" ? scene.durationInFrames : 1;
  const upper = max === null ? Number.POSITIVE_INFINITY : Math.max(max, cur);
  return withPunchInRetimed(tl, patchScene(tl, index, { durationInFrames: clampInt(frames, 1, upper) }), index, ctx.fps);
}

/** transitionOverlap sang scene kế (frame) - 0 = cắt thẳng thì xóa khóa. */
export function setTransitionOverlap(tl: Timeline, index: number, frames: number): Timeline {
  if (index < 0 || index >= tl.scenes.length) return tl;
  const v = Math.max(0, Math.round(frames));
  return patchScene(tl, index, { transitionOverlap: v > 0 ? v : undefined });
}

export interface PunchIn {
  startScale: number;
  endScale: number;
  ease: "linear" | "out" | "inOut";
}

/**
 * Punch-in đơn giản: hai mốc (đầu scene → cuối scene). Ghi đè `zoom.keys` nhưng
 * giữ `origin` và field lạ của zoom. null = bỏ zoom.
 */
export function setScenePunchIn(
  tl: Timeline,
  index: number,
  punch: PunchIn | null,
  ctx: OpsContext,
): Timeline {
  const scene = tl.scenes[index];
  if (!scene) return tl;
  if (punch === null) return patchScene(tl, index, { zoom: undefined });
  const duration = sceneDurationFrames(scene, ctx.fps) ?? 1;
  // Mốc cuối ở frame CUỐI của scene (dur-1): tới đúng khung cuối là đạt scale đích
  const keys: TimelineZoomKey[] = [
    { frame: 0, scale: punch.startScale, ease: punch.ease },
    { frame: Math.max(1, duration - 1), scale: punch.endScale },
  ];
  return patchScene(tl, index, { zoom: { ...(scene.zoom ?? {}), keys } });
}

/** Đọc punch-in từ zoom hiện có: null = không zoom; `custom` = nhiều hơn 2 mốc. */
export function readPunchIn(
  scene: TimelineScene,
): { punch: PunchIn; custom: boolean } | null {
  const keys = scene.zoom?.keys;
  if (!Array.isArray(keys) || keys.length === 0) return null;
  const sorted = sortKeys(keys);
  const first = sorted[0];
  const last = sorted[sorted.length - 1];
  return {
    punch: { startScale: first.scale, endScale: last.scale, ease: first.ease ?? "inOut" },
    custom: sorted.length > 2 || first.frame !== 0,
  };
}

// ================================================================ cue

type BaseCue = { from: number; durationInFrames: number };

const cueEnd = (cue: BaseCue): number => cue.from + cue.durationInFrames;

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

function shiftWords(cue: TimelineCaptionCue, delta: number): TimelineCaptionCue {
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

// ================================================================ chuẩn hóa

/**
 * Bản server trả về đã điền mặc định, nhưng meta.json do agent ghi tay có thể
 * còn khóa `null` (captions/subtitles/overlays/audio/subtitleStyle) hoặc audio
 * thiếu nhánh. Coi `null` là VẮNG MẶT - giống server chuẩn hóa trước khi render -
 * để mọi thao tác phía sau khỏi phải phòng thủ. Đã chuẩn thì trả lại chính nó.
 */
export function normalizeTimeline(tl: Timeline): Timeline {
  const raw: Partial<Record<keyof Timeline, unknown>> = tl;
  const audioRaw: unknown = raw.audio;
  const audio = audioRaw !== null && typeof audioRaw === "object" ? tl.audio : null;
  const ok =
    Array.isArray(raw.scenes) &&
    Array.isArray(raw.captions) &&
    Array.isArray(raw.subtitles) &&
    Array.isArray(raw.overlays) &&
    audio !== null &&
    Array.isArray(audio.sfx) &&
    audio.voice !== undefined &&
    audio.music !== undefined &&
    raw.subtitleStyle !== null;
  if (ok) return tl;
  const next: Timeline = {
    ...tl,
    scenes: Array.isArray(raw.scenes) ? tl.scenes : [],
    captions: Array.isArray(raw.captions) ? tl.captions : [],
    subtitles: Array.isArray(raw.subtitles) ? tl.subtitles : [],
    overlays: Array.isArray(raw.overlays) ? tl.overlays : [],
    audio: {
      ...(audio ?? {}),
      voice: audio?.voice ?? null,
      sfx: audio && Array.isArray(audio.sfx) ? audio.sfx : [],
      music: audio?.music ?? null,
    },
  };
  if (raw.subtitleStyle === null) delete next.subtitleStyle;
  return next;
}

// ================================================================ audio

/** Như moveCue: `maxStart` chặn kéo sfx ra sau hết video. */
export function moveSfx(
  tl: Timeline,
  index: number,
  delta: number,
  maxStart: number = Number.POSITIVE_INFINITY,
): Timeline {
  const sfx = tl.audio.sfx[index];
  const d = Math.round(delta);
  if (!sfx || !Number.isFinite(d) || d === 0) return tl;
  const atFrame = Math.min(Math.max(0, sfx.atFrame + d), Math.max(sfx.atFrame, maxStart));
  if (atFrame === sfx.atFrame) return tl;
  return patchSfx(tl, index, { atFrame });
}

export function patchSfx(tl: Timeline, index: number, patch: Partial<TimelineSfx>): Timeline {
  const sfx = tl.audio.sfx[index];
  if (!sfx) return tl;
  const next = applyPatch(sfx, patch);
  if (next === sfx) return tl;
  return { ...tl, audio: { ...tl.audio, sfx: replaceAt(tl.audio.sfx, index, next) } };
}

export function patchMusic(tl: Timeline, patch: Partial<TimelineMusic>): Timeline {
  const music = tl.audio.music;
  if (!music) return tl;
  const next = applyPatch(music, patch);
  return next === music ? tl : { ...tl, audio: { ...tl.audio, music: next } };
}

// ================================================================ theo selection

/** Phần tử còn tồn tại trong timeline không (sau undo / AI sửa / xóa). */
export function selectionExists(tl: Timeline, sel: Selection | null): boolean {
  if (!sel) return false;
  switch (sel.kind) {
    case "scene":
      return sceneIndexById(tl, sel.id) >= 0;
    case "caption":
    case "subtitle":
    case "overlay":
      return sel.index >= 0 && sel.index < cueList(tl, CUE_KIND[sel.kind]).length;
    case "sfx":
      return sel.index >= 0 && sel.index < tl.audio.sfx.length;
    case "music":
      return tl.audio.music !== null;
    case "voice":
      return tl.audio.voice !== null;
    case "layer":
      return layerIndexById(tl, sel.id) >= 0;
  }
}

/** Xóa được không - scene cuối cùng và giọng đọc thì không (xem deleteSelection). */
export function canDelete(tl: Timeline, sel: Selection | null): boolean {
  if (!sel || !selectionExists(tl, sel)) return false;
  if (sel.kind === "scene") return tl.scenes.length > 1;
  return sel.kind !== "voice";
}

/**
 * Xóa phần tử đang chọn. Không xóa scene CUỐI CÙNG (composition cần ≥ 1 scene,
 * trình phát sẽ hỏng) và không xóa giọng đọc (xương sống đồng bộ - đổi giọng là
 * việc của AI/luồng TTS, không phải một phím Delete).
 */
export function deleteSelection(
  tl: Timeline,
  sel: Selection | null,
  fps?: number,
  locked: ReadonlySet<string> = new Set(),
): Timeline {
  if (!sel || !canDelete(tl, sel)) return tl;
  switch (sel.kind) {
    case "scene": {
      const idx = sceneIndexById(tl, sel.id);
      if (idx < 0) return tl;
      const oldSpans = fps ? computeSceneSpans(tl.scenes, fps) : null;
      const nextScenes = tl.scenes.filter((s) => s.id !== sel.id);
      // Nếu xóa scene B nằm giữa A và C, bỏ transitionOverlap cũ của A để A
      // không tự crossfade thẳng sang C ngoài ý muốn.
      if (idx > 0 && nextScenes[idx - 1]?.transitionOverlap) {
        nextScenes[idx - 1] = { ...nextScenes[idx - 1], transitionOverlap: 0 };
      }
      const next: Timeline = { ...tl, scenes: nextScenes };
      if (!fps || !oldSpans || tl.audio.voice) return next;
      const newSpans = computeSceneSpans(nextScenes, fps);
      const oldNextStart = oldSpans[idx + 1]?.start;
      const newNextStart = newSpans[idx]?.start;
      if (oldNextStart === undefined || newNextStart === undefined || newNextStart === oldNextStart) {
        return next;
      }
      return shiftTimedFrom(next, oldNextStart, newNextStart - oldNextStart, locked);
    }
    case "caption":
      return { ...tl, captions: tl.captions.filter((_, i) => i !== sel.index) };
    case "subtitle":
      return { ...tl, subtitles: tl.subtitles.filter((_, i) => i !== sel.index) };
    case "overlay":
      return { ...tl, overlays: tl.overlays.filter((_, i) => i !== sel.index) };
    case "sfx":
      return { ...tl, audio: { ...tl.audio, sfx: tl.audio.sfx.filter((_, i) => i !== sel.index) } };
    case "music":
      return { ...tl, audio: { ...tl.audio, music: null } };
    case "layer":
      return removeLayer(tl, sel.id);
    case "voice":
      return tl;
  }
}

/**
 * Chỗ đặt bản nhân bản của cue `index` (dài `dur`): ngay sau bản gốc nếu lọt
 * trước cue kế tiếp trên CÙNG track, không thì khe trống đầu tiên đủ dài phía
 * sau, hết khe thì sau cue cuối. Đặt đè lên cue kế là hai câu chồng nhau.
 */
function freeSlotAfter(list: BaseCue[], index: number, dur: number): number {
  const self = list[index];
  let at = cueEnd(self);
  const others = list
    .filter((c, i) => i !== index && c && Number.isFinite(c.from) && Number.isFinite(c.durationInFrames))
    .sort((a, b) => a.from - b.from);
  for (const c of others) {
    if (cueEnd(c) <= at) continue; // nằm hẳn trước chỗ đang xét
    if (c.from >= at + dur) break; // khe [at, at+dur) trống
    at = Math.max(at, cueEnd(c));
  }
  return at;
}

/** Vị trí chèn theo thứ tự thời gian (cùng mốc thì đứng sau) - như addCue. */
const sortedInsertIndex = (list: BaseCue[], from: number): number => {
  const i = list.findIndex((c) => c && c.from > from);
  return i === -1 ? list.length : i;
};

export function canDuplicate(tl: Timeline, sel: Selection | null): boolean {
  if (!sel || !selectionExists(tl, sel)) return false;
  // Nhân bản dữ liệu lỗi chỉ đẻ thêm dữ liệu lỗi (và chặn lưu khóa đó)
  if (!isWellFormed(tl, sel)) return false;
  return sel.kind !== "music" && sel.kind !== "voice";
}

/**
 * Nhân bản phần tử đang chọn, trả về timeline mới + selection trỏ vào bản sao.
 * Scene: chèn ngay sau, id mới. Cue: đặt nối ngay sau cue gốc (karaoke dời từ
 * theo). Sfx: lùi 1 giây.
 */
export function duplicateSelection(
  tl: Timeline,
  sel: Selection | null,
  fps: number,
): { timeline: Timeline; selection: Selection | null } {
  if (!sel || !canDuplicate(tl, sel)) return { timeline: tl, selection: sel };
  switch (sel.kind) {
    case "scene": {
      const index = sceneIndexById(tl, sel.id);
      const copy: TimelineScene = {
        ...structuredClone(tl.scenes[index]),
        id: uniqueSceneId(tl.scenes, sel.id),
      };
      const scenes = tl.scenes.slice();
      scenes.splice(index + 1, 0, copy);
      return { timeline: { ...tl, scenes }, selection: { kind: "scene", id: copy.id } };
    }
    case "caption": {
      const cue = tl.captions[sel.index];
      const from = freeSlotAfter(tl.captions, sel.index, cue.durationInFrames);
      const copy = shiftWords({ ...structuredClone(cue), from }, from - cue.from);
      const at = sortedInsertIndex(tl.captions, from);
      const captions = tl.captions.slice();
      captions.splice(at, 0, copy);
      return { timeline: { ...tl, captions }, selection: { kind: "caption", index: at } };
    }
    case "subtitle": {
      const cue = tl.subtitles[sel.index];
      const from = freeSlotAfter(tl.subtitles, sel.index, cue.durationInFrames);
      const at = sortedInsertIndex(tl.subtitles, from);
      const subtitles = tl.subtitles.slice();
      subtitles.splice(at, 0, { ...structuredClone(cue), from });
      return { timeline: { ...tl, subtitles }, selection: { kind: "subtitle", index: at } };
    }
    case "overlay": {
      const cue = tl.overlays[sel.index];
      const from = freeSlotAfter(tl.overlays, sel.index, cue.durationInFrames);
      const at = sortedInsertIndex(tl.overlays, from);
      const overlays = tl.overlays.slice();
      overlays.splice(at, 0, { ...structuredClone(cue), from });
      return { timeline: { ...tl, overlays }, selection: { kind: "overlay", index: at } };
    }
    case "sfx": {
      const sfx = tl.audio.sfx[sel.index];
      const list = tl.audio.sfx.slice();
      list.splice(sel.index + 1, 0, {
        ...structuredClone(sfx),
        atFrame: sfx.atFrame + Math.max(1, Math.round(fps)),
      });
      return {
        timeline: { ...tl, audio: { ...tl.audio, sfx: list } },
        selection: { kind: "sfx", index: sel.index + 1 },
      };
    }
    case "layer": {
      // Bản sao nối ngay sau bản gốc (như cue), nằm NGAY TRÊN bản gốc về lớp
      const layers = layersOf(tl);
      const index = layerIndexById(tl, sel.id);
      const src = layers[index];
      const copy: TimelineLayer = {
        ...structuredClone(src),
        id: uniqueLayerId(layers, src.id),
        from: src.from + src.durationInFrames,
      };
      const next = layers.slice();
      next.splice(index + 1, 0, copy);
      return { timeline: { ...tl, layers: next }, selection: { kind: "layer", id: copy.id } };
    }
    default:
      return { timeline: tl, selection: sel };
  }
}

/**
 * Tách tại playhead: phần tử đang chọn nếu nó nằm dưới playhead, không thì
 * scene đang phát. Trả `null` khi không có gì tách được.
 */
export function splitAtPlayhead(
  tl: Timeline,
  sel: Selection | null,
  frame: number,
  spans: { id: string; start: number; end: number }[],
  ctx: OpsContext,
): { timeline: Timeline; selection: Selection | null } | null {
  if (sel && isCueSel(sel.kind) && "index" in sel) {
    const next = splitCueAt(tl, CUE_KIND[sel.kind], sel.index, frame);
    if (next !== tl) return { timeline: next, selection: sel };
  }
  if (sel?.kind === "layer") {
    // Layer đang chọn nằm dưới playhead thì tách nó; không thì rơi xuống scene như cũ
    const next = splitLayerAt(tl, sel.id, frame, uniqueLayerId(layersOf(tl), sel.id), ctx.fps);
    if (next !== tl) return { timeline: next, selection: sel };
  }
  // Scene: ưu tiên scene đang chọn nếu playhead nằm trong nó, không thì scene
  // trên cùng tại playhead (chỗ chồng lấn thì scene sau nằm trên)
  const under = spans.filter((s) => frame > s.start && frame < s.end);
  const chosen =
    (sel?.kind === "scene" ? under.find((s) => s.id === sel.id) : undefined) ??
    under[under.length - 1];
  if (!chosen) return null;
  const index = sceneIndexById(tl, chosen.id);
  const newId = uniqueSceneId(tl.scenes, chosen.id);
  const next = splitSceneAt(tl, index, frame - chosen.start, newId, ctx);
  if (next === tl) return null;
  return { timeline: next, selection: { kind: "scene", id: chosen.id } };
}

// ================================================================ thêm mới (thư viện, thêm tại playhead)


/**
 * Nối các đoạn cắt (từ một hay nhiều video, đúng thứ tự cho trước) vào cuối timeline.
 * Id mỗi scene = "<tên-file-kebab>-c<n>" (n đếm riêng theo từng file), không trùng id đang có.
 * Thuần túy - dùng chung cho "ráp đoạn từ một video" và "ráp xuyên nhiều video".
 */
export function appendCutScenes(
  tl: Timeline,
  cuts: ReadonlyArray<{ rel: string; from: number; to: number }>,
): Timeline {
  if (cuts.length === 0) return tl;
  const used = new Set(tl.scenes.map((s) => s.id));
  const bases = new Map<string, string>();
  const counters = new Map<string, number>();
  const added = cuts.map((c) => {
    if (!bases.has(c.rel)) bases.set(c.rel, sceneIdFromFile(tl.scenes, c.rel));
    const n = (counters.get(c.rel) ?? 0) + 1;
    counters.set(c.rel, n);
    let id = `${bases.get(c.rel)}-c${n}`;
    while (used.has(id)) id += "x";
    used.add(id);
    return { id, srcVideo: c.rel, from: c.from, to: c.to };
  });
  return { ...tl, scenes: [...tl.scenes, ...added] };
}

/**
 * Gỡ mọi tham chiếu tới file `relPath` (đường dẫn trong project) khỏi timeline - dùng khi
 * người dùng xóa asset: scene/layer dùng file, giọng đọc, sfx, nhạc nền. Không có tham
 * chiếu nào thì trả lại CHÍNH timeline (không tạo bước lịch sử vô nghĩa).
 */
export function removeAssetReferences(tl: Timeline, relPath: string): Timeline {
  const scenes = tl.scenes.filter((s) => s.srcVideo !== relPath && s.srcImage !== relPath && s.src !== relPath);
  const layers = (tl.layers ?? []).filter((l) => l.src !== relPath);
  const sfx = (tl.audio.sfx ?? []).filter((s) => s.file !== relPath);
  const voiceHit = tl.audio.voice === relPath;
  const musicHit = tl.audio.music?.file === relPath;
  const unchanged =
    scenes.length === tl.scenes.length &&
    layers.length === (tl.layers ?? []).length &&
    sfx.length === (tl.audio.sfx ?? []).length &&
    !voiceHit &&
    !musicHit;
  if (unchanged) return tl;
  return {
    ...tl,
    scenes,
    // `layers` là khóa tùy chọn - project không có thì không tự ghi `layers: []`
    ...(Array.isArray(tl.layers) ? { layers } : {}),
    audio: {
      ...tl.audio,
      voice: voiceHit ? null : tl.audio.voice,
      sfx,
      music: musicHit ? null : tl.audio.music,
    },
  };
}

/** Độ dài (giây) của scene footage mới khi KHÔNG đo được thời lượng file. */
export const NEW_FOOTAGE_FALLBACK_SEC = 5;
/** Độ dài (giây) của scene ảnh mới. */
export const NEW_IMAGE_SEC = 3;

/**
 * Scene footage mới: NGUYÊN file, giữ tiếng gốc - người dùng thả video vào là
 * muốn thấy và nghe đúng video đó (bản cũ cắt còn 5 giây + tắt tiếng khiến clip
 * bị hụt và câm). Muốn ngắn hơn thì trim, muốn câm thì bật "Tắt tiếng" ở Inspector.
 * `durationSec` chưa biết thì tạm lấy 5 giây.
 */
export function newFootageScene(
  id: string,
  relPath: string,
  durationSec: number | null,
  fps: number,
): TimelineScene {
  const fileFrames =
    durationSec !== null && Number.isFinite(durationSec) && durationSec > 0
      ? Math.floor(durationSec * fps + 1e-6)
      : Math.round(NEW_FOOTAGE_FALLBACK_SEC * fps);
  const frames = Math.max(1, fileFrames);
  return { id, srcVideo: relPath, from: 0, to: frameToSec(frames, fps) };
}

/** Scene ảnh tĩnh mới - 3 giây. */
export function newImageScene(id: string, relPath: string, fps: number): TimelineScene {
  return { id, srcImage: relPath, durationInFrames: Math.max(1, Math.round(NEW_IMAGE_SEC * fps)) };
}

/**
 * Chèn scene vào vị trí `index` (kẹp [0, số scene]). Id trùng/rỗng → không làm
 * gì (trả về chính timeline) - id do nơi gọi sinh bằng sceneIdFromFile.
 */
export function addScene(tl: Timeline, index: number, scene: TimelineScene): Timeline {
  if (!scene.id || tl.scenes.some((s) => s.id === scene.id)) return tl;
  const at = clampInt(Number.isFinite(index) ? index : tl.scenes.length, 0, tl.scenes.length);
  const scenes = tl.scenes.slice();
  scenes.splice(at, 0, scene);
  return { ...tl, scenes };
}

/** Âm lượng mặc định của sfx thêm từ editor. */
export const NEW_SFX_VOLUME = 0.8;

/**
 * Thêm một sfx tại `atFrame` (frame tuyệt đối). Nối vào CUỐI mảng - thứ tự
 * trong mảng không ảnh hưởng lúc phát - nên chỉ số của sfx cũ không đổi
 * (selection đang trỏ vào chúng vẫn đúng). Trả kèm selection của sfx mới.
 */
export function addSfx(
  tl: Timeline,
  file: string,
  atFrame: number,
  volume: number = NEW_SFX_VOLUME,
): { timeline: Timeline; selection: Selection | null } {
  if (!file || !Number.isFinite(atFrame)) return { timeline: tl, selection: null };
  const sfx: TimelineSfx = {
    file,
    atFrame: Math.max(0, Math.round(atFrame)),
    volume: Math.min(1, Math.max(0, volume)),
  };
  const list = [...tl.audio.sfx, sfx];
  return {
    timeline: { ...tl, audio: { ...tl.audio, sfx: list } },
    selection: { kind: "sfx", index: list.length - 1 },
  };
}

/** Mức nhạc nền mặc định: nền nhẹ, hạ sâu dưới lời (skill background-music). */
export const NEW_MUSIC_DEFAULTS = { volume: 0.25, duckVolume: 0.1 } as const;

/**
 * Đặt nhạc nền. Chưa có nhạc → mức mặc định. Đã có → THAY FILE, giữ nguyên mức
 * âm lượng/duck người dùng đã chỉnh, các đoạn có lời (`speech` - tính từ
 * transcript, không phụ thuộc bài nhạc) và field lạ.
 */
export function setMusic(tl: Timeline, file: string): Timeline {
  if (!file) return tl;
  const cur = tl.audio.music;
  if (!cur) {
    return { ...tl, audio: { ...tl.audio, music: { file, ...NEW_MUSIC_DEFAULTS } } };
  }
  if (cur.file === file) return tl;
  return { ...tl, audio: { ...tl.audio, music: { ...cur, file } } };
}

/** Độ dài mặc định (giây) của cue thêm tại playhead. */
export const NEW_CUE_SEC = 2;

export type NewCue =
  | { kind: "overlay"; text: string }
  | { kind: "subtitle"; text: string }
  | { kind: "caption"; word: string };

/**
 * Thêm một cue bắt đầu tại `from`, dài `durationInFrames`. Chèn theo thứ tự thời
 * gian (cue cùng mốc thì đứng sau) để danh sách trong meta.json vẫn dễ đọc.
 * - highlight: một mẩu chữ, key chính, màu nóng;
 * - phụ đề: một dòng chữ;
 * - karaoke: MỘT từ phủ hết cue (sửa/thêm từ trong inspector).
 * Trả kèm selection của cue mới để inspector mở ngay.
 */
export function addCue(
  tl: Timeline,
  cue: NewCue,
  from: number,
  durationInFrames: number,
): { timeline: Timeline; selection: Selection | null } {
  const start = Math.max(0, Math.round(from));
  const dur = Math.max(1, Math.round(durationInFrames));
  if (!Number.isFinite(start) || !Number.isFinite(dur)) return { timeline: tl, selection: null };
  const insertAt = (list: BaseCue[]): number => {
    const i = list.findIndex((c) => c.from > start);
    return i === -1 ? list.length : i;
  };
  switch (cue.kind) {
    case "overlay": {
      const text = cue.text.trim();
      if (!text) return { timeline: tl, selection: null };
      const at = insertAt(tl.overlays);
      const overlays = tl.overlays.slice();
      overlays.splice(at, 0, {
        from: start,
        durationInFrames: dur,
        parts: [{ t: text }],
        tier: "main",
        accent: "hot",
      });
      return { timeline: { ...tl, overlays }, selection: { kind: "overlay", index: at } };
    }
    case "subtitle": {
      const text = cue.text.trim();
      if (!text) return { timeline: tl, selection: null };
      const at = insertAt(tl.subtitles);
      const subtitles = tl.subtitles.slice();
      subtitles.splice(at, 0, { from: start, durationInFrames: dur, text });
      return { timeline: { ...tl, subtitles }, selection: { kind: "subtitle", index: at } };
    }
    case "caption": {
      const word = cue.word.trim();
      if (!word) return { timeline: tl, selection: null };
      const at = insertAt(tl.captions);
      const captions = tl.captions.slice();
      captions.splice(at, 0, {
        from: start,
        durationInFrames: dur,
        words: [{ text: word, start, end: start + dur }],
      });
      return { timeline: { ...tl, captions }, selection: { kind: "caption", index: at } };
    }
  }
}

/**
 * Chỗ đặt cue mới thêm tại playhead `frame`: mặc định dài 2 giây bắt đầu tại
 * playhead; gần cuối video thì co lại cho kết thúc cùng video; còn chưa tới nửa
 * giây (playhead ở End…) thì LÙI điểm bắt đầu về 2 giây trước cuối - cue vài
 * frame không ai đọc kịp, mà cue thò ra sau hết video thì không bao giờ hiện.
 * Video ngắn hơn 2 giây: phủ cả video (≥ 1 frame).
 */
export function newCuePlacement(
  frame: number,
  totalFrames: number,
  fps: number,
): { from: number; durationInFrames: number } {
  const total = Math.max(1, Math.round(totalFrames));
  const full = Math.max(1, Math.round(NEW_CUE_SEC * fps));
  const from = Math.min(Math.max(0, Math.round(frame)), total - 1);
  const remaining = total - from;
  if (remaining >= full) return { from, durationInFrames: full };
  if (remaining >= Math.round(fps / 2)) return { from, durationInFrames: remaining };
  const start = Math.max(0, total - full);
  return { from: start, durationInFrames: Math.max(1, total - start) };
}

/**
 * Vị trí chèn scene theo frame trên timeline: trước scene có điểm giữa nằm sau
 * `frame`, không có thì cuối cùng - cùng luật với kéo đổi thứ tự scene.
 */
export function sceneInsertIndexAt(spans: { start: number; end: number }[], frame: number): number {
  const i = spans.findIndex((s) => frame < (s.start + s.end) / 2);
  return i === -1 ? spans.length : i;
}

/**
 * Chèn scene vào ĐÚNG `frame` (ô "Tạo bằng AI tại đây" của timeline): mốc nằm
 * trong lòng một scene (cách hai mép ≥ nửa giây) thì tách scene đó tại mốc rồi
 * chèn vào giữa; sát mép thì chèn ở ranh giới như sceneInsertIndexAt.
 *
 * Scene chèn vào đẩy hình phía sau lùi lại. Không có track giọng đọc riêng thì
 * lời nằm trong footage và lùi theo hình - karaoke/phụ đề/highlight/layer/sfx BẮT
 * ĐẦU từ chỗ chèn cũng lùi đúng chừng đó, không thì lệch tiếng. Có `audio.voice`
 * thì giọng không lùi, cue bám giọng nên để nguyên. Track trong `locked` (người
 * dùng khóa ở timeline) không bao giờ bị dời.
 */
export function insertSceneAtFrame(
  tl: Timeline,
  scene: TimelineScene,
  frame: number,
  spans: { id: string; start: number; end: number }[],
  ctx: OpsContext,
  locked: ReadonlySet<string> = new Set(),
): Timeline {
  const margin = Math.round(ctx.fps / 2);
  const under = spans.filter((s) => frame - s.start >= margin && s.end - frame >= margin);
  const chosen = under[under.length - 1];
  let base = tl;
  let at = -1;
  let cut = 0;
  if (chosen) {
    const index = sceneIndexById(tl, chosen.id);
    const split = splitSceneAt(tl, index, frame - chosen.start, uniqueSceneId(tl.scenes, chosen.id), ctx);
    if (split !== tl) {
      base = split;
      at = index + 1;
      cut = Math.round(frame);
    }
  }
  if (at === -1) {
    at = sceneInsertIndexAt(spans, frame);
    cut = at < spans.length ? spans[at].start : (spans[spans.length - 1]?.end ?? 0);
  }
  const next = addScene(base, at, scene);
  if (next === base) return tl;
  const delta = sceneDurationFrames(scene, ctx.fps);
  if (tl.audio.voice || !delta) return next;
  return shiftTimedFrom(next, cut, delta, locked);
}

/**
 * Dời mọi cue / layer / sfx BẮT ĐẦU từ `at` trở đi thêm `delta` frame (giữ field
 * lạ). Track có tên trong `skip` giữ nguyên.
 */
function shiftTimedFrom(tl: Timeline, at: number, delta: number, skip: ReadonlySet<string>): Timeline {
  if (delta === 0) return tl;
  const late = (c: { from?: unknown } | null | undefined): boolean =>
    !!c && typeof c.from === "number" && c.from >= at;
  const shift = <T extends { from: number }>(c: T): T => ({ ...c, from: Math.max(0, c.from + delta) });
  const next: Timeline = { ...tl };
  if (!skip.has("caption")) {
    next.captions = tl.captions.map((c) => {
      if (!late(c)) return c;
      const actualDelta = Math.max(0, c.from + delta) - c.from;
      return shiftWords({ ...c, from: c.from + actualDelta }, actualDelta);
    });
  }
  if (!skip.has("subtitle")) next.subtitles = tl.subtitles.map((c) => (late(c) ? shift(c) : c));
  if (!skip.has("overlay")) next.overlays = tl.overlays.map((c) => (late(c) ? shift(c) : c));
  if (!skip.has("sfx")) {
    next.audio = {
      ...tl.audio,
      sfx: tl.audio.sfx.map((s) =>
        s && typeof s.atFrame === "number" && s.atFrame >= at
          ? { ...s, atFrame: Math.max(0, s.atFrame + delta) }
          : s,
      ),
    };
  }
  // `layers` là khóa tùy chọn - project chưa có thì không tự ghi `layers: []`
  if (Array.isArray(tl.layers) && !skip.has("layer")) next.layers = tl.layers.map((l) => (late(l) ? shift(l) : l));
  return next;
}

// ================================================================ sao chép / dán

/** Một món trong clipboard của editor (bản sao sâu - sửa timeline sau đó không đổi nó). */
export type ClipboardEntry =
  | { kind: "scene"; scene: TimelineScene }
  | { kind: "layer"; layer: TimelineLayer }
  | { kind: "caption"; cue: TimelineCaptionCue }
  | { kind: "subtitle"; cue: TimelineSubtitleCue }
  | { kind: "overlay"; cue: TimelineHighlightCue }
  | { kind: "sfx"; sfx: TimelineSfx };

/** Sao chép phần tử đang chọn - null khi không sao chép được (nhạc, giọng, dữ liệu lỗi). */
export function copySelection(tl: Timeline, sel: Selection | null): ClipboardEntry | null {
  if (!sel || !selectionExists(tl, sel) || !isWellFormed(tl, sel)) return null;
  switch (sel.kind) {
    case "scene":
      return { kind: "scene", scene: structuredClone(tl.scenes[sceneIndexById(tl, sel.id)]) };
    case "layer": {
      const layer = layerById(tl, sel.id);
      return layer ? { kind: "layer", layer: structuredClone(layer) } : null;
    }
    case "caption":
      return { kind: "caption", cue: structuredClone(tl.captions[sel.index]) };
    case "subtitle":
      return { kind: "subtitle", cue: structuredClone(tl.subtitles[sel.index]) };
    case "overlay":
      return { kind: "overlay", cue: structuredClone(tl.overlays[sel.index]) };
    case "sfx":
      return { kind: "sfx", sfx: structuredClone(tl.audio.sfx[sel.index]) };
    default:
      return null;
  }
}

/**
 * Dán tại playhead `frame`: scene chèn vào vị trí tương ứng (cùng luật thả từ
 * thư viện), layer/cue bắt đầu tại playhead (layer nằm trên cùng), sfx đặt tại
 * playhead. Id mới khi trùng. Mỗi lần dán là một bản sao mới (clipboard dùng lại được).
 */
export function pasteClipboard(
  tl: Timeline,
  clip: ClipboardEntry,
  frame: number,
  spans: { start: number; end: number }[],
): { timeline: Timeline; selection: Selection | null } | null {
  const at = Math.max(0, Math.round(frame));
  if (!Number.isFinite(at)) return null;
  switch (clip.kind) {
    case "scene": {
      const src = structuredClone(clip.scene);
      const id = tl.scenes.some((s) => s.id === src.id) ? uniqueSceneId(tl.scenes, src.id) : src.id;
      const next = addScene(tl, sceneInsertIndexAt(spans, at), { ...src, id });
      return next === tl ? null : { timeline: next, selection: { kind: "scene", id } };
    }
    case "layer": {
      const src = structuredClone(clip.layer);
      const layers = layersOf(tl);
      const id = layers.some((l) => l?.id === src.id) ? uniqueLayerId(layers, src.id) : src.id;
      const next = addLayer(tl, { ...src, id, from: at });
      return next === tl ? null : { timeline: next, selection: { kind: "layer", id } };
    }
    case "caption": {
      const src = structuredClone(clip.cue);
      const cue = shiftWords({ ...src, from: at }, at - src.from);
      const index = sortedInsertIndex(tl.captions, at);
      const captions = tl.captions.slice();
      captions.splice(index, 0, cue);
      return { timeline: { ...tl, captions }, selection: { kind: "caption", index } };
    }
    case "subtitle": {
      const index = sortedInsertIndex(tl.subtitles, at);
      const subtitles = tl.subtitles.slice();
      subtitles.splice(index, 0, { ...structuredClone(clip.cue), from: at });
      return { timeline: { ...tl, subtitles }, selection: { kind: "subtitle", index } };
    }
    case "overlay": {
      const index = sortedInsertIndex(tl.overlays, at);
      const overlays = tl.overlays.slice();
      overlays.splice(index, 0, { ...structuredClone(clip.cue), from: at });
      return { timeline: { ...tl, overlays }, selection: { kind: "overlay", index } };
    }
    case "sfx": {
      const list = [...tl.audio.sfx, { ...structuredClone(clip.sfx), atFrame: at }];
      return {
        timeline: { ...tl, audio: { ...tl.audio, sfx: list } },
        selection: { kind: "sfx", index: list.length - 1 },
      };
    }
  }
}

// ================================================================ cảnh trám (ảnh AI)

/** Độ phóng cuối của punch-in nhẹ cho cảnh trám - đủ để ảnh tĩnh "sống", không giật. */
export const FILLER_PUNCH_SCALE = 1.08;

/** Scene ảnh cảnh trám: ảnh tĩnh 3 giây + punch-in nhẹ (1 → 1.08). */
export function newFillerScene(id: string, relPath: string, fps: number): TimelineScene {
  const scene = newImageScene(id, relPath, fps);
  const dur = scene.durationInFrames ?? Math.round(NEW_IMAGE_SEC * fps);
  return {
    ...scene,
    zoom: {
      keys: [
        { frame: 0, scale: 1, ease: "inOut" },
        { frame: Math.max(1, dur - 1), scale: FILLER_PUNCH_SCALE },
      ],
    },
  };
}
