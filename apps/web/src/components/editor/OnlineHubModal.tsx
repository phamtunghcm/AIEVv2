"use client";

import { AlertTriangle, Download, Flame, Globe, Loader2, Pause, Play, Search } from "lucide-react";
import { useEffect, useState } from "react";
import { Banner } from "@/components/Banner";
import { Button } from "@/components/Button";
import { Modal } from "@/components/Modal";
import { useAudioPreview } from "./useAudioPreview";
import {
  downloadCrawlVideo,
  downloadOnlineLibraryItem,
  getCrawlStatus,
  searchCrawlVideos,
  searchOnlineLibrary,
  type CrawlStatus,
  type CrawlVideoItem,
  type OnlineLibraryItem,
} from "@/lib/api";

export function OnlineHubModal({
  open,
  onClose,
  projectId,
  initialTab = "crawl",
  initialCategory = "audio",
  onAssetDownloaded,
}: {
  open: boolean;
  onClose: () => void;
  projectId: string;
  initialTab?: "crawl" | "library";
  initialCategory?: "audio" | "sfx" | "video" | "image";
  onAssetDownloaded: (relPath: string, fileName: string) => void;
}) {
  const [tab, setTab] = useState<"crawl" | "library">(initialTab);

  // Crawl state
  const [crawlStatus, setCrawlStatus] = useState<CrawlStatus | null>(null);
  const [platform, setPlatform] = useState("youtube");
  const [crawlQuery, setCrawlQuery] = useState("");
  const [crawlLimit, setCrawlLimit] = useState(10);
  const [useCookies, setUseCookies] = useState(false);
  const [crawlBusy, setCrawlBusy] = useState(false);
  const [crawlError, setCrawlError] = useState<string | null>(null);
  const [crawlItems, setCrawlItems] = useState<CrawlVideoItem[]>([]);
  const [downloadingId, setDownloadingId] = useState<string | null>(null);

  // Library state
  const [libCat, setLibCat] = useState<"audio" | "sfx" | "video" | "image">(initialCategory);
  const [libQuery, setLibQuery] = useState("piano");
  const [libLimit, setLibLimit] = useState(10);
  const [libBusy, setLibBusy] = useState(false);
  const [libError, setLibError] = useState<string | null>(null);
  const [libItems, setLibItems] = useState<OnlineLibraryItem[]>([]);
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  // Nhạc/SFX nghe thử qua hook chung (trạng thái + lỗi rõ ràng); video/ảnh vẫn xem ở khung bên dưới
  const audioPreview = useAudioPreview();

  const [notice, setNotice] = useState<string | null>(null);

  useEffect(() => {
    if (open) {
      setNotice(null);
      setTab(initialTab);
      setLibCat(initialCategory);
      getCrawlStatus().then(setCrawlStatus).catch(() => {});
    } else {
      setPreviewUrl(null);
      audioPreview.stop();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps -- stop ổn định; chỉ chạy theo open/tab
  }, [open, initialTab, initialCategory]);

  const runCrawlSearch = async () => {
    if (!crawlQuery.trim() || crawlBusy) return;
    setCrawlBusy(true);
    setCrawlError(null);
    setNotice(null);
    try {
      const res = await searchCrawlVideos({
        platform,
        query: crawlQuery.trim(),
        limit: crawlLimit,
        useBrowserCookies: useCookies,
      });
      setCrawlItems(res.items);
      if (res.items.length === 0) {
        setNotice("Không tìm thấy video phù hợp.");
      }
    } catch (err) {
      setCrawlError(err instanceof Error ? err.message : String(err));
    } finally {
      setCrawlBusy(false);
    }
  };

  const runCrawlDownload = async (item: CrawlVideoItem) => {
    setDownloadingId(item.id);
    setCrawlError(null);
    try {
      const res = await downloadCrawlVideo({
        url: item.url,
        projectId,
        useBrowserCookies: useCookies,
      });
      setNotice(`Đã tải thật vào dự án: ${res.relPath}`);
      onAssetDownloaded(res.relPath, res.fileName);
    } catch (err) {
      setCrawlError(err instanceof Error ? err.message : String(err));
    } finally {
      setDownloadingId(null);
    }
  };

  const runLibSearch = async () => {
    audioPreview.stop(); // kết quả mới - bài đang nghe thử không còn trong danh sách
    if (!libQuery.trim() || libBusy) return;
    setLibBusy(true);
    setLibError(null);
    setNotice(null);
    try {
      const res = await searchOnlineLibrary({
        category: libCat,
        query: libQuery.trim(),
        limit: libLimit,
      });
      setLibItems(res.items);
      if (res.items.length === 0) {
        setNotice("Không tìm thấy tài nguyên phù hợp — thử từ khóa tiếng Anh (vd: piano, whoosh, nature).");
      }
    } catch (err) {
      setLibError(err instanceof Error ? err.message : String(err));
    } finally {
      setLibBusy(false);
    }
  };

  const runLibDownload = async (item: OnlineLibraryItem) => {
    setDownloadingId(item.id);
    setLibError(null);
    try {
      const res = await downloadOnlineLibraryItem({
        downloadUrl: item.downloadUrl,
        title: item.title,
        category: item.category,
        ext: item.ext,
        projectId,
      });
      setNotice(`Đã tải thật vào dự án: ${res.relPath}`);
      onAssetDownloaded(res.relPath, res.fileName);
    } catch (err) {
      setLibError(err instanceof Error ? err.message : String(err));
    } finally {
      setDownloadingId(null);
    }
  };

  return (
    <Modal
      title="ViralCrawl & Kho Tài Nguyên Online (Chạy thật)"
      open={open}
      onClose={onClose}
      wide
      footer={
        <Button variant="secondary" onClick={onClose}>
          Đóng
        </Button>
      }
    >
      <div className="flex flex-col gap-3">
        <div className="flex gap-2 border-b border-[var(--border)] pb-2">
          <Button
            variant={tab === "crawl" ? "primary" : "secondary"}
            onClick={() => setTab("crawl")}
          >
            <Flame size={14} />
            Cào Video Đa Nền Tảng (yt-dlp{crawlStatus?.version ? ` ${crawlStatus.version}` : ""})
          </Button>
          <Button
            variant={tab === "library" ? "primary" : "secondary"}
            onClick={() => setTab("library")}
          >
            <Globe size={14} />
            Tìm Library Online (Nhạc · SFX · B-roll · Ảnh)
          </Button>
        </div>

        {notice && <Banner tone="success" message={notice} />}

        {tab === "crawl" ? (
          <div className="flex flex-col gap-3">
            <div className="grid grid-cols-3 gap-2 sm:grid-cols-6">
              {(crawlStatus?.platforms ?? [
                { id: "youtube", name: "YouTube", searchSupported: true, urlSupported: true },
                { id: "bilibili", name: "Bilibili", searchSupported: true, urlSupported: true },
                { id: "tiktok", name: "TikTok", searchSupported: false, urlSupported: true },
                { id: "douyin", name: "Douyin", searchSupported: false, urlSupported: true, needsCookie: true },
                { id: "xiaohongshu", name: "Xiaohongshu", searchSupported: false, urlSupported: true, needsCookie: true },
                { id: "facebook", name: "Facebook", searchSupported: false, urlSupported: true, needsCookie: true },
              ]).map((p) => (
                <button
                  key={p.id}
                  type="button"
                  onClick={() => setPlatform(p.id)}
                  className={`rounded-[var(--radius-sm)] border p-2 text-left text-xs transition ${
                    platform === p.id
                      ? "border-[var(--primary)] bg-[var(--primary-soft)] font-semibold text-[var(--primary)]"
                      : "border-[var(--border)] bg-[var(--bg-subtle)] text-[var(--text-muted)] hover:text-[var(--text)]"
                  }`}
                >
                  <div>{p.name}</div>
                  <div className="opacity-75">
                    {p.searchSupported ? "Từ khóa + Link" : "Dán Link"}
                  </div>
                </button>
              ))}
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <input
                className="input flex-1"
                value={crawlQuery}
                onChange={(e) => setCrawlQuery(e.target.value)}
                placeholder={
                  platform === "youtube" || platform === "bilibili"
                    ? "Nhập từ khóa hoặc dán URL video..."
                    : "Dán link video (TikTok / Douyin / Xiaohongshu / Facebook)..."
                }
                onKeyDown={(e) => {
                  if (e.key === "Enter") void runCrawlSearch();
                }}
              />
              <select
                className="input w-28"
                value={crawlLimit}
                onChange={(e) => setCrawlLimit(Number(e.target.value))}
              >
                <option value={5}>5 kết quả</option>
                <option value={10}>10 kết quả</option>
                <option value={15}>15 kết quả</option>
              </select>
              <Button disabled={crawlBusy || !crawlQuery.trim()} onClick={() => void runCrawlSearch()}>
                <Search size={14} />
                {crawlBusy ? "Đang cào..." : "Bắt đầu cào"}
              </Button>
            </div>

            <label className="flex items-center gap-2 text-meta text-[var(--text-muted)]">
              <input
                type="checkbox"
                checked={useCookies}
                onChange={(e) => setUseCookies(e.target.checked)}
              />
              Dùng Cookie Chrome đã đăng nhập (cần khi tải Douyin / Xiaohongshu / Facebook)
            </label>

            {crawlError && <Banner tone="danger" message={crawlError} />}

            <div className="flex max-h-72 flex-col gap-2 overflow-y-auto">
              {crawlItems.map((it) => (
                <div
                  key={it.id}
                  className="flex items-center justify-between gap-3 rounded-[var(--radius-sm)] border border-[var(--border)] bg-[var(--bg-subtle)] p-2.5"
                >
                  <div className="min-w-0 flex-1">
                    <div className="truncate text-sm font-medium">{it.title}</div>
                    <div className="text-meta text-[var(--text-muted)]">
                      {it.uploader || it.platform}
                      {it.duration ? ` · ${Math.round(it.duration)}s` : ""}
                      {it.viewCount ? ` · ${it.viewCount.toLocaleString()} views` : ""}
                    </div>
                  </div>
                  <Button
                    variant="secondary"
                    disabled={downloadingId === it.id}
                    onClick={() => void runCrawlDownload(it)}
                  >
                    <Download size={14} />
                    {downloadingId === it.id ? "Đang tải..." : "Tải vào Project"}
                  </Button>
                </div>
              ))}
            </div>
          </div>
        ) : (
          <div className="flex flex-col gap-3">
            <div className="flex flex-wrap gap-1.5">
              {(
                [
                  ["audio", "🎵 Nhạc nền"],
                  ["sfx", "⚡ SFX"],
                  ["video", "🎬 Video B-roll"],
                  ["image", "🖼️ Ảnh / Logo"],
                ] as const
              ).map(([k, label]) => (
                <button
                  key={k}
                  type="button"
                  onClick={() => setLibCat(k)}
                  className={`rounded-full border px-3 py-1 text-xs font-medium ${
                    libCat === k
                      ? "border-[var(--primary)] bg-[var(--primary-soft)] text-[var(--primary)]"
                      : "border-[var(--border)] bg-[var(--bg-subtle)] text-[var(--text-muted)]"
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <input
                className="input flex-1"
                value={libQuery}
                onChange={(e) => setLibQuery(e.target.value)}
                placeholder="Nhập chủ đề (vd: piano, whoosh, nature, office)..."
                onKeyDown={(e) => {
                  if (e.key === "Enter") void runLibSearch();
                }}
              />
              <select
                className="input w-28"
                value={libLimit}
                onChange={(e) => setLibLimit(Number(e.target.value))}
              >
                <option value={5}>5 kết quả</option>
                <option value={10}>10 kết quả</option>
                <option value={15}>15 kết quả</option>
              </select>
              <Button disabled={libBusy || !libQuery.trim()} onClick={() => void runLibSearch()}>
                <Search size={14} />
                {libBusy ? "Đang tìm..." : "Tìm thật"}
              </Button>
            </div>

            {libError && <Banner tone="danger" message={libError} />}

            {audioPreview.status === "error" && audioPreview.error && (
              <Banner tone="danger" message={audioPreview.error} />
            )}

            {previewUrl && libCat !== "audio" && libCat !== "sfx" && (
              <div className="rounded-[var(--radius-sm)] border border-[var(--border)] bg-[var(--bg-subtle)] p-2">
                {libCat === "video" ? (
                  <video src={previewUrl} controls autoPlay className="max-h-40 w-full rounded" />
                ) : (
                  <img src={previewUrl} alt="Preview" className="max-h-40 rounded object-contain" />
                )}
              </div>
            )}

            <div className="flex max-h-64 flex-col gap-2 overflow-y-auto">
              {libItems.map((it) => (
                <div
                  key={it.id}
                  className="flex items-center justify-between gap-3 rounded-[var(--radius-sm)] border border-[var(--border)] bg-[var(--bg-subtle)] p-2.5"
                >
                  <div className="min-w-0 flex-1">
                    <div className="truncate text-sm font-medium">{it.title}</div>
                    <div className="text-meta text-[var(--text-muted)]">
                      {it.source} · .{it.ext}
                    </div>
                  </div>
                  <div className="flex shrink-0 gap-1.5">
                    {(() => {
                      const isAudio = libCat === "audio" || libCat === "sfx";
                      const state = isAudio && audioPreview.activeKey === it.id ? audioPreview.status : "idle";
                      return (
                        <Button
                          variant="secondary"
                          aria-pressed={state === "playing" || state === "loading"}
                          onClick={() =>
                            isAudio ? audioPreview.toggle(it.id, it.previewUrl) : setPreviewUrl(it.previewUrl)
                          }
                        >
                          {state === "loading" ? (
                            <Loader2 size={14} className="animate-spin" />
                          ) : state === "playing" ? (
                            <Pause size={14} />
                          ) : state === "error" ? (
                            <AlertTriangle size={14} />
                          ) : (
                            <Play size={14} />
                          )}
                          {state === "playing" ? "Dừng" : state === "loading" ? "Đang tải..." : "Thử"}
                        </Button>
                      );
                    })()}
                    <Button
                      disabled={downloadingId === it.id}
                      onClick={() => void runLibDownload(it)}
                    >
                      <Download size={14} />
                      {downloadingId === it.id ? "Đang tải..." : "Tải vào Project"}
                    </Button>
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}
      </div>
    </Modal>
  );
}
