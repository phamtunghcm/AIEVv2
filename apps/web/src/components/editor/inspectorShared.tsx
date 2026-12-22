"use client";

/**
 * Phần dùng chung của các form trong Inspector (scene + layer): patcher, đọc giá trị
 * an toàn, mặc định, khung hình/màu/âm lượng. Tách khỏi Inspector.tsx cho file bớt dài.
 */

import { CopyCheck, FlipHorizontal2, FlipVertical2, RotateCcw } from "lucide-react";
import { defaultFontSizePx, LAYER_DEFAULTS } from "@engine/layerGeometry";
import { CUE_SCALE_MAX, CUE_SCALE_MIN } from "@engine/manifest";
import { Button } from "@/components/Button";
import { setColorCompare } from "./colorCompare";
import { Field } from "@/components/Field";
import { IconButton } from "@/components/IconButton";
import { Panel } from "@/components/Panel";
import { Segmented } from "@/components/Segmented";
import { FilterChip } from "@/components/Toolbar";
import { type TimelineCueTransform, type TimelinePreview, type TimelineScene } from "@/lib/api";
import { useT } from "@/lib/i18n";
import { useEditor, type EditOptions } from "./EditorContext";
import { fmtNumber, NumberField, SliderField } from "./fields";
import { applyCueTransformToAll, cueTransformOf, type TimelineLayer, patchScene, setCueDuration, setCueStart, setCueTransform, type CueKind } from "./ops";
import { TYPING_COALESCE_MS } from "./store";
import type { InspectorActions } from "./Inspector";

export const typing = (key: string): EditOptions => ({ coalesce: key, windowMs: TYPING_COALESCE_MS });

// ================================================================ v2: phần dùng chung scene + layer

/** Ghi một patch NÔNG; `coalesce` = tên ô (cùng tên liên tiếp = một bước hoàn tác). */
export type Patcher = (patch: Record<string, unknown>, coalesce?: string) => void;

export const scenePatcher =
  (actions: InspectorActions, id: string): Patcher =>
  (patch, coalesce) =>
    actions.patchScene(
      id,
      patch as unknown as Partial<TimelineScene>,
      coalesce ? { coalesce: `scene:${id}:${coalesce}` } : undefined,
    );

export const layerPatcher =
  (actions: InspectorActions, id: string): Patcher =>
  (patch, coalesce) =>
    actions.patchLayer(
      id,
      patch as unknown as Partial<TimelineLayer>,
      coalesce ? { coalesce: `layer:${id}:${coalesce}` } : undefined,
    );

/** Object lồng đọc phòng thủ (meta.json do AI ghi có thể sai kiểu). */
export function readRecord(v: unknown): Record<string, unknown> {
  return v && typeof v === "object" && !Array.isArray(v) ? (v as Record<string, unknown>) : {};
}

export const readNum = (v: unknown, fallback: number): number =>
  typeof v === "number" && Number.isFinite(v) ? v : fallback;

export const readStr = (v: unknown): string | null => (typeof v === "string" && v !== "" ? v : null);

/**
 * Object lồng mới = bản cũ (giữ field lạ) + thay đổi; field `undefined` hoặc
 * bằng mặc định bị bỏ; rỗng hết → undefined (patch xóa luôn khóa - meta.json
 * không đọng `transform: {}` sau khi người dùng kéo về chỗ cũ).
 */
export function mergeNested(
  old: unknown,
  changes: Record<string, unknown>,
  defaults: Record<string, unknown>,
): Record<string, unknown> | undefined {
  const next: Record<string, unknown> = { ...readRecord(old), ...changes };
  for (const [k, v] of Object.entries(next)) {
    if (v === undefined || (k in defaults && defaults[k] === v)) delete next[k];
  }
  return Object.keys(next).length > 0 ? next : undefined;
}

export const TRANSFORM_DEFAULTS = { x: 0, y: 0, scale: 1, rotate: 0, flipH: false, flipV: false };
export const CROP_DEFAULTS = { top: 0, right: 0, bottom: 0, left: 0 };
export const COLOR_DEFAULTS = {
  brightness: 0,
  contrast: 0,
  saturation: 0,
  temperature: 0,
  tint: 0,
  hue: 0,
  vignette: 0,
  blur: 0,
};
export const ANIM_DEFAULTS = { in: "none", out: "none", durationSec: LAYER_DEFAULTS.animationSec };

