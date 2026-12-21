"use client";

/**
 * Form thuộc tính âm thanh trong Inspector: hiệu ứng âm thanh (SFX), nhạc nền, giọng đọc.
 * Tách khỏi Inspector.tsx; Inspector chỉ chọn form theo phần tử đang chọn.
 */

import { AlertTriangle, Loader2, Pause, Play, Search } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { Button } from "@/components/Button";
import { Field, SwitchField } from "@/components/Field";
import { Panel } from "@/components/Panel";
import { FilterChip } from "@/components/Toolbar";
import { getLibraryMusic, getLibrarySfx, mediaUrl, type LibraryItem as ApiLibraryItem, type Timeline, type TimelinePreview, type TimelineSfx } from "@/lib/api";
import { useT } from "@/lib/i18n";
import { useEditor } from "./EditorContext";
import { NumberField, ReadOnlyRow, SliderField, VolumeField } from "./fields";
import { patchMusic, patchSfx } from "./ops";
import { useAudioPreview } from "./useAudioPreview";
import type { InspectorActions } from "./Inspector";
import { typing, MediaLength, baseName } from "./inspectorShared";


// ================================================================ âm thanh


/** Biểu tượng nút nghe thử: ▶ chờ · quay tròn khi đang tải · ⏸ khi đang phát · ⚠ khi lỗi */
function PreviewIcon({ state }: { state: "idle" | "loading" | "playing" | "error" }) {
  if (state === "loading") return <Loader2 size={12} className="animate-spin" aria-label="Đang tải" />;
  if (state === "playing") return <Pause size={12} aria-label="Đang phát" />;
  if (state === "error") return <AlertTriangle size={12} className="text-[var(--danger)]" aria-label="Lỗi" />;
  return <Play size={12} aria-label="Nghe thử" />;
}

