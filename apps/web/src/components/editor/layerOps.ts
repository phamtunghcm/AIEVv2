/**
 * Thao tác trên `layers[]` của timeline (chữ/hình/ảnh/video phủ lên cảnh): thêm,
 * xoá, z-order, dời, kéo mép, tách, keyframe, dán. Tách khỏi ops.ts cho file bớt
 * dài; ops.ts re-export toàn bộ nên nơi gọi vẫn import từ "./ops".
 */
import type { Timeline, TimelineScene } from "@/lib/api";
import { keyframeValue, type LayerKeyframe as EngineLayerKeyframe } from "@engine/layerGeometry";
import { computeSceneSpans, effectiveOverlap, sceneDurationFrames } from "./timing";
import { applyPatch, clampInt, frameToSec, isFiniteNum, moveItem, replaceAt, round4, sceneIdFromFile, type OpsContext } from "./opsCore";

// ================================================================ layer (docs/EDITOR-V2-PLAN.md mục 1.2)
//
// `layers[]` là khóa top-level TÙY CHỌN: project cũ không có khóa này và phải
// giữ nguyên như vậy (không tự ghi `layers: []`). Đọc luôn qua layersOf - meta.json
// do AI ghi có thể để sai kiểu. `from`/`durationInFrames` là FRAME TUYỆT ĐỐI như
// cue; `keyframes[].frame` TƯƠNG ĐỐI so với `from`. Thứ tự mảng = thứ tự vẽ (phần
// tử sau nằm trên).

export type TimelineLayer = NonNullable<Timeline["layers"]>[number];
export type TimelineLayerKeyframe = NonNullable<TimelineLayer["keyframes"]>[number];
export type LayerKind = TimelineLayer["kind"];

const LAYER_KINDS: readonly string[] = ["image", "video", "text", "shape"];

/** Danh sách layer (rỗng khi vắng mặt hoặc sai kiểu). */
export const layersOf = (tl: Timeline): TimelineLayer[] => (Array.isArray(tl.layers) ? tl.layers : []);

export const layerIndexById = (tl: Timeline, id: string): number =>
  layersOf(tl).findIndex((l) => !!l && typeof l === "object" && l.id === id);

export const layerById = (tl: Timeline, id: string): TimelineLayer | null =>
  layersOf(tl)[layerIndexById(tl, id)] ?? null;

export function isLayerWellFormed(layer: TimelineLayer | undefined | null): layer is TimelineLayer {
  return (
    !!layer &&
    typeof layer === "object" &&
    typeof layer.id === "string" &&
    LAYER_KINDS.includes(layer.kind) &&
    isFiniteNum(layer.from) &&
    isFiniteNum(layer.durationInFrames)
  );
}

const layerEnd = (l: TimelineLayer): number => l.from + l.durationInFrames;

/** Ghi lại mảng layer (giữ identity khi không đổi). */
function withLayers(tl: Timeline, layers: TimelineLayer[]): Timeline {
  return layers === tl.layers ? tl : { ...tl, layers };
}

/** Thay layer `id` bằng kết quả của `fn` (fn trả chính layer cũ = không đổi). */
function editLayer(tl: Timeline, id: string, fn: (layer: TimelineLayer) => TimelineLayer): Timeline {
  const index = layerIndexById(tl, id);
  if (index < 0) return tl;
  const layers = layersOf(tl);
  const cur = layers[index];
  const next = fn(cur);
  return next === cur ? tl : withLayers(tl, replaceAt(layers, index, next));
}

/** Id layer chưa dùng: "text-1" → "text-2"… (bỏ hậu tố số cũ trước khi đếm). */
export function uniqueLayerId(layers: TimelineLayer[], base: string): string {
  const taken = new Set(layers.map((l) => l?.id));
  const stem = base.replace(/-\d+$/, "") || "layer";
  for (let n = 2; ; n += 1) {
    const candidate = `${stem}-${n}`;
    if (!taken.has(candidate)) return candidate;
  }
}

