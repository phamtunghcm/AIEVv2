/**
 * Helper dùng chung của các module thao tác timeline (ops.ts, layerOps.ts): kiểu
 * ngữ cảnh, kẹp số, patch nông, thao tác mảng, sinh id. Không phụ thuộc module nào
 * khác trong thư mục này (tránh vòng import) - chỉ kiểu từ API.
 */
import type { Timeline, TimelineScene } from "@/lib/api";

/** Thông tin ngoài timeline mà vài thao tác cần (fps, độ dài file media thật). */
export interface OpsContext {
  fps: number;
  /** durationSec của file media (đường dẫn tương đối project); null = chưa biết */
  mediaDurationSec: (relPath: string) => number | null;
  /** File xem trước (render HyperFrames) của scene; null = chưa render */
  sceneRender: (scene: TimelineScene) => string | null;
}

export const frameToSec = (frame: number, fps: number): number =>
  Math.round((frame / fps) * 1e6) / 1e6;

export const clampInt = (v: number, lo: number, hi: number): number =>
  Math.round(Math.min(hi, Math.max(lo, v)));

/**
 * Áp patch NÔNG lên một object, giữ mọi field khác (kể cả field lạ). Giá trị
 * `undefined` trong patch = XÓA khóa đó (người dùng xóa trắng một ô tùy chọn).
 * Không có gì đổi thì trả lại chính object cũ.
 */
export function applyPatch<T extends object>(obj: T, patch: Partial<T>): T {
  let changed = false;
  const next = { ...obj };
  for (const [key, value] of Object.entries(patch)) {
    if (value === undefined) {
      if (Reflect.has(next, key)) {
        Reflect.deleteProperty(next, key);
        changed = true;
      }
    } else if (Reflect.get(next, key) !== value) {
      Reflect.set(next, key, value);
      changed = true;
    }
  }
  return changed ? next : obj;
}

export function replaceAt<T>(list: T[], index: number, item: T): T[] {
  if (list[index] === item) return list;
  const next = list.slice();
  next[index] = item;
  return next;
}

export function moveItem<T>(list: T[], from: number, to: number): T[] {
  const next = list.slice();
  const [item] = next.splice(from, 1);
  next.splice(to, 0, item);
  return next;
}

export const round4 = (v: number): number => Math.round(v * 1e4) / 1e4;

export const isFiniteNum = (v: unknown): v is number => typeof v === "number" && Number.isFinite(v);

/** Id chưa dùng: "a1" → "a1-2", "a1-3"… (bỏ hậu tố số cũ trước khi đếm). */
export function uniqueSceneId(scenes: TimelineScene[], base: string): string {
  const taken = new Set(scenes.map((s) => s.id));
  const stem = base.replace(/-\d+$/, "") || "scene";
  for (let n = 2; ; n += 1) {
    const candidate = `${stem}-${n}`;
    if (!taken.has(candidate)) return candidate;
  }
}

/**
 * Id scene kebab-case suy từ tên file ("Cảnh quay 1.mp4" → "canh-quay-1"), không
 * trùng id đang có (trùng thì "-2", "-3"…). Bỏ dấu tiếng Việt để id đọc được và
 * an toàn làm tên file render.
 */
export function sceneIdFromFile(scenes: TimelineScene[], relPath: string): string {
  const name = relPath.split(/[\\/]/).pop() ?? relPath;
  const stem = name.replace(/\.[^.]+$/, "");
  const kebab = stem
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/[đĐ]/g, "d")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 40)
    .replace(/-+$/, "");
  const base = kebab || "scene";
  return scenes.some((s) => s.id === base) ? uniqueSceneId(scenes, base) : base;
}

/** Kiểu thao tác chung: loại cue và phần tử đang chọn. */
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

export const sceneIndexById = (tl: Timeline, id: string): number =>
  tl.scenes.findIndex((s) => s.id === id);
