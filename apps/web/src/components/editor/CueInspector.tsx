"use client";

/**
 * Form thuộc tính của cue chữ trong Inspector: karaoke (từng từ), phụ đề, highlight
 * (từng phần). Tách khỏi Inspector.tsx; Inspector chọn form theo phần tử đang chọn.
 */

import { AlertTriangle, Highlighter, Plus, RotateCcw, Trash2, X } from "lucide-react";
import { useEffect, useState, type ReactNode } from "react";
import { checkBrandGuard } from "./brandGuard";
import { Button } from "@/components/Button";
import { Field, SwitchField } from "@/components/Field";
import { IconButton } from "@/components/IconButton";
import { Panel } from "@/components/Panel";
import { Segmented } from "@/components/Segmented";
import { FilterChip } from "@/components/Toolbar";
import { SUBTITLE_FONTS, type Timeline, type TimelineCaptionCue, type TimelineHighlightCue, type TimelineSubtitleCue } from "@/lib/api";
import { useT } from "@/lib/i18n";
import { useEditor } from "./EditorContext";
import { ColorField, NumberField, SliderField, TextField } from "./fields";
import { insertCaptionWord, insertHighlightPart, patchCaptionWord, patchHighlightPart, patchOverlay, patchSubtitle, removeCaptionWord, removeHighlightPart, setCaptionText, setSubtitleStyle } from "./ops";
import type { InspectorActions } from "./Inspector";
import { typing, CueTimingFields, CuePositionSection } from "./inspectorShared";
import { autoCaptionCue, autoEmphasisAll, clearEmphasisAll, overlayText, setOverlayEmphasis, setSubtitleEmphasis, toggleCaptionWordHi, toggleOverlayWord, toggleSubtitleWord } from "./emphasisOps";
import { autoPickEmphasis, normWord } from "@engine/emphasis";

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

export function CaptionForm({ index, cue, timeline }: { index: number; cue: TimelineCaptionCue; timeline: Timeline }) {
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
      <EmphasisPanel kind="captions" index={index} timeline={timeline} />
      <TextStylePanel timeline={timeline} idPrefix={id} />
    </>
  );
}


// ================================================================ màu phụ đề

/** Alpha khi người dùng chọn màu nền lần đầu: đủ đậm để THẤY màu (mặc định engine 0.52 trông như chưa đổi). */
const BACKDROP_ALPHA = 0.85;
const ENGINE_BACKDROP_ALPHA = 0.52;

function hexToRgba(hex: string, alpha: number): string {
  const m = /^#([0-9a-fA-F]{6})$/.exec(hex);
  if (!m) return hex;
  const n = parseInt(m[1], 16);
  return `rgba(${(n >> 16) & 255}, ${(n >> 8) & 255}, ${n & 255}, ${alpha})`;
}

const toHex2 = (n: number) => Math.max(0, Math.min(255, Math.round(n))).toString(16).padStart(2, "0");

/** Đọc màu nền đã lưu (#rrggbb hoặc rgb/rgba) → hex để ô chọn màu hiển thị đúng + alpha. null = không hiểu. */
function parseBackdrop(v: string | null): { hex: string; alpha: number } | null {
  if (!v) return null;
  const hex = /^#([0-9a-fA-F]{6})$/.exec(v.trim());
  if (hex) return { hex: `#${hex[1].toUpperCase()}`, alpha: 1 };
  const m = /^rgba?\(\s*(\d+)[\s,]+(\d+)[\s,]+(\d+)(?:[\s,/]+([\d.]+))?\s*\)$/i.exec(v.trim());
  if (!m) return null;
  const alpha = m[4] === undefined ? 1 : Math.max(0, Math.min(1, Number(m[4])));
  return { hex: `#${toHex2(+m[1])}${toHex2(+m[2])}${toHex2(+m[3])}`.toUpperCase(), alpha };
}

