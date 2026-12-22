"use client";

/**
 * Form thuộc tính của layer (chữ/hình/ảnh/video phủ lên cảnh): khung, kiểu chữ, hình,
 * hiệu ứng vào/ra, keyframe. Tách khỏi Inspector.tsx; Inspector chỉ gọi <LayerForm/>.
 */

import { Crosshair, Plus, Trash2 } from "lucide-react";
import { LAYER_DEFAULTS } from "@engine/layerGeometry";
import { Badge } from "@/components/Badge";
import { Button } from "@/components/Button";
import { Field, SwitchField } from "@/components/Field";
import { IconButton } from "@/components/IconButton";
import { Panel } from "@/components/Panel";
import { Segmented } from "@/components/Segmented";
import { FilterChip } from "@/components/Toolbar";
import { SUBTITLE_FONTS, type Timeline } from "@/lib/api";
import { EmphasisPanel } from "./CueInspector";
import { CaseField, EmphasisStyleFields } from "./TextStyleShared";
import { useT } from "@/lib/i18n";
import { useEditor } from "./EditorContext";
import { ColorField, fmtNumber, NumberField, ReadOnlyRow, SliderField, TextField } from "./fields";
import { setLayerDuration, setLayerStart, type TimelineLayer, type TimelineLayerKeyframe } from "./ops";
import { usePlayheadFrame } from "./playback";
import type { InspectorActions } from "./Inspector";
import { typing, Patcher, layerPatcher, readRecord, readNum, readStr, mergeNested, ANIM_DEFAULTS, VIDEO_WHITE, VIDEO_BLACK, VIDEO_SHAPE, DEFAULT_TEXT_PX, LAYER_ANIMS, LayerAnimKind, useAnimLabel, FrameSection, ColorSection, AudioLevelFields } from "./inspectorShared";


// ================================================================ v2: layer

function useLayerKindLabel(): (kind: string) => string {
  const { t } = useT();
  return (kind) => {
    switch (kind) {
      case "image":
        return t("editor.inspector2.kind-image");
      case "video":
        return t("editor.inspector2.kind-video");
      case "text":
        return t("editor.inspector2.kind-text");
      default:
        return t("editor.inspector2.kind-shape");
    }
  };
}

