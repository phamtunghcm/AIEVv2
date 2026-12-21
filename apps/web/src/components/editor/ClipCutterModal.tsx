"use client";

import {
  ChevronLeft,
  ChevronRight,
  ChevronsLeft,
  ChevronsRight,
  ChevronUp,
  ChevronDown,
  Pause,
  Play,
  Plus,
  Scissors,
  Trash2,
} from "lucide-react";
import { useCallback, useEffect, useRef, useState, type PointerEvent as ReactPointerEvent } from "react";
import { Button } from "@/components/Button";
import { IconButton } from "@/components/IconButton";
import { Modal } from "@/components/Modal";
import { encodeMediaPath, mediaUrl, refreshMediaSession, type FileInfo } from "@/lib/api";

export interface CutSegment {
  from: number;
  to: number;
}

/** Một đoạn trong giỏ: nhớ nó thuộc video nào - giỏ sống xuyên các video để trộn */
export interface CutItem extends CutSegment {
  file: FileInfo;
}

function fmtSec(sec: number): string {
  if (!Number.isFinite(sec) || sec < 0) return "0:00.0";
  const m = Math.floor(sec / 60);
  const s = sec - m * 60;
  return `${m}:${s < 10 ? "0" : ""}${s.toFixed(1)}`;
}

type DragTarget = "playhead" | "in" | "out" | null;

/**
 * Trình cắt chọn đoạn trực quan: kéo thả trực tiếp thanh [Điểm vào — Điểm ra],
 * tua từng khung/giây, nghe thử đúng đoạn đang chọn, hỗ trợ phím tắt Space / I / O / Enter.
 */
