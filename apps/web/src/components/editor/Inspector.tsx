"use client";

/**
 * Inspector - thuộc tính của phần tử đang chọn. Người dùng thấy GIÂY, timeline
 * lưu theo hợp đồng (scene from/to giây; cue, sfx frame tuyệt đối) - đổi đơn vị
 * nằm hết ở đây và ops.ts.
 *
 * Toàn bộ form nằm trong <fieldset disabled> lúc chỉ đọc (AI đang sửa project):
 * một chỗ khóa mọi ô, không ô nào phải tự nhớ.
 *
 * v2 (docs/EDITOR-V2-PLAN.md §2.4-2.5): khung hình / màu / âm thanh / tốc độ /
 * chuyển cảnh của scene và toàn bộ form layer. Các mục này ghi qua
 * `actions.patchScene` / `actions.patchLayer` (VideoEditor gộp bước hoàn tác theo
 * khóa `coalesce`); object lồng (transform, crop, color, style, animation) luôn
 * được dựng lại TRỌN từ bản cũ + thay đổi, giữ field lạ, bỏ field về mặc định.
 */

import { BringToFront, Copy, Loader2, MousePointerClick, Music, Scissors, SendToBack, Sparkles, Trash2, Volume2, VolumeX } from "lucide-react";
import { useState, type ReactNode } from "react";
import { Badge } from "@/components/Badge";
import { Banner } from "@/components/Banner";
import { Button } from "@/components/Button";
import { EmptyState } from "@/components/EmptyState";
import { Field, SwitchField } from "@/components/Field";
import { IconButton } from "@/components/IconButton";
import { Panel } from "@/components/Panel";
import { Segmented } from "@/components/Segmented";
import { FilterChip } from "@/components/Toolbar";
import { type Timeline, type TimelinePreview, type TimelineScene } from "@/lib/api";
import { useT } from "@/lib/i18n";
import { useEditor } from "./EditorContext";
import { fmtNumber, NumberField, ReadOnlyRow, SliderField } from "./fields";
import { footageWindow, isMediaMissing, isWellFormed, layerById, type TimelineLayer, patchScene, readPunchIn, sceneIndexById, sceneKind, sceneMaxFrames, sceneMissingMedia, sceneSourcePath, setFootageWindow, setSceneDuration, setScenePunchIn, setSceneSpeed, setTransitionOverlap, type PunchIn, type SceneKind, type Selection } from "./ops";
import { sceneDurationFrames, type SceneSpan } from "./timing";
import { typing, scenePatcher, readRecord, readNum, readStr, mergeNested, TRANSITION_TYPES, TransitionKind, useTransitionLabel, FrameSection, ColorSection, AudioLevelFields, MediaLength } from "./inspectorShared";
import { LayerForm } from "./LayerInspector";
import { MusicForm, SfxForm, VoiceForm } from "./AudioInspector";
import { CaptionForm, OverlayForm, SubtitleForm } from "./CueInspector";

/** Tùy chọn ghi của patchScene/patchLayer - cùng khóa `coalesce` = cùng một bước hoàn tác. */
export interface InspectorPatchOptions {
  coalesce?: string;
}