export function LayerForm({ layer, actions, timeline }: { layer: TimelineLayer; actions: InspectorActions; timeline: Timeline }) {
  const { t, tf } = useT();
  const { fps, ops, edit } = useEditor();
  const kindLabel = useLayerKindLabel();
  const obj = layer as unknown as Record<string, unknown>;
  const id = layer.id;
  const lid = `layer-${id}`;
  const patch = layerPatcher(actions, id);
  const kind = String(layer.kind);
  const media = kind === "image" || kind === "video";
  const keyframes = Array.isArray(layer.keyframes) ? layer.keyframes : [];
  const key = (field: string) => typing(`layer:${id}:${field}`);

  return (
    <>
      <div className="flex flex-wrap items-center gap-2">
        <Badge tone="muted" dot={false} label={kindLabel(kind)} />
        <span className="min-w-0 text-meta text-[var(--text-muted)] [overflow-wrap:anywhere]">
          {tf("editor.inspector2.layer-id", { id })}
        </span>
      </div>

      {media && (
        <ReadOnlyRow label={t("editor.scene.source")}>
          <span className="text-meta">{readStr(layer.src) ?? "-"}</span>
        </ReadOnlyRow>
      )}

      {kind === "text" && (
        <TextField
          id={`${lid}-text`}
          label={t("editor.inspector2.text")}
          hint={t("editor.inspector2.text-hint")}
          multiline
          value={typeof layer.text === "string" ? layer.text : ""}
          onCommit={(text) => patch({ text }, "text")}
        />
      )}

      <div className="grid grid-cols-2 gap-3">
        <NumberField
          id={`${lid}-start`}
          label={t("editor.cue.start")}
          unit="s"
          value={layer.from / fps}
          min={0}
          onCommit={(sec) => edit((tl) => setLayerStart(tl, id, Math.round(sec * fps)), key("start"))}
        />
        <NumberField
          id={`${lid}-dur`}
          label={t("editor.cue.duration")}
          unit="s"
          value={layer.durationInFrames / fps}
          min={1 / fps}
          onCommit={(sec) =>
            edit((tl) => setLayerDuration(tl, id, Math.max(1, Math.round(sec * fps)), ops), key("dur"))
          }
        />
      </div>

      {kind === "text" && <EmphasisPanel kind="layers" index={0} layerId={layer.id} timeline={timeline} />}
      {kind === "text" && <TextStyleSection layer={layer} idPrefix={lid} patch={patch} />}
      {kind === "shape" && <ShapeStyleSection layer={layer} idPrefix={lid} patch={patch} />}

      <Panel title="Hòa trộn & Căn lề nhanh">
        <Field label="Chế độ hòa trộn (Blend Mode)">
          <div className="flex flex-wrap gap-1">
            {[
              { id: "normal", label: "Bình thường" },
              { id: "screen", label: "Screen (tách nền đen)" },
              { id: "multiply", label: "Multiply (tách nền trắng)" },
              { id: "overlay", label: "Overlay" },
            ].map((bm) => (
              <FilterChip
                key={bm.id}
                active={(readStr(obj.blendMode) ?? "normal") === bm.id}
                onClick={() => patch({ blendMode: bm.id === "normal" ? undefined : bm.id })}
              >
                {bm.label}
              </FilterChip>
            ))}
          </div>
        </Field>
        <Field label="Căn lề khung hình">
          <div className="flex flex-wrap gap-1">
            {[
              { label: "Trái", x: -0.35 },
              { label: "Giữa ngang", x: 0 },
              { label: "Phải", x: 0.35 },
            ].map((al) => (
              <Button key={al.label} variant="secondary" small onClick={() => patch({ x: al.x })}>
                {al.label}
              </Button>
            ))}
            {[
              { label: "Trên", y: -0.35 },
              { label: "Giữa dọc", y: 0 },
              { label: "Dưới", y: 0.35 },
            ].map((al) => (
              <Button key={al.label} variant="secondary" small onClick={() => patch({ y: al.y })}>
                {al.label}
              </Button>
            ))}
          </div>
        </Field>
      </Panel>

      <SliderField
        id={`${lid}-opacity`}
        label={t("editor.inspector2.opacity")}
        hint={keyframes.some((k) => typeof k?.opacity === "number") ? t("editor.inspector2.keyframed-hint") : undefined}
        value={readNum(obj.opacity, 1)}
        min={0}
        max={1}
        step={0.01}
        scale={100}
        unit="%"
        onChange={(v) => patch({ opacity: v === 1 ? undefined : v }, "opacity")}
      />

      <FrameSection
        target={layer}
        idPrefix={lid}
        media={media}
        patch={patch}
        layerWidth={LAYER_DEFAULTS.width}
        keyframed={keyframes.length > 0}
      />

      {media && (
        <NumberField
          id={`${lid}-radius`}
          label={t("editor.inspector2.radius")}
          unit="px"
          digits={0}
          step={1}
          value={readNum(obj.radiusPx, 0)}
          min={0}
          max={1000}
          onCommit={(v) => patch({ radiusPx: v > 0 ? Math.round(v) : undefined }, "radius")}
        />
      )}

      {media && <ColorSection target={layer} idPrefix={lid} patch={patch} />}

      <AnimationSection layer={layer} idPrefix={lid} patch={patch} />

      <KeyframeSection layer={layer} actions={actions} patch={patch} />

      {kind === "video" && (
        <Panel title={t("editor.inspector2.audio")}>
          <SwitchField
            id={`${lid}-muted`}
            label={t("editor.scene.muted")}
            hint={t("editor.inspector2.layer-muted-hint")}
            checked={layer.muted !== false}
            onChange={(on) => patch({ muted: on })}
          />
          <AudioLevelFields
            target={layer}
            idPrefix={lid}
            disabled={layer.muted !== false}
            withFades={false}
            patch={patch}
          />
        </Panel>
      )}
    </>
  );
}

function useFontOptions(): { value: string; label: string }[] {
  const { t } = useT();
  return SUBTITLE_FONTS.map((f) => {
    switch (f) {
      case "vietnamese":
        return { value: f, label: t("tv.font.vietnamese") };
      case "sans":
        return { value: f, label: t("tv.font.sans") };
      case "serif":
        return { value: f, label: t("tv.font.serif") };
      case "mono":
        return { value: f, label: t("tv.font.mono") };
    }
  });
}

const FONT_WEIGHTS = ["400", "600", "700", "800"] as const;

