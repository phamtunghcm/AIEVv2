"use client";

/**
 * Cột Thư viện bên trái trình phát: file của project (video/ảnh/âm thanh), thư
 * viện hiệu ứng âm dùng chung và thư viện nhạc nền. Kéo một món thả lên
 * timeline, hoặc bấm "+" (bàn phím) để thêm tại playhead - cả hai đi chung
 * `onAdd`/`onDrop` của trang (VideoEditor), cột này không tự sửa timeline.
 *
 * Nút "Tải lên" (và thả file từ máy vào bất kỳ đâu trong trình chỉnh sửa) đưa
 * file vào assets của project qua `onUpload` của trang - trang lo tải tuần tự +
 * tiến độ. Tab "AI" là khe do trang truyền vào (`aiPanel` - tạo ảnh / cảnh trám).
 *
 * Nghe thử: MỘT phần tử <audio> dùng chung cho cả cột - bấm món khác là món
 * đang phát dừng, gấp cột/rời trang là dừng hẳn. Không mỗi hàng một <audio>
 * (88 hiệu ứng = 88 phần tử media nạp metadata cùng lúc).
 */

import {
  AudioLines,
  FolderOpen,
  Image as ImageIcon,
  Layers,
  Library,
  Loader2,
  Music,
  PanelLeftClose,
  PanelLeftOpen,
  Pause,
  Play,
  Plus,
  Scissors,
  Search,
  SearchX,
  Trash2,
  Upload,
  Video,
  type LucideIcon,
} from "lucide-react";
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { Button } from "@/components/Button";
import { ConfirmDeleteModal } from "@/components/ConfirmDeleteModal";
import { EmptyState } from "@/components/EmptyState";
import { ErrorBanner } from "@/components/ErrorBanner";
import { IconButton } from "@/components/IconButton";
import { MediaPreviewModal } from "@/components/MediaPreviewModal";
import { ClipCutterModal, type CutItem, type CutSegment } from "./ClipCutterModal";
import { useAudioPreview } from "./useAudioPreview";
import { Segmented } from "@/components/Segmented";
import { Skeleton } from "@/components/Skeleton";
import { Toolbar } from "@/components/Toolbar";
import {
  deleteProjectAsset,
  getAssets,
  getLibraryMusic,
  getLibrarySfx,
  getMediaInfo,
  getProject,
  encodeMediaPath,
  mediaUrl,
  type FileInfo,
  type LibraryItem as ApiLibraryItem,
} from "@/lib/api";
import { useT } from "@/lib/i18n";
import { dropTracksOf, projectRelPath, writeDragData, type DropTrack, type LibraryItem } from "./library";

type Tab = "project" | "imports" | "sfx" | "music" | "ai";

/** Loại file nút "Tải lên" mở ra - đúng nhóm server nhận cho media của timeline. */
const UPLOAD_ACCEPT = "video/*,image/*,audio/*,.mkv,.m4v,.avif,.flac";

export const libraryItemKey = (item: LibraryItem): string =>
  item.source === "project" || item.source === "imports"
    ? `${item.source}:${item.relPath}`
    : `${item.source}:${item.file}`;

function fmtDuration(sec: number | null | undefined): string | null {
  if (typeof sec !== "number" || !Number.isFinite(sec) || sec <= 0) return null;
  if (sec < 60) return `${sec < 10 ? sec.toFixed(1) : Math.round(sec)}s`;
  const m = Math.floor(sec / 60);
  const s = Math.round(sec - m * 60);
  return `${m}:${String(s).padStart(2, "0")}`;
}

const fold = (s: string): string =>
  s
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/[đĐ]/g, "d")
    .toLowerCase();

interface Row {
  item: LibraryItem;
  key: string;
  icon: LucideIcon;
  title: string;
  meta: string;
  /** URL nghe thử - chỉ món âm thanh */
  audioUrl: string | null;
  /** File mở trong modal xem trước - mọi món đều xem được, kể cả khi chỉ đọc */
  preview: FileInfo;
}