export interface InspectorActions {
  split: () => void;
  duplicate: () => void;
  remove: () => void;
  canSplit: boolean;
  canDuplicate: boolean;
  canDelete: boolean;
  /** Patch NÔNG scene theo id (object lồng thay nguyên - inspector tự spread bản cũ) */
  patchScene: (id: string, patch: Partial<TimelineScene>, opts?: InspectorPatchOptions) => void;
  /** Patch NÔNG layer theo id */
  patchLayer: (id: string, patch: Partial<TimelineLayer>, opts?: InspectorPatchOptions) => void;
  /** Thêm keyframe (giá trị hiện tại) / xóa keyframe tại relFrame - frame TƯƠNG ĐỐI layer.from */
  layerKeyframe: (id: string, op: "add" | "remove", relFrame: number) => void;
  /** Đưa layer lên (+1) / xuống (-1) một lớp */
  layerZ: (id: string, delta: 1 | -1) => void;
  /** Tự động tách âm thanh ra làn riêng + cắt scene theo điểm chuyển cảnh */
  splitMedia?: (index: number) => Promise<string | null>;
  /** Đục lỗ: mở trình cắt video để thay thế đúng khúc scene đang chọn */
  replaceSceneClip?: (index: number) => void;
  /** Tải lên và chèn ngay file audio mới tại playhead */
  insertAudioFile?: (file: File) => void;
  /** Chọn bài nhạc nền từ thư viện dùng chung */
  selectMusicTrack?: (file: string) => void;
  /** Upload file nhạc nền mới */
  uploadMusicFile?: (file: File) => void;
  /** Mở Kho Online tìm kiếm & nghe thử nhạc */
  openOnlineMusic?: () => void;
  /** Đổi file giọng đọc */
  uploadVoiceFile?: (file: File) => Promise<void>;
  /** Đổi file SFX tại index */
  selectSfxTrack?: (index: number, file: string) => Promise<void>;
  /** Áp dụng bộ màu hiện tại cho tất cả các cảnh */
  applyColorToAll?: (color: Record<string, unknown> | undefined) => void;
}

/** Nhãn loại scene - key i18n tĩnh để cổng check-i18n đếm được. */
export function useSceneKindLabel(): (kind: SceneKind) => string {
  const { t } = useT();
  return (kind) => {
    switch (kind) {
      case "footage":
        return t("editor.scene.kind-footage");
      case "image":
        return t("editor.scene.kind-image");
      case "hyperframes":
        return t("editor.scene.kind-hyperframes");
      case "render":
        return t("editor.scene.kind-render");
      default:
        return t("editor.scene.kind-empty");
    }
  };
}

