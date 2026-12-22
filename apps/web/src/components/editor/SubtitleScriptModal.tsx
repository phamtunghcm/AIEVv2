"use client";

/**
 * Màn "Kịch bản phụ đề": xem toàn bộ phụ đề dịch của video theo thứ tự thời gian.
 * - Lưới: mỗi phụ đề một thẻ (số thứ tự, mốc thời gian, nội dung sửa được); bấm
 *   thẻ → chọn cue + nhảy playhead tới đó.
 * - Kịch bản: gom cả bài thành MỘT văn bản, mỗi phụ đề một đoạn, các đoạn cách
 *   nhau một dòng trống. Sửa chữ tự do rồi "Áp dụng"; số đoạn phải bằng số phụ
 *   đề (thời gian từng cue không đổi - tách/gộp cue làm ở timeline).
 * Mọi thay đổi đi qua `edit` (một lần Ctrl+Z hoàn tác cả lượt áp dụng).
 */

import { LayoutGrid, ScrollText } from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { Banner } from "@/components/Banner";
import { Button } from "@/components/Button";
import { EmptyState } from "@/components/EmptyState";
import { Modal } from "@/components/Modal";
import { Segmented } from "@/components/Segmented";
import type { Timeline } from "@/lib/api";
import { useT } from "@/lib/i18n";
import { useEditor } from "./EditorContext";
import { patchSubtitle } from "./ops";
import { scriptToParagraphs, subtitlesToScript } from "./subtitleScript";
import { formatTimecode } from "./timing";

type View = "grid" | "script";

export function SubtitleScriptModal({
  open,
  onClose,
  timeline,
  readOnly,
}: {
  open: boolean;
  onClose: () => void;
  timeline: Timeline;
  readOnly: boolean;
}) {
  const { t, tf } = useT();
  const { edit, select, seek, fps } = useEditor();
  const [view, setView] = useState<View>("grid");
  const subs = timeline.subtitles;
  const source = useMemo(() => subtitlesToScript(subs), [subs]);
  const [draft, setDraft] = useState(source);

  // mở lại / timeline đổi từ nơi khác → nạp lại bản nháp
  useEffect(() => {
    if (open) setDraft(source);
  }, [open, source]);

  const paragraphs = scriptToParagraphs(draft);
  const mismatch = paragraphs.length !== subs.length;
  const dirty = draft !== source;

  const apply = () => {
    if (mismatch || readOnly) return;
    edit((tl) => {
      let next = tl;
      paragraphs.forEach((text, i) => {
        if (text !== tl.subtitles[i]?.text.replace(/\n{2,}/g, "\n").trim()) next = patchSubtitle(next, i, { text });
      });
      return next;
    });
  };

  return (
    <Modal
      title={t("editor.script.title")}
      open={open}
      onClose={onClose}
      wide
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            {t("editor.script.close")}
          </Button>
          {view === "script" && (
            <Button disabled={readOnly || mismatch || !dirty} onClick={apply}>
              {t("editor.script.apply")}
            </Button>
          )}
        </>
      }
    >
      <div className="flex flex-col gap-3">
        <Segmented
          label={t("editor.script.view")}
          value={view}
          onChange={setView}
          options={[
            { value: "grid", label: t("editor.script.grid") },
            { value: "script", label: t("editor.script.script") },
          ]}
        />
        {subs.length === 0 ? (
          <EmptyState icon={ScrollText} description={t("editor.script.empty")} />
        ) : view === "grid" ? (
          <ul className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {subs.map((cue, i) => (
              <li
                key={i}
                className="flex flex-col gap-2 rounded-lg border border-[var(--border)] bg-[var(--surface)] p-3"
              >
                <button
                  type="button"
                  className="flex items-center justify-between text-left text-meta tabular-nums text-[var(--text-muted)] hover:text-[var(--text)]"
                  onClick={() => {
                    select({ kind: "subtitle", index: i });
                    seek(cue.from);
                  }}
                  title={t("editor.script.jump")}
                >
                  <span className="inline-flex items-center gap-2">
                    <LayoutGrid size={14} strokeWidth={2} />#{i + 1}
                  </span>
                  <span>
                    {formatTimecode(cue.from, fps)} → {formatTimecode(cue.from + cue.durationInFrames, fps)}
                  </span>
                </button>
                <GridText
                  value={cue.text}
                  disabled={readOnly}
                  label={tf("editor.script.cue-n", { n: i + 1 })}
                  onCommit={(text) => edit((tl) => patchSubtitle(tl, i, { text }))}
                />
              </li>
            ))}
          </ul>
        ) : (
          <>
            <p className="text-meta text-[var(--text-muted)]">{t("editor.script.hint")}</p>
            <textarea
              className="input min-h-[320px] font-[inherit] leading-relaxed"
              aria-label={t("editor.script.script")}
              value={draft}
              disabled={readOnly}
              onChange={(e) => setDraft(e.target.value)}
            />
            <div className="flex items-center justify-between text-meta text-[var(--text-muted)]">
              <span>{tf("editor.script.count", { n: paragraphs.length, total: subs.length })}</span>
            </div>
            {mismatch && dirty && (
              <Banner tone="danger" message={tf("editor.script.mismatch", { n: paragraphs.length, total: subs.length })} />
            )}
          </>
        )}
      </div>
    </Modal>
  );
}

function GridText({
  value,
  label,
  disabled,
  onCommit,
}: {
  value: string;
  label: string;
  disabled: boolean;
  onCommit: (text: string) => void;
}) {
  const [text, setText] = useState(value);
  useEffect(() => setText(value), [value]);
  return (
    <textarea
      className="input min-h-[72px] text-sm"
      aria-label={label}
      value={text}
      disabled={disabled}
      onChange={(e) => setText(e.target.value)}
      onBlur={() => {
        if (text !== value && text.trim() !== "") onCommit(text);
        else setText(value);
      }}
    />
  );
}
