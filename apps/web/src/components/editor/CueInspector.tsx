"use client";

/**
 * Form thuộc tính của cue chữ trong Inspector: karaoke (từng từ), phụ đề, highlight
 * (từng phần). Tách khỏi Inspector.tsx; Inspector chọn form theo phần tử đang chọn.
 */

import { AlertTriangle, Highlighter, Plus, RotateCcw, Trash2, X } from "lucide-react";
import { useParams } from "next/navigation";
import { useEffect, useMemo, useState } from "react";
import { checkBrandGuard } from "./brandGuard";
import { Button } from "@/components/Button";
import { Field, SwitchField } from "@/components/Field";
import { IconButton } from "@/components/IconButton";
import { Panel } from "@/components/Panel";
import { Segmented } from "@/components/Segmented";
import { FilterChip } from "@/components/Toolbar";
import { getProject, getStyles, SUBTITLE_FONTS, type Timeline, type TimelineCaptionCue, type TimelineHighlightCue, type TimelineSubtitleCue } from "@/lib/api";
import { useT } from "@/lib/i18n";
import { useEditor } from "./EditorContext";
import { ColorField, NumberField, TextField } from "./fields";
import { insertCaptionWord, insertHighlightPart, patchCaptionWord, patchHighlightPart, patchOverlay, patchSubtitle, removeCaptionWord, removeHighlightPart, setCaptionText, setSubtitleStyle } from "./ops";
import type { InspectorActions } from "./Inspector";
import { typing, CueTimingFields, CuePositionSection } from "./inspectorShared";

// ================================================================ karaoke

/** Cả câu karaoke một lượt - giữ số từ thì giữ mốc, đổi số từ thì chia lại (ops.setCaptionText). */
function CaptionSentenceField({ index, cue, idPrefix }: { index: number; cue: TimelineCaptionCue; idPrefix: string }) {
  const { t } = useT();
  const { edit } = useEditor();
  return (
    <TextField
      id={`${idPrefix}-sentence`}
      label={t("editor.caption.sentence")}
      hint={t("editor.caption.sentence-hint")}
      // Ghi khi chốt: ghi sống thì chữ gõ dở (xóa hết một từ rồi gõ lại) đổi số
      // từ giữa chừng → mốc karaoke cả câu bị chia lại dù câu cuối vẫn đủ số từ
      commitOnBlur
      value={cue.words.map((w) => w.text).join(" ")}
      onCommit={(text) => edit((tl) => setCaptionText(tl, index, text), typing(`captions:${index}:sentence`))}
    />
  );
}

function BrandGuardAlert({ text }: { text: string }) {
  const issues = checkBrandGuard(text);
  if (issues.length === 0) return null;
  return (
    <div
      role="alert"
      className="flex items-start gap-2 rounded-lg border border-[var(--danger)] bg-[var(--danger-bg)] px-3 py-2 text-meta text-[var(--danger)]"
    >
      <AlertTriangle size={14} strokeWidth={2} className="mt-0.5 shrink-0" aria-hidden />
      <ul className="space-y-0.5">
        {issues.map((issue, idx) => (
          <li key={idx}>{issue.message}</li>
        ))}
      </ul>
    </div>
  );
}