export function SfxForm({
  index,
  sfx,
  preview,
  actions,
}: {
  index: number;
  sfx: TimelineSfx;
  preview: TimelinePreview;
  actions: InspectorActions;
}) {
  const { t } = useT();
  const { fps, edit } = useEditor();
  const id = `sfx-${index}`;
  const key = (field: string) => typing(`sfx:${index}:${field}`);
  const mediaSec = preview.media[sfx.file]?.durationSec ?? null;
  const [sfxList, setSfxList] = useState<ApiLibraryItem[] | null>(null);
  const [sfxQuery, setSfxQuery] = useState("");
  const preview_ = useAudioPreview();
  // Thư viện SFX nằm ở assets/sound-effects/ (không phải assets/sfx/ - đường cũ 404)
  const togglePreview = (file: string) =>
    preview_.toggle(`sfx:${file}`, mediaUrl(`assets/sound-effects/${encodeURIComponent(file)}`));

  const filteredSfx = (sfxList ?? []).filter((it) => {
    if (!sfxQuery.trim()) return true;
    const q = sfxQuery.toLowerCase();
    return (
      it.file.toLowerCase().includes(q) ||
      it.description.toLowerCase().includes(q) ||
      it.tags.some((tg) => tg.toLowerCase().includes(q))
    );
  });

  return (
    <>
      <ReadOnlyRow label={t("editor.audio.file")}>
        <span className="text-meta">{sfx.file}</span>
        <MediaLength path={sfx.file} preview={preview} />
      </ReadOnlyRow>
      <NumberField
        id={`${id}-at`}
        label={t("editor.sfx.at")}
        unit="s"
        value={sfx.atFrame / fps}
        min={0}
        onCommit={(sec) => edit((tl) => patchSfx(tl, index, { atFrame: Math.max(0, Math.round(sec * fps)) }), key("at"))}
      />
      <VolumeField
        id={`${id}-vol`}
        label={t("editor.audio.volume")}
        hint={sfx.volume === undefined ? t("editor.sfx.volume-default") : undefined}
        value={sfx.volume ?? 0.3}
        onCommit={(volume) => edit((tl) => patchSfx(tl, index, { volume }), key("vol"))}
      />
      <NumberField
        id={`${id}-skip`}
        label={t("editor.sfx.media-start")}
        hint={t("editor.sfx.media-start-hint")}
        unit="s"
        value={sfx.mediaStart ?? 0}
        min={0}
        max={mediaSec ?? Number.POSITIVE_INFINITY}
        onCommit={(sec) =>
          edit((tl) => patchSfx(tl, index, { mediaStart: sec > 0 ? Math.round(sec * 1000) / 1000 : undefined }), key("skip"))
        }
      />
      <div className="grid grid-cols-2 gap-3">
        <NumberField
          id={`${id}-fin`}
          label="Fade vào"
          unit="s"
          value={typeof sfx.fadeInSec === "number" ? sfx.fadeInSec : 0}
          min={0}
          max={10}
          onCommit={(v) => edit((tl) => patchSfx(tl, index, { fadeInSec: v > 0 ? v : undefined }), key("fin"))}
        />
        <NumberField
          id={`${id}-fout`}
          label="Fade ra"
          unit="s"
          value={typeof sfx.fadeOutSec === "number" ? sfx.fadeOutSec : 0}
          min={0}
          max={10}
          onCommit={(v) => edit((tl) => patchSfx(tl, index, { fadeOutSec: v > 0 ? v : undefined }), key("fout"))}
        />
      </div>

      {actions.selectSfxTrack && (
        <Panel
          title="Đổi hiệu ứng âm thanh khác"
          actions={
            sfxList === null ? (
              <Button
                variant="secondary"
                small
                onClick={() => void getLibrarySfx().then(setSfxList).catch(() => setSfxList([]))}
              >
                Mở thư viện SFX
              </Button>
            ) : undefined
          }
        >
          {sfxList !== null && (
            <div className="flex flex-col gap-2">
              <div className="relative">
                <Search size={13} className="absolute top-2.5 left-2.5 text-[var(--text-muted)]" />
                <input
                  className="input h-8 pl-7 text-xs"
                  value={sfxQuery}
                  onChange={(e) => setSfxQuery(e.target.value)}
                  placeholder="Tìm SFX (whoosh, ting, pop...)"
                />
              </div>
              {preview_.status === "error" && preview_.error && (
                <p role="alert" className="flex items-start gap-1 text-meta text-[var(--danger)]">
                  <AlertTriangle size={12} className="mt-0.5 shrink-0" aria-hidden />
                  {preview_.error}
                </p>
              )}
              <div className="flex max-h-44 flex-col gap-1 overflow-y-auto">
                {filteredSfx.slice(0, 30).map((it) => (
                  <div
                    key={it.file}
                    className="flex items-center justify-between gap-2 rounded-[var(--radius)] bg-[var(--bg-subtle)]/50 px-2 py-1 text-xs"
                  >
                    <button
                      type="button"
                      onClick={() => togglePreview(it.file)}
                      className="flex min-w-0 flex-1 items-center gap-2 text-left hover:text-[var(--primary)]"
                    >
                      <PreviewIcon state={preview_.activeKey === `sfx:${it.file}` ? preview_.status : "idle"} />
                      <span className="truncate font-medium">{it.file}</span>
                    </button>
                    <Button
                      variant="secondary"
                      small
                      onClick={() => void actions.selectSfxTrack?.(index, it.file)}
                    >
                      Chọn
                    </Button>
                  </div>
                ))}
              </div>
            </div>
          )}
        </Panel>
      )}
    </>
  );
}