/**
 * Màu mặc định ENGINE vẽ khi field vắng mặt - là DỮ LIỆU của video (ô chọn màu
 * cần một giá trị #rrggbb để hiện), không phải màu giao diện.
 */
export const VIDEO_WHITE = "#ffffff";
export const VIDEO_BLACK = "#000000";
export const VIDEO_SHAPE = "#ed3c47";
/**
 * Cỡ chữ engine vẽ khi layer chữ chưa khai: 6% cạnh ngắn của khung. Mọi khung
 * project (1080x1920, 1920x1080, 1080x1080, 1080x1350) đều có cạnh ngắn 1080.
 */
export const DEFAULT_TEXT_PX = defaultFontSizePx(1080, 1080);

/** 14 preset của apps/server/src/color.ts - thứ tự giữ như server. */
export const COLOR_PRESETS = [
  "tu-nhien",
  "tuoi-sang",
  "vivid",
  "cinematic",
  "teal-orange",
  "film-vintage",
  "mau-phim",
  "golden-hour",
  "am",
  "lanh",
  "dem-xanh",
  "moody",
  "pastel",
  "den-trang",
  "hana-clean",
  "hana-golden",
  "hana-warm-lift",
] as const;

export function usePresetLabel(): (id: string) => string {
  const { t } = useT();
  const labels: Record<string, string> = {
    "tu-nhien": t("editor.inspector2.preset.tu-nhien"),
    "tuoi-sang": t("editor.inspector2.preset.tuoi-sang"),
    vivid: t("editor.inspector2.preset.vivid"),
    cinematic: t("editor.inspector2.preset.cinematic"),
    "teal-orange": t("editor.inspector2.preset.teal-orange"),
    "film-vintage": t("editor.inspector2.preset.film-vintage"),
    "mau-phim": t("editor.inspector2.preset.mau-phim"),
    "golden-hour": t("editor.inspector2.preset.golden-hour"),
    am: t("editor.inspector2.preset.am"),
    lanh: t("editor.inspector2.preset.lanh"),
    "dem-xanh": t("editor.inspector2.preset.dem-xanh"),
    moody: t("editor.inspector2.preset.moody"),
    pastel: t("editor.inspector2.preset.pastel"),
    "den-trang": t("editor.inspector2.preset.den-trang"),
    "hana-clean": "HANA Clean",
    "hana-golden": "HANA Golden",
    "hana-warm-lift": "HANA Warm Lift",
  };
  return (id) => labels[id] ?? id;
}

export const TRANSITION_TYPES = [
  "fade",
  "slide-left",
  "slide-right",
  "slide-up",
  "slide-down",
  "wipe-left",
  "wipe-right",
  "zoom-in",
  "zoom-out",
  "blur",
  "none",
  "random",
] as const;
export type TransitionKind = (typeof TRANSITION_TYPES)[number];

export function useTransitionLabel(): (type: TransitionKind) => string {
  const { t } = useT();
  return (type) => {
    switch (type) {
      case "fade":
        return t("editor.inspector2.tr.fade");
      case "slide-left":
        return t("editor.inspector2.tr.slide-left");
      case "slide-right":
        return t("editor.inspector2.tr.slide-right");
      case "slide-up":
        return t("editor.inspector2.tr.slide-up");
      case "slide-down":
        return t("editor.inspector2.tr.slide-down");
      case "wipe-left":
        return t("editor.inspector2.tr.wipe-left");
      case "wipe-right":
        return t("editor.inspector2.tr.wipe-right");
      case "zoom-in":
        return t("editor.inspector2.tr.zoom-in");
      case "zoom-out":
        return t("editor.inspector2.tr.zoom-out");
      case "blur":
        return t("editor.inspector2.tr.blur");
      case "none":
        return t("editor.inspector2.tr.none");
      case "random":
        return t("editor.inspector2.tr.random");
    }
  };
}

export const LAYER_ANIMS = ["none", "fade", "slide-up", "slide-down", "slide-left", "slide-right", "pop", "zoom"] as const;
export type LayerAnimKind = (typeof LAYER_ANIMS)[number];