export function Inspector({
  timeline,
  spans,
  preview,
  actions,
  locked = null,
}: {
  timeline: Timeline;
  spans: SceneSpan[];
  preview: TimelinePreview;
  actions: InspectorActions;
  /** Phần tử đang chọn nằm trên track đã khóa - trang đã đặt readOnly cho inspector */
  locked?: { track: string; onUnlock: () => void } | null;
}) {
  const { t, tf } = useT();
  const { selection, readOnly } = useEditor();

  let body: ReactNode;
  let title = t("editor.inspector.title");
  if (!selection) {
    body = (
      <EmptyState
        icon={MousePointerClick}
        title={t("editor.inspector.empty-title")}
        description={t("editor.inspector.empty")}
      />
    );
  } else if (!isWellFormed(timeline, selection)) {
    // Dữ liệu sai kiểu (thường do AI ghi tay meta.json): không dựng form trên
    // nó - form đọc `.words`/`.parts`/`.text` là sập. Vẫn xóa được (nút thùng
    // rác ở trên) hoặc nhờ AI sửa.
    body = (
      <Banner
        tone="danger"
        message={t("editor.malformed.title")}
        detail={malformedDetail(timeline, selection)}
      />
    );
  } else {
    switch (selection.kind) {
      case "scene": {
        const index = sceneIndexById(timeline, selection.id);
        title = t("editor.inspector.scene");
        body =
          index >= 0 ? (
            <SceneForm
              key={selection.id}
              timeline={timeline}
              index={index}
              span={spans[index]}
              preview={preview}
              actions={actions}
            />
          ) : null;
        break;
      }
      case "caption":
        title = t("editor.inspector.caption");
        body = timeline.captions[selection.index] ? (
          <CaptionForm
            key={`c${selection.index}`}
            index={selection.index}
            cue={timeline.captions[selection.index]}
            timeline={timeline}
          />
        ) : null;
        break;
      case "subtitle":
        title = t("editor.inspector.subtitle");
        body = timeline.subtitles[selection.index] ? (
          <SubtitleForm
            key={`s${selection.index}`}
            index={selection.index}
            cue={timeline.subtitles[selection.index]}
            timeline={timeline}
          />
        ) : null;
        break;
      case "overlay":
        title = t("editor.inspector.overlay");
        body = timeline.overlays[selection.index] ? (
          <OverlayForm
            key={`o${selection.index}`}
            index={selection.index}
            cue={timeline.overlays[selection.index]}
            timeline={timeline}
          />
        ) : null;
        break;
      case "sfx":
        title = t("editor.inspector.sfx");
        body = timeline.audio.sfx[selection.index] ? (
          <SfxForm
            key={`x${selection.index}`}
            index={selection.index}
            sfx={timeline.audio.sfx[selection.index]}
            preview={preview}
            actions={actions}
          />
        ) : null;
        break;
      case "music":
        title = t("editor.inspector.music");
        body = timeline.audio.music ? (
          <MusicForm timeline={timeline} preview={preview} actions={actions} />
        ) : null;
        break;
      case "voice":
        title = t("editor.inspector.voice");
        body = <VoiceForm timeline={timeline} preview={preview} actions={actions} />;
        break;
      case "layer": {
        title = t("editor.inspector2.layer");
        const layer = layerById(timeline, selection.id);
        body = layer ? <LayerForm key={selection.id} layer={layer} actions={actions} timeline={timeline} /> : null;
        break;
      }
    }
  }

  // File nguồn không còn trên đĩa (xóa/đổi tên ngoài editor): trình phát chỉ
  // hiện khung trống, nói rõ ở đây cái gì thiếu
  let missingFile: string | null = null;
  if (selection?.kind === "scene") {
    const scene = timeline.scenes[sceneIndexById(timeline, selection.id)];
    missingFile = scene ? sceneMissingMedia(scene, preview) : null;
  } else if (selection?.kind === "sfx") {
    const file = timeline.audio.sfx[selection.index]?.file;
    missingFile = isMediaMissing(preview, file) ? String(file) : null;
  } else if (selection?.kind === "music") {
    const file = timeline.audio.music?.file;
    missingFile = isMediaMissing(preview, file) ? String(file) : null;
  } else if (selection?.kind === "voice") {
    const file = timeline.audio.voice;
    missingFile = isMediaMissing(preview, file) ? String(file) : null;
  } else if (selection?.kind === "layer") {
    const file = layerById(timeline, selection.id)?.src;
    missingFile = typeof file === "string" && isMediaMissing(preview, file) ? file : null;
  }

  return (
    <section
      className="card editor-inspector flex flex-col gap-3"
      aria-label={title}
      onKeyDown={(e) => {
        // Esc trong bất kỳ ô nhập nào của inspector: rời ô (phím tắt của trang
        // không chạy khi đang gõ, nên không có Esc thì không thoát ra được bằng bàn phím)
        const el = e.target;
        if (
          e.key === "Escape" &&
          el instanceof HTMLElement &&
          (el.tagName === "INPUT" || el.tagName === "TEXTAREA" || el.tagName === "SELECT")
        ) {
          e.preventDefault();
          el.blur();
        }
      }}
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="text-sm font-semibold">{title}</h2>
        {selection && <SelectionActions actions={actions} selection={selection} />}
      </div>
      {locked && (
        <Banner
          tone="muted"
          message={tf("editor.lock.inspector", { track: locked.track })}
          actions={
            <Button variant="secondary" small onClick={locked.onUnlock}>
              {t("editor.lock.unlock")}
            </Button>
          }
        />
      )}
      <fieldset disabled={readOnly} className="flex min-w-0 flex-col gap-3">
        {missingFile && <Banner tone="danger" message={tf("editor.media.missing", { file: missingFile })} />}
        {body}
      </fieldset>
    </section>
  );
}