export function LibraryPanel({
  projectId,
  collapsed,
  onCollapsedChange,
  readOnly,
  busyKey,
  refreshKey,
  onAdd,
  onUpload,
  onDeleted,
  onCutSegments,
  onCutMixed,
  onSearchOnline,
  uploading,
  aiPanel,
}: {
  projectId: string;
  collapsed: boolean;
  onCollapsedChange: (collapsed: boolean) => void;
  readOnly: boolean;
  /** Món đang được thêm (chép từ thư viện vào project…) */
  busyKey: string | null;
  /** Đổi giá trị = tải lại danh sách file của project (vừa chép file mới vào) */
  refreshKey: number;
  /** "+" của một món: thêm tại playhead vào track mặc định, hoặc `track` chỉ định (nút "Thêm làm layer") */
  onAdd: (item: LibraryItem, track?: DropTrack) => void;
  /** File chọn từ nút "Tải lên" - trang tải tuần tự vào assets của project */
  onUpload: (files: File[]) => void;
  /** Báo cho trang biết file vừa bị xóa (đường dẫn tương đối project, vd assets/x.mp4) */
  onDeleted?: (relPath: string) => void;
  /** Cắt nhiều đoạn từ 1 video và ráp nối tiếp vào Timeline */
  onCutSegments?: (file: FileInfo, segments: CutSegment[]) => void;
  /** Ráp giỏ đoạn từ nhiều video theo đúng thứ tự trộn (1 lần = 1 bước hoàn tác) */
  onCutMixed?: (items: CutItem[]) => void;
  /** Mở Kho Online ở tab tìm kiếm nhạc/SFX để nghe thử trước khi tải về project */
  onSearchOnline?: (category: "audio" | "sfx") => void;
  /** Đang có lượt tải lên chạy (nút bận) */
  uploading: boolean;
  /** Nội dung tab "AI" (tạo ảnh / cảnh trám) - vắng thì không có tab này */
  aiPanel?: ReactNode;
}) {
  const { t } = useT();
  const [tab, setTab] = useState<Tab>("project");
  const [query, setQuery] = useState("");
  const [tag, setTag] = useState<string | null>(null);

  // ---- dữ liệu (mỗi tab tải khi mở lần đầu)
  const [assets, setAssets] = useState<FileInfo[] | null>(null);
  const [assetsError, setAssetsError] = useState<string | null>(null);
  const [imports, setImports] = useState<FileInfo[] | null>(null);
  const [durations, setDurations] = useState<Record<string, number | null>>({});
  const [sfx, setSfx] = useState<ApiLibraryItem[] | null>(null);
  const [music, setMusic] = useState<ApiLibraryItem[] | null>(null);
  const [libError, setLibError] = useState<{ tab: Tab; message: string } | null>(null);

  const loadAssets = useCallback(async () => {
    try {
      const detail = await getProject(projectId);
      setAssets(
        detail.files.assets.filter((f) => f.kind === "video" || f.kind === "image" || f.kind === "audio"),
      );
      setAssetsError(null);
    } catch (err) {
      setAssetsError(err instanceof Error ? err.message : String(err));
    }
  }, [projectId]);

  useEffect(() => {
    if (collapsed) return;
    void loadAssets();
  }, [collapsed, loadAssets, refreshKey]);

  // Thời lượng video/âm thanh của project: đo bằng media-info (ffprobe, server cache)
  // Đo mỗi file MỘT lần (theo relPath + mtime: file bị thay cùng tên thì đo lại).
  const measured = useRef(new Set<string>());
  const mounted = useRef(true);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);
  useEffect(() => {
    if (!assets) return;
    const todo = assets.filter(
      (f) => f.kind !== "image" && !measured.current.has(`${f.relPath}@${f.mtime}`),
    );
    if (todo.length === 0) return;
    todo.forEach((f) => measured.current.add(`${f.relPath}@${f.mtime}`));
    // Tối đa 4 lượt ffprobe song song - project nhiều file không dội server
    const queue = todo.slice();
    const worker = async () => {
      for (let f = queue.shift(); f; f = queue.shift()) {
        let sec: number | null = null;
        try {
          sec = (await getMediaInfo(projectId, projectRelPath(f.relPath, projectId))).durationSec;
        } catch {
          sec = null;
        }
        if (!mounted.current) return;
        const rel = f.relPath;
        setDurations((d) => ({ ...d, [rel]: sec }));
      }
    };
    void Promise.all([worker(), worker(), worker(), worker()]);
  }, [assets, projectId]);

  const loadLibrary = useCallback(async (which: "imports" | "sfx" | "music") => {
    try {
      if (which === "imports") {
        const list = await getAssets("imports");
        setImports(list.filter((f) => f.kind === "video" || f.kind === "image" || f.kind === "audio"));
      } else if (which === "sfx") {
        setSfx(await getLibrarySfx());
      } else {
        setMusic(await getLibraryMusic());
      }
      setLibError((e) => (e?.tab === which ? null : e));
    } catch (err) {
      setLibError({ tab: which, message: err instanceof Error ? err.message : String(err) });
    }
  }, []);

  const fileInputRef = useRef<HTMLInputElement>(null);
  const pickFiles = () => fileInputRef.current?.click();

  useEffect(() => {
    if (collapsed) return;
    if (tab === "imports" && imports === null) void loadLibrary("imports");
    if (tab === "sfx" && sfx === null) void loadLibrary("sfx");
    if (tab === "music" && music === null) void loadLibrary("music");
  }, [collapsed, tab, imports, sfx, music, loadLibrary]);

  // ---- nghe thử: hook dùng chung (1 bản phát cùng lúc cho cả editor, có trạng thái + lỗi)
  const preview = useAudioPreview();
  const playing = preview.status === "playing" || preview.status === "loading" ? preview.activeKey : null;
  const stop = preview.stop;

  const togglePlay = (row: Row) => {
    if (!row.audioUrl) return;
    preview.toggle(row.key, row.audioUrl);
  };

  // ---- xóa asset của project
  const [deletingKey, setDeletingKey] = useState<string | null>(null);
  const [deleteError, setDeleteError] = useState<string | null>(null);

  // Hàng đang chờ xác nhận xóa (modal dùng chung, thay window.confirm chặn luồng)
  const [pendingDelete, setPendingDelete] = useState<Row | null>(null);

  const handleDelete = async (row: Row) => {
    if (row.item.source !== "project" || readOnly || deletingKey !== null) return;
    setPendingDelete(null);
    setDeletingKey(row.key);
    setDeleteError(null);
    try {
      await deleteProjectAsset(projectId, row.preview.name);
      setAssets((prev) => (prev ? prev.filter((f) => f.relPath !== row.preview.relPath) : null));
      if (playing === row.key) stop();
      onDeleted?.(projectRelPath(row.preview.relPath, projectId));
    } catch (err) {
      setDeleteError(err instanceof Error ? err.message : String(err));
    } finally {
      setDeletingKey(null);
    }
  };

  // ---- xem trước: bấm vào tên món nào cũng mở modal (ảnh/video/audio)
  const [previewFile, setPreviewFile] = useState<FileInfo | null>(null);
  const [cutterFile, setCutterFile] = useState<FileInfo | null>(null);
  const openPreview = (row: Row) => {
    stop(); // modal tự phát - đừng để hai tiếng chồng nhau
    setPreviewFile(row.preview);
  };

  // Gấp cột / rời trang → dừng (phần tử <audio> unmount thì trình duyệt cũng dừng,
  // nhưng gấp cột không unmount nó)
  useEffect(() => {
    if (collapsed) stop();
  }, [collapsed, stop]);

  // ---- danh sách đang hiện
  const q = fold(query.trim());

  // Lọc theo tag bằng MỘT ô chọn, không phải chip: thư viện có ~70 tag, cột
  // rộng 260px - chip chiếm hết chỗ của chính danh sách cần lọc
  const sfxTags = useMemo(() => {
    const count = new Map<string, number>();
    for (const e of sfx ?? []) for (const tg of e.tags) count.set(tg, (count.get(tg) ?? 0) + 1);
    return [...count.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]));
  }, [sfx]);

  // Đổi tab / bộ lọc → danh sách về đầu (không thì đang cuộn giữa danh sách dài,
  // lọc còn vài món là chúng nằm khuất phía trên)
  const listRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (listRef.current) listRef.current.scrollTop = 0;
  }, [tab, query, tag]);

  const rows: Row[] | null = useMemo(() => {
    const match = (...parts: string[]) => !q || parts.some((p) => fold(p).includes(q));
    if (tab === "ai") return [];
    if (tab === "imports") {
      if (!imports) return null;
      return imports
        .filter((f) => match(f.name, f.relPath))
        .map((f) => {
          const kind = f.kind === "video" ? "video" : f.kind === "image" ? "image" : "audio";
          const item: LibraryItem = { source: "imports", kind, relPath: f.relPath, name: f.name };
          const dir = f.relPath.replace(/^imports\//, "").split("/").slice(0, -1).join("/");
          const kindLabel =
            kind === "video"
              ? t("editor.library.kind-video")
              : kind === "image"
                ? t("editor.library.kind-image")
                : t("editor.library.kind-audio");
          return {
            item,
            key: libraryItemKey(item),
            icon: kind === "video" ? Video : kind === "image" ? ImageIcon : AudioLines,
            title: f.name,
            meta: [kindLabel, dir || null].filter(Boolean).join(" · "),
            audioUrl: kind === "audio" ? mediaUrl(encodeMediaPath(f.relPath)) : null,
            preview: f,
          };
        });
    }
    if (tab === "project") {
      if (!assets) return null;
      return assets
        .filter((f) => match(f.name, f.description ?? ""))
        .map((f) => {
          const rel = projectRelPath(f.relPath, projectId);
          const kind = f.kind === "video" ? "video" : f.kind === "image" ? "image" : "audio";
          const item: LibraryItem = { source: "project", kind, relPath: rel, name: f.name };
          const dur = fmtDuration(durations[f.relPath]);
          const kindLabel =
            kind === "video"
              ? t("editor.library.kind-video")
              : kind === "image"
                ? t("editor.library.kind-image")
                : t("editor.library.kind-audio");
          const folder = rel.split("/").slice(1, -1).join("/");
          return {
            item,
            key: libraryItemKey(item),
            icon: kind === "video" ? Video : kind === "image" ? ImageIcon : AudioLines,
            title: f.name,
            meta: [kindLabel, dur, folder ? `${folder}/` : null, f.description || null]
              .filter(Boolean)
              .join(" · "),
            audioUrl: kind === "audio" ? mediaUrl(encodeMediaPath(f.relPath)) : null,
            preview: f,
          };
        });
    }
    const list = tab === "sfx" ? sfx : music;
    if (!list) return null;
    return list
      .filter((e) => match(e.file, e.description, ...e.tags))
      .filter((e) => tab !== "sfx" || !tag || e.tags.includes(tag))
      .map((e) => {
        const item: LibraryItem = { source: tab, file: e.file, name: e.file };
        const rel = `assets/${tab === "sfx" ? "sound-effects" : "music"}/${e.file}`;
        return {
          item,
          key: libraryItemKey(item),
          icon: tab === "sfx" ? AudioLines : Music,
          title: e.description || e.file,
          meta: [fmtDuration(e.durationMs === null ? null : e.durationMs / 1000), e.description ? e.file : null]
            .filter(Boolean)
            .join(" · "),
          // Tên file thư viện có thể chứa `#`/`?`/`%` - mã hóa từng đoạn, không thì
          // trình duyệt cắt URL ở `#` và nghe thử báo lỗi
          audioUrl: mediaUrl(encodeMediaPath(rel)),
          preview: { name: e.description || e.file, relPath: rel, size: 0, mtime: "", kind: "audio" },
        };
      });
  }, [tab, assets, imports, sfx, music, q, tag, durations, projectId, t]);

  // ---------------------------------------------------------------- vẽ

  // Lỗi nghe thử (hết phiên / không thấy file...) hiện ngay trên cột, không im lặng
  const audio =
    preview.status === "error" && preview.error ? (
      <p role="alert" className="shrink-0 text-meta text-[var(--danger)]">
        {preview.error}
      </p>
    ) : null;

  if (collapsed) {
    return (
      <aside className="editor-library is-collapsed" aria-label={t("editor.library.title")}>
        {audio}
        <IconButton
          label={t("editor.library.expand")}
          aria-expanded={false}
          aria-controls="editor-library"
          onClick={() => onCollapsedChange(false)}
        >
          <PanelLeftOpen size={16} strokeWidth={1.75} />
        </IconButton>
        <span className="editor-library-strip-label text-meta font-medium">{t("editor.library.title")}</span>
      </aside>
    );
  }

  const error = tab === "project" ? assetsError : libError?.tab === tab ? libError.message : null;
  const retry = () => (tab === "project" ? void loadAssets() : tab === "ai" ? undefined : void loadLibrary(tab));

  let body;
  if (error && rows === null) {
    body = (
      <ErrorBanner
        message={t("editor.library.load-error")}
        detail={error}
        actions={
          <Button variant="secondary" small onClick={retry}>
            {t("common.retry")}
          </Button>
        }
      />
    );
  } else if (rows === null) {
    body = (
      <div className="flex flex-col gap-2" aria-hidden="true">
        {Array.from({ length: 6 }, (_, i) => (
          <Skeleton key={i} className="h-11 w-full" />
        ))}
      </div>
    );
  } else if (rows.length === 0) {
    const searching = q !== "" || (tab === "sfx" && tag !== null);
    body = searching ? (
      <EmptyState icon={SearchX} description={t("editor.library.no-match")} />
    ) : tab === "project" ? (
      <EmptyState
        icon={FolderOpen}
        title={t("editor.library.project-empty-title")}
        description={t("editor.drop.library-empty")}
        action={
          <Button variant="secondary" small disabled={readOnly || uploading} onClick={pickFiles}>
            <Upload size={14} strokeWidth={1.75} aria-hidden="true" />
            {t("editor.drop.upload")}
          </Button>
        }
      />
    ) : tab === "music" ? (
      <EmptyState
        icon={Music}
        title={t("editor.library.music-empty-title")}
        description={t("editor.library.music-empty")}
      />
    ) : (
      <EmptyState icon={AudioLines} description={t("editor.library.sfx-empty")} />
    );
  } else {
    body = (
      <ul className="flex flex-col gap-1" aria-label={t("editor.library.items")}>
        {rows.map((row) => {
          const busy = busyKey === row.key;
          const isPlaying = playing === row.key;
          return (
            <li
              key={row.key}
              className="lib-item"
              draggable={!readOnly}
              data-lib-key={row.key}
              title={readOnly ? undefined : t("editor.library.drag-hint")}
              onDragStart={(e) => writeDragData(e.dataTransfer, row.item)}
            >
              <row.icon size={16} strokeWidth={1.75} className="lib-item-icon" aria-hidden="true" />
              {/* Bấm tên là xem - KHÔNG phụ thuộc readOnly: xem không sửa gì, lúc AI
                  đang chạy hay editor bị khóa vẫn phải xem được trong thư viện có gì */}
              <button
                type="button"
                className="lib-item-main min-w-0 flex-1 text-left"
                title={t("editor.library.open-preview")}
                onClick={() => openPreview(row)}
              >
                <p className="truncate text-sm">{row.title}</p>
                {row.meta && <p className="truncate text-meta text-[var(--text-muted)]">{row.meta}</p>}
              </button>
              {row.audioUrl && (
                <IconButton
                  label={isPlaying ? t("editor.library.stop") : t("editor.library.play")}
                  size="sm"
                  aria-pressed={isPlaying}
                  onClick={() => togglePlay(row)}
                >
                  {isPlaying && preview.status === "loading" ? (
                    <Loader2 size={13} strokeWidth={2} className="animate-spin" />
                  ) : isPlaying ? (
                    <Pause size={13} strokeWidth={2} />
                  ) : (
                    <Play size={13} strokeWidth={2} />
                  )}
                </IconButton>
              )}
              {/* Ảnh/video: thêm làm layer chồng tại playhead - đường bàn phím của
                  "kéo thả lên track Layer" */}
              {dropTracksOf(row.item).includes("layer") && (
                <IconButton
                  label={t("editor.layers.add-from-library")}
                  size="sm"
                  disabled={readOnly || busyKey !== null}
                  onClick={() => onAdd(row.item, "layer")}
                >
                  <Layers size={13} strokeWidth={2} />
                </IconButton>
              )}
              {row.item.source === "project" && row.preview.kind === "video" && onCutSegments && (
                <IconButton
                  label={`Cắt chọn đoạn từ ${row.title}`}
                  size="sm"
                  disabled={readOnly || busyKey !== null}
                  onClick={() => {
                    stop();
                    setCutterFile(row.preview);
                  }}
                >
                  <Scissors size={13} strokeWidth={2} />
                </IconButton>
              )}
              {row.item.source === "project" && (
                <IconButton
                  label={`Xóa ${row.title}`}
                  size="sm"
                  disabled={readOnly || busyKey !== null || deletingKey !== null}
                  onClick={() => setPendingDelete(row)}
                  className="text-[var(--text-muted)] hover:text-[var(--danger)]"
                >
                  {deletingKey === row.key ? (
                    <Loader2 size={13} strokeWidth={2} className="animate-spin" />
                  ) : (
                    <Trash2 size={13} strokeWidth={2} />
                  )}
                </IconButton>
              )}
              <IconButton
                label={
                  dropTracksOf(row.item)[0] === "music" ? t("editor.library.add-music") : t("editor.library.add")
                }
                size="sm"
                disabled={readOnly || busyKey !== null}
                onClick={() => onAdd(row.item)}
              >
                {busy ? (
                  <Loader2 size={13} strokeWidth={2} className="animate-spin" />
                ) : (
                  <Plus size={13} strokeWidth={2} />
                )}
              </IconButton>
            </li>
          );
        })}
      </ul>
    );
  }

  return (
    <aside id="editor-library" className="editor-library" aria-label={t("editor.library.title")}>
      {audio}
      <MediaPreviewModal file={previewFile} onClose={() => setPreviewFile(null)} />
      {onCutSegments && (
        <ClipCutterModal
          file={cutterFile}
          files={(assets ?? []).filter((f) => f.kind === "video")}
          onSelectFile={(f) => setCutterFile(f)}
          onClose={() => setCutterFile(null)}
          onInsert={onCutSegments}
          onInsertMixed={onCutMixed}
        />
      )}
      <div className="flex shrink-0 items-center justify-between gap-2">
        <h2 className="flex min-w-0 items-center gap-2 text-sm font-semibold">
          <Library size={16} strokeWidth={1.75} className="text-[var(--text-muted)]" aria-hidden="true" />
          <span className="truncate">{t("editor.library.title")}</span>
        </h2>
        <div className="flex shrink-0 items-center gap-1">
          <Button
            variant="secondary"
            small
            disabled={readOnly || uploading}
            onClick={pickFiles}
            title={t("editor.drop.upload-hint")}
          >
            {uploading ? (
              <Loader2 size={14} strokeWidth={2} className="animate-spin" aria-hidden="true" />
            ) : (
              <Upload size={14} strokeWidth={1.75} aria-hidden="true" />
            )}
            {t("editor.drop.upload")}
          </Button>
          <IconButton
            label={t("editor.library.collapse")}
            aria-expanded={true}
            aria-controls="editor-library"
            onClick={() => onCollapsedChange(true)}
          >
            <PanelLeftClose size={16} strokeWidth={1.75} />
          </IconButton>
        </div>
        <input
          ref={fileInputRef}
          type="file"
          multiple
          accept={UPLOAD_ACCEPT}
          hidden
          onChange={(e) => {
            const files = Array.from(e.target.files ?? []);
            // Xóa giá trị: chọn lại ĐÚNG file đó lần nữa vẫn bắn change
            e.target.value = "";
            if (files.length > 0) onUpload(files);
          }}
        />
      </div>
      <Segmented
        label={t("editor.library.tabs")}
        value={tab}
        onChange={(next) => {
          setTab(next);
          setTag(null);
          // Từ khóa của tab này (tên file video) gần như không bao giờ khớp tab
          // kia (tên sfx) - giữ lại là tab mới trống trơn không rõ vì sao
          setQuery("");
        }}
        options={[
          { value: "project", label: t("editor.library.tab-project") },
          { value: "imports", label: "Drive" },
          { value: "sfx", label: t("editor.library.tab-sfx") },
          { value: "music", label: t("editor.library.tab-music") },
          ...(aiPanel ? [{ value: "ai" as const, label: t("editor.library.tab-ai") }] : []),
        ]}
        className="shrink-0 !flex-nowrap overflow-x-auto [&>button]:shrink-0 [&>button]:px-2 [&>button]:py-1 [&>button]:text-xs"
      />
      {deleteError && <ErrorBanner message="Không xóa được file" detail={deleteError} />}
      {/* Tab AI giữ MOUNT khi sang tab khác (chỉ ẩn): lượt tạo ảnh đang chờ vẫn
          theo dõi tiếp và chèn ảnh khi xong */}
      {aiPanel && (
        <div className="editor-library-list" hidden={tab !== "ai"}>
          {aiPanel}
        </div>
      )}
      {tab !== "ai" && (
        <>
          {/* Toolbar tự có mb-3 (nó vốn đứng trên một bảng) - ở đây cột đã có gap */}
          <div className="shrink-0 [&>div]:mb-0">
            <Toolbar search={{ value: query, onChange: setQuery, placeholder: t("editor.library.search") }}>
              {(tab === "music" || tab === "sfx") && onSearchOnline && (
                <Button
                  variant="secondary"
                  small
                  onClick={() => onSearchOnline(tab === "music" ? "audio" : "sfx")}
                  className="w-full justify-center"
                >
                  <Search size={13} strokeWidth={2} />
                  {tab === "music" ? "Tìm & nghe thử nhạc online" : "Tìm thêm SFX online"}
                </Button>
              )}
              {tab === "sfx" && sfxTags.length > 0 && (
                <select
                  className="input h-8 w-full"
                  aria-label={t("editor.library.tag")}
                  value={tag ?? ""}
                  onChange={(e) => setTag(e.target.value || null)}
                >
                  <option value="">{t("editor.library.tag-all")}</option>
                  {sfxTags.map(([name, n]) => (
                    <option key={name} value={name}>
                      {`${name} (${n})`}
                    </option>
                  ))}
                </select>
              )}
            </Toolbar>
          </div>
          <div ref={listRef} className="editor-library-list">
            {body}
          </div>
        </>
      )}
      <p className="min-w-0 shrink-0 text-meta text-[var(--text-muted)] [overflow-wrap:anywhere]">
        {readOnly ? t("editor.library.readonly") : t("editor.drop.library-hint")}
      </p>
      <ConfirmDeleteModal
        open={pendingDelete !== null}
        description={pendingDelete ? `Xóa "${pendingDelete.title}" khỏi thư viện project?` : undefined}
        busy={deletingKey !== null}
        onClose={() => setPendingDelete(null)}
        onConfirm={() => pendingDelete && void handleDelete(pendingDelete)}
      />
    </aside>
  );
}
