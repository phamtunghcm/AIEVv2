import { execFile } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { promisify } from "node:util";
import { Router } from "express";
import { paths, repoRoot } from "../config.js";
import { HttpError, ensureDir } from "../util.js";

const execFileAsync = promisify(execFile);
const router = Router();

export function resolveYtDlpBin(): string | null {
  const candidates = [
    path.join(repoRoot, ".runtime", "edge-tts-venv", "bin", "yt-dlp"),
    path.join(repoRoot, ".runtime", "bin", "yt-dlp"),
    "/opt/homebrew/bin/yt-dlp",
    "/usr/local/bin/yt-dlp",
    "yt-dlp",
  ];
  for (const c of candidates) {
    if (c === "yt-dlp" || fs.existsSync(c)) return c;
  }
  return null;
}

export interface CrawlVideoItem {
  id: string;
  platform: string;
  title: string;
  url: string;
  duration: number | null;
  viewCount: number | null;
  uploader: string | null;
  thumbnail: string | null;
}

function isHttpUrl(v: string): boolean {
  return /^https?:\/\//i.test(v.trim());
}

function detectPlatformFromUrl(url: string): string {
  const u = url.toLowerCase();
  if (u.includes("youtube.com") || u.includes("youtu.be")) return "youtube";
  if (u.includes("tiktok.com")) return "tiktok";
  if (u.includes("douyin.com")) return "douyin";
  if (u.includes("bilibili.com")) return "bilibili";
  if (u.includes("xiaohongshu.com") || u.includes("xhslink.com")) return "xiaohongshu";
  if (u.includes("weibo.com")) return "weibo";
  if (u.includes("facebook.com") || u.includes("fb.watch")) return "facebook";
  return "web";
}

// GET /api/crawl/status
router.get("/status", async (_req, res) => {
  const bin = resolveYtDlpBin();
  let version: string | null = null;
  if (bin) {
    try {
      const { stdout } = await execFileAsync(bin, ["--version"], { timeout: 5000 });
      version = stdout.trim();
    } catch {
      version = null;
    }
  }
  res.json({
    ytDlpAvailable: Boolean(version),
    version,
    platforms: [
      { id: "youtube", name: "YouTube", searchSupported: true, urlSupported: true },
      { id: "bilibili", name: "Bilibili", searchSupported: true, urlSupported: true },
      { id: "tiktok", name: "TikTok", searchSupported: false, urlSupported: true },
      { id: "douyin", name: "Douyin", searchSupported: false, urlSupported: true, needsCookie: true },
      { id: "xiaohongshu", name: "Xiaohongshu", searchSupported: false, urlSupported: true, needsCookie: true },
      { id: "facebook", name: "Facebook", searchSupported: false, urlSupported: true, needsCookie: true },
    ],
  });
});

