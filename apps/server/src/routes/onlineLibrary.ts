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

/**
 * Nguồn có thật sự tải/phát được không? Internet Archive liệt kê cả item "mượn/khóa"
 * (302 → 401), Wikimedia thỉnh thoảng trả file đã xóa. Dò 1 byte đầu (theo redirect)
 * để KHÔNG hiện ra bài mà bấm ▶ Thử/Tải vào Project cũng hỏng - trước đây người dùng
 * thấy danh sách đầy đủ nhưng bài nào cũng im lặng.
 */
async function isPlayable(url: string): Promise<boolean> {
  try {
    const r = await fetch(url, {
      headers: { "User-Agent": "AIEVv2/2.0 (local-studio)", Range: "bytes=0-0" },
      redirect: "follow",
      signal: AbortSignal.timeout(6_000),
    });
    // Không đọc hết thân (file nhiều chục MB) - hủy ngay sau khi có header
    void r.body?.cancel().catch(() => undefined);
    if (r.status !== 200 && r.status !== 206) return false;
    const ct = (r.headers.get("content-type") ?? "").toLowerCase();
    return !ct.startsWith("text/") && !ct.includes("json");
  } catch {
    return false;
  }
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

  // 2. Internet Archive (mediatype:audio) - miễn phí, không cần API key, trả MP3 nghe & tải trực tiếp
  if ((category === "audio" || category === "sfx") && results.length < limit) {
    try {
      // -access-restricted-item: bỏ item mượn/khóa (tải về trả 401, không nghe thử được)
      const iaQuery = `${query} AND mediatype:audio AND format:"VBR MP3" AND -access-restricted-item:true`;
      const iaUrl = `https://archive.org/advancedsearch.php?q=${encodeURIComponent(
        iaQuery,
      )}&fl[]=identifier&fl[]=title&rows=${limit}&output=json`;
      const r = await fetch(iaUrl, {
        headers: { "User-Agent": "AIEVv2/2.0 (local-studio)" },
        signal: AbortSignal.timeout(8_000),
      });
      if (r.ok) {
        const json = (await r.json()) as {
          response?: { docs?: Array<{ identifier?: string; title?: string }> };
        };
        const docs = (json.response?.docs ?? []).slice(0, limit);
        const resolved = await Promise.all(
          docs.map(async (doc) => {
            if (!doc.identifier) return null;
            try {
              const metaRes = await fetch(
                `https://archive.org/metadata/${encodeURIComponent(doc.identifier)}/files`,
                {
                  headers: { "User-Agent": "AIEVv2/2.0 (local-studio)" },
                  signal: AbortSignal.timeout(5_000),
                },
              );
              if (!metaRes.ok) return null;
              const metaJson = (await metaRes.json()) as {
                result?: Array<{ name?: string; length?: string; format?: string }>;
              };
              const files = (metaJson.result ?? []).filter((f) => f.name?.toLowerCase().endsWith(".mp3"));
              // Ưu tiên bản "VBR MP3" gốc có độ dài; file .mp3 đầu tiên có thể là bản phụ
              const mp3 = files.find((f) => f.format === "VBR MP3" && f.length) ?? files[0];
              if (!mp3?.name) return null;
              const dlUrl = `https://archive.org/download/${encodeURIComponent(
                doc.identifier,
              )}/${mp3.name.split("/").map(encodeURIComponent).join("/")}`;
              const dur = mp3.length ? Number(mp3.length) : null;
              return {
                id: `ia-${doc.identifier}`,
                category,
                title: (typeof doc.title === "string" && doc.title) || doc.identifier,
                source: "Internet Archive",
                previewUrl: dlUrl,
                downloadUrl: dlUrl,
                ext: "mp3",
                durationSec: dur && Number.isFinite(dur) ? Math.round(dur) : null,
              } satisfies OnlineLibraryItem;
            } catch {
              return null;
            }
          }),
        );
        const found: OnlineLibraryItem[] = [];
        for (const x of resolved) if (x) found.push(x);
        const playable = await Promise.all(found.map((x) => isPlayable(x.previewUrl)));
        found.forEach((item, i) => {
          if (playable[i] && results.length < limit) results.push(item);
        });
      }
    } catch {
      // fallback to Wikimedia below
    }
  }

  // 3. Nguồn công khai thật không cần API key: Wikimedia Commons (Audio / Video / Image)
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
          const cleanUrl = info.url.split("?")[0].split("#")[0];
          const urlExt = cleanUrl.split(".").pop()?.toLowerCase() || (category === "audio" || category === "sfx" ? "ogg" : category === "video" ? "webm" : "jpg");
          if (!(await isPlayable(info.url))) continue;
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