/** Nguyên văn phần tử lỗi (rút gọn) cho phần "chi tiết" của banner. */
function malformedDetail(timeline: Timeline, sel: Selection): string {
  let raw: unknown;
  if (sel.kind === "scene") raw = timeline.scenes[sceneIndexById(timeline, sel.id)];
  else if (sel.kind === "caption") raw = timeline.captions[sel.index];
  else if (sel.kind === "subtitle") raw = timeline.subtitles[sel.index];
  else if (sel.kind === "overlay") raw = timeline.overlays[sel.index];
  else if (sel.kind === "sfx") raw = timeline.audio.sfx[sel.index];
  else if (sel.kind === "music") raw = timeline.audio.music;
  else if (sel.kind === "layer") {
    raw = Array.isArray(timeline.layers) ? timeline.layers.find((l) => l?.id === sel.id) : undefined;
  } else raw = timeline.audio.voice;
  try {
    const text = JSON.stringify(raw, null, 2) ?? String(raw);
    return text.length > 2000 ? `${text.slice(0, 2000)}…` : text;
  } catch {
    return String(raw);
  }
}

function SelectionActions({
  actions,
  selection,
}: {
  actions: InspectorActions;
  selection: Selection;
}) {
  const { t } = useT();
  const { readOnly } = useEditor();
  if (selection.kind === "voice") return null;
  return (
    <div className="flex items-center gap-1">
      {selection.kind !== "music" && (
        <>
          <IconButton
            label={t("editor.action.split")}
            disabled={readOnly || !actions.canSplit}
            onClick={actions.split}
          >
            <Scissors size={16} strokeWidth={1.75} />
          </IconButton>
          <IconButton
            label={t("editor.action.duplicate")}
            disabled={readOnly || !actions.canDuplicate}
            onClick={actions.duplicate}
          >
            <Copy size={16} strokeWidth={1.75} />
          </IconButton>
        </>
      )}
      {selection.kind === "layer" && (
        <>
          <IconButton
            label={t("editor.inspector2.z-up")}
            disabled={readOnly}
            onClick={() => actions.layerZ(selection.id, 1)}
          >
            <BringToFront size={16} strokeWidth={1.75} />
          </IconButton>
          <IconButton
            label={t("editor.inspector2.z-down")}
            disabled={readOnly}
            onClick={() => actions.layerZ(selection.id, -1)}
          >
            <SendToBack size={16} strokeWidth={1.75} />
          </IconButton>
        </>
      )}
      <IconButton
        label={t("editor.action.delete")}
        tone="danger"
        disabled={readOnly || !actions.canDelete}
        onClick={actions.remove}
      >
        <Trash2 size={16} strokeWidth={1.75} />
      </IconButton>
    </div>
  );
}

// ================================================================ scene