export function CaptionForm({ index, cue }: { index: number; cue: TimelineCaptionCue }) {
  const { t, tf } = useT();
  const { fps, edit } = useEditor();
  const [wordIndex, setWordIndex] = useState(0);
  const safeIndex = Math.min(wordIndex, cue.words.length - 1);
  const word = cue.words[safeIndex];
  const id = `cap-${index}`;
  const key = (field: string) => typing(`captions:${index}:w${safeIndex}:${field}`);
  const cueEnd = cue.from + cue.durationInFrames;
  // Từ không được chồng lên từ bên cạnh: karaoke tô từng từ theo mốc, hai từ
  // chồng nhau là hai từ sáng cùng lúc
  const prevWord = cue.words[safeIndex - 1];
  const nextWord = cue.words[safeIndex + 1];
  const startMin = prevWord ? Math.max(cue.from, prevWord.end) : cue.from;
  const endMax = nextWord ? Math.min(cueEnd, nextWord.start) : cueEnd;

  useEffect(() => {
    if (wordIndex !== safeIndex) setWordIndex(safeIndex);
  }, [wordIndex, safeIndex]);

  return (
    <>
      <CaptionSentenceField index={index} cue={cue} idPrefix={id} />
      <BrandGuardAlert text={cue.words.map((w) => w.text).join(" ")} />
      <CueTimingFields
        kind="captions"
        index={index}
        from={cue.from}
        duration={cue.durationInFrames}
        idPrefix={id}
      />
      <Field label={t("editor.caption.words")} hint={t("editor.caption.words-hint")}>
        <div className="flex flex-wrap gap-2" role="group" aria-label={t("editor.caption.words")}>
          {cue.words.map((w, i) => (
            <button
              key={i}
              type="button"
              className={`word-chip ${w.hi ? "is-hi" : ""}`}
              aria-pressed={i === safeIndex}
              onClick={() => setWordIndex(i)}
            >
              {w.text}
            </button>
          ))}
        </div>
      </Field>
      {word && (
        <Panel
          title={tf("editor.caption.word-n", { n: safeIndex + 1, total: cue.words.length })}
          actions={
            <div className="flex items-center gap-1">
              <IconButton
                label={t("editor.caption.add-word")}
                onClick={() => {
                  edit((tl) => insertCaptionWord(tl, index, safeIndex, t("editor.caption.new-word")));
                  setWordIndex(safeIndex + 1);
                }}
              >
                <Plus size={16} strokeWidth={1.75} />
              </IconButton>
              <IconButton
                label={t("editor.caption.remove-word")}
                tone="danger"
                disabled={cue.words.length <= 1}
                onClick={() => edit((tl) => removeCaptionWord(tl, index, safeIndex))}
              >
                <Trash2 size={16} strokeWidth={1.75} />
              </IconButton>
            </div>
          }
        >
          <TextField
            id={`${id}-w-text`}
            label={t("editor.caption.word-text")}
            value={word.text}
            onCommit={(text) => edit((tl) => patchCaptionWord(tl, index, safeIndex, { text }), key("text"))}
          />
          <SwitchField
            id={`${id}-w-hi`}
            label={t("editor.caption.word-hi")}
            hint={t("editor.caption.word-hi-hint")}
            checked={word.hi === true}
            onChange={(on) =>
              edit((tl) => patchCaptionWord(tl, index, safeIndex, { hi: on ? true : undefined }))
            }
          />
          <div className="grid grid-cols-2 gap-3">
            <NumberField
              id={`${id}-w-start`}
              label={t("editor.caption.word-start")}
              unit="s"
              value={word.start / fps}
              min={startMin / fps}
              max={cueEnd / fps}
              validate={(v) =>
                Math.round(v * fps) > word.end ? t("editor.caption.start-after-end") : null
              }
              onCommit={(sec) =>
                edit((tl) => patchCaptionWord(tl, index, safeIndex, { start: Math.round(sec * fps) }), key("start"))
              }
            />
            <NumberField
              id={`${id}-w-end`}
              label={t("editor.caption.word-end")}
              unit="s"
              value={word.end / fps}
              min={cue.from / fps}
              max={endMax / fps}
              validate={(v) =>
                Math.round(v * fps) < word.start ? t("editor.caption.end-before-start") : null
              }
              onCommit={(sec) =>
                edit((tl) => patchCaptionWord(tl, index, safeIndex, { end: Math.round(sec * fps) }), key("end"))
              }
            />
          </div>
        </Panel>
      )}
      <CuePositionSection kind="captions" index={index} cue={cue} idPrefix={id} />
    </>
  );
}


// ================================================================ bảng màu phụ đề

/** Màu preset cho chữ phụ đề (dữ liệu, không phải token UI). */
const SUBTITLE_TEXT_PRESETS = ["#FFFFFF", "#FFE14D", "#F5E6C8", "#FF9800", "#FF5C5C", "#4ADE80", "#38BDF8", "#C084FC", "#000000"];
const SUBTITLE_BACKDROP_PRESETS = ["#000000", "#0A1020", "#1F2937", "#7C2D12", "#14532D", "#1E3A8A", "#FFFFFF"];
const BACKDROP_ALPHA = 0.6;

function hexToRgba(hex: string, alpha: number): string {
  const m = /^#([0-9a-fA-F]{6})$/.exec(hex);
  if (!m) return hex;
  const n = parseInt(m[1], 16);
  return `rgba(${(n >> 16) & 255}, ${(n >> 8) & 255}, ${n & 255}, ${alpha})`;
}