function SubtitleColorFields({
  id,
  style,
  backdropPicker,
}: {
  id: string;
  style: Record<string, unknown>;
  /** Ô chọn kiểu nền - đặt giữa màu chữ và màu nền để đọc theo thứ tự chữ → nền */
  backdropPicker: ReactNode;
}) {
  const { t } = useT();
  const { edit } = useEditor();
  const textColor = typeof style.color === "string" ? style.color : null;
  const backdropRaw = typeof style.backdropColor === "string" ? style.backdropColor : null;
  const backdrop = parseBackdrop(backdropRaw);
  const hasBox = style.backdrop !== "none" && style.backdrop !== "sticker-hana";
  const setBackdrop = (hex: string, alpha: number, key: string) =>
    edit((tl) => setSubtitleStyle(tl, { backdropColor: hexToRgba(hex, alpha) }), typing(`subtitleStyle:${key}`));
  const textCase = typeof style.textCase === "string" ? style.textCase : "none";
  return (
    <>
      <Field label="Kiểu chữ" hint="Chỉ đổi cách hiển thị, nội dung đã gõ giữ nguyên.">
        <Segmented
          label="Kiểu chữ"
          value={textCase}
          onChange={(v) => edit((tl) => setSubtitleStyle(tl, { textCase: v === "none" ? undefined : (v as "upper" | "lower" | "capitalize") }))}
          options={[
            { value: "none", label: "Như đã gõ" },
            { value: "upper", label: "IN HOA" },
            { value: "lower", label: "thường" },
            { value: "capitalize", label: "Viết Hoa" },
          ]}
        />
      </Field>
      <ColorField
        id={`${id}-color`}
        label={t("editor.subtitle.color")}
        value={textColor}
        fallback="#FFFFFF"
        onChange={(hex) => edit((tl) => setSubtitleStyle(tl, { color: hex }), typing("subtitleStyle:color"))}
        onClear={() => edit((tl) => setSubtitleStyle(tl, { color: undefined }))}
      />
      {backdropPicker}
      {hasBox && (
        <>
          <ColorField
            id={`${id}-backdrop-color`}
            label={t("editor.subtitle.backdrop-color")}
            value={backdrop ? backdrop.hex : backdropRaw}
            fallback="#0A1020"
            palette="backdrop"
            onChange={(hex) => setBackdrop(hex, backdrop?.alpha ?? BACKDROP_ALPHA, "backdropColor")}
            onClear={() => edit((tl) => setSubtitleStyle(tl, { backdropColor: undefined }))}
          />
          <SliderField
            id={`${id}-backdrop-alpha`}
            label={t("editor.subtitle.backdrop-alpha")}
            value={backdrop ? backdrop.alpha : ENGINE_BACKDROP_ALPHA}
            min={0}
            max={1}
            step={0.05}
            scale={100}
            unit="%"
            onChange={(alpha) => setBackdrop(backdrop?.hex ?? "#0A1020", alpha, "backdropAlpha")}
          />
        </>
      )}
    </>
  );
}

// ================================================================ phụ đề

/**
 * Bộ lựa chọn kiểu chữ DUY NHẤT cho cả ba lớp chữ (phụ đề, karaoke, hook) - cùng một đối tượng
 * `subtitleStyle` trong meta.json, engine đọc ở sharedStyle.ts. Mở lớp nào cũng thấy đúng bộ này,
 * đổi ở đâu thì cả ba lớp đổi theo. `withBottom` chỉ bật ở phụ đề (khoảng cách đáy là chuyện riêng
 * của lớp phụ đề; karaoke/hook có vị trí riêng).
 */
function TextStylePanel({ timeline, idPrefix: id, withBottom = false }: { timeline: Timeline; idPrefix: string; withBottom?: boolean }) {
  const { t } = useT();
  const { edit, vertical } = useEditor();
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
  const emColor = typeof style.emphasisColor === "string" ? style.emphasisColor : "#FFD400";
  return (
    <Panel
        title="Kiểu chữ chung (phụ đề · karaoke · hook)"
        actions={
          timeline.subtitleStyle ? (
            <Button variant="secondary" small onClick={() => edit((tl) => setSubtitleStyle(tl, null))}>
              <RotateCcw size={14} strokeWidth={2} />
              {t("editor.subtitle.style-reset")}
            </Button>
          ) : undefined
        }
      >
        <Field label={t("editor.subtitle.presets")}>
  <div className="flex flex-wrap gap-2">
            <FilterChip
              active={style.fontFamily === "serif" && style.color === "#F5E6C8"}
              onClick={() =>
                edit((tl) =>
                  setSubtitleStyle(tl, {
                    fontFamily: "serif",
                    color: "#F5E6C8",
                    backdropColor: "rgba(18, 14, 10, 0.55)",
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
                    backdropColor: "rgba(0, 0, 0, 0.72)",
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
                    backdropColor: "rgba(0, 0, 0, 0.45)",
                  }),
                )
              }
            >
              Tối Giản
            </FilterChip>
          </div>
        </Field>
        <div className="grid grid-cols-2 gap-3">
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
        </div>
        <SubtitleColorFields
          id={id}
          style={style}
          backdropPicker={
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
          }
        />
      <ColorField
        id={`${id}-em-color`}
        label="Màu chữ nhấn (cả video)"
        value={emColor}
        fallback="#FFD400"
        palette="text"
        onChange={(hex) => edit((tl) => setSubtitleStyle(tl, { emphasisColor: hex }), typing("subtitleStyle:emphasisColor"))}
        onClear={() => edit((tl) => setSubtitleStyle(tl, { emphasisColor: undefined }))}
      />
      <SliderField
        id={`${id}-em-scale`}
        label="Độ phóng to chữ nhấn"
        value={typeof style.emphasisScale === "number" ? style.emphasisScale : 1.12}
        onChange={(v) => edit((tl) => setSubtitleStyle(tl, { emphasisScale: v }), typing("subtitleStyle:emphasisScale"))}
        min={1}
        max={1.6}
        step={0.02}
        scale={100}
        unit="%"
      />
      <SwitchField
        id={`${id}-em-pop`}
        label="Chữ nhấn nảy lên khi hiện"
        checked={style.emphasisPop !== false}
        onChange={(v) => edit((tl) => setSubtitleStyle(tl, { emphasisPop: v ? undefined : false }))}
      />
        {withBottom && (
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
        )}
      </Panel>
  );
}