export function useAnimLabel(): (anim: LayerAnimKind) => string {
  const { t } = useT();
  return (anim) => {
    switch (anim) {
      case "none":
        return t("editor.inspector2.anim.none");
      case "fade":
        return t("editor.inspector2.anim.fade");
      case "slide-up":
        return t("editor.inspector2.anim.slide-up");
      case "slide-down":
        return t("editor.inspector2.anim.slide-down");
      case "slide-left":
        return t("editor.inspector2.anim.slide-left");
      case "slide-right":
        return t("editor.inspector2.anim.slide-right");
      case "pop":
        return t("editor.inspector2.anim.pop");
      case "zoom":
        return t("editor.inspector2.anim.zoom");
    }
  };
}

export function ResetButton({ onClick }: { onClick: () => void }) {
  const { t } = useT();
  return (
    <Button variant="secondary" small onClick={onClick}>
      <RotateCcw size={14} strokeWidth={2} />
      {t("editor.inspector2.reset")}
    </Button>
  );
}

/**
 * Khung hình: vị trí / cỡ / xoay / lật (+ vừa khung, cắt cạnh với ảnh/video).
 * `width` chỉ layer có (bề rộng hộp theo khung); scene luôn là cả khung.
 */
export function FrameSection({
  target,
  idPrefix,
  media,
  patch,
  layerWidth,
  keyframed = false,
}: {
  target: object;
  idPrefix: string;
  /** Có ảnh/video bên trong - hiện "vừa khung" + cắt cạnh */
  media: boolean;
  patch: Patcher;
  /** Layer: bề rộng mặc định của hộp (engine) - bỏ trống với scene */
  layerWidth?: number;
  /** Layer có keyframe: giá trị ở đây chỉ là giá trị gốc */
  keyframed?: boolean;
}) {
  const { t } = useT();
  const obj = target as Record<string, unknown>;
  const tr = readRecord(obj.transform);
  const crop = readRecord(obj.crop);
  const fit = obj.fit === "contain" ? "contain" : "cover";
  const setTr = (changes: Record<string, unknown>, key?: string) =>
    patch({ transform: mergeNested(obj.transform, changes, TRANSFORM_DEFAULTS) }, key ? `tr-${key}` : undefined);
  const setCrop = (side: string, v: number) =>
    patch({ crop: mergeNested(obj.crop, { [side]: v }, CROP_DEFAULTS) }, `crop-${side}`);
  const flipH = tr.flipH === true;
  const flipV = tr.flipV === true;
  const changed = obj.transform !== undefined || obj.crop !== undefined || obj.fit !== undefined;

  return (
    <Panel
      title={t("editor.inspector2.frame")}
      actions={
        changed ? (
          <ResetButton onClick={() => patch({ transform: undefined, crop: undefined, fit: undefined })} />
        ) : undefined
      }
    >
      {keyframed && <p className="text-meta text-[var(--text-muted)]">{t("editor.inspector2.keyframed-hint")}</p>}
      {media && (
        <Field label={t("editor.inspector2.fit")}>
          <Segmented
            label={t("editor.inspector2.fit")}
            value={fit}
            onChange={(v) => patch({ fit: v === "cover" ? undefined : v })}
            options={[
              { value: "cover", label: t("editor.inspector2.fit-cover") },
              { value: "contain", label: t("editor.inspector2.fit-contain") },
            ]}
          />
        </Field>
      )}
      {layerWidth !== undefined && (
        <SliderField
          id={`${idPrefix}-width`}
          label={t("editor.inspector2.width")}
          hint={t("editor.inspector2.width-hint")}
          value={readNum(obj.width, layerWidth)}
          min={0.05}
          max={2}
          step={0.01}
          scale={100}
          unit="%"
          onChange={(v) => patch({ width: v }, "width")}
        />
      )}
      <SliderField
        id={`${idPrefix}-x`}
        label={t("editor.inspector2.x")}
        value={readNum(tr.x, 0)}
        min={-1}
        max={1}
        step={0.005}
        scale={100}
        digits={1}
        unit="%"
        onChange={(v) => setTr({ x: v }, "x")}
      />
      <SliderField
        id={`${idPrefix}-y`}
        label={t("editor.inspector2.y")}
        value={readNum(tr.y, 0)}
        min={-1}
        max={1}
        step={0.005}
        scale={100}
        digits={1}
        unit="%"
        onChange={(v) => setTr({ y: v }, "y")}
      />
      <SliderField
        id={`${idPrefix}-scale`}
        label={t("editor.inspector2.scale")}
        value={readNum(tr.scale, 1)}
        min={0.1}
        max={5}
        step={0.01}
        digits={2}
        unit="×"
        onChange={(v) => setTr({ scale: v }, "scale")}
      />
      <SliderField
        id={`${idPrefix}-rotate`}
        label={t("editor.inspector2.rotate")}
        value={readNum(tr.rotate, 0)}
        min={-180}
        max={180}
        step={1}
        unit="°"
        onChange={(v) => setTr({ rotate: v }, "rotate")}
      />
      <Field label={t("editor.inspector2.flip")}>
        <div className="flex items-center gap-1">
          <IconButton
            label={t("editor.inspector2.flip-h")}
            aria-pressed={flipH}
            className={flipH ? "text-[var(--primary)]" : ""}
            onClick={() => setTr({ flipH: !flipH })}
          >
            <FlipHorizontal2 size={16} strokeWidth={1.75} />
          </IconButton>
          <IconButton
            label={t("editor.inspector2.flip-v")}
            aria-pressed={flipV}
            className={flipV ? "text-[var(--primary)]" : ""}
            onClick={() => setTr({ flipV: !flipV })}
          >
            <FlipVertical2 size={16} strokeWidth={1.75} />
          </IconButton>
        </div>
      </Field>
      {media && (
        <>
          <SliderField
            id={`${idPrefix}-crop-top`}
            label={t("editor.inspector2.crop-top")}
            value={readNum(crop.top, 0)}
            min={0}
            max={0.45}
            step={0.005}
            scale={100}
            digits={1}
            unit="%"
            onChange={(v) => setCrop("top", v)}
          />
          <SliderField
            id={`${idPrefix}-crop-bottom`}
            label={t("editor.inspector2.crop-bottom")}
            value={readNum(crop.bottom, 0)}
            min={0}
            max={0.45}
            step={0.005}
            scale={100}
            digits={1}
            unit="%"
            onChange={(v) => setCrop("bottom", v)}
          />
          <SliderField
            id={`${idPrefix}-crop-left`}
            label={t("editor.inspector2.crop-left")}
            value={readNum(crop.left, 0)}
            min={0}
            max={0.45}
            step={0.005}
            scale={100}
            digits={1}
            unit="%"
            onChange={(v) => setCrop("left", v)}
          />
          <SliderField
            id={`${idPrefix}-crop-right`}
            label={t("editor.inspector2.crop-right")}
            value={readNum(crop.right, 0)}
            min={0}
            max={0.45}
            step={0.005}
            scale={100}
            digits={1}
            unit="%"
            onChange={(v) => setCrop("right", v)}
          />
        </>
      )}
    </Panel>
  );
}