function SceneForm({
  timeline,
  index,
  span,
  preview,
  actions,
}: {
  timeline: Timeline;
  index: number;
  span: SceneSpan | undefined;
  preview: TimelinePreview;
  actions: InspectorActions;
}) {
  const { t, tf } = useT();
  const { fps, ops, edit } = useEditor();
  const kindLabel = useSceneKindLabel();
  const scene: TimelineScene = timeline.scenes[index];
  const kind = sceneKind(scene);
  const source = sceneSourcePath(scene);
  const render = ops.sceneRender(scene);
  const duration = sceneDurationFrames(scene, fps);
  const sid = `scene-${index}`;
  const key = (field: string) => typing(`scene:${scene.id}:${field}`);
  const isLast = index === timeline.scenes.length - 1;
  const next = timeline.scenes[index + 1];
  const nextDuration = next ? sceneDurationFrames(next, fps) : null;
  const [splitting, setSplitting] = useState(false);
  const [splitMsg, setSplitMsg] = useState<string | null>(null);
  const [audioInputEl, setAudioInputEl] = useState<HTMLInputElement | null>(null);

  return (
    <>
      <div className="flex flex-wrap items-center gap-2">
        <Badge tone="muted" dot={false} label={kindLabel(kind)} />
        <span className="min-w-0 text-meta text-[var(--text-muted)] [overflow-wrap:anywhere]">
          {tf("editor.scene.id", { id: scene.id })}
        </span>
      </div>

      {kind === "footage" && scene.srcVideo && actions.splitMedia && (
        <div className="flex flex-col gap-2">
          <div className="flex flex-wrap gap-2">
            {actions.canSplit && (
              <Button variant="secondary" small onClick={actions.split} title="Cắt đôi khối đang chọn tại vạch Playhead (phím S)">
                <Scissors size={14} strokeWidth={1.75} />
                Cắt tại Playhead
              </Button>
            )}
            {actions.replaceSceneClip && (
              <Button
                variant="primary"
                small
                onClick={() => actions.replaceSceneClip?.(index)}
                title="Chọn đoạn từ video khác có cùng độ dài để đục lỗ / thay thế khúc này"
              >
                <Sparkles size={14} strokeWidth={1.75} />
                Đục lỗ / Thay video khác
              </Button>
            )}
          </div>
          <div className="flex flex-wrap gap-2">
            <Button
              variant="secondary"
              small
              disabled={splitting}
              onClick={async () => {
                setSplitting(true);
                setSplitMsg(null);
                try {
                  const msg = await actions.splitMedia?.(index);
                  if (msg) setSplitMsg(msg);
                } catch (err) {
                  setSplitMsg(err instanceof Error ? err.message : String(err));
                } finally {
                  setSplitting(false);
                }
              }}
            >
              {splitting ? (
                <Loader2 size={14} strokeWidth={2} className="animate-spin" />
              ) : (
                <Sparkles size={14} strokeWidth={1.75} />
              )}
              {splitting ? "Đang tách…" : "Tách âm thanh & cảnh"}
            </Button>
            <Button
              variant={scene.muted ? "primary" : "secondary"}
              small
              onClick={() =>
                actions.patchScene(scene.id, { muted: scene.muted ? undefined : true })
              }
              title="Tắt/bật nhanh tiếng gốc của khối video này"
            >
              {scene.muted ? (
                <VolumeX size={14} strokeWidth={1.75} />
              ) : (
                <Volume2 size={14} strokeWidth={1.75} />
              )}
              {scene.muted ? "Đã tắt tiếng gốc" : "Tắt tiếng gốc"}
            </Button>
            {actions.insertAudioFile && (
              <>
                <Button
                  variant="secondary"
                  small
                  onClick={() => audioInputEl?.click()}
                  title="Chọn file âm thanh mới (.mp3, .m4a, .wav) từ máy để chèn vào Timeline"
                >
                  <Music size={14} strokeWidth={1.75} />
                  Chèn audio mới
                </Button>
                <input
                  ref={setAudioInputEl}
                  type="file"
                  accept="audio/*,.mp3,.m4a,.wav,.aac,.ogg,.flac"
                  hidden
                  onChange={(e) => {
                    const f = e.target.files?.[0];
                    e.target.value = "";
                    if (f) actions.insertAudioFile?.(f);
                  }}
                />
              </>
            )}
          </div>
          {splitMsg && <p className="text-meta text-[var(--text-muted)]">{splitMsg}</p>}
        </div>
      )}

      {source && (
        <ReadOnlyRow label={t("editor.scene.source")}>
          <span className="text-meta">{source}</span>
          {kind === "footage" && scene.srcVideo && (
            <MediaLength path={scene.srcVideo} preview={preview} />
          )}
        </ReadOnlyRow>
      )}
      {(kind === "hyperframes" || kind === "render") && (
        <ReadOnlyRow label={t("editor.scene.preview-file")}>
          {render ? (
            <span className="text-meta">
              {render}
              <MediaLength path={render} preview={preview} />
            </span>
          ) : (
            <span className="text-meta text-[var(--text-muted)]">{t("editor.scene.not-rendered")}</span>
          )}
        </ReadOnlyRow>
      )}

      {span && (
        <p className="text-meta text-[var(--text-muted)]">
          {tf("editor.scene.position", {
            start: fmtNumber(span.start / fps),
            end: fmtNumber(span.end / fps),
          })}
        </p>
      )}

      {kind === "footage" ? (
        <FootageWindowFields timeline={timeline} index={index} idPrefix={sid} />
      ) : (
        <NumberField
          id={`${sid}-dur`}
          label={t("editor.scene.duration")}
          unit="s"
          value={(duration ?? 0) / fps}
          min={1 / fps}
          max={(() => {
            const max = sceneMaxFrames(scene, ops);
            return max === null ? Number.POSITIVE_INFINITY : Math.max(max, duration ?? 0) / fps;
          })()}
          hint={
            kind === "hyperframes" || kind === "render"
              ? t("editor.scene.duration-hint-hf")
              : undefined
          }
          onCommit={(sec) =>
            edit((tl) => setSceneDuration(tl, index, Math.round(sec * fps), ops), key("dur"))
          }
        />
      )}

      <FrameSection
        target={scene}
        idPrefix={sid}
        media={kind !== "empty"}
        patch={scenePatcher(actions, scene.id)}
      />

      <ColorSection
        target={scene}
        idPrefix={sid}
        patch={scenePatcher(actions, scene.id)}
        onApplyToAll={
          actions.applyColorToAll
            ? () => actions.applyColorToAll?.(scene.color as Record<string, unknown> | undefined)
            : undefined
        }
      />

      {kind === "footage" && (
        <Panel title={t("editor.inspector2.audio")}>
          <SwitchField
            id={`${sid}-muted`}
            label={t("editor.scene.muted")}
            hint={t("editor.scene.muted-hint")}
            checked={scene.muted === true}
            onChange={(v) => edit((tl) => patchScene(tl, index, { muted: v ? true : undefined }))}
          />
          <AudioLevelFields
            target={scene}
            idPrefix={sid}
            disabled={scene.muted === true}
            withFades
            patch={scenePatcher(actions, scene.id)}
          />
        </Panel>
      )}

      {kind === "footage" && (
        <SpeedSection scene={scene} idPrefix={sid} />
      )}

      <Panel title={t("editor.inspector2.transition")}>
        <TransitionTypeField
          scene={scene}
          idPrefix={sid}
          disabled={isLast}
          onPick={(type) => {
            const overlap = scene.transitionOverlap ?? 0;
            // Chọn một kiểu chuyển mà độ chồng đang là 0 thì kiểu đó không bao giờ
            // hiện ra - đặt sẵn 0.5s (kẹp theo độ dài hai scene) để thấy được ngay
            let nextOverlap: number | undefined;
            if (type !== "none" && overlap <= 0 && duration !== null && nextDuration !== null) {
              nextOverlap = Math.max(1, Math.min(Math.round(fps / 2), duration - 1, nextDuration - 1));
            }
            scenePatcher(actions, scene.id)({
              transition: mergeNested(scene.transition, { type }, { type: "fade" }),
              ...(nextOverlap !== undefined ? { transitionOverlap: nextOverlap } : {}),
            });
          }}
        />
        <Field
          label={t("editor.inspector2.tr-speed")}
          hint={isLast ? t("editor.scene.transition-last") : t("editor.inspector2.tr-speed-hint")}
        >
          <div className="flex flex-wrap gap-1" role="group" aria-label={t("editor.inspector2.tr-speed")}>
            {(() => {
              const cur = scene.transitionOverlap ?? 0;
              const presets = [
                { sec: 0, label: t("editor.inspector2.tr-speed-0") },
                { sec: 0.3, label: t("editor.inspector2.tr-speed-fast") },
                { sec: 0.5, label: t("editor.inspector2.tr-speed-mid") },
                { sec: 0.8, label: t("editor.inspector2.tr-speed-slow") },
                { sec: 1.2, label: t("editor.inspector2.tr-speed-xslow") },
              ];
              const maxFrames =
                duration === null || nextDuration === null ? Number.POSITIVE_INFINITY : Math.min(duration, nextDuration) - 1;
              const isPreset = presets.some((p) => Math.round(p.sec * fps) === cur);
              return (
                <>
                  {presets.map((p) => {
                    const frames = Math.round(p.sec * fps);
                    return (
                      <FilterChip
                        key={p.sec}
                        active={cur === frames}
                        onClick={() => {
                          if (isLast) return;
                          edit((tl) => setTransitionOverlap(tl, index, Math.min(frames, Math.max(0, maxFrames))), key("overlap"));
                        }}
                      >
                        {p.label}
                      </FilterChip>
                    );
                  })}
                  {!isPreset && (
                    <FilterChip active onClick={() => undefined}>
                      {tf("editor.inspector2.tr-speed-custom", { sec: (cur / fps).toFixed(2) })}
                    </FilterChip>
                  )}
                </>
              );
            })()}
          </div>
        </Field>
      </Panel>

      <PunchInFields scene={scene} index={index} idPrefix={sid} />
    </>
  );
}
function FootageWindowFields({
  timeline,
  index,
  idPrefix,
}: {
  timeline: Timeline;
  index: number;
  idPrefix: string;
}) {
  const { t, tf } = useT();
  const { fps, ops, edit } = useEditor();
  const scene = timeline.scenes[index];
  const win = footageWindow(scene, fps);
  const mediaSec = scene.srcVideo ? ops.mediaDurationSec(scene.srcVideo) : null;
  if (!win) {
    return <Banner tone="danger" message={t("editor.scene.no-window")} />;
  }
  const max = mediaSec ?? Number.POSITIVE_INFINITY;
  const key = (field: string) => typing(`scene:${scene.id}:${field}`);
  return (
    <div className="grid grid-cols-2 gap-3">
      <NumberField
        id={`${idPrefix}-in`}
        label={t("editor.scene.in")}
        unit="s"
        value={win.inFrame / fps}
        min={0}
        max={Math.max(0, max - 1 / fps)}
        validate={(v) =>
          Math.round(v * fps) >= win.outFrame ? t("editor.scene.in-after-out") : null
        }
        onCommit={(sec) =>
          edit((tl) => setFootageWindow(tl, index, Math.round(sec * fps), win.outFrame, ops), key("in"))
        }
      />
      <NumberField
        id={`${idPrefix}-out`}
        label={t("editor.scene.out")}
        unit="s"
        value={win.outFrame / fps}
        min={1 / fps}
        max={max}
        hint={tf("editor.scene.length", { sec: fmtNumber((win.outFrame - win.inFrame) / fps) })}
        validate={(v) =>
          Math.round(v * fps) <= win.inFrame ? t("editor.scene.out-before-in") : null
        }
        onCommit={(sec) =>
          edit((tl) => setFootageWindow(tl, index, win.inFrame, Math.round(sec * fps), ops), key("out"))
        }
      />
    </div>
  );
}