/** Id cho layer MỚI: `<prefix>-1`, `<prefix>-2`… (prefix kebab-case). */
export function newLayerId(layers: TimelineLayer[], prefix: string): string {
  const taken = new Set(layers.map((l) => l?.id));
  const stem = prefix.replace(/-\d+$/, "") || "layer";
  for (let n = 1; ; n += 1) {
    const candidate = `${stem}-${n}`;
    if (!taken.has(candidate)) return candidate;
  }
}

/** Id layer suy từ tên file ("Logo Meta.png" → "logo-meta-1"). */
export function layerIdFromFile(layers: TimelineLayer[], relPath: string): string {
  const stem = sceneIdFromFile([], relPath);
  return newLayerId(layers, stem === "scene" ? "media" : stem);
}

/**
 * Patch NÔNG một layer (hợp đồng v2): `undefined` = xóa khóa; object lồng
 * (transform, style, color, crop, animation) được THAY NGUYÊN - nơi gọi tự spread.
 */
export function patchLayer(tl: Timeline, id: string, patch: Partial<TimelineLayer>): Timeline {
  return editLayer(tl, id, (layer) => applyPatch(layer, patch));
}

/** Thêm layer lên TRÊN CÙNG (cuối mảng). Id rỗng/trùng → không làm gì. */
export function addLayer(tl: Timeline, layer: TimelineLayer): Timeline {
  if (!layer?.id || layerIndexById(tl, layer.id) >= 0) return tl;
  return { ...tl, layers: [...layersOf(tl), layer] };
}

export function removeLayer(tl: Timeline, id: string): Timeline {
  const index = layerIndexById(tl, id);
  if (index < 0) return tl;
  return { ...tl, layers: layersOf(tl).filter((_, i) => i !== index) };
}

const timeOverlaps = (a: TimelineLayer, b: TimelineLayer): boolean =>
  isLayerWellFormed(a) && isLayerWellFormed(b) && a.from < layerEnd(b) && b.from < layerEnd(a);

/**
 * Đưa layer lên (+1) / xuống (-1) một lớp. "Một lớp" = vượt qua layer GẦN NHẤT
 * theo hướng đó mà CHỒNG THỜI GIAN với nó - đổi chỗ với layer không cùng lúc
 * xuất hiện thì trên khung hình chẳng có gì đổi, người dùng tưởng phím hỏng.
 * Không còn layer nào chồng theo hướng đó → trả lại chính timeline.
 */
export function moveLayerZ(tl: Timeline, id: string, delta: 1 | -1): Timeline {
  const layers = layersOf(tl);
  const index = layerIndexById(tl, id);
  if (index < 0) return tl;
  const self = layers[index];
  let target = -1;
  for (let i = index + delta; i >= 0 && i < layers.length; i += delta) {
    if (timeOverlaps(self, layers[i])) {
      target = i;
      break;
    }
  }
  if (target < 0) return tl;
  return withLayers(tl, moveItem(layers, index, target));
}

/** Dời layer `delta` frame - như moveCue (`maxStart` chặn kéo ra sau hết video). */
export function moveLayer(
  tl: Timeline,
  id: string,
  delta: number,
  maxStart: number = Number.POSITIVE_INFINITY,
): Timeline {
  const d = Math.round(delta);
  if (!Number.isFinite(d) || d === 0) return tl;
  return editLayer(tl, id, (layer) => {
    if (!isLayerWellFormed(layer)) return layer;
    const from = Math.min(Math.max(0, layer.from + d), Math.max(layer.from, maxStart));
    return from === layer.from ? layer : { ...layer, from };
  });
}

/** Đặt mốc bắt đầu tuyệt đối (frame). */
export function setLayerStart(tl: Timeline, id: string, frame: number): Timeline {
  const layer = layerById(tl, id);
  if (!isLayerWellFormed(layer)) return tl;
  return moveLayer(tl, id, Math.max(0, Math.round(frame)) - layer.from);
}

// ---- keyframe

type KeyProp = "x" | "y" | "scale" | "rotate" | "opacity";
const KEY_PROPS: KeyProp[] = ["x", "y", "scale", "rotate", "opacity"];

export interface LayerKeyValues {
  x: number;
  y: number;
  scale: number;
  rotate: number;
  opacity: number;
}


