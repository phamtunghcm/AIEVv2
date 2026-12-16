import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import express, { Router } from "express";
import { paths, repoRoot } from "../config.js";
import { isVideoAssetExt, maybeCreateVideoProxy, proxyAbsFor } from "../proxy.js";
import { execFileCaptureAll } from "../util.js";

/**
 * GET /media/<relPath> - phát file tĩnh (video/audio seek được nhờ Range).
 * Chỉ phục vụ dưới whitelist: video-projects/, image-projects/, translate-video/,
 * assets/, outputs/, imports/, remotion-fonts/.
 * express.static (serve-static) tự chặn `..`/path traversal và hỗ trợ Range.
 */
const router = Router();

const whitelist: Record<string, string> = {
  "video-projects": paths.videoProjectsDir,
  "image-projects": paths.imageProjectsDir,
  // Dịch video: web UI xem trước và tải video đã ghép phụ đề từ
  // translate-video/<id>/output.mp4. Thiếu dòng này thì render xong nhưng
  // người dùng không xem được - đúng nghĩa tính năng chạy mà vô dụng.
  "translate-video": paths.translateVideoDir,
  assets: paths.assetsDir,
  outputs: paths.outputsDir,
  imports: paths.importsDir,
  // Font overlay (Inter VN) của composition Assemble - trình phát xem trước
  // trong trình chỉnh sửa nạp @font-face từ đây thay cho staticFile("fonts/...")
  // (engines/remotion/src/media.tsx). Thiếu thì phụ đề/highlight rơi về font
  // dự phòng và mất dấu tiếng Việt ngay trong bản xem trước.
  "remotion-fonts": paths.remotionFontsDir,
};

/** Đuôi file KHÔNG bao giờ được trình duyệt render như tài liệu same-origin */
const FORCE_DOWNLOAD_EXT = new Set([
  ".html",
  ".htm",
  ".shtml", // mime-types trả text/html
  ".xhtml",
  ".xht",
  ".xml",
  ".xsl",
  ".xslt",
  ".svgz",
]);

/**
 * Mở TRỰC TIẾP một file /media (gõ URL, bấm link) là nó thành tài liệu trong
 * origin của dashboard - nơi localStorage giữ token chính. Danh sách đuôi ở trên
 * không bao giờ đủ (rss/atom/mathml/rdf... đều là XML trình duyệt render được và
 * chạy được <script> theo namespace XHTML), nên mọi file đều kèm CSP sandbox:
 * không ảnh hưởng gì khi file được nạp làm ảnh/video/font/fetch, chỉ khóa script
 * khi nó bị render như một trang. Trừ PDF: trình xem PDF của Chrome bị chặn hẳn
 * dưới sandbox, mà PDF không chạy script trong origin trang.
 */
const SANDBOX_CSP = "default-src 'none'; style-src 'unsafe-inline'; sandbox";

const THUMB_DIR = path.join(repoRoot, ".runtime", "thumbs");
const THUMB_MAX_CONCURRENT = 3;
let thumbActive = 0;
const thumbWaiters: Array<() => void> = [];
const thumbInFlight = new Map<string, Promise<string | null>>();

function acquireThumbSlot(): Promise<void> {
  if (thumbActive < THUMB_MAX_CONCURRENT) {
    thumbActive += 1;
    return Promise.resolve();
  }
  return new Promise((resolve) => {
    thumbWaiters.push(() => {
      thumbActive += 1;
      resolve();
    });
  });
}

function releaseThumbSlot(): void {
  thumbActive = Math.max(0, thumbActive - 1);
  const next = thumbWaiters.shift();
  if (next) next();
}

function resolveWhitelistedAbs(relPath: string): string | null {
  const norm = path.posix.normalize(relPath.replace(/\\/g, "/")).replace(/^\/+/, "");
  if (!norm || norm.includes("..")) return null;
  const slash = norm.indexOf("/");
  if (slash <= 0) return null;
  const prefix = norm.slice(0, slash);
  const baseDir = whitelist[prefix];
  if (!baseDir) return null;
  const sub = norm.slice(slash + 1);
  if (!sub) return null;
  return path.join(baseDir, ...sub.split("/"));
}