/** Chỉnh màu TRÊN TIMELINE (CSS filter trong engine - không đổi file). */
export function ColorSection({
  target,
  idPrefix,
  patch,
  onApplyToAll,
}: {
  target: object;
  idPrefix: string;
  patch: Patcher;
  onApplyToAll?: () => void;
}) {
  const { t } = useT();
  const presetLabel = usePresetLabel();
  const obj = target as Record<string, unknown>;
  const color = readRecord(obj.color);
  const preset = readStr(color.preset);
  const set = (changes: Record<string, unknown>, key?: string) =>
    patch({ color: mergeNested(obj.color, changes, COLOR_DEFAULTS) }, key ? `color-${key}` : undefined);
  const known = (COLOR_PRESETS as readonly string[]).includes(preset ?? "");

  const slider = (field: keyof typeof COLOR_DEFAULTS, label: string, props: {
    min: number;
    max: number;
    step: number;
    scale?: number;
    digits?: number;
    unit?: string;
  }) => (
    <SliderField
      id={`${idPrefix}-color-${field}`}
      label={label}
      value={readNum(color[field], 0)}
      onChange={(v) => set({ [field]: v }, field)}
      {...props}
    />
  );

  return (
    <Panel
      title={t("editor.inspector2.color")}
      actions={
        <div className="flex items-center gap-1">
          <Button
            variant="secondary"
            small
            title="Giữ chuột để xem bản gốc (chưa chỉnh màu), thả ra để xem bản đã chỉnh"
            onPointerDown={() => setColorCompare(true)}
            onPointerUp={() => setColorCompare(false)}
            onPointerLeave={() => setColorCompare(false)}
            onPointerCancel={() => setColorCompare(false)}
            onBlur={() => setColorCompare(false)}
          >
            Giữ để xem gốc
          </Button>
          {onApplyToAll && (
            <Button variant="secondary" small onClick={onApplyToAll}>
              Áp dụng tất cả cảnh
            </Button>
          )}
          {obj.color !== undefined && <ResetButton onClick={() => patch({ color: undefined })} />}
        </div>
      }
    >
      <Field label={t("editor.inspector2.preset")} hint={t("editor.inspector2.preset-hint")}>
        <div className="flex flex-wrap gap-1" role="group" aria-label={t("editor.inspector2.preset")}>
          <FilterChip active={preset === null} onClick={() => set({ preset: undefined })}>
            {t("editor.inspector2.preset-none")}
          </FilterChip>
          {COLOR_PRESETS.map((id) => (
            <FilterChip key={id} active={preset === id} onClick={() => set({ preset: id })}>
              {presetLabel(id)}
            </FilterChip>
          ))}
          {preset !== null && !known && (
            <FilterChip active onClick={() => undefined}>
              {preset}
            </FilterChip>
          )}
        </div>
      </Field>
      {slider("brightness", t("editor.inspector2.brightness"), { min: -1, max: 1, step: 0.01, scale: 100 })}
      {slider("contrast", t("editor.inspector2.contrast"), { min: -1, max: 1, step: 0.01, scale: 100 })}
      {slider("saturation", t("editor.inspector2.saturation"), { min: -1, max: 1, step: 0.01, scale: 100 })}
      {slider("temperature", t("editor.inspector2.temperature"), { min: -1, max: 1, step: 0.01, scale: 100 })}
      {slider("tint", t("editor.inspector2.tint"), { min: -1, max: 1, step: 0.01, scale: 100 })}
      {slider("hue", t("editor.inspector2.hue"), { min: -180, max: 180, step: 1, unit: "°" })}
      {slider("vignette", t("editor.inspector2.vignette"), { min: 0, max: 1, step: 0.01, scale: 100, unit: "%" })}
      {slider("blur", t("editor.inspector2.blur"), { min: 0, max: 20, step: 0.5, digits: 1, unit: "px" })}
    </Panel>
  );
}