const keyframesOf = (layer: TimelineLayer): TimelineLayerKeyframe[] =>
  Array.isArray(layer.keyframes)
    ? layer.keyframes.filter((k) => !!k && typeof k === "object" && isFiniteNum(k.frame))
    : [];

/**
 * Giá trị một thuộc tính tại frame tương đối `rel` - ĐÚNG hàm nội suy engine
 * dùng lúc vẽ (`keyframeValue` của @engine/layerGeometry), nên keyframe chèn
 * khi cắt/tách mang đúng giá trị hình đang hiện. undefined = không keyframe nào
 * có thuộc tính này.
 */
const keyValueAt = (kfs: TimelineLayerKeyframe[], prop: KeyProp, rel: number): number | undefined =>
  keyframeValue(kfs as EngineLayerKeyframe[], prop, rel);

/**
 * Vị trí/cỡ/xoay/độ mờ của layer tại frame TƯƠNG ĐỐI `rel`: keyframe nếu có,
 * không thì giá trị tĩnh (transform/opacity, mặc định 0/0/1/0/1). Dùng để thêm
 * keyframe "tại playhead" đúng chỗ hình đang đứng.
 */
export function layerValuesAt(layer: TimelineLayer, rel: number): LayerKeyValues {
  const tr: Record<string, unknown> = layer.transform && typeof layer.transform === "object" ? layer.transform : {};
  const base: LayerKeyValues = {
    x: isFiniteNum(tr.x) ? tr.x : 0,
    y: isFiniteNum(tr.y) ? tr.y : 0,
    scale: isFiniteNum(tr.scale) ? tr.scale : 1,
    rotate: isFiniteNum(tr.rotate) ? tr.rotate : 0,
    opacity: isFiniteNum(layer.opacity) ? layer.opacity : 1,
  };
  const kfs = keyframesOf(layer);
  for (const prop of KEY_PROPS) {
    const v = keyValueAt(kfs, prop, rel);
    if (v !== undefined) base[prop] = round4(v);
  }
  return base;
}

/**
 * Keyframe ở `frame` mang giá trị tại `rel` của mọi thuộc tính ĐANG có keyframe
 * (để đường đi không đổi qua điểm đó) - dùng khi cắt/tách layer.
 */
function sampleKeyframe(kfs: TimelineLayerKeyframe[], rel: number, frame: number): TimelineLayerKeyframe {
  const kf: TimelineLayerKeyframe = { frame };
  for (const prop of KEY_PROPS) {
    const v = keyValueAt(kfs, prop, rel);
    if (v !== undefined) kf[prop] = round4(v);
  }
  return kf;
}

/**
 * Keyframe sau khi đầu layer dời tới frame tương đối `offset` (cắt đầu / nửa
 * sau của lượt tách): keyframe trước `offset` bị bỏ, thay bằng MỘT keyframe tại 0
 * mang đúng giá trị lúc đó - hình không nhảy. Keyframe từ `offset` trở đi lùi về.
 */
function rebaseKeyframes(kfs: TimelineLayerKeyframe[], offset: number): TimelineLayerKeyframe[] {
  if (kfs.length === 0 || offset <= 0) return kfs;
  const kept = kfs.filter((k) => k.frame >= offset).map((k) => ({ ...k, frame: k.frame - offset }));
  if (!kept.some((k) => k.frame === 0)) {
    const before = [...kfs].sort((a, b) => a.frame - b.frame).reverse().find((k) => k.frame < offset);
    const sample = sampleKeyframe(kfs, offset, 0);
    if (before?.ease) sample.ease = before.ease;
    kept.unshift(sample);
  }
  return kept.sort((a, b) => a.frame - b.frame);
}