// POST /api/crawl/search - { platform, query, limit, useBrowserCookies }
router.post("/search", async (req, res) => {
  const bin = resolveYtDlpBin();
  if (!bin) {
    throw new HttpError(503, "YTDLP_MISSING", "Chưa cài yt-dlp trên server");
  }

  const body = (req.body ?? {}) as Record<string, unknown>;
  const platform = typeof body.platform === "string" ? body.platform.trim().toLowerCase() : "youtube";
  const query = typeof body.query === "string" ? body.query.trim() : "";
  const limit = Math.min(20, Math.max(1, Number(body.limit) || 10));
  const useCookies = Boolean(body.useBrowserCookies);

  if (!query) {
    throw new HttpError(400, "MISSING_QUERY", "Nhập từ khóa tìm kiếm hoặc dán URL video");
  }

  let targetArg = query;
  let resolvedPlatform = platform;

  if (isHttpUrl(query)) {
    targetArg = query;
    resolvedPlatform = detectPlatformFromUrl(query);
  } else if (platform === "youtube") {
    targetArg = `ytsearch${limit}:${query}`;
  } else if (platform === "bilibili") {
    targetArg = `bilisearch${limit}:${query}`;
  } else {
    throw new HttpError(
      400,
      "SEARCH_REQUIRES_URL",
      `Nền tảng "${platform}" không hỗ trợ tìm theo từ khóa trực tiếp qua yt-dlp; hãy dán link video cụ thể (kèm bật Cookie Chrome nếu cần).`,
    );
  }

  const args = [
    "--dump-json",
    "--flat-playlist",
    "--no-warnings",
    "--ignore-errors",
    ...(useCookies ? ["--cookies-from-browser", "chrome"] : []),
    targetArg,
  ];

  try {
    const { stdout } = await execFileAsync(bin, args, {
      timeout: 45_000,
      maxBuffer: 15 * 1024 * 1024,
    });
    const items: CrawlVideoItem[] = [];
    for (const line of stdout.split(/\r?\n/)) {
      const trimmed = line.trim();
      if (!trimmed.startsWith("{")) continue;
      try {
        const j = JSON.parse(trimmed) as Record<string, unknown>;
        const id = String(j.id ?? "");
        const rawUrl =
          (typeof j.webpage_url === "string" && j.webpage_url) ||
          (typeof j.url === "string" && j.url.startsWith("http") ? j.url : "") ||
          (resolvedPlatform === "youtube" && id ? `https://www.youtube.com/watch?v=${id}` : "");
        if (!rawUrl) continue;
        items.push({
          id: id || rawUrl,
          platform: resolvedPlatform,
          title: typeof j.title === "string" ? j.title : "Video không tiêu đề",
          url: rawUrl,
          duration: typeof j.duration === "number" ? j.duration : null,
          viewCount: typeof j.view_count === "number" ? j.view_count : null,
          uploader:
            (typeof j.uploader === "string" && j.uploader) ||
            (typeof j.channel === "string" && j.channel) ||
            null,
          thumbnail: typeof j.thumbnail === "string" ? j.thumbnail : null,
        });
      } catch {
        // skip malformed json line
      }
    }
    res.json({ platform: resolvedPlatform, count: items.length, items: items.slice(0, limit) });
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    throw new HttpError(502, "CRAWL_FAILED", `Không lấy được dữ liệu từ ${resolvedPlatform}: ${msg.slice(0, 240)}`);
  }
});

// POST /api/crawl/download - { url, projectId?, useBrowserCookies? }
router.post("/download", async (req, res) => {
  const bin = resolveYtDlpBin();
  if (!bin) {
    throw new HttpError(503, "YTDLP_MISSING", "Chưa cài yt-dlp trên server");
  }

  const body = (req.body ?? {}) as Record<string, unknown>;
  const url = typeof body.url === "string" ? body.url.trim() : "";
  const projectId = typeof body.projectId === "string" ? body.projectId.trim() : "";
  const useCookies = Boolean(body.useBrowserCookies);

  if (!isHttpUrl(url)) {
    throw new HttpError(400, "INVALID_URL", "URL video không hợp lệ");
  }

  const destDir = projectId
    ? path.join(paths.videoProjectsDir, projectId, "assets")
    : path.join(repoRoot, "imports");
  ensureDir(destDir);

  const outputTpl = path.join(destDir, "%(title).50s-%(id)s.%(ext)s");
  const ffmpegBinDir = path.join(repoRoot, ".runtime", "bin");
  const args = [
    "-f",
    "bv*[ext=mp4]+ba[ext=m4a]/b[ext=mp4]/b",
    "--merge-output-format",
    "mp4",
    "--no-playlist",
    "--no-warnings",
    "--print",
    "after_move:filepath",
    ...(fs.existsSync(path.join(ffmpegBinDir, "ffmpeg")) ? ["--ffmpeg-location", ffmpegBinDir] : []),
    ...(useCookies ? ["--cookies-from-browser", "chrome"] : []),
    "-o",
    outputTpl,
    url,
  ];

  try {
    const { stdout } = await execFileAsync(bin, args, {
      timeout: 120_000,
      maxBuffer: 10 * 1024 * 1024,
    });
    const lines = stdout
      .split(/\r?\n/)
      .map((l) => l.trim())
      .filter(Boolean);
    const savedPath = lines[lines.length - 1];
    if (!savedPath || !fs.existsSync(savedPath)) {
      throw new Error("Không tìm thấy file sau khi tải");
    }
    const stat = fs.statSync(savedPath);
    const fileName = path.basename(savedPath);
    const relPath = projectId ? `assets/${fileName}` : `imports/${fileName}`;
    res.json({
      ok: true,
      fileName,
      relPath,
      sizeBytes: stat.size,
      projectId: projectId || null,
    });
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    throw new HttpError(502, "DOWNLOAD_FAILED", `Tải video thất bại: ${msg.slice(0, 260)}`);
  }
});

export default router;