export function MusicForm({
  timeline,
  preview,
  actions,
}: {
  timeline: Timeline;
  preview: TimelinePreview;
  actions: InspectorActions;
}) {
  const { t, tf } = useT();
  const { edit } = useEditor();
  const music = timeline.audio.music;
  const [library, setLibrary] = useState<ApiLibraryItem[] | null>(null);
  const [query, setQuery] = useState("");
  const preview_ = useAudioPreview();
  const fileInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    void getLibraryMusic().then(setLibrary).catch(() => setLibrary([]));
  }, []);

  if (!music) return null;

  const mediaSec = preview.media[music.file]?.durationSec ?? null;

  const togglePreview = (file: string) =>
    preview_.toggle(`music:${file}`, mediaUrl(`assets/music/${encodeURIComponent(file)}`));

  const filteredMusic = (library ?? []).filter((it) => {
    if (!query.trim()) return true;
    const q = query.toLowerCase();
    return (
      it.file.toLowerCase().includes(q) ||
      it.description.toLowerCase().includes(q) ||
      it.tags.some((tg) => tg.toLowerCase().includes(q))
    );
  });

  return (
    <>
      <ReadOnlyRow label={t("editor.audio.file")}>
        <span className="text-meta">{baseName(music.file)}</span>
        <MediaLength path={music.file} preview={preview} />
      </ReadOnlyRow>

      <div className="grid grid-cols-2 gap-2">
        <SwitchField
          id="music-muted"
          label="Tắt tiếng nhạc"
          checked={music.muted === true}
          onChange={(v) => edit((tl) => patchMusic(tl, { muted: v ? true : undefined }))}
        />
        <SwitchField
          id="music-loop"
          label="Lặp lại bài"
          checked={music.loop !== false}
          onChange={(v) => edit((tl) => patchMusic(tl, { loop: v }))}
        />
      </div>

      <VolumeField
        id="music-vol"
        label={t("editor.music.volume")}
        hint={t("editor.music.volume-hint")}
        value={music.volume ?? 0.35}
        onCommit={(volume) => edit((tl) => patchMusic(tl, { volume }), typing("music:vol"))}
      />
      <VolumeField
        id="music-duck"
        label={t("editor.music.duck")}
        hint={t("editor.music.duck-hint")}
        value={music.duckVolume ?? 0.12}
        onCommit={(duckVolume) => edit((tl) => patchMusic(tl, { duckVolume }), typing("music:duck"))}
      />

      <SliderField
        id="music-speed"
        label="Tốc độ phát nhạc"
        value={typeof music.playbackRate === "number" ? music.playbackRate : 1}
        min={0.5}
        max={2}
        step={0.05}
        digits={2}
        unit="x"
        onChange={(v) =>
          edit(
            (tl) => patchMusic(tl, { playbackRate: Math.abs(v - 1) < 0.01 ? undefined : v }),
            typing("music:speed"),
          )
        }
      />

      <NumberField
        id="music-start"
        label="Cắt từ giây thứ (bỏ intro)"
        unit="s"
        value={typeof music.startFrom === "number" ? music.startFrom : 0}
        min={0}
        max={mediaSec ?? Number.POSITIVE_INFINITY}
        onCommit={(sec) =>
          edit((tl) => patchMusic(tl, { startFrom: sec > 0 ? sec : undefined }), typing("music:start"))
        }
      />

      <div className="grid grid-cols-2 gap-3">
        <NumberField
          id="music-fin"
          label="Fade vào đầu"
          unit="s"
          value={typeof music.fadeInSec === "number" ? music.fadeInSec : 0.5}
          min={0}
          max={10}
          onCommit={(fadeInSec) => edit((tl) => patchMusic(tl, { fadeInSec }), typing("music:fin"))}
        />
        <NumberField
          id="music-fout"
          label="Fade ra cuối"
          unit="s"
          value={typeof music.fadeOutSec === "number" ? music.fadeOutSec : 1}
          min={0}
          max={10}
          onCommit={(fadeOutSec) => edit((tl) => patchMusic(tl, { fadeOutSec }), typing("music:fout"))}
        />
      </div>

      <Field label="Độ mượt hạ nhạc khi có lời">
        <div className="flex flex-wrap gap-1">
          {[
            { label: "Nhanh (0.15s)", val: 0.15 },
            { label: "Vừa (0.4s)", val: 0.4 },
            { label: "Chậm (1.0s)", val: 1.0 },
          ].map((opt) => (
            <FilterChip
              key={opt.val}
              active={(music.duckRampSec ?? 0.4) === opt.val}
              onClick={() => edit((tl) => patchMusic(tl, { duckRampSec: opt.val }))}
            >
              {opt.label}
            </FilterChip>
          ))}
        </div>
      </Field>

      <p className="text-meta text-[var(--text-muted)]">
        {tf("editor.music.speech", { n: Array.isArray(music.speech) ? music.speech.length : 0 })}
      </p>

      {/* Danh sách bài thay thế + nghe thử + tìm kiếm + upload */}
      <Panel
        title="Nghe thử & Đổi bài nhạc"
        actions={
          <div className="flex items-center gap-1">
            {actions.openOnlineMusic && (
              <Button variant="secondary" small onClick={actions.openOnlineMusic}>
                <Search size={12} />
                Tìm online
              </Button>
            )}
            {actions.uploadMusicFile && (
              <>
                <Button variant="secondary" small onClick={() => fileInputRef.current?.click()}>
                  Upload
                </Button>
                <input
                  ref={fileInputRef}
                  type="file"
                  accept="audio/*,.mp3,.m4a,.wav"
                  hidden
                  onChange={(e) => {
                    const f = e.target.files?.[0];
                    e.target.value = "";
                    if (f) actions.uploadMusicFile?.(f);
                  }}
                />
              </>
            )}
          </div>
        }
      >
        <div className="flex flex-col gap-2">
          <div className="relative">
            <Search size={13} className="absolute top-2.5 left-2.5 text-[var(--text-muted)]" />
            <input
              className="input h-8 pl-7 text-xs"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Tìm tên bài, mood (piano, spa, chill)..."
            />
          </div>
          {preview_.status === "error" && preview_.error && (
            <p role="alert" className="flex items-start gap-1 text-meta text-[var(--danger)]">
              <AlertTriangle size={12} className="mt-0.5 shrink-0" aria-hidden />
              {preview_.error}
            </p>
          )}
          <div className="flex max-h-48 flex-col gap-1 overflow-y-auto">
            {filteredMusic.length === 0 ? (
              <p className="text-meta text-[var(--text-muted)]">
                Không có bài nào khớp — bấm &quot;Tìm online&quot; hoặc &quot;Upload&quot;.
              </p>
            ) : (
              filteredMusic.map((it) => {
                const isCurrent = music.file.endsWith(`/${it.file}`) || music.file === it.file;
                const rowState = preview_.activeKey === `music:${it.file}` ? preview_.status : "idle";
                return (
                  <div
                    key={it.file}
                    className={`flex items-center justify-between gap-2 rounded-[var(--radius)] px-2 py-1.5 text-xs ${
                      isCurrent ? "bg-[var(--primary-soft)]" : "bg-[var(--bg-subtle)]/50"
                    }`}
                  >
                    <button
                      type="button"
                      onClick={() => togglePreview(it.file)}
                      className="flex min-w-0 flex-1 items-start gap-2 text-left hover:text-[var(--primary)]"
                    >
                      <span className="mt-0.5 shrink-0">
                        <PreviewIcon state={rowState} />
                      </span>
                      <span className="min-w-0">
                        <span className="block truncate font-medium">{it.file}</span>
                        {it.description && (
                          <span className="block truncate text-xs text-[var(--text-muted)]">
                            {it.description}
                          </span>
                        )}
                      </span>
                    </button>
                    {actions.selectMusicTrack && (
                      <Button
                        variant={isCurrent ? "primary" : "secondary"}
                        small
                        disabled={isCurrent}
                        onClick={() => actions.selectMusicTrack?.(it.file)}
                      >
                        {isCurrent ? "Đang dùng" : "Chọn"}
                      </Button>
                    )}
                  </div>
                );
              })
            )}
          </div>
        </div>
      </Panel>
    </>
  );
}