/** Thêm (hoặc gộp vào) keyframe tại frame tương đối `relFrame` - kẹp trong layer. */
export function addLayerKeyframe(
  tl: Timeline,
  id: string,
  relFrame: number,
  values: Partial<LayerKeyValues>,
): Timeline {
  return editLayer(tl, id, (layer) => {
    if (!isLayerWellFormed(layer) || !Number.isFinite(relFrame)) return layer;
    const frame = clampInt(relFrame, 0, Math.max(0, layer.durationInFrames - 1));
    const clean: Partial<LayerKeyValues> = {};
    for (const prop of KEY_PROPS) {
      const v = values[prop];
      if (isFiniteNum(v)) clean[prop] = round4(v);
    }
    const kfs: TimelineLayerKeyframe[] = Array.isArray(layer.keyframes) ? layer.keyframes : [];
    const at = kfs.findIndex((k) => k?.frame === frame);
    let next: TimelineLayerKeyframe[];
    if (at >= 0) {
      const merged = applyPatch(kfs[at], clean);
      if (merged === kfs[at]) return layer;
      next = replaceAt(kfs, at, merged);
    } else {
      next = [...kfs, { frame, ...clean }].sort((a, b) => (a?.frame ?? 0) - (b?.frame ?? 0));
    }
    return { ...layer, keyframes: next };
  });
}

/** Bỏ keyframe tại `relFrame`; hết keyframe thì xóa luôn khóa (về hành vi tĩnh). */
export function removeLayerKeyframe(tl: Timeline, id: string, relFrame: number): Timeline {
  return editLayer(tl, id, (layer) => {
    if (!Array.isArray(layer.keyframes)) return layer;
    const target = Math.round(relFrame);
    const next = layer.keyframes.filter((k) => k?.frame !== target);
    if (next.length === layer.keyframes.length) return layer;
    if (next.length > 0) return { ...layer, keyframes: next };
    const copy = { ...layer };
    delete copy.keyframes;
    return copy;
  });
}

/**
 * Ghi kết quả một lượt kéo trên khung xem trước vào layer. Thuộc tính đang có
 * keyframe (x/y/scale/rotate) thì keyframe THẮNG transform lúc vẽ (`layerBox`),
 * nên ghi vào transform sẽ không thấy gì - với các thuộc tính đó, thêm/cập nhật
 * keyframe tại playhead; phần còn lại (và flip) vào transform tĩnh như thường.
 * `absFrame` = frame tuyệt đối của playhead; ngoài khoảng layer thì chỉ ghi
 * phần tĩnh.
 */
export function applyLayerCanvasTransform(
  tl: Timeline,
  id: string,
  transform: Record<string, unknown>,
  absFrame: number,
): Timeline {
  const layer = layerById(tl, id);
  if (!isLayerWellFormed(layer)) return tl;
  const kfs = keyframesOf(layer);
  const keyed = (["x", "y", "scale", "rotate"] as const).filter((p) => kfs.some((k) => isFiniteNum(k[p])));
  if (keyed.length === 0) return patchLayer(tl, id, { transform: transform as TimelineLayer["transform"] });
  const rel = Math.round(absFrame) - layer.from;
  const inside = rel >= 0 && rel < layer.durationInFrames;
  const oldBase: Record<string, unknown> =
    layer.transform && typeof layer.transform === "object" ? layer.transform : {};
  const base: Record<string, unknown> = { ...transform };
  const keyValues: Partial<LayerKeyValues> = {};
  for (const p of keyed) {
    // Giữ nguyên giá trị tĩnh cũ của thuộc tính có keyframe
    if (p in oldBase) base[p] = oldBase[p];
    else delete base[p];
    const v = transform[p];
    if (isFiniteNum(v)) keyValues[p] = v;
  }
  let next = patchLayer(tl, id, { transform: base as TimelineLayer["transform"] });
  if (inside && Object.keys(keyValues).length > 0) next = addLayerKeyframe(next, id, rel, keyValues);
  return next;
}

// ---- kéo mép / tách

/** Độ dài tối đa (frame) của layer video theo file thật; null = không giới hạn. */
function layerMaxFrames(layer: TimelineLayer, ctx: OpsContext): number | null {
  if (layer.kind !== "video" || typeof layer.src !== "string") return null;
  const sec = ctx.mediaDurationSec(layer.src);
  if (sec === null) return null;
  const start = isFiniteNum(layer.mediaStart) ? layer.mediaStart : 0;
  return Math.max(1, Math.floor((sec - start) * ctx.fps + 1e-6));
}

