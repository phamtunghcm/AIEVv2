import fs from "node:fs";
import path from "node:path";
import { Router } from "express";
import { paths, repoRoot } from "../config.js";
import { HttpError, ensureDir, toKebabAscii } from "../util.js";

const router = Router();

export interface OnlineLibraryItem {
  id: string;
  category: "audio" | "sfx" | "video" | "image";
  title: string;
  source: string;
  previewUrl: string;
  downloadUrl: string;
  ext: string;
  durationSec: number | null;
}

function sanitizeFileName(raw: string, ext: string): string {
  const base = toKebabAscii(raw).slice(0, 48) || `asset-${Date.now()}`;
  return `${base}.${ext.replace(/^\./, "")}`;
}

// POST /api/online-library/search - { category, query, limit }
// Tìm thật từ Internet Archive / Wikimedia Commons (không cần key) + Pixabay/Pexels (nếu có key trong .env)
router.post("/search", async (req, res) => {
  const body = (req.body ?? {}) as Record<string, unknown>;
  const category =
    typeof body.category === "string" && ["audio", "sfx", "video", "image"].includes(body.category)
      ? (body.category as "audio" | "sfx" | "video" | "image")
      : "audio";
  const query = typeof body.query === "string" ? body.query.trim() : "";
  const limit = Math.min(20, Math.max(1, Number(body.limit) || 10));

  if (!query) {
    throw new HttpError(400, "MISSING_QUERY", "Nhập chủ đề/từ khóa cần tìm");
  }

  const results: OnlineLibraryItem[] = [];

  // 1. Nếu user có PEXELS_API_KEY trong .env và tìm video/image
  const pexelsKey = process.env.PEXELS_API_KEY?.trim();
  if (pexelsKey && (category === "video" || category === "image")) {
    try {
      const endpoint =
        category === "video"
          ? `https://api.pexels.com/videos/search?query=${encodeURIComponent(query)}&per_page=${limit}`
          : `https://api.pexels.com/v1/search?query=${encodeURIComponent(query)}&per_page=${limit}`;
      const r = await fetch(endpoint, { headers: { Authorization: pexelsKey } });
      if (r.ok) {
        const data = (await r.json()) as Record<string, unknown>;
        if (category === "video" && Array.isArray(data.videos)) {
          for (const v of data.videos as Array<Record<string, unknown>>) {
            const files = Array.isArray(v.video_files) ? (v.video_files as Array<Record<string, unknown>>) : [];
            const hd = files.find((f) => f.quality === "hd") || files[0];
            if (!hd || typeof hd.link !== "string") continue;
            results.push({
              id: `pexels-v-${v.id}`,
              category: "video",
              title: typeof v.url === "string" ? v.url.split("/").filter(Boolean).pop() || query : `Pexels #${v.id}`,
              source: "Pexels API",
              previewUrl: hd.link,
              downloadUrl: hd.link,
              ext: "mp4",
              durationSec: typeof v.duration === "number" ? v.duration : null,
            });
          }
        } else if (category === "image" && Array.isArray(data.photos)) {
          for (const p of data.photos as Array<Record<string, unknown>>) {
            const src = (p.src ?? {}) as Record<string, unknown>;
            const link = typeof src.large2x === "string" ? src.large2x : typeof src.original === "string" ? src.original : "";
            if (!link) continue;
            results.push({
              id: `pexels-i-${p.id}`,
              category: "image",
              title: typeof p.alt === "string" && p.alt ? p.alt : `Pexels Photo #${p.id}`,
              source: "Pexels API",
              previewUrl: link,
              downloadUrl: link,
              ext: "jpg",
              durationSec: null,
            });
          }
        }
      }
    } catch {
      // fallback to Wikimedia/Archive below
    }
  }

  // 2. Nguồn công khai thật không cần API key: Wikimedia Commons (Audio / Video / Image)
  if (results.length < limit) {
    try {
      const mimeFilter =
        category === "audio" || category === "sfx"
          ? "filetype:audio"
          : category === "video"
            ? "filetype:video"
            : "filetype:bitmap";
      const searchQ = `${query} ${mimeFilter}`;
      const apiUrl = `https://commons.wikimedia.org/w/api.php?action=query&generator=search&gsrnamespace=6&gsrsearch=${encodeURIComponent(
        searchQ,
      )}&gsrlimit=${limit}&prop=imageinfo&iiprop=url|mime|size&format=json&origin=*`;
      const r = await fetch(apiUrl, { headers: { "User-Agent": "AIEVv2/2.0 (local-studio)" } });
      if (r.ok) {
        const json = (await r.json()) as {
          query?: { pages?: Record<string, { pageid: number; title: string; imageinfo?: Array<{ url: string; mime?: string }> }> };
        };
        const pages = Object.values(json.query?.pages ?? {});
        for (const p of pages) {
          const info = p.imageinfo?.[0];
          if (!info?.url) continue;
          const cleanTitle = p.title.replace(/^File:/i, "").replace(/\.[^.]+$/, "");
          const urlExt = info.url.split(".").pop()?.split("?")[0]?.toLowerCase() || (category === "audio" || category === "sfx" ? "ogg" : category === "video" ? "webm" : "jpg");
          results.push({
            id: `wm-${p.pageid}`,
            category,
            title: cleanTitle,
            source: "Wikimedia Commons (CC)",
            previewUrl: info.url,
            downloadUrl: info.url,
            ext: urlExt,
            durationSec: null,
          });
          if (results.length >= limit) break;
        }
      }
    } catch {
      // ignore network error
    }
  }

  res.json({ category, query, count: results.length, items: results.slice(0, limit) });
});

// POST /api/online-library/download - { downloadUrl, title, category, ext, projectId? }
router.post("/download", async (req, res) => {
  const body = (req.body ?? {}) as Record<string, unknown>;
  const downloadUrl = typeof body.downloadUrl === "string" ? body.downloadUrl.trim() : "";
  const title = typeof body.title === "string" ? body.title.trim() : "media";
  const category = typeof body.category === "string" ? body.category : "audio";
  const ext = typeof body.ext === "string" ? body.ext : "mp3";
  const projectId = typeof body.projectId === "string" ? body.projectId.trim() : "";

  if (!/^https?:\/\//i.test(downloadUrl)) {
    throw new HttpError(400, "INVALID_URL", "URL tải về không hợp lệ");
  }

  const destDir = projectId
    ? path.join(paths.videoProjectsDir, projectId, "assets")
    : category === "sfx"
      ? path.join(repoRoot, "assets", "sfx")
      : path.join(repoRoot, "assets", "music");
  ensureDir(destDir);

  const fileName = sanitizeFileName(title, ext);
  const fullPath = path.join(destDir, fileName);

  const r = await fetch(downloadUrl, { headers: { "User-Agent": "AIEVv2/2.0 (local-studio)" } });
  if (!r.ok) {
    throw new HttpError(502, "DOWNLOAD_FAILED", `Không tải được file (HTTP ${r.status})`);
  }
  const buf = Buffer.from(await r.arrayBuffer());
  fs.writeFileSync(fullPath, buf);

  res.json({
    ok: true,
    fileName,
    relPath: projectId ? `assets/${fileName}` : path.relative(repoRoot, fullPath),
    sizeBytes: buf.length,
    projectId: projectId || null,
  });
});

export default router;