async function ensureVideoThumb(relPath: string): Promise<string | null> {
  const abs = resolveWhitelistedAbs(relPath);
  if (!abs) return null;
  let st: fs.Stats;
  try {
    st = fs.statSync(abs);
  } catch {
    return null;
  }
  if (!st.isFile()) return null;

  const key = crypto
    .createHash("sha1")
    .update(`${relPath}:${st.mtimeMs}:${st.size}`)
    .digest("hex");
  const outAbs = path.join(THUMB_DIR, `${key}.jpg`);
  if (fs.existsSync(outAbs)) return outAbs;

  const pending = thumbInFlight.get(key);
  if (pending) return pending;

  const job = (async (): Promise<string | null> => {
    await acquireThumbSlot();
    try {
      if (fs.existsSync(outAbs)) return outAbs;
      fs.mkdirSync(THUMB_DIR, { recursive: true });
      const tmpAbs = `${outAbs}.${process.pid}.tmp.jpg`;
      const r = await execFileCaptureAll(
        "ffmpeg",
        ["-y", "-ss", "0.5", "-i", abs, "-vframes", "1", "-vf", "scale=400:-2", "-q:v", "6", tmpAbs],
        { timeoutMs: 30_000 },
      );
      if (r.code === 0 && fs.existsSync(tmpAbs) && fs.statSync(tmpAbs).size > 200) {
        fs.renameSync(tmpAbs, outAbs);
        return outAbs;
      }
      try {
        fs.rmSync(tmpAbs, { force: true });
      } catch {
        /* ignore */
      }
      return null;
    } finally {
      releaseThumbSlot();
      thumbInFlight.delete(key);
    }
  })();

  thumbInFlight.set(key, job);
  return job;
}

// GET /media/_thumb?path=<relPath> — trích & cache thumbnail JPEG (400px) cho video
router.get("/_thumb", async (req, res) => {
  const rel = typeof req.query.path === "string" ? req.query.path.trim() : "";
  if (!rel) {
    res.status(400).end();
    return;
  }
  const thumbAbs = await ensureVideoThumb(rel);
  if (!thumbAbs) {
    res.status(404).end();
    return;
  }
  res.setHeader("Content-Type", "image/jpeg");
  res.setHeader("Cache-Control", "public, max-age=86400");
  res.setHeader("X-Content-Type-Options", "nosniff");
  res.send(fs.readFileSync(thumbAbs));
});

for (const [prefix, dir] of Object.entries(whitelist)) {
  if (prefix === "video-projects") {
    router.use(`/${prefix}`, (req, res, next) => {
      if (req.method !== "GET" || req.query.proxy !== "1") {
        next();
        return;
      }
      const sub = path.posix.normalize(req.path.replace(/\\/g, "/")).replace(/^\/+/, "");
      const slash = sub.indexOf("/");
      if (slash <= 0 || sub.includes("..")) {
        next();
        return;
      }
      const projectId = sub.slice(0, slash);
      const relFromProject = sub.slice(slash + 1);
      if (!isVideoAssetExt(relFromProject)) {
        next();
        return;
      }
      const proxyAbs = proxyAbsFor(projectId, relFromProject);
      if (fs.existsSync(proxyAbs)) {
        res.setHeader("X-Content-Type-Options", "nosniff");
        res.setHeader("Content-Security-Policy", SANDBOX_CSP);
        res.sendFile(proxyAbs, (err) => {
          if (err && !res.headersSent) next();
        });
        return;
      }
      const origAbs = path.join(paths.videoProjectsDir, projectId, ...relFromProject.split("/"));
      if (fs.existsSync(origAbs)) {
        maybeCreateVideoProxy(projectId, relFromProject, origAbs);
      }
      next();
    });
  }
  router.use(
    `/${prefix}`,
    express.static(dir, {
      dotfiles: "deny",
      index: false,
      fallthrough: true,
      setHeaders: (res, filePath) => {
        // Không cho trình duyệt tự đoán kiểu file (MIME sniffing → XSS)
        res.setHeader("X-Content-Type-Options", "nosniff");
        const ext = path.extname(filePath).toLowerCase();
        if (FORCE_DOWNLOAD_EXT.has(ext)) {
          // index.html của composition, XML… - tải về, không chạy như trang web
          res.setHeader("Content-Type", "application/octet-stream");
          res.setHeader("Content-Disposition", "attachment");
        }
        // SVG vẫn phải hiển thị được trong <img> (logo Style Design) nên giữ
        // đúng MIME - CSP này khóa script/nhúng khi bị mở trực tiếp.
        if (ext !== ".pdf") res.setHeader("Content-Security-Policy", SANDBOX_CSP);
      },
    }),
  );
}

// Ngoài whitelist hoặc file không tồn tại → 404 chuẩn { error }
router.use((_req, res) => {
  res.status(404).json({ error: { code: "MEDIA_NOT_FOUND", message: "Không tìm thấy file" } });
});

export default router;