/** Màu brand (Style Design) của project đang mở - rỗng nếu chưa có/ lỗi mạng. */
function useBrandColors(): string[] {
  const params = useParams<{ id?: string }>();
  const projectId = typeof params?.id === "string" ? params.id : null;
  const [colors, setColors] = useState<string[]>([]);
  useEffect(() => {
    if (!projectId) return;
    let alive = true;
    (async () => {
      try {
        const [project, styles] = await Promise.all([getProject(projectId), getStyles()]);
        const styleId = project.brief?.styleId ?? styles.defaultId;
        const c = styles.styles.find((x) => x.id === styleId)?.colors;
        if (alive && c) {
          setColors(
            [c.primary, c.secondary, c.accent, c.text, c.background].filter(
              (v, i, a) => /^#[0-9a-fA-F]{6}$/.test(v) && a.indexOf(v) === i,
            ),
          );
        }
      } catch {
        /* không có bảng màu brand thì vẫn dùng preset */
      }
    })();
    return () => {
      alive = false;
    };
  }, [projectId]);
  return colors;
}

function SwatchRow({
  label,
  colors,
  current,
  onPick,
}: {
  label: string;
  colors: string[];
  current: string | null;
  onPick: (hex: string) => void;
}) {
  if (colors.length === 0) return null;
  return (
    <div className="flex flex-col gap-1">
      <span className="text-meta text-[var(--text-muted)]">{label}</span>
      <div className="flex flex-wrap gap-2">
        {colors.map((c) => (
          <button
            key={c}
            type="button"
            title={c}
            aria-label={c}
            aria-pressed={current?.toLowerCase() === c.toLowerCase()}
            onClick={() => onPick(c)}
            className="h-6 w-6 rounded-full border border-[var(--border)] aria-pressed:ring-2 aria-pressed:ring-[var(--primary)]"
            style={{ background: c }}
          />
        ))}
      </div>
    </div>
  );
}

function SubtitleColorFields({ id, style }: { id: string; style: Record<string, unknown> }) {
  const { t } = useT();
  const { edit } = useEditor();
  const brand = useBrandColors();
  const textColor = typeof style.color === "string" ? style.color : null;
  const backdropColor = typeof style.backdropColor === "string" ? style.backdropColor : null;
  const textPresets = useMemo(() => [...brand, ...SUBTITLE_TEXT_PRESETS.filter((c) => !brand.includes(c))], [brand]);
  const setText = (hex: string) => edit((tl) => setSubtitleStyle(tl, { color: hex }), typing("subtitleStyle:color"));
  const setBackdrop = (hex: string) =>
    edit((tl) => setSubtitleStyle(tl, { backdropColor: hexToRgba(hex, BACKDROP_ALPHA) }), typing("subtitleStyle:backdropColor"));
  return (
    <>
      <ColorField
        id={`${id}-color`}
        label={t("editor.subtitle.color")}
        value={textColor}
        fallback="#FFFFFF"
        onChange={setText}
        onClear={() => edit((tl) => setSubtitleStyle(tl, { color: undefined }))}
      />
      <SwatchRow label={t("editor.subtitle.color-palette")} colors={textPresets} current={textColor} onPick={setText} />
      <ColorField
        id={`${id}-backdrop-color`}
        label={t("editor.subtitle.backdrop-color")}
        value={backdropColor}
        fallback="#0A1020"
        hint={t("editor.subtitle.backdrop-color-hint")}
        onChange={setBackdrop}
        onClear={() => edit((tl) => setSubtitleStyle(tl, { backdropColor: undefined }))}
      />
      <SwatchRow
        label={t("editor.subtitle.color-palette")}
        colors={[...brand, ...SUBTITLE_BACKDROP_PRESETS.filter((c) => !brand.includes(c))]}
        current={null}
        onPick={setBackdrop}
      />
    </>
  );
}

// ================================================================ phụ đề

