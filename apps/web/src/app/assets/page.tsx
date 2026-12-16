"use client";

import {
  Film,
  FileText,
  FolderOpen,
  Image as ImageIcon,
  LayoutGrid,
  List,
  Music,
  SearchX,
  Upload,
} from "lucide-react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  getAssets,
  mediaUrl,
  uploadAsset,
  type FileInfo,
} from "@/lib/api";
import { Card } from "@/components/Card";
import { Button } from "@/components/Button";
import { EmptyState } from "@/components/EmptyState";
import { ErrorBanner } from "@/components/ErrorBanner";
import { MediaPreviewModal } from "@/components/MediaPreviewModal";
import { PageHeader } from "@/components/PageHeader";
import { Segmented } from "@/components/Segmented";
import { TableSkeleton } from "@/components/Skeleton";
import { Toolbar } from "@/components/Toolbar";
import { formatBytes, formatRelative } from "@/lib/format";
import { useT } from "@/lib/i18n";

type Scope = "imports" | "outputs";
type KindFilter = "all" | "video" | "image" | "audio";
type ViewMode = "list" | "grid";

/** Trích tên thư mục con tương đối trong imports/ hoặc outputs/ */
function folderOf(relPath: string, scope: Scope): string {
  const prefix = `${scope}/`;
  const inner = relPath.startsWith(prefix) ? relPath.slice(prefix.length) : relPath;
  const idx = inner.lastIndexOf("/");
  return idx > 0 ? inner.slice(0, idx) : "";
}

function KindIcon({ kind }: { kind: FileInfo["kind"] }) {
  const cls = "shrink-0 text-[var(--text-muted)]";
  switch (kind) {
    case "video":
      return <Film size={15} strokeWidth={1.75} className={cls} />;
    case "audio":
      return <Music size={15} strokeWidth={1.75} className={cls} />;
    case "image":
      return <ImageIcon size={15} strokeWidth={1.75} className={cls} />;
    default:
      return <FileText size={15} strokeWidth={1.75} className={cls} />;
  }
}

function videoThumbUrl(f: FileInfo): string {
  return `/media/_thumb?path=${encodeURIComponent(f.relPath)}&v=${encodeURIComponent(f.mtime)}&r=2`;
}

function VideoThumb({ file, className }: { file: FileInfo; className: string }) {
  const [failed, setFailed] = useState(false);
  if (failed) {
    return (
      <div className={`flex items-center justify-center bg-[var(--bg-subtle)] ${className}`}>
        <KindIcon kind="video" />
      </div>
    );
  }
  return (
    <div className={`relative overflow-hidden bg-[var(--bg-subtle)] ${className}`}>
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img
        src={videoThumbUrl(file)}
        alt=""
        loading="lazy"
        onError={() => setFailed(true)}
        className="h-full w-full object-cover"
      />
      <span
        aria-hidden
        className="absolute right-2 bottom-2 inline-flex items-center rounded bg-[var(--surface)]/85 p-1 text-xs font-medium text-[var(--text)]"
      >
        <Film size={12} strokeWidth={2} />
      </span>
    </div>
  );
}

