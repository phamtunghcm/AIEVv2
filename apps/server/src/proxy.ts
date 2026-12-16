import fs from "node:fs";
import path from "node:path";
import { paths } from "./config.js";
import { ffmpegSafeArgs } from "./ffmpegSafe.js";
import { probeVideo } from "./reframe.js";
import { ensureDir, execFileCaptureAll } from "./util.js";

const VIDEO_EXTS = new Set([".mp4", ".mov", ".mkv", ".webm", ".m4v", ".avi"]);
const PROXY_MIN_DIM = 1920; // Tạo proxy khi > 1080p (VD: 4K 2160x3840 hoặc 3840x2160)
const PROXY_MIN_BYTES = 150 * 1024 * 1024; // Hoặc file > 150MB

const inFlight = new Set<string>();
const queue: Array<() => Promise<void>> = [];
let running = 0;

function pump(): void {
  while (running < 1 && queue.length > 0) {
    const job = queue.shift();
    if (!job) break;
    running += 1;
    void job().finally(() => {
      running = Math.max(0, running - 1);
      pump();
    });
  }
}

export function isVideoAssetExt(relOrName: string): boolean {
  return VIDEO_EXTS.has(path.extname(relOrName).toLowerCase());
}

/** Đường dẫn tuyệt đối file proxy 720p cho một asset trong project. */
export function proxyAbsFor(projectId: string, relFromProject: string): string {
  const norm = path.posix.normalize(relFromProject.replace(/\\/g, "/")).replace(/^\/+/, "");
  const flat = norm.replace(/\//g, "__");
  return path.join(paths.videoProjectsDir, projectId, ".proxy", `${flat}.mp4`);
}

/**
 * Tạo bản proxy 720p chạy nền cho video 4K hoặc dung lượng lớn (> 150MB)
 * để PreviewPlayer trên trình duyệt scrub mượt, không đơ tab.
 * Final render vẫn đọc file gốc từ đĩa (không qua proxy).
 */
export function maybeCreateVideoProxy(
  projectId: string,
  relFromProject: string,
  absPath: string,
): void {
  if (!isVideoAssetExt(relFromProject)) return;
  const key = `${projectId}:${relFromProject}`;
  if (inFlight.has(key)) return;
  const dstAbs = proxyAbsFor(projectId, relFromProject);
  if (fs.existsSync(dstAbs)) return;

  inFlight.add(key);
  queue.push(async () => {
    try {
      if (!fs.existsSync(absPath) || fs.existsSync(dstAbs)) return;
      const st = fs.statSync(absPath);
      const probe = await probeVideo(absPath).catch(() => null);
      const maxDim = probe ? Math.max(probe.width, probe.height) : 0;
      if (maxDim <= PROXY_MIN_DIM && st.size <= PROXY_MIN_BYTES) return;

      ensureDir(path.dirname(dstAbs));
      const tmpAbs = `${dstAbs}.tmp.mp4`;
      const scaleFilter =
        probe && probe.height > probe.width
          ? "scale=720:-2"
          : "scale=-2:720";

      const args = ffmpegSafeArgs([
        "-y",
        "-i",
        absPath,
        "-vf",
        scaleFilter,
        "-c:v",
        "libx264",
        "-preset",
        "ultrafast",
        "-crf",
        "26",
        "-g",
        "30",
        "-pix_fmt",
        "yuv420p",
        "-movflags",
        "+faststart",
        "-c:a",
        "aac",
        "-b:a",
        "96k",
        tmpAbs,
      ]);
      const res = await execFileCaptureAll("ffmpeg", args, { timeoutMs: 300_000 });
      if (res.code === 0 && fs.existsSync(tmpAbs)) {
        fs.renameSync(tmpAbs, dstAbs);
      } else if (fs.existsSync(tmpAbs)) {
        fs.unlinkSync(tmpAbs);
      }
    } catch {
      // Proxy là tối ưu phụ trợ - lỗi không làm hỏng upload hay project
    } finally {
      inFlight.delete(key);
    }
  });
  pump();
}