type EmphasisKind = "subtitles" | "overlays" | "captions";

/**
 * Nhấn mạnh chữ trọng điểm - CÙNG MỘT panel cho phụ đề, hook và karaoke: bấm từ để bật/tắt
 * (thủ công) hoặc để máy tự chọn. Khác nhau chỉ ở chỗ lưu: phụ đề/hook lưu `emphasis` (danh sách
 * từ), karaoke lưu `hi` trên từng từ vì đã có mốc thời gian theo từ.
 */
function EmphasisPanel({ kind, index, timeline }: { kind: EmphasisKind; index: number; timeline: Timeline }) {
  const { edit } = useEditor();
  let words: string[] = [];
  let picked: boolean[] = [];
  if (kind === "captions") {
    const cue = timeline.captions[index];
    words = cue?.words.map((w) => w.text) ?? [];
    picked = cue?.words.map((w) => w.hi === true) ?? [];
  } else {
    const cue = kind === "subtitles" ? timeline.subtitles[index] : timeline.overlays[index];
    const text = kind === "subtitles" ? (cue as TimelineSubtitleCue | undefined)?.text ?? "" : cue ? overlayText(cue as TimelineHighlightCue) : "";
    const set = new Set((Array.isArray(cue?.emphasis) ? (cue?.emphasis as string[]) : []).map(normWord));
    words = text.split(/\s+/).filter(Boolean);
    picked = words.map((w) => set.has(normWord(w)));
  }
  const toggle = (w: string, i: number) =>
    edit((tl) =>
      kind === "subtitles" ? toggleSubtitleWord(tl, index, w) : kind === "overlays" ? toggleOverlayWord(tl, index, w) : toggleCaptionWordHi(tl, index, i),
    );
  const autoThis = () =>
    edit((tl) => {
      if (kind === "captions") return autoCaptionCue(tl, index, 2);
      const text = kind === "subtitles" ? tl.subtitles[index]?.text ?? "" : tl.overlays[index] ? overlayText(tl.overlays[index]) : "";
      const picks = autoPickEmphasis(text, 2);
      return kind === "subtitles" ? setSubtitleEmphasis(tl, index, picks) : setOverlayEmphasis(tl, index, picks);
    });
  const clearThis = () =>
    edit((tl) => {
      if (kind === "captions") {
        const cue = tl.captions[index];
        if (!cue) return tl;
        const captions = tl.captions.slice();
        captions[index] = { ...cue, words: cue.words.map((w) => ({ ...w, hi: undefined })) };
        return { ...tl, captions };
      }
      return kind === "subtitles" ? setSubtitleEmphasis(tl, index, []) : setOverlayEmphasis(tl, index, []);
    });
  return (
    <Panel
      title="Nhấn mạnh chữ trọng điểm"
      actions={
        picked.some(Boolean) ? (
          <Button variant="secondary" small onClick={clearThis}>
            <RotateCcw size={14} strokeWidth={2} />
            Bỏ nhấn câu này
          </Button>
        ) : undefined
      }
    >
      <Field label="Bấm vào từ muốn nhấn (thủ công)" hint="Từ được nhấn đổi màu, to hơn và nảy lên khi hiện. Màu, độ phóng chỉnh ở bảng Kiểu chữ chung bên dưới.">
        <div className="flex flex-wrap gap-2" role="group" aria-label="Từ trong câu">
          {words.map((w, i) => (
            <button
              key={`${w}-${i}`}
              type="button"
              className={`word-chip ${picked[i] ? "is-hi" : ""}`}
              aria-pressed={picked[i]}
              onClick={() => toggle(w, i)}
            >
              {w}
            </button>
          ))}
        </div>
      </Field>
      <div className="flex flex-wrap gap-2">
        <Button variant="secondary" small onClick={autoThis}>
          Tự chọn cho câu này
        </Button>
        <Button variant="secondary" small onClick={() => edit((tl) => autoEmphasisAll(tl, false))}>
          Tự động cả video (giữ câu đã tự nhấn)
        </Button>
        <Button variant="secondary" small onClick={() => edit((tl) => clearEmphasisAll(tl))}>
          Xóa hết nhấn mạnh
        </Button>
      </div>
    </Panel>
  );
}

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
  const { edit } = useEditor();
  const id = `sub-${index}`;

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

      <CueTimingFields
        kind="subtitles"
        index={index}
        from={cue.from}
        duration={cue.durationInFrames}
        idPrefix={id}
      />
      <CuePositionSection kind="subtitles" index={index} cue={cue} idPrefix={id} />
      <EmphasisPanel kind="subtitles" index={index} timeline={timeline} />
      <TextStylePanel timeline={timeline} idPrefix={id} withBottom />
    </>
  );
}

// ================================================================ highlight

export function OverlayForm({ index, cue, timeline }: { index: number; cue: TimelineHighlightCue; timeline: Timeline }) {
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
      <EmphasisPanel kind="overlays" index={index} timeline={timeline} />
      <TextStylePanel timeline={timeline} idPrefix={id} />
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