const DEFAULT_PUNCH: PunchIn = { startScale: 1, endScale: 1.12, ease: "out" };

function PunchInFields({
  scene,
  index,
  idPrefix,
}: {
  scene: TimelineScene;
  index: number;
  idPrefix: string;
}) {
  const { t, tf } = useT();
  const { ops, edit } = useEditor();
  const current = readPunchIn(scene);
  const punch = current?.punch ?? DEFAULT_PUNCH;
  const key = (field: string) => typing(`scene:${scene.id}:zoom-${field}`);
  const write = (next: PunchIn, field: string) =>
    edit((tl) => setScenePunchIn(tl, index, next, ops), key(field));

  return (
    <Panel title={t("editor.zoom.title")}>
      <SwitchField
        id={`${idPrefix}-zoom`}
        label={t("editor.zoom.enable")}
        hint={t("editor.zoom.hint")}
        checked={current !== null}
        onChange={(on) => edit((tl) => setScenePunchIn(tl, index, on ? DEFAULT_PUNCH : null, ops))}
      />
      {current && (
        <>
          {current.custom && (
            <p className="text-meta text-[var(--text-muted)]">
              {tf("editor.zoom.custom", { n: Array.isArray(scene.zoom?.keys) ? scene.zoom.keys.length : 0 })}
            </p>
          )}
          <div className="grid grid-cols-2 gap-3">
            <NumberField
              id={`${idPrefix}-zoom-start`}
              label={t("editor.zoom.start")}
              unit="×"
              value={punch.startScale}
              min={0.5}
              max={4}
              step={0.01}
              onCommit={(v) => write({ ...punch, startScale: v }, "start")}
            />
            <NumberField
              id={`${idPrefix}-zoom-end`}
              label={t("editor.zoom.end")}
              unit="×"
              value={punch.endScale}
              min={0.5}
              max={4}
              step={0.01}
              onCommit={(v) => write({ ...punch, endScale: v }, "end")}
            />
          </div>
          <Field label={t("editor.zoom.ease")}>
            <Segmented
              label={t("editor.zoom.ease")}
              value={punch.ease}
              onChange={(ease) => write({ ...punch, ease }, "ease")}
              options={[
                { value: "linear", label: t("editor.zoom.ease-linear") },
                { value: "out", label: t("editor.zoom.ease-out") },
                { value: "inOut", label: t("editor.zoom.ease-inout") },
              ]}
            />
          </Field>
        </>
      )}
    </Panel>
  );
}
/**
 * Id ô sửa chữ CHÍNH của mục đang chọn - nhấp đúp trên khung xem trước đưa
 * con trỏ vào đây. Khớp id các form bên dưới; null = mục không có chữ.
 */