/** Âm lượng 0-200% (+ fade vào/ra với scene footage). */
export function AudioLevelFields({
  target,
  idPrefix,
  disabled,
  withFades,
  patch,
}: {
  target: object;
  idPrefix: string;
  disabled: boolean;
  withFades: boolean;
  patch: Patcher;
}) {
  const { t } = useT();
  const obj = target as Record<string, unknown>;
  return (
    <>
      <SliderField
        id={`${idPrefix}-volume`}
        label={t("editor.inspector2.volume")}
        hint={disabled ? t("editor.inspector2.volume-muted") : undefined}
        value={readNum(obj.volume, 1)}
        min={0}
        max={2}
        step={0.01}
        scale={100}
        unit="%"
        disabled={disabled}
        onChange={(v) => patch({ volume: v === 1 ? undefined : v }, "volume")}
      />
      {withFades && (
        <>
          <SliderField
            id={`${idPrefix}-fade-in`}
            label={t("editor.inspector2.fade-in")}
            value={readNum(obj.fadeInSec, 0)}
            min={0}
            max={10}
            step={0.1}
            digits={1}
            unit="s"
            disabled={disabled}
            onChange={(v) => patch({ fadeInSec: v > 0 ? v : undefined }, "fade-in")}
          />
          <SliderField
            id={`${idPrefix}-fade-out`}
            label={t("editor.inspector2.fade-out")}
            value={readNum(obj.fadeOutSec, 0)}
            min={0}
            max={10}
            step={0.1}
            digits={1}
            unit="s"
            disabled={disabled}
            onChange={(v) => patch({ fadeOutSec: v > 0 ? v : undefined }, "fade-out")}
          />
        </>
      )}
    </>
  );
}


export function MediaLength({ path, preview }: { path: string; preview: TimelinePreview }) {
  const { tf } = useT();
  const sec = preview.media[path]?.durationSec;
  if (typeof sec !== "number") return null;
  return (
    <span className="text-meta text-[var(--text-muted)]">
      {" · "}
      {tf("editor.media.length", { sec: fmtNumber(sec) })}
    </span>
  );
}