export function VoiceForm({
  timeline,
  preview,
  actions,
}: {
  timeline: Timeline;
  preview: TimelinePreview;
  actions: InspectorActions;
}) {
  const { t } = useT();
  const { edit } = useEditor();
  const voice = timeline.audio.voice;
  const fileInputRef = useRef<HTMLInputElement>(null);
  if (!voice) return null;
  const a = timeline.audio;
  return (
    <>
      <ReadOnlyRow label={t("editor.audio.file")}>
        <span className="text-meta">{baseName(voice)}</span>
        <MediaLength path={voice} preview={preview} />
      </ReadOnlyRow>

      <SwitchField
        id="voice-muted"
        label="Tắt tiếng giọng đọc"
        checked={a.voiceMuted === true}
        onChange={(v) =>
          edit((tl) => ({
            ...tl,
            audio: { ...tl.audio, voiceMuted: v ? true : undefined },
          }))
        }
      />

      <SliderField
        id="voice-vol"
        label="Âm lượng giọng đọc"
        value={typeof a.voiceVolume === "number" ? a.voiceVolume : 1}
        min={0}
        max={2}
        step={0.05}
        scale={100}
        unit="%"
        onChange={(v) =>
          edit(
            (tl) => ({ ...tl, audio: { ...tl.audio, voiceVolume: v } }),
            typing("voice:vol"),
          )
        }
      />

      <SliderField
        id="voice-speed"
        label="Tốc độ giọng đọc"
        value={typeof a.voiceSpeed === "number" ? a.voiceSpeed : 1}
        min={0.75}
        max={1.5}
        step={0.05}
        digits={2}
        unit="x"
        onChange={(v) =>
          edit(
            (tl) => ({
              ...tl,
              audio: { ...tl.audio, voiceSpeed: Math.abs(v - 1) < 0.01 ? undefined : v },
            }),
            typing("voice:speed"),
          )
        }
      />

      {actions.uploadVoiceFile && (
        <div>
          <Button variant="secondary" small onClick={() => fileInputRef.current?.click()}>
            Đổi file giọng đọc mới
          </Button>
          <input
            ref={fileInputRef}
            type="file"
            accept="audio/*,.mp3,.m4a,.wav"
            hidden
            onChange={(e) => {
              const f = e.target.files?.[0];
              e.target.value = "";
              if (f) void actions.uploadVoiceFile?.(f);
            }}
          />
        </div>
      )}

      <p className="text-meta text-[var(--text-muted)]">{t("editor.voice.hint")}</p>
    </>
  );
}