/**
 * Kéo mép layer `delta` frame. Mép đầu: đổi `from` giữ mép cuối - layer video
 * cắt đầu file theo (`mediaStart`), keyframe giữ nguyên VỊ TRÍ TUYỆT ĐỐI (lùi
 * theo, phần bị cắt thay bằng keyframe tại 0). Mép cuối: đổi độ dài, layer video
 * không dài quá phần còn lại của file. Luôn còn ≥ 1 frame.
 */
export function resizeLayer(
  tl: Timeline,
  id: string,
  edge: "start" | "end",
  delta: number,
  ctx: OpsContext,
): Timeline {
  const d = Math.round(delta);
  if (!Number.isFinite(d) || d === 0) return tl;
  return editLayer(tl, id, (layer) => {
    if (!isLayerWellFormed(layer)) return layer;
    const end = layerEnd(layer);
    if (edge === "start") {
      const mediaStart = isFiniteNum(layer.mediaStart) ? layer.mediaStart : 0;
      const mediaStartFrames = Math.round(mediaStart * ctx.fps);
      // Video: không kéo đầu ra trước giây 0 của file
      const lower = layer.kind === "video" ? Math.max(0, layer.from - mediaStartFrames) : 0;
      const from = clampInt(layer.from + d, lower, end - 1);
      const shift = from - layer.from;
      if (shift === 0) return layer;
      const next: TimelineLayer = { ...layer, from, durationInFrames: end - from };
      if (layer.kind === "video") next.mediaStart = Math.max(0, frameToSec(mediaStartFrames + shift, ctx.fps));
      const kfs = keyframesOf(layer);
      if (kfs.length > 0) {
        next.keyframes = shift > 0 ? rebaseKeyframes(kfs, shift) : kfs.map((k) => ({ ...k, frame: k.frame - shift }));
      }
      return next;
    }
    const max = layerMaxFrames(layer, ctx);
    const upper = max === null ? Number.POSITIVE_INFINITY : Math.max(max, layer.durationInFrames);
    const dur = clampInt(layer.durationInFrames + d, 1, upper);
    return dur === layer.durationInFrames ? layer : { ...layer, durationInFrames: dur };
  });
}

/** Đặt độ dài tuyệt đối (frame). */
export function setLayerDuration(tl: Timeline, id: string, frames: number, ctx: OpsContext): Timeline {
  const layer = layerById(tl, id);
  if (!isLayerWellFormed(layer)) return tl;
  return resizeLayer(tl, id, "end", Math.max(1, Math.round(frames)) - layer.durationInFrames, ctx);
}

/**
 * Tách layer tại frame TUYỆT ĐỐI `frame`. Nửa đầu giữ id (bỏ hiệu ứng RA - chỗ
 * cắt không còn là điểm kết thúc), nửa sau nhận `newId` (bỏ hiệu ứng VÀO), nằm
 * ngay trên nửa đầu. Keyframe được cắt liền mạch tại điểm tách (nửa sau đánh lại
 * mốc từ 0); layer video nửa sau phát tiếp file từ đúng chỗ cắt.
 */
export function splitLayerAt(tl: Timeline, id: string, frame: number, newId: string, fps: number): Timeline {
  const index = layerIndexById(tl, id);
  const layer = layersOf(tl)[index];
  if (!isLayerWellFormed(layer)) return tl;
  if (!newId || layerIndexById(tl, newId) >= 0) return tl;
  const at = Math.round(frame);
  if (at <= layer.from || at >= layerEnd(layer)) return tl;
  const local = at - layer.from;

  const first: TimelineLayer = { ...layer, durationInFrames: local };
  const second: TimelineLayer = {
    ...structuredClone(layer),
    id: newId,
    from: at,
    durationInFrames: layer.durationInFrames - local,
  };
  const kfs = keyframesOf(layer);
  if (kfs.length > 0) {
    const head = kfs.filter((k) => k.frame <= local);
    if (!head.some((k) => k.frame === local)) head.push(sampleKeyframe(kfs, local, local));
    first.keyframes = head.sort((a, b) => a.frame - b.frame);
    second.keyframes = rebaseKeyframes(structuredClone(kfs), local);
  }
  if (layer.kind === "video") {
    const start = isFiniteNum(layer.mediaStart) ? layer.mediaStart : 0;
    second.mediaStart = frameToSec(Math.round(start * fps) + local, fps);
  }
  const anim = layer.animation && typeof layer.animation === "object" ? layer.animation : null;
  if (anim) {
    const a1 = { ...anim };
    delete a1.out;
    const a2 = { ...structuredClone(anim) };
    delete a2.in;
    first.animation = a1;
    second.animation = a2;
  }
  const layers = layersOf(tl).slice();
  layers.splice(index, 1, first, second);
  return { ...tl, layers };
}