export const baseName = (path: string | null | undefined): string =>
  path ? (path.split(/[\\/]/).pop() ?? path) : "";


// ================================================================ cue chung

export function CueTimingFields({
  kind,
  index,
  from,
  duration,
  idPrefix,
}: {
  kind: "captions" | "subtitles" | "overlays";
  index: number;
  from: number;
  duration: number;
  idPrefix: string;
}) {
  const { t } = useT();
  const { fps, edit } = useEditor();
  const key = (field: string) => typing(`${kind}:${index}:${field}`);
  return (
    <div className="grid grid-cols-2 gap-3">
      <NumberField
        id={`${idPrefix}-start`}
        label={t("editor.cue.start")}
        unit="s"
        value={from / fps}
        min={0}
        onCommit={(sec) => edit((tl) => setCueStart(tl, kind, index, Math.round(sec * fps)), key("start"))}
      />
      <NumberField
        id={`${idPrefix}-dur`}
        label={t("editor.cue.duration")}
        unit="s"
        value={duration / fps}
        min={1 / fps}
        onCommit={(sec) =>
          edit((tl) => setCueDuration(tl, kind, index, Math.max(1, Math.round(sec * fps))), key("dur"))
        }
      />
    </div>
  );
}


/**
 * Vị trí & cỡ của MỘT cue so với chỗ neo mặc định của track (engine:
 * components/cueTransform.ts). Kéo trên khung xem trước ghi cùng field này;
 * "Áp dụng cho tất cả" chép sang mọi cue cùng loại - karaoke cả trăm cụm thì
 * không ai kéo từng cụm.
 */
export function CuePositionSection({
  kind,
  index,
  cue,
  idPrefix,
}: {
  kind: CueKind;
  index: number;
  cue: { transform?: unknown };
  idPrefix: string;
}) {
  const { t } = useT();
  const { edit } = useEditor();
  const tr = readRecord(cue.transform) as TimelineCueTransform;
  const x = typeof tr.x === "number" ? tr.x : 0;
  const y = typeof tr.y === "number" ? tr.y : 0;
  const scale = typeof tr.scale === "number" ? tr.scale : 1;
  const moved = x !== 0 || y !== 0 || scale !== 1;
  const key = (field: string) => typing(`${kind}:${index}:transform:${field}`);
  const set = (patch: { x?: number; y?: number; scale?: number }, field: string) =>
    edit((tl) => setCueTransform(tl, kind, index, { ...cueTransformOf(tl, kind, index), ...patch }), key(field));
  const allLabel =
    kind === "captions"
      ? t("editor.cue.apply-all-caption")
      : kind === "subtitles"
        ? t("editor.cue.apply-all-subtitle")
        : t("editor.cue.apply-all-overlay");

  return (
    <Panel
      title={t("editor.cue.position")}
      actions={moved ? <ResetButton onClick={() => edit((tl) => setCueTransform(tl, kind, index, null))} /> : undefined}
    >
      <p className="text-meta text-[var(--text-muted)]">{t("editor.cue.position-hint")}</p>
      <div className="grid grid-cols-3 gap-3">
        <NumberField
          id={`${idPrefix}-x`}
          label={t("editor.cue.x")}
          unit="%"
          digits={1}
          step={0.5}
          value={x * 100}
          min={-100}
          max={100}
          onCommit={(v) => set({ x: v / 100 }, "x")}
        />
        <NumberField
          id={`${idPrefix}-y`}
          label={t("editor.cue.y")}
          unit="%"
          digits={1}
          step={0.5}
          value={y * 100}
          min={-100}
          max={100}
          onCommit={(v) => set({ y: v / 100 }, "y")}
        />
        <NumberField
          id={`${idPrefix}-scale`}
          label={t("editor.cue.scale")}
          unit="%"
          digits={0}
          step={1}
          value={scale * 100}
          min={CUE_SCALE_MIN * 100}
          max={CUE_SCALE_MAX * 100}
          onCommit={(v) => set({ scale: v / 100 }, "scale")}
        />
      </div>
      <div>
        <Button variant="secondary" small onClick={() => edit((tl) => applyCueTransformToAll(tl, kind, index))}>
          <CopyCheck size={14} strokeWidth={2} />
          {allLabel}
        </Button>
      </div>
    </Panel>
  );
}