/** Viền + bóng - dùng chung cho chữ và khối màu. */
function StrokeShadowFields({
  style,
  idPrefix,
  set,
}: {
  style: Record<string, unknown>;
  idPrefix: string;
  set: (changes: Record<string, unknown>, key?: string) => void;
}) {
  const { t } = useT();
  return (
    <>
      <div className="grid grid-cols-2 gap-3">
        <ColorField
          id={`${idPrefix}-stroke`}
          label={t("editor.inspector2.stroke")}
          value={readStr(style.strokeColor)}
          fallback={VIDEO_BLACK}
          onChange={(v) => set({ strokeColor: v }, "stroke")}
          onClear={() => set({ strokeColor: undefined, strokeWidthPx: undefined })}
        />
        <NumberField
          id={`${idPrefix}-stroke-w`}
          label={t("editor.inspector2.stroke-width")}
          unit="px"
          digits={0}
          step={1}
          value={readNum(style.strokeWidthPx, 0)}
          min={0}
          max={60}
          onCommit={(v) => set({ strokeWidthPx: v > 0 ? Math.round(v) : undefined }, "stroke-w")}
        />
      </div>
      <SwitchField
        id={`${idPrefix}-shadow`}
        label={t("editor.inspector2.shadow")}
        checked={style.shadow === true}
        onChange={(on) => set({ shadow: on ? true : undefined })}
      />
    </>
  );
}

function TextStyleSection({ layer, idPrefix, patch }: { layer: TimelineLayer; idPrefix: string; patch: Patcher }) {
  const { t } = useT();
  const fonts = useFontOptions();
  const obj = layer as unknown as Record<string, unknown>;
  const style = readRecord(obj.style);
  const set = (changes: Record<string, unknown>, key?: string) =>
    patch({ style: mergeNested(obj.style, changes, {}) }, key ? `style-${key}` : undefined);
  const font = readStr(style.fontFamily) ?? "";
  const weight = String(readNum(style.fontWeight, 700));
  const align = style.align === "left" || style.align === "right" ? style.align : "center";

  return (
    <Panel title={t("editor.inspector2.text-style")}>
      <Field label={t("tv.font")} htmlFor={`${idPrefix}-font`}>
        <select
          id={`${idPrefix}-font`}
          className="input"
          value={font}
          onChange={(e) => set({ fontFamily: e.target.value || undefined })}
        >
          <option value="">{t("editor.inspector2.font-default")}</option>
          {font && !fonts.some((f) => f.value === font) && <option value={font}>{font}</option>}
          {fonts.map((f) => (
            <option key={f.value} value={f.value}>
              {f.label}
            </option>
          ))}
        </select>
      </Field>
      <NumberField
        id={`${idPrefix}-size`}
        label={t("editor.inspector2.font-size")}
        unit="px"
        digits={0}
        step={1}
        value={readNum(style.fontSizePx, DEFAULT_TEXT_PX)}
        min={8}
        max={600}
        onCommit={(v) => set({ fontSizePx: Math.round(v) }, "size")}
      />
      <CaseField style={style} set={set} />
      <ColorField
        id={`${idPrefix}-color`}
        label={t("editor.inspector2.text-color")}
        value={readStr(style.color)}
        fallback={VIDEO_WHITE}
        onChange={(v) => set({ color: v }, "color")}
      />
      <EmphasisStyleFields id={idPrefix} style={style} set={set} />
      <Field label={t("editor.inspector2.font-weight")}>
        <Segmented
          label={t("editor.inspector2.font-weight")}
          value={(FONT_WEIGHTS as readonly string[]).includes(weight) ? weight : "700"}
          onChange={(v) => set({ fontWeight: Number(v) })}
          options={[
            { value: "400", label: t("editor.inspector2.weight-400") },
            { value: "600", label: t("editor.inspector2.weight-600") },
            { value: "700", label: t("editor.inspector2.weight-700") },
            { value: "800", label: t("editor.inspector2.weight-800") },
          ]}
        />
      </Field>
      <Field label={t("editor.inspector2.align")}>
        <Segmented
          label={t("editor.inspector2.align")}
          value={align}
          onChange={(v) => set({ align: v })}
          options={[
            { value: "left", label: t("editor.inspector2.align-left") },
            { value: "center", label: t("editor.inspector2.align-center") },
            { value: "right", label: t("editor.inspector2.align-right") },
          ]}
        />
      </Field>
      <SliderField
        id={`${idPrefix}-lh`}
        label={t("editor.inspector2.line-height")}
        value={readNum(style.lineHeight, LAYER_DEFAULTS.lineHeight)}
        min={0.8}
        max={3}
        step={0.05}
        digits={2}
        unit="×"
        onChange={(v) => set({ lineHeight: v }, "lh")}
      />
      <div className="grid grid-cols-2 gap-3">
        <ColorField
          id={`${idPrefix}-bg`}
          label={t("editor.inspector2.text-bg")}
          value={readStr(style.backgroundColor)}
          fallback={VIDEO_BLACK}
          onChange={(v) => set({ backgroundColor: v }, "bg")}
          onClear={() => set({ backgroundColor: undefined })}
        />
        <NumberField
          id={`${idPrefix}-pad`}
          label={t("editor.inspector2.padding")}
          unit="px"
          digits={0}
          step={1}
          value={readNum(style.paddingPx, 0)}
          min={0}
          max={400}
          onCommit={(v) => set({ paddingPx: v > 0 ? Math.round(v) : undefined }, "pad")}
        />
      </div>
      <NumberField
        id={`${idPrefix}-radius`}
        label={t("editor.inspector2.radius")}
        unit="px"
        digits={0}
        step={1}
        value={readNum(style.radiusPx, 0)}
        min={0}
        max={1000}
        onCommit={(v) => set({ radiusPx: v > 0 ? Math.round(v) : undefined }, "radius")}
      />
      <StrokeShadowFields style={style} idPrefix={idPrefix} set={set} />
    </Panel>
  );
}