export function primaryTextFieldId(sel: Selection): string | null {
  switch (sel.kind) {
    case "caption":
      return `cap-${sel.index}-sentence`;
    case "subtitle":
      return `sub-${sel.index}-text`;
    case "overlay":
      return `ov-${sel.index}-p0`;
    case "layer":
      return `layer-${sel.id}-text`;
    default:
      return null;
  }
}
const SPEED_PRESETS = [0.5, 1, 1.5, 2] as const;

function SpeedSection({ scene, idPrefix }: { scene: TimelineScene; idPrefix: string }) {
  const { t } = useT();
  const { ops, edit } = useEditor();
  const speed = readNum(scene.speed, 1);
  // Qua setSceneSpeed (không patch thẳng `speed`): scene có durationInFrames phải
  // tính lại độ dài cùng lúc, engine ưu tiên durationInFrames hơn speed
  const write = (v: number, key?: string) =>
    edit(
      (tl) => setSceneSpeed(tl, sceneIndexById(tl, scene.id), v, ops),
      key ? typing(`scene:${scene.id}:${key}`) : undefined,
    );
  return (
    <Panel title={t("editor.inspector2.speed")}>
      <SliderField
        id={`${idPrefix}-speed`}
        label={t("editor.inspector2.speed-rate")}
        hint={t("editor.inspector2.speed-hint")}
        value={speed}
        min={0.25}
        max={4}
        step={0.05}
        digits={2}
        unit="×"
        onChange={(v) => write(v, "speed")}
      />
      <div className="flex flex-wrap gap-1" role="group" aria-label={t("editor.inspector2.speed-rate")}>
        {SPEED_PRESETS.map((v) => (
          <FilterChip key={v} active={speed === v} onClick={() => write(v)}>
            {`${v}×`}
          </FilterChip>
        ))}
      </div>
    </Panel>
  );
}

function TransitionTypeField({
  scene,
  idPrefix,
  disabled,
  onPick,
}: {
  scene: TimelineScene;
  idPrefix: string;
  disabled: boolean;
  onPick: (type: TransitionKind) => void;
}) {
  const { t } = useT();
  const label = useTransitionLabel();
  const raw = readStr(readRecord(scene.transition).type) ?? "fade";
  const value = (TRANSITION_TYPES as readonly string[]).includes(raw) ? raw : "fade";
  return (
    <Field
      label={t("editor.inspector2.transition-type")}
      htmlFor={`${idPrefix}-tr-type`}
      hint={(scene.transitionOverlap ?? 0) <= 0 && !disabled ? t("editor.inspector2.transition-type-hint") : undefined}
    >
      <select
        id={`${idPrefix}-tr-type`}
        className="input"
        value={value}
        disabled={disabled}
        onChange={(e) => onPick(e.target.value as TransitionKind)}
      >
        {(["random", ...TRANSITION_TYPES.filter((x) => x !== "random")] as TransitionKind[]).map((type) => (
          <option key={type} value={type}>
            {label(type)}
          </option>
        ))}
      </select>
    </Field>
  );
}