export function ClipCutterModal({
  file,
  files = [],
  onSelectFile,
  targetDuration = null,
  onClose,
  onInsert,
  onInsertMixed,
}: {
  file: FileInfo | null;
  /** Danh sách các video khác trong project để chuyển nhanh ngay trong trình cắt */
  files?: FileInfo[];
  onSelectFile?: (file: FileInfo) => void;
  /** Khi đục lỗ / thay thế 1 khúc trên Timeline: khóa sẵn độ dài mục tiêu (giây) */
  targetDuration?: number | null;
  onClose: () => void;
  onInsert: (file: FileInfo, segments: CutSegment[]) => void;
  /**
   * Ráp giỏ đoạn từ NHIỀU video theo đúng thứ tự trong giỏ (1 lần ráp = 1 bước hoàn tác).
   * Không truyền thì rơi về onInsert từng cụm liên tiếp cùng video.
   */
  onInsertMixed?: (items: CutItem[]) => void;
}) {
  const videoRef = useRef<HTMLVideoElement>(null);
  const trackRef = useRef<HTMLDivElement>(null);
  const [duration, setDuration] = useState(0);
  const [currentTime, setCurrentTime] = useState(0);
  const [playing, setPlaying] = useState(false);
  const [inSec, setInSec] = useState(0);
  const [outSec, setOutSec] = useState(0);
  // Giỏ đoạn xuyên video: đổi sang video khác KHÔNG xóa giỏ (trước đây bị xóa sạch,
  // nên không thể trộn đoạn của nhiều video trong một lượt ráp)
  const [basket, setBasket] = useState<CutItem[]>([]);
  const [videoError, setVideoError] = useState<string | null>(null);
  const videoRetried = useRef(false);
  // Bấm đoạn của video KHÁC trong giỏ: chuyển video rồi xem thử khi nạp xong metadata
  const pendingRange = useRef<CutSegment | null>(null);
  const segments = basket.filter((b) => b.file.relPath === file?.relPath);
  const [previewStopAt, setPreviewStopAt] = useState<number | null>(null);
  const dragRef = useRef<DragTarget>(null);

  useEffect(() => {
    setDuration(0);
    setCurrentTime(0);
    setPlaying(false);
    setInSec(0);
    setOutSec(0);
    setPreviewStopAt(null);
    setVideoError(null);
    videoRetried.current = false;
  }, [file?.relPath]);

  // Đóng trình cắt (file về null) mới bỏ giỏ
  useEffect(() => {
    if (!file) {
      setBasket([]);
      pendingRange.current = null;
    }
  }, [file]);

  const seek = useCallback(
    (sec: number) => {
      const clamped = Math.max(0, Math.min(duration || 0, sec));
      setCurrentTime(clamped);
      if (videoRef.current) videoRef.current.currentTime = clamped;
    },
    [duration],
  );

  const togglePlay = useCallback(() => {
    const v = videoRef.current;
    if (!v) return;
    setPreviewStopAt(null);
    if (v.paused) {
      void v.play().catch(() => {});
    } else {
      v.pause();
    }
  }, []);

  const validRange = outSec - inSec >= 0.2;

  const markIn = useCallback(() => {
    const t = Number((videoRef.current?.currentTime ?? currentTime).toFixed(2));
    setInSec(t);
    if (targetDuration && targetDuration > 0.2) {
      setOutSec(Number(Math.min(duration || t + targetDuration, t + targetDuration).toFixed(2)));
    } else if (outSec <= t + 0.2) {
      setOutSec(duration > t + 0.2 ? Number(Math.min(duration, t + 5).toFixed(2)) : Number(duration.toFixed(2)));
    }
  }, [currentTime, outSec, duration, targetDuration]);

  const markOut = useCallback(() => {
    const t = Number((videoRef.current?.currentTime ?? currentTime).toFixed(2));
    setOutSec(t);
    if (inSec >= t - 0.2) {
      setInSec(Math.max(0, Number((t - 5).toFixed(2))));
    }
  }, [currentTime, inSec]);

  const addSegment = useCallback(() => {
    if (!validRange) return;
    if (!file) return;
    const next = { from: Number(inSec.toFixed(2)), to: Number(outSec.toFixed(2)) };
    setBasket((prev) => [...prev, { file, ...next }]);
    // Tự trượt vùng chọn sang ngay sau đoạn vừa lấy
    const nextIn = next.to;
    const nextOut = duration > nextIn + 0.2 ? Number(duration.toFixed(2)) : nextIn;
    setInSec(nextIn);
    setOutSec(nextOut);
    seek(nextIn);
  }, [validRange, inSec, outSec, duration, seek, file]);

  // Phím tắt nhanh khi mở trình cắt: Space (phát/dừng), I (vào), O (ra), ←/→ (tua), Enter (thêm)
  useEffect(() => {
    if (!file) return;
    const onKey = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement | null)?.tagName;
      if (tag === "INPUT" || tag === "TEXTAREA") return;
      if (e.code === "Space") {
        e.preventDefault();
        togglePlay();
      } else if (e.key === "i" || e.key === "I") {
        e.preventDefault();
        markIn();
      } else if (e.key === "o" || e.key === "O") {
        e.preventDefault();
        markOut();
      } else if (e.key === "ArrowLeft") {
        e.preventDefault();
        seek(currentTime - (e.shiftKey ? 1 : 0.2));
      } else if (e.key === "ArrowRight") {
        e.preventDefault();
        seek(currentTime + (e.shiftKey ? 1 : 0.2));
      } else if (e.key === "Enter" && validRange) {
        e.preventDefault();
        addSegment();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [file, togglePlay, markIn, markOut, seek, currentTime, validRange, addSegment]);

  if (!file) return null;

  // proxy=1: video 4K/nặng được phục vụ bản 720p nếu đã có (cùng thời gian, tua mượt hơn
  // nhiều); chưa có proxy thì server trả file gốc như cũ
  const url =
    mediaUrl(encodeMediaPath(file.relPath)) +
    `?${file.mtime ? `v=${encodeURIComponent(file.mtime)}&` : ""}proxy=1`;

  const timeFromClientX = (clientX: number): number => {
    const el = trackRef.current;
    if (!el || duration <= 0) return 0;
    const rect = el.getBoundingClientRect();
    const ratio = Math.max(0, Math.min(1, (clientX - rect.left) / rect.width));
    return Number((ratio * duration).toFixed(2));
  };

  const onTrackPointerDown = (e: ReactPointerEvent<HTMLDivElement>, target: DragTarget) => {
    e.stopPropagation();
    e.currentTarget.setPointerCapture(e.pointerId);
    dragRef.current = target;
    const t = timeFromClientX(e.clientX);
    if (target === "in") {
      const clamped = Math.min(t, Math.max(0, outSec - 0.2));
      setInSec(clamped);
      if (targetDuration && targetDuration > 0.2) {
        setOutSec(Number(Math.min(duration, clamped + targetDuration).toFixed(2)));
      }
      seek(clamped);
    } else if (target === "out") {
      const clamped = Math.max(t, Math.min(duration, inSec + 0.2));
      setOutSec(clamped);
      seek(clamped);
    } else {
      setPreviewStopAt(null);
      seek(t);
    }
  };

  const onTrackPointerMove = (e: ReactPointerEvent<HTMLDivElement>) => {
    const target = dragRef.current;
    if (!target) return;
    const t = timeFromClientX(e.clientX);
    if (target === "in") {
      const clamped = Math.min(t, Math.max(0, outSec - 0.2));
      setInSec(clamped);
      if (targetDuration && targetDuration > 0.2) {
        setOutSec(Number(Math.min(duration, clamped + targetDuration).toFixed(2)));
      }
      seek(clamped);
    } else if (target === "out") {
      const clamped = Math.max(t, Math.min(duration, inSec + 0.2));
      setOutSec(clamped);
      seek(clamped);
    } else {
      seek(t);
    }
  };

  const onTrackPointerUp = () => {
    dragRef.current = null;
  };

  const playRange = (from: number, to: number) => {
    const v = videoRef.current;
    if (!v) return;
    v.currentTime = from;
    setPreviewStopAt(to);
    void v.play().catch(() => {});
  };

  const handleInsert = () => {
    const pending: CutItem[] = validRange && !targetDuration ? [{ file, from: Number(inSec.toFixed(2)), to: Number(outSec.toFixed(2)) }] : [];
    // Giỏ có đoạn: ráp giỏ. Giỏ trống: ráp vùng [Vào–Ra] đang chọn như trước
    const items: CutItem[] = basket.length > 0 ? basket : pending;
    if (targetDuration) {
      // Đục lỗ / thay thế: chỉ một đoạn của video đang mở
      if (!validRange) return;
      onInsert(file, [{ from: inSec, to: outSec }]);
      onClose();
      return;
    }
    if (items.length === 0) return;
    if (onInsertMixed) {
      onInsertMixed(items);
    } else {
      // Dự phòng: gom từng cụm liên tiếp cùng video, giữ thứ tự giỏ
      let run: CutItem[] = [];
      const flush = () => {
        if (run.length > 0) onInsert(run[0].file, run.map(({ from, to }) => ({ from, to })));
        run = [];
      };
      for (const it of items) {
        if (run.length > 0 && run[0].file.relPath !== it.file.relPath) flush();
        run.push(it);
      }
      flush();
    }
    onClose();
  };

  /** Xem thử một đoạn trong giỏ - khác video thì chuyển video trước */
  const previewItem = (it: CutItem) => {
    if (it.file.relPath === file.relPath) {
      playRange(it.from, it.to);
      return;
    }
    pendingRange.current = { from: it.from, to: it.to };
    onSelectFile?.(it.file);
  };

  const moveItem = (index: number, delta: -1 | 1) =>
    setBasket((prev) => {
      const j = index + delta;
      if (j < 0 || j >= prev.length) return prev;
      const next = [...prev];
      [next[index], next[j]] = [next[j], next[index]];
      return next;
    });

  const basketSeconds = basket.reduce((sum, b) => sum + (b.to - b.from), 0);
  const basketFiles = new Set(basket.map((b) => b.file.relPath)).size;

  const pct = (sec: number) => (duration > 0 ? Math.min(100, Math.max(0, (sec / duration) * 100)) : 0);

  return (
    <Modal
      open={true}
      onClose={onClose}
      title={
        targetDuration
          ? `Đục lỗ / Thay thế (độ dài ~${targetDuration.toFixed(1)}s): ${file.name}`
          : `Cắt chọn đoạn: ${file.name}`
      }
      wide
    >
      <div className="flex flex-col gap-3">
        {files.length > 1 && onSelectFile && (
          <div className="flex items-center gap-1.5 overflow-x-auto pb-0.5">
            {files.map((f) => (
              <button
                key={f.relPath}
                type="button"
                onClick={() => onSelectFile(f)}
                className={`shrink-0 rounded-full border px-2.5 py-1 text-xs font-medium transition-colors ${
                  f.relPath === file.relPath
                    ? "border-[var(--primary)] bg-[var(--primary)] text-white"
                    : "border-[var(--border)] bg-[var(--surface)] text-[var(--text-muted)] hover:text-[var(--text)]"
                }`}
              >
                {f.name}
                {basket.some((b) => b.file.relPath === f.relPath) && (
                  <span className="ml-1.5 rounded-full bg-emerald-500/20 px-1.5 text-[10px] text-emerald-600">
                    {basket.filter((b) => b.file.relPath === f.relPath).length}
                  </span>
                )}
              </button>
            ))}
          </div>
        )}
        {targetDuration && (
          <p className="rounded-[var(--radius)] bg-[var(--primary-soft)] px-3 py-1.5 text-xs text-[var(--primary)]">
            Chế độ đục lỗ: Kéo mốc <strong>[</strong> đến cảnh bạn muốn lấy — điểm ra tự giữ đúng{" "}
            <strong>{targetDuration.toFixed(1)}s</strong> để khớp khít với video & âm thanh gốc.
          </p>
        )}
        {/* Khung xem video sạch (bấm thẳng để Phát / Dừng) */}
        <div
          className="relative flex cursor-pointer items-center justify-center overflow-hidden rounded-[var(--radius-lg)] bg-black"
          onClick={togglePlay}
        >
          <video
            ref={videoRef}
            src={url}
            playsInline
            className="max-h-[42vh] w-full object-contain"
            onLoadedMetadata={(e) => {
              const d = e.currentTarget.duration;
              if (Number.isFinite(d) && d > 0) {
                setDuration(d);
                setOutSec(
                  targetDuration && targetDuration > 0.2
                    ? Number(Math.min(d, targetDuration).toFixed(2))
                    : Number(d.toFixed(2)),
                );
                const pend = pendingRange.current;
                if (pend) {
                  pendingRange.current = null;
                  setInSec(pend.from);
                  setOutSec(Math.min(d, pend.to));
                  playRange(pend.from, Math.min(d, pend.to));
                }
              }
            }}
            onError={async (e) => {
              const v = e.currentTarget;
              // 401 (cookie phiên mất) hay lỗi tạm: làm mới phiên và nạp lại đúng một lần
              if (!videoRetried.current) {
                videoRetried.current = true;
                if (await refreshMediaSession()) {
                  v.src = url + "&r=" + Date.now();
                  return;
                }
              }
              setVideoError(`Không phát được "${file.name}" (hết phiên, file bị xóa hoặc codec trình duyệt không hỗ trợ).`);
            }}
            onLoadedData={() => setVideoError(null)}
            onPlay={() => setPlaying(true)}
            onPause={() => setPlaying(false)}
            onEnded={() => {
              setPlaying(false);
              setPreviewStopAt(null);
            }}
            onTimeUpdate={(e) => {
              const t = e.currentTarget.currentTime;
              setCurrentTime(t);
              if (previewStopAt !== null && t >= previewStopAt) {
                e.currentTarget.pause();
                setPreviewStopAt(null);
              }
            }}
          />
          {videoError && (
            <p role="alert" className="absolute inset-x-3 top-3 rounded bg-black/70 px-3 py-2 text-xs text-white">
              {videoError}
            </p>
          )}
          {!playing && !videoError && (
            <span className="pointer-events-none absolute flex h-12 w-12 items-center justify-center rounded-full bg-black/55 text-white shadow-lg backdrop-blur">
              <Play size={22} strokeWidth={2} className="ml-0.5" />
            </span>
          )}
        </div>

        {/* Thanh điều khiển phát + tua chính xác */}
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-1">
            <IconButton label="Lùi 1 giây" size="sm" onClick={() => seek(currentTime - 1)}>
              <ChevronsLeft size={15} strokeWidth={2} />
            </IconButton>
            <IconButton label="Lùi 0.2 giây" size="sm" onClick={() => seek(currentTime - 0.2)}>
              <ChevronLeft size={15} strokeWidth={2} />
            </IconButton>
            <Button variant="secondary" small onClick={togglePlay}>
              {playing ? <Pause size={14} strokeWidth={2} /> : <Play size={14} strokeWidth={2} />}
              {playing ? "Dừng" : "Phát"}
            </Button>
            <IconButton label="Tới 0.2 giây" size="sm" onClick={() => seek(currentTime + 0.2)}>
              <ChevronRight size={15} strokeWidth={2} />
            </IconButton>
            <IconButton label="Tới 1 giây" size="sm" onClick={() => seek(currentTime + 1)}>
              <ChevronsRight size={15} strokeWidth={2} />
            </IconButton>
            <span className="ml-2 font-mono text-xs tabular-nums text-[var(--text-muted)]">
              {fmtSec(currentTime)} / {fmtSec(duration)}
            </span>
          </div>

          <div className="flex items-center gap-1.5">
            <Button
              variant="secondary"
              small
              disabled={!validRange}
              onClick={() => playRange(inSec, outSec)}
            >
              <Play size={13} strokeWidth={2} />
              Xem thử đoạn ({(outSec - inSec).toFixed(1)}s)
            </Button>
            <Button variant="primary" small disabled={!validRange} onClick={addSegment}>
              <Plus size={14} strokeWidth={2} />
              Thêm đoạn này
            </Button>
          </div>
        </div>

        {/* Thanh Timeline kéo thả trực quan với 2 tay nắm [ In ] và [ Out ] */}
        <div className="flex flex-col gap-1.5 rounded-[var(--radius)] border border-[var(--border)] bg-[var(--bg-subtle)]/70 p-3">
          <div
            ref={trackRef}
            onPointerDown={(e) => onTrackPointerDown(e, "playhead")}
            onPointerMove={onTrackPointerMove}
            onPointerUp={onTrackPointerUp}
            onPointerCancel={onTrackPointerUp}
            className="relative h-10 w-full cursor-pointer select-none rounded-[var(--radius)] bg-[var(--surface)] ring-1 ring-[var(--border)]"
          >
            {/* Các đoạn đã cắt (xanh lá) */}
            {segments.map((s, i) => (
              <div
                key={i}
                className="pointer-events-none absolute top-1 bottom-1 rounded-sm bg-emerald-500/35 ring-1 ring-emerald-500/60"
                style={{ left: `${pct(s.from)}%`, width: `${Math.max(1, pct(s.to) - pct(s.from))}%` }}
              />
            ))}

            {/* Vùng đang chọn [In ... Out] */}
            {validRange && (
              <div
                className="pointer-events-none absolute top-0 bottom-0 bg-[var(--primary)]/20 ring-1 ring-[var(--primary)]"
                style={{ left: `${pct(inSec)}%`, width: `${Math.max(1, pct(outSec) - pct(inSec))}%` }}
              />
            )}

            {/* Tay nắm Điểm vào [ */}
            <div
              role="slider"
              aria-label="Điểm vào"
              aria-valuenow={inSec}
              onPointerDown={(e) => onTrackPointerDown(e, "in")}
              onPointerMove={onTrackPointerMove}
              onPointerUp={onTrackPointerUp}
              style={{ left: `${pct(inSec)}%` }}
              className="absolute -top-1 -bottom-1 z-10 flex w-3 -translate-x-1/2 cursor-ew-resize items-center justify-center rounded-sm bg-[var(--primary)] text-[10px] font-bold text-white shadow"
              title={`Kéo chỉnh Điểm vào (${fmtSec(inSec)})`}
            >
              [
            </div>

            {/* Tay nắm Điểm ra ] */}
            <div
              role="slider"
              aria-label="Điểm ra"
              aria-valuenow={outSec}
              onPointerDown={(e) => onTrackPointerDown(e, "out")}
              onPointerMove={onTrackPointerMove}
              onPointerUp={onTrackPointerUp}
              style={{ left: `${pct(outSec)}%` }}
              className="absolute -top-1 -bottom-1 z-10 flex w-3 -translate-x-1/2 cursor-ew-resize items-center justify-center rounded-sm bg-[var(--primary)] text-[10px] font-bold text-white shadow"
              title={`Kéo chỉnh Điểm ra (${fmtSec(outSec)})`}
            >
              ]
            </div>

            {/* Kim phát (Playhead) */}
            <div
              className="pointer-events-none absolute -top-1 -bottom-1 z-20 w-0.5 -translate-x-1/2 bg-white shadow"
              style={{ left: `${pct(currentTime)}%` }}
            />
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-[var(--text-muted)]">
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={markIn}
                className="rounded border border-[var(--border)] bg-[var(--surface)] px-2 py-0.5 font-mono hover:border-[var(--primary)]"
              >
                Vào (I): {fmtSec(inSec)}
              </button>
              <button
                type="button"
                onClick={markOut}
                className="rounded border border-[var(--border)] bg-[var(--surface)] px-2 py-0.5 font-mono hover:border-[var(--primary)]"
              >
                Ra (O): {fmtSec(outSec)}
              </button>
            </div>
            <span>Phím tắt: Space Phát/Dừng · I/O Đặt mốc · ←/→ Tua · Enter Thêm đoạn</span>
          </div>
        </div>

        {/* Giỏ đoạn: gom từ nhiều video, sắp thứ tự rồi ráp một lần */}
        {basket.length > 0 && !targetDuration && (
          <div className="flex max-h-44 flex-col gap-1 overflow-y-auto rounded-[var(--radius)] border border-[var(--border)] p-2">
            <p className="text-meta font-medium text-[var(--text-muted)]">
              Các đoạn sẽ ráp theo thứ tự ({basket.length} đoạn · {basketFiles} video · {fmtSec(basketSeconds)}):
            </p>
            {basket.map((it, i) => {
              const here = it.file.relPath === file.relPath;
              return (
                <div
                  key={`${it.file.relPath}:${it.from}:${it.to}:${i}`}
                  className={`flex items-center justify-between gap-2 rounded-[var(--radius)] px-2.5 py-1 text-xs ${
                    here ? "bg-[var(--bg-subtle)]/50" : "bg-[var(--bg-subtle)]/30"
                  }`}
                >
                  <button
                    type="button"
                    onClick={() => previewItem(it)}
                    className="flex min-w-0 flex-1 items-center gap-2 text-left hover:text-[var(--primary)]"
                    title={here ? "Bấm để xem thử đoạn này" : `Chuyển sang "${it.file.name}" và xem thử`}
                  >
                    <Play size={12} strokeWidth={2} className="shrink-0 text-emerald-500" />
                    <span className="shrink-0 font-medium">{i + 1}.</span>
                    <span className="min-w-0 truncate" title={it.file.name}>
                      {it.file.name}
                    </span>
                    <span className="shrink-0 font-mono">
                      {fmtSec(it.from)} → {fmtSec(it.to)}
                    </span>
                    <span className="shrink-0 text-[var(--text-muted)]">({(it.to - it.from).toFixed(1)}s)</span>
                  </button>
                  {here && (
                    <button
                      type="button"
                      onClick={() => {
                        setInSec(it.from);
                        setOutSec(it.to);
                        seek(it.from);
                      }}
                      className="shrink-0 text-[11px] text-[var(--text-muted)] hover:text-[var(--primary)]"
                    >
                      Chỉnh lại
                    </button>
                  )}
                  <IconButton label="Đưa lên trước" size="sm" disabled={i === 0} onClick={() => moveItem(i, -1)}>
                    <ChevronUp size={12} strokeWidth={2} />
                  </IconButton>
                  <IconButton
                    label="Đưa xuống sau"
                    size="sm"
                    disabled={i === basket.length - 1}
                    onClick={() => moveItem(i, 1)}
                  >
                    <ChevronDown size={12} strokeWidth={2} />
                  </IconButton>
                  <IconButton
                    label="Xóa đoạn này"
                    size="sm"
                    onClick={() => setBasket((prev) => prev.filter((_, idx) => idx !== i))}
                  >
                    <Trash2 size={12} strokeWidth={2} />
                  </IconButton>
                </div>
              );
            })}
          </div>
        )}

        <div className="flex items-center justify-end gap-2 pt-1">
          <Button variant="secondary" onClick={onClose}>
            Hủy
          </Button>
          <Button
            variant="primary"
            disabled={basket.length === 0 && !validRange}
            onClick={handleInsert}
          >
            <Scissors size={14} strokeWidth={2} />
            {targetDuration
              ? `Thay thế khúc này (${(outSec - inSec).toFixed(1)}s)`
              : basket.length > 0
                ? `Ráp ${basket.length} đoạn${basketFiles > 1 ? ` từ ${basketFiles} video` : ""} vào Timeline`
                : "Ráp đoạn đang chọn vào Timeline"}
          </Button>
        </div>
      </div>
    </Modal>
  );
}