function ShapeStyleSection({ layer, idPrefix, patch }: { layer: TimelineLayer; idPrefix: string; patch: Patcher }) {
  const { t } = useT();
  const obj = layer as unknown as Record<string, unknown>;
  const style = readRecord(obj.style);
  const set = (changes: Record<string, unknown>, key?: string) =>
    patch({ style: mergeNested(obj.style, changes, {}) }, key ? `style-${key}` : undefined);
  return (
    <Panel title={t("editor.inspector2.shape-style")}>
      <div className="grid grid-cols-2 gap-3">
        <ColorField
          id={`${idPrefix}-fill`}
          label={t("editor.inspector2.fill")}
          value={readStr(style.backgroundColor)}
          fallback={VIDEO_SHAPE}
          onChange={(v) => set({ backgroundColor: v }, "fill")}
        />
        <NumberField
          id={`${idPrefix}-aspect`}
          label={t("editor.inspector2.aspect")}
          hint={t("editor.inspector2.aspect-hint")}
          digits={2}
          step={0.01}
          value={readNum(obj.aspect, LAYER_DEFAULTS.aspect)}
          min={0.05}
          max={20}
          onCommit={(v) => patch({ aspect: v }, "aspect")}
        />
      </div>
      <NumberField
        id={`${idPrefix}-radius`}
        label={t("editor.inspector2.radius")}
        unit="px"
        digits={0}
        step={1}
        value={readNum(style.radiusPx, 0)}
        min={0}
        max={1000}
        onCommit={(v) => set({ radiusPx: v > 0 ? Math.round(v) : undefined }, "radius")}
      />
      <StrokeShadowFields style={style} idPrefix={idPrefix} set={set} />
    </Panel>
  );
}

function AnimationSection({ layer, idPrefix, patch }: { layer: TimelineLayer; idPrefix: string; patch: Patcher }) {
  const { t } = useT();
  const animLabel = useAnimLabel();
  const obj = layer as unknown as Record<string, unknown>;
  const anim = readRecord(obj.animation);
  const pick = (v: unknown): LayerAnimKind =>
    typeof v === "string" && (LAYER_ANIMS as readonly string[]).includes(v) ? (v as LayerAnimKind) : "none";
  const animIn = pick(anim.in);
  const animOut = pick(anim.out);
  const set = (changes: Record<string, unknown>, key?: string) =>
    patch({ animation: mergeNested(obj.animation, changes, ANIM_DEFAULTS) }, key ? `anim-${key}` : undefined);
  const select = (which: "in" | "out", value: LayerAnimKind) => (
    <Field label={which === "in" ? t("editor.inspector2.anim-in") : t("editor.inspector2.anim-out")} htmlFor={`${idPrefix}-anim-${which}`}>
      <select
        id={`${idPrefix}-anim-${which}`}
        className="input"
        value={value}
        onChange={(e) => set({ [which]: e.target.value })}
      >
        {LAYER_ANIMS.map((a) => (
          <option key={a} value={a}>
            {animLabel(a)}
          </option>
        ))}
      </select>
    </Field>
  );
  return (
    <Panel title={t("editor.inspector2.animation")}>
      <div className="grid grid-cols-2 gap-3">
        {select("in", animIn)}
        {select("out", animOut)}
      </div>
      <SliderField
        id={`${idPrefix}-anim-dur`}
        label={t("editor.inspector2.anim-duration")}
        value={readNum(anim.durationSec, LAYER_DEFAULTS.animationSec)}
        min={0.1}
        max={3}
        step={0.05}
        digits={2}
        unit="s"
        disabled={animIn === "none" && animOut === "none"}
        onChange={(v) => set({ durationSec: v }, "dur")}
      />
    </Panel>
  );
}

const KF_EASES = ["linear", "in", "out", "inOut"] as const;