export function SubtitleForm({
  index,
  cue,
  timeline,
}: {
  index: number;
  cue: TimelineSubtitleCue;
  timeline: Timeline;
}) {
  const { t } = useT();
  const { edit, vertical } = useEditor();
  const id = `sub-${index}`;
  const style = timeline.subtitleStyle ?? {};
  const styleKey = (field: string) => typing(`subtitleStyle:${field}`);
  const fonts = SUBTITLE_FONTS;
  const fontLabel = (f: (typeof SUBTITLE_FONTS)[number]): string => {
    switch (f) {
      case "vietnamese":
        return t("tv.font.vietnamese");
      case "sans":
        return t("tv.font.sans");
      case "serif":
        return t("tv.font.serif");
      case "mono":
        return t("tv.font.mono");
    }
  };
  const font = typeof style.fontFamily === "string" ? style.fontFamily : "vietnamese";

  return (
    <>
      <TextField
        id={`${id}-text`}
        label={t("editor.subtitle.text")}
        hint={t("editor.subtitle.text-hint")}
        multiline
        value={cue.text}
        onCommit={(text) => edit((tl) => patchSubtitle(tl, index, { text }), typing(`subtitles:${index}:text`))}
      />
      <BrandGuardAlert text={cue.text} />

      <Panel title="Mẫu kiểu phụ đề nhanh">
        <div className="flex flex-wrap gap-2">
          <FilterChip
            active={style.fontFamily === "serif" && style.color === "#F5E6C8"}
            onClick={() =>
              edit((tl) =>
                setSubtitleStyle(tl, {
                  fontFamily: "serif",
                  color: "#F5E6C8",
                  background: "rgba(18, 14, 10, 0.55)",
                }),
              )
            }
          >
            Spa Sang Trọng
          </FilterChip>
          <FilterChip
            active={style.fontFamily === "vietnamese" && style.color === "#FFE14D"}
            onClick={() =>
              edit((tl) =>
                setSubtitleStyle(tl, {
                  fontFamily: "vietnamese",
                  color: "#FFE14D",
                  background: "rgba(0, 0, 0, 0.72)",
                }),
              )
            }
          >
            TikTok Nổi Bật
          </FilterChip>
          <FilterChip
            active={style.fontFamily === "sans" && style.color === "#FFFFFF"}
            onClick={() =>
              edit((tl) =>
                setSubtitleStyle(tl, {
                  fontFamily: "sans",
                  color: "#FFFFFF",
                  background: "rgba(0, 0, 0, 0.45)",
                }),
              )
            }
          >
            Tối Giản
          </FilterChip>
        </div>
      </Panel>
      <CueTimingFields
        kind="subtitles"
        index={index}
        from={cue.from}
        duration={cue.durationInFrames}
        idPrefix={id}
      />
      <CuePositionSection kind="subtitles" index={index} cue={cue} idPrefix={id} />
      <Panel
        title={t("editor.subtitle.style")}
        actions={
          timeline.subtitleStyle ? (
            <Button variant="secondary" small onClick={() => edit((tl) => setSubtitleStyle(tl, null))}>
              <RotateCcw size={14} strokeWidth={2} />
              {t("editor.subtitle.style-reset")}
            </Button>
          ) : undefined
        }
      >
        <p className="text-meta text-[var(--text-muted)]">{t("editor.subtitle.style-hint")}</p>
        <Field label={t("tv.font")} htmlFor={`${id}-font`}>
          <select
            id={`${id}-font`}
            className="input"
            value={font}
            onChange={(e) => edit((tl) => setSubtitleStyle(tl, { fontFamily: e.target.value }))}
          >
            {!fonts.some((f) => f === font) && <option value={font}>{font}</option>}
            {fonts.map((f) => (
              <option key={f} value={f}>
                {fontLabel(f)}
              </option>
            ))}
          </select>
        </Field>
        <Field label={t("tv.backdrop")}>
          <Segmented
            label={t("tv.backdrop")}
            value={style.backdrop ?? "blur"}
            onChange={(backdrop) => edit((tl) => setSubtitleStyle(tl, { backdrop }))}
            options={[
              { value: "blur", label: t("tv.backdrop.blur") },
              { value: "solid", label: t("tv.backdrop.solid") },
              { value: "none", label: t("tv.backdrop.none") },
              { value: "sticker-hana", label: "Sticker HANA" },
            ]}
          />
        </Field>
        <SubtitleColorFields id={id} style={style} />
        <div className="grid grid-cols-2 gap-3">
          <NumberField
            id={`${id}-size`}
            label={t("editor.subtitle.size")}
            unit="px"
            digits={0}
            step={1}
            value={typeof style.fontSizePx === "number" ? style.fontSizePx : 62}
            min={16}
            max={160}
            onCommit={(v) => edit((tl) => setSubtitleStyle(tl, { fontSizePx: Math.round(v) }), styleKey("size"))}
          />
          <NumberField
            id={`${id}-bottom`}
            label={t("editor.subtitle.bottom")}
            unit="px"
            digits={0}
            step={1}
            value={typeof style.bottomPx === "number" ? style.bottomPx : vertical ? 320 : 130}
            min={0}
            max={600}
            onCommit={(v) => edit((tl) => setSubtitleStyle(tl, { bottomPx: Math.round(v) }), styleKey("bottom"))}
          />
        </div>
      </Panel>
    </>
  );
}

// ================================================================ highlight