// ---- layer mới

/** Độ dài mặc định (giây) của layer mới thêm tại playhead. */
export const NEW_LAYER_SEC = 3;
/** Layer video mới khi KHÔNG đo được thời lượng file (đo được thì lấy nguyên file). */
export const NEW_LAYER_VIDEO_FALLBACK_SEC = 5;

/**
 * Chỗ đặt layer mới tại playhead `frame` - cùng luật với cue (newCuePlacement):
 * không bao giờ thò ra sau hết video, gần cuối thì co lại / lùi điểm bắt đầu.
 */
export function newLayerPlacement(
  frame: number,
  totalFrames: number,
  fps: number,
  sec: number = NEW_LAYER_SEC,
): { from: number; durationInFrames: number } {
  const total = Math.max(1, Math.round(totalFrames));
  const full = Math.max(1, Math.round(sec * fps));
  const from = Math.min(Math.max(0, Math.round(frame)), total - 1);
  const remaining = total - from;
  if (remaining >= full) return { from, durationInFrames: full };
  if (remaining >= Math.round(fps / 2)) return { from, durationInFrames: remaining };
  const start = Math.max(0, total - full);
  return { from: start, durationInFrames: Math.max(1, total - start) };
}

/** Hiệu ứng vào/ra mặc định của layer mới - nhẹ, không gây chú ý hơn nội dung. */
const DEFAULT_LAYER_ANIMATION = { in: "fade", out: "fade" } as const;

/** Layer chữ mới: chữ trắng đậm căn giữa, hộp rộng 80% khung, nằm giữa khung. */
export function newTextLayer(
  id: string,
  text: string,
  from: number,
  durationInFrames: number,
  opts: { vertical?: boolean } = {},
): TimelineLayer {
  return {
    id,
    kind: "text",
    from: Math.max(0, Math.round(from)),
    durationInFrames: Math.max(1, Math.round(durationInFrames)),
    text,
    width: 0.8,
    style: {
      fontSizePx: opts.vertical ? 84 : 72,
      fontWeight: 700,
      color: "#ffffff",
      align: "center",
      lineHeight: 1.2,
      shadow: true,
    },
    animation: { ...DEFAULT_LAYER_ANIMATION },
  } as TimelineLayer;
}

/** Khối màu mới: chữ nhật bo góc 16:9, rộng 40% khung, màu chính của brand. */
export function newShapeLayer(id: string, from: number, durationInFrames: number, color = "#ed3c47"): TimelineLayer {
  return {
    id,
    kind: "shape",
    from: Math.max(0, Math.round(from)),
    durationInFrames: Math.max(1, Math.round(durationInFrames)),
    width: 0.4,
    aspect: 16 / 9,
    style: { backgroundColor: color, radiusPx: 24 },
    animation: { ...DEFAULT_LAYER_ANIMATION },
  } as TimelineLayer;
}

/**
 * Layer ảnh/video mới từ file trong project. Video: phát từ đầu file, GIỮ tiếng
 * (ghi `muted: false` tường minh - engine mặc định layer video là câm). Tỉ lệ
 * hộp lấy từ chính file lúc vẽ (không ghi `aspect`).
 */
export function newMediaLayer(
  id: string,
  kind: "image" | "video",
  src: string,
  from: number,
  durationInFrames: number,
): TimelineLayer {
  const layer: Record<string, unknown> = {
    id,
    kind,
    from: Math.max(0, Math.round(from)),
    durationInFrames: Math.max(1, Math.round(durationInFrames)),
    src,
    width: 0.5,
    animation: { ...DEFAULT_LAYER_ANIMATION },
  };
  if (kind === "video") {
    layer.mediaStart = 0;
    layer.muted = false;
  }
  return layer as TimelineLayer;
}