function KeyframeSection({
  layer,
  actions,
  patch,
}: {
  layer: TimelineLayer;
  actions: InspectorActions;
  patch: Patcher;
}) {
  const { t, tf } = useT();
  const { fps, seek } = useEditor();
  const raw: TimelineLayerKeyframe[] = Array.isArray(layer.keyframes) ? layer.keyframes : [];
  const list = raw
    .filter((k) => !!k && typeof k === "object" && typeof k.frame === "number" && Number.isFinite(k.frame))
    .sort((a, b) => a.frame - b.frame);
  const props = (k: TimelineLayerKeyframe): string =>
    (
      [
        ["x", t("editor.inspector2.kf-x")],
        ["y", t("editor.inspector2.kf-y")],
        ["scale", t("editor.inspector2.kf-scale")],
        ["rotate", t("editor.inspector2.kf-rotate")],
        ["opacity", t("editor.inspector2.kf-opacity")],
      ] as const
    )
      .filter(([p]) => typeof k[p] === "number")
      .map(([, label]) => label)
      .join(" · ");
  const setEase = (frame: number, ease: string) =>
    patch({
      keyframes: raw.map((k) => {
        if (k?.frame !== frame) return k;
        const next: Record<string, unknown> = { ...k };
        if (ease === "linear") delete next.ease;
        else next.ease = ease;
        return next;
      }),
    });
  const easeLabel = (e: (typeof KF_EASES)[number]): string => {
    switch (e) {
      case "linear":
        return t("editor.zoom.ease-linear");
      case "in":
        return t("editor.inspector2.ease-in");
      case "out":
        return t("editor.zoom.ease-out");
      case "inOut":
        return t("editor.zoom.ease-inout");
    }
  };

  return (
    <Panel
      title={tf("editor.inspector2.keyframes", { n: list.length })}
      actions={<KeyframeAddButton layer={layer} list={list} actions={actions} />}
    >
      {list.length === 0 ? (
        <p className="text-meta text-[var(--text-muted)]">{t("editor.inspector2.kf-empty")}</p>
      ) : (
        <ul className="flex flex-col gap-2">
          {list.map((k) => (
            <li key={k.frame} className="flex items-center gap-2">
              <div className="min-w-0 flex-1">
                <p className="text-sm tabular-nums">{`${fmtNumber(k.frame / fps)}s`}</p>
                <p className="truncate text-meta text-[var(--text-muted)]">{props(k) || "-"}</p>
              </div>
              <select
                className="input w-28 shrink-0"
                aria-label={t("editor.inspector2.kf-ease")}
                value={typeof k.ease === "string" && (KF_EASES as readonly string[]).includes(k.ease) ? k.ease : "linear"}
                onChange={(e) => setEase(k.frame, e.target.value)}
              >
                {KF_EASES.map((e) => (
                  <option key={e} value={e}>
                    {easeLabel(e)}
                  </option>
                ))}
              </select>
              <IconButton label={t("editor.inspector2.kf-jump")} onClick={() => seek(layer.from + k.frame)}>
                <Crosshair size={16} strokeWidth={1.75} />
              </IconButton>
              <IconButton
                label={t("editor.inspector2.kf-remove")}
                tone="danger"
                onClick={() => actions.layerKeyframe(layer.id, "remove", k.frame)}
              >
                <Trash2 size={16} strokeWidth={1.75} />
              </IconButton>
            </li>
          ))}
        </ul>
      )}
      <p className="text-meta text-[var(--text-muted)]">{t("editor.inspector2.kf-hint")}</p>
    </Panel>
  );
}

/**
 * Nút "Thêm keyframe tại playhead" - component riêng vì nó theo playhead từng
 * frame: để trong LayerForm là cả form render lại 60 lần/giây lúc phát.
 */
function KeyframeAddButton({
  layer,
  list,
  actions,
}: {
  layer: TimelineLayer;
  list: TimelineLayerKeyframe[];
  actions: InspectorActions;
}) {
  const { t } = useT();
  const { playback, readOnly } = useEditor();
  const frame = usePlayheadFrame(playback);
  const rel = frame - layer.from;
  const inside = rel >= 0 && rel < layer.durationInFrames;
  const exists = list.some((k) => k.frame === rel);
  return (
    <Button
      variant="secondary"
      small
      disabled={readOnly || !inside}
      title={inside ? undefined : t("editor.inspector2.kf-outside")}
      onClick={() => actions.layerKeyframe(layer.id, "add", rel)}
    >
      <Plus size={14} strokeWidth={2} />
      {exists ? t("editor.inspector2.kf-update") : t("editor.inspector2.kf-add")}
    </Button>
  );
}