export function OverlayForm({ index, cue }: { index: number; cue: TimelineHighlightCue }) {
  const { t, tf } = useT();
  const { edit } = useEditor();
  const id = `ov-${index}`;
  const key = (field: string) => typing(`overlays:${index}:${field}`);

  return (
    <>
      <TextField
        id={`${id}-kicker`}
        label={t("editor.overlay.kicker")}
        hint={t("editor.overlay.kicker-hint")}
        required={false}
        value={cue.kicker ?? ""}
        onCommit={(kicker) =>
          edit((tl) => patchOverlay(tl, index, { kicker: kicker.trim() ? kicker : undefined }), key("kicker"))
        }
      />
      <Field label={t("editor.overlay.parts")} hint={t("editor.overlay.parts-hint")}>
        <div className="flex flex-col gap-2">
          {cue.parts.map((part, i) => (
            <PartRow key={i} cueIndex={index} partIndex={i} text={part.t} hi={part.hi === true} canRemove={cue.parts.length > 1} label={tf("editor.overlay.part-n", { n: i + 1 })} />
          ))}
          <div>
            <Button
              variant="secondary"
              small
              onClick={() =>
                edit((tl) => insertHighlightPart(tl, index, cue.parts.length - 1, t("editor.overlay.new-part")))
              }
            >
              <Plus size={14} strokeWidth={2} />
              {t("editor.overlay.add-part")}
            </Button>
          </div>
        </div>
      </Field>
      <div className="flex flex-col gap-3">
        <Field label={t("editor.overlay.tier")}>
          <Segmented
            label={t("editor.overlay.tier")}
            value={cue.tier ?? "main"}
            onChange={(tier) => edit((tl) => patchOverlay(tl, index, { tier }))}
            options={[
              { value: "main", label: t("editor.overlay.tier-main") },
              { value: "sub", label: t("editor.overlay.tier-sub") },
            ]}
          />
        </Field>
        <Field label={t("editor.overlay.accent")}>
          <Segmented
            label={t("editor.overlay.accent")}
            value={cue.accent ?? "hot"}
            onChange={(accent) => edit((tl) => patchOverlay(tl, index, { accent }))}
            options={[
              { value: "hot", label: t("editor.overlay.accent-hot") },
              { value: "cool", label: t("editor.overlay.accent-cool") },
            ]}
          />
        </Field>
      </div>
      <CueTimingFields
        kind="overlays"
        index={index}
        from={cue.from}
        duration={cue.durationInFrames}
        idPrefix={id}
      />
      <CuePositionSection kind="overlays" index={index} cue={cue} idPrefix={id} />
    </>
  );
}

function PartRow({
  cueIndex,
  partIndex,
  text,
  hi,
  canRemove,
  label,
}: {
  cueIndex: number;
  partIndex: number;
  text: string;
  hi: boolean;
  canRemove: boolean;
  label: string;
}) {
  const { t } = useT();
  const { edit, endCoalesce } = useEditor();
  const [value, setValue] = useState(text);
  const [focused, setFocused] = useState(false);
  const [error, setError] = useState(false);
  const [synced, setSynced] = useState(text);
  if (!focused && text !== synced) {
    setSynced(text);
    setValue(text);
  }

  return (
    <div className="flex flex-col gap-1">
      <div className="flex items-center gap-1">
        <input
          id={`ov-${cueIndex}-p${partIndex}`}
          className="input min-w-0 flex-1"
          aria-label={label}
          aria-invalid={error || undefined}
          value={value}
          onFocus={() => setFocused(true)}
          onBlur={() => {
            setFocused(false);
            setError(false);
            setValue(text);
            endCoalesce();
          }}
          onChange={(e) => {
            setValue(e.target.value);
            if (e.target.value === "") {
              setError(true);
              return;
            }
            setError(false);
            const next = e.target.value;
            edit((tl) => patchHighlightPart(tl, cueIndex, partIndex, { t: next }), typing(`overlays:${cueIndex}:p${partIndex}`));
          }}
        />
        <IconButton
          label={t("editor.overlay.part-hi")}
          aria-pressed={hi}
          className={hi ? "text-[var(--primary)]" : ""}
          onClick={() =>
            edit((tl) => patchHighlightPart(tl, cueIndex, partIndex, { hi: hi ? undefined : true }))
          }
        >
          <Highlighter size={16} strokeWidth={1.75} />
        </IconButton>
        <IconButton
          label={t("editor.overlay.remove-part")}
          tone="danger"
          disabled={!canRemove}
          onClick={() => edit((tl) => removeHighlightPart(tl, cueIndex, partIndex))}
        >
          <X size={16} strokeWidth={1.75} />
        </IconButton>
      </div>
      {error && <p className="text-meta text-[var(--danger)]">{t("editor.field.required")}</p>}
    </div>
  );
}