export default function AssetsPage() {
  const { t } = useT();
  const [scope, setScope] = useState<Scope>("imports");
  const [files, setFiles] = useState<FileInfo[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [uploadError, setUploadError] = useState<string | null>(null);
  const [uploading, setUploading] = useState(false);
  const [dragOver, setDragOver] = useState(false);
  const [preview, setPreview] = useState<FileInfo | null>(null);
  // Tìm theo tên file - thư mục imports/ của một người dùng thật dài hàng trăm
  // dòng, cuộn tay tìm một file là việc máy nên làm hộ.
  const [query, setQuery] = useState("");
  const [kindFilter, setKindFilter] = useState<KindFilter>("all");
  const [folderFilter, setFolderFilter] = useState<string>("all");
  const [viewMode, setViewMode] = useState<ViewMode>("grid");
  const inputRef = useRef<HTMLInputElement>(null);
  // Tab đang xem - kết quả về muộn của tab CŨ (đổi tab giữa lúc tải, hay upload
  // xong khi người dùng đã sang Outputs) không được đè lên danh sách tab đang mở
  const scopeRef = useRef(scope);
  scopeRef.current = scope;

  const load = useCallback(async (s: Scope) => {
    try {
      const list = await getAssets(s);
      if (scopeRef.current !== s) return;
      setFiles(list);
      setError(null);
    } catch (e) {
      if (scopeRef.current !== s) return;
      setError(e instanceof Error ? e.message : String(e));
    }
  }, []);

  useEffect(() => {
    setFiles(null);
    setPreview(null);
    setFolderFilter("all");
    load(scope);
  }, [scope, load]);

  const folders = useMemo(() => {
    if (!files) return [];
    const set = new Set<string>();
    for (const f of files) {
      const dir = folderOf(f.relPath, scope);
      if (dir) set.add(dir);
    }
    return Array.from(set).sort((a, b) => a.localeCompare(b));
  }, [files, scope]);

  const counts = useMemo(() => {
    const c = { all: 0, video: 0, image: 0, audio: 0 };
    if (!files) return c;
    c.all = files.length;
    for (const f of files) {
      if (f.kind === "video") c.video += 1;
      else if (f.kind === "image") c.image += 1;
      else if (f.kind === "audio") c.audio += 1;
    }
    return c;
  }, [files]);

  const shown = useMemo(() => {
    if (!files) return files;
    const q = query.trim().toLowerCase();
    return files.filter((f) => {
      if (kindFilter !== "all" && f.kind !== kindFilter) return false;
      if (folderFilter !== "all" && folderOf(f.relPath, scope) !== folderFilter) return false;
      if (q && !f.name.toLowerCase().includes(q) && !f.relPath.toLowerCase().includes(q)) return false;
      return true;
    });
  }, [files, query, kindFilter, folderFilter, scope]);

  async function doUpload(fileList: FileList | File[]) {
    // Server luôn từ chối upload vào scope "outputs" (400 INVALID_SCOPE)
    if (scope === "outputs") return;
    setUploadError(null);
    setUploading(true);
    // Từng file một try/catch riêng - file lỗi không được nuốt các file đã
    // upload thành công trước đó, và luôn reload để thấy phần đã lên
    const failed: string[] = [];
    try {
      for (const file of Array.from(fileList)) {
        try {
          await uploadAsset(file, scope);
        } catch (e) {
          failed.push(
            `${file.name}: ${e instanceof Error ? e.message : String(e)}`,
          );
        }
      }
    } finally {
      if (failed.length) setUploadError(failed.join("; "));
      setUploading(false);
      await load(scope);
    }
  }

  return (
    <div className="flex flex-col gap-4">
      <PageHeader
        title={t("nav.assets")}
        hint={{ titleKey: "help.assets.title", bodyKey: "help.assets.body" }}
        subtitle={t("assetsPage.subtitle")}
        actions={
          // Outputs không nhận upload - ẩn nút, giống EmptyState phía dưới
          scope === "imports" ? (
            <Button
              onClick={() => inputRef.current?.click()}
              disabled={uploading}
            >
              <Upload size={15} strokeWidth={2} />
              {uploading ? t("common.uploading") : t("assetsPage.upload")}
            </Button>
          ) : undefined
        }
      />
      <input
        ref={inputRef}
        type="file"
        multiple
        className="hidden"
        onChange={(e) => {
          if (e.target.files?.length) doUpload(e.target.files);
          e.target.value = "";
        }}
      />

      {error && (
        <ErrorBanner message={t("assetsPage.load-error")} detail={error} />
      )}
      {uploadError && (
        <ErrorBanner message={t("assetsPage.upload-error")} detail={uploadError} />
      )}

      <div
        onDragOver={(e) => {
          // Vẫn preventDefault ở scope "outputs" để trình duyệt không mở file,
          // nhưng không hiện viền kéo-thả vì thả vào cũng bị bỏ qua
          e.preventDefault();
          if (scope !== "outputs") setDragOver(true);
        }}
        onDragLeave={() => setDragOver(false)}
        onDrop={(e) => {
          e.preventDefault();
          setDragOver(false);
          if (scope !== "outputs" && e.dataTransfer.files.length)
            doUpload(e.dataTransfer.files);
        }}
        className={`rounded-[var(--radius-lg)] transition-colors duration-150 ${
          dragOver ? "outline-2 outline-dashed outline-[var(--primary)]" : ""
        }`}
      >
        <Card>
          {/* Hai bộ sưu tập vẫn là "tab", nhưng dựng bằng <Segmented> đặt trong
              <Toolbar> - cùng chỗ, cùng hình dạng với bộ lọc của mọi trang danh
              sách khác, thay vì một hàng tab gạch chân chỉ trang này mới có. */}
          <Toolbar
            search={{
              value: query,
              onChange: setQuery,
              placeholder: t("assetsPage.search"),
            }}
          >
            <Segmented
              label={t("assetsPage.scope-aria")}
              value={scope}
              onChange={setScope}
              options={[
                { value: "imports", label: "Imports" },
                { value: "outputs", label: "Outputs" },
              ]}
            />
            <Segmented
              label="Lọc theo loại"
              value={kindFilter}
              onChange={setKindFilter}
              options={[
                { value: "all", label: `Tất cả (${counts.all})` },
                { value: "video", label: `Video (${counts.video})` },
                { value: "image", label: `Ảnh (${counts.image})` },
                { value: "audio", label: `Audio (${counts.audio})` },
              ]}
            />
            {folders.length > 0 && (
              <select
                aria-label="Lọc theo thư mục"
                className="input w-auto max-w-[240px]"
                value={folderFilter}
                onChange={(e) => setFolderFilter(e.target.value)}
              >
                <option value="all">Mọi thư mục ({folders.length})</option>
                {folders.map((dir) => (
                  <option key={dir} value={dir}>
                    {dir}
                  </option>
                ))}
              </select>
            )}
            <Segmented
              label="Chế độ hiển thị"
              value={viewMode}
              onChange={setViewMode}
              options={[
                {
                  value: "list",
                  label: (
                    <span className="inline-flex items-center gap-1">
                      <List size={14} strokeWidth={1.75} />
                      Danh sách
                    </span>
                  ),
                },
                {
                  value: "grid",
                  label: (
                    <span className="inline-flex items-center gap-1">
                      <LayoutGrid size={14} strokeWidth={1.75} />
                      Lưới
                    </span>
                  ),
                },
              ]}
            />
          </Toolbar>

        {/* Khung chờ CHỈ hiện khi đang tải thật. Tải hỏng thì chỉ còn banner đỏ
            ở trên: để khung chờ chạy tiếp là vừa báo "đang tải" vừa báo "tải lỗi"
            cùng lúc, mà cho danh sách về rỗng thì lại nói dối là "chưa có gì". */}
          {!files ? (
            !error && <TableSkeleton />
          ) : shown && shown.length > 0 ? (
            viewMode === "grid" ? (
              <div className="grid grid-cols-2 gap-3 p-4 sm:grid-cols-3 lg:grid-cols-4">
                {shown.map((f) => {
                  const dir = folderOf(f.relPath, scope);
                  return (
                    <button
                      key={f.relPath}
                      type="button"
                      onClick={() => setPreview(f)}
                      className="flex flex-col overflow-hidden rounded-[var(--radius)] border border-[var(--border)] bg-[var(--surface)] text-left transition-colors hover:border-[var(--primary)]"
                    >
                      <div className="flex h-40 w-full items-center justify-center bg-[var(--bg-subtle)]">
                        {f.kind === "image" ? (
                          // eslint-disable-next-line @next/next/no-img-element
                          <img
                            src={`${mediaUrl(f.relPath)}?v=${encodeURIComponent(f.mtime)}`}
                            alt=""
                            loading="lazy"
                            className="h-full w-full object-cover"
                          />
                        ) : f.kind === "video" ? (
                          <VideoThumb file={f} className="h-full w-full" />
                        ) : (
                          <KindIcon kind={f.kind} />
                        )}
                      </div>
                      <div className="flex flex-col gap-1 p-2">
                        <span className="truncate text-sm font-medium text-[var(--text)]" title={f.name}>
                          {f.name}
                        </span>
                        <span className="truncate text-meta text-[var(--text-muted)]">
                          {formatBytes(f.size)}
                          {dir ? ` · ${dir}` : ""}
                        </span>
                      </div>
                    </button>
                  );
                })}
              </div>
            ) : (
              <table className="table">
                <thead>
                  <tr>
                    <th>File</th>
                    <th>{t("common.size")}</th>
                    <th>{t("common.modified")}</th>
                  </tr>
                </thead>
                <tbody>
                  {shown.map((f) => {
                    const dir = folderOf(f.relPath, scope);
                    return (
                      <tr
                        key={f.relPath}
                        className="row-click"
                        onClick={() => setPreview(f)}
                      >
                        <td>
                          <span className="flex items-center gap-2">
                            {f.kind === "image" ? (
                              // eslint-disable-next-line @next/next/no-img-element
                              <img
                                src={`${mediaUrl(f.relPath)}?v=${encodeURIComponent(f.mtime)}`}
                                alt=""
                                loading="lazy"
                                className="h-10 w-10 shrink-0 rounded-[var(--radius)] border border-[var(--border)] bg-[var(--bg-subtle)] object-cover"
                              />
                            ) : f.kind === "video" ? (
                              <VideoThumb
                                file={f}
                                className="h-10 w-14 shrink-0 rounded-[var(--radius)] border border-[var(--border)]"
                              />
                            ) : (
                              <KindIcon kind={f.kind} />
                            )}
                            <span className="flex min-w-0 flex-col">
                              <span className="truncate text-sm text-[var(--text)]">{f.name}</span>
                              {dir && (
                                <span className="truncate text-meta text-[var(--text-muted)]">{dir}</span>
                              )}
                            </span>
                          </span>
                        </td>
                        <td className="text-[var(--text-muted)]">
                          {formatBytes(f.size)}
                        </td>
                        <td className="text-[var(--text-muted)]">
                          {formatRelative(f.mtime)}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            )
          ) : files.length > 0 ? (
            // Lọc không ra gì KHÁC với thư mục rỗng: mời upload lúc người dùng
            // chỉ gõ nhầm từ khóa là trả lời sai câu hỏi.
            <EmptyState icon={SearchX} description={t("common.no-match")} />
          ) : (
            <EmptyState
              icon={FolderOpen}
              description={
                scope === "imports"
                  ? t("assetsPage.empty-imports")
                  : t("assetsPage.empty-outputs")
              }
              action={
                scope === "imports" ? (
                  <Button onClick={() => inputRef.current?.click()}>
                    <Upload size={15} strokeWidth={2} />
                    {t("assetsPage.upload")}
                  </Button>
                ) : undefined
              }
            />
          )}
        </Card>
      </div>

      {/* Modal dùng chung toàn app - trước đây trang này tự chế card xem trước
          nội tuyến: không đóng được bằng Esc, không có nút "Mở file", và nó đẩy
          bố cục trang xô xuống mỗi lần bấm một file */}
      <MediaPreviewModal file={preview} onClose={() => setPreview(null)} />
    </div>
  );
}
