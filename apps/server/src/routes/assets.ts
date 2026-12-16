import fs from "node:fs";
import path from "node:path";
import { Router, type NextFunction, type Request, type Response } from "express";
import multer from "multer";
import { nanoid } from "nanoid";
import { paths } from "../config.js";
import { broadcast } from "../events.js";
import { listProjectAssets, projectDirOf, projectExists } from "../meta.js";
import { maybeCreateVideoProxy } from "../proxy.js";
import { isKnownUploadToken, isValidUploadToken } from "./uploadSession.js";
import {
  HttpError,
  ensureDir,
  fileInfoOf,
  hasMasterToken,
  isLocalRequest,
  listFilesRecursive,
  moveFile,
  sanitizeFileName,
} from "../util.js";

const router = Router();

const upload = multer({
  storage: multer.diskStorage({
    destination: (_req, _file, cb) => {
      ensureDir(paths.uploadTmpDir);
      cb(null, paths.uploadTmpDir);
    },
    filename: (_req, _file, cb) => cb(null, `up-${Date.now()}-${Math.round(Math.random() * 1e9)}`),
  }),
  limits: { fileSize: 2 * 1024 * 1024 * 1024 }, // footage có thể lớn
  // Trình duyệt gửi tên file multipart bằng UTF-8 thô; multer mặc định giải mã
  // latin1 nên "Giọng đọc.mp3" ra mojibake và sanitizeFileName cắt thành
  // "gi-ng-a-c.mp3" thay vì "giong-doc.mp3"
  defParamCharset: "utf8",
});

function qs(value: unknown): string {
  return typeof value === "string" ? value : "";
}

/**
 * Đuôi file được phép upload - chặn .exe/.bat/.ps1/.lnk… lọt vào thư mục
 * mà agent hoặc người dùng sẽ mở sau này. Tên file đã bị ép ASCII kebab-case
 * (sanitizeFileName) nên chỉ cần soi phần mở rộng.
 */
const ALLOWED_UPLOAD_EXT = new Set([
  // video
  ".mp4", ".mov", ".webm", ".mkv", ".avi", ".m4v",
  // audio
  ".mp3", ".wav", ".ogg", ".m4a", ".aac", ".flac",
  // ảnh
  ".png", ".jpg", ".jpeg", ".gif", ".webp", ".bmp", ".avif",
  // font
  ".ttf", ".otf", ".woff", ".woff2",
  // dữ liệu / phụ đề / ghi chú
  ".json", ".srt", ".vtt", ".txt", ".md", ".csv",
]);

// ============ Tiến trình upload → SSE kênh "upload" ============

interface UploadTracker {
  /** Upload thành công - phát event cuối kèm tên file đã lưu. */
  done(projectId: string | undefined, file: string): void;
  /** Upload thất bại - phát event lỗi (idempotent). */
  fail(projectId?: string): void;
}

/** Tracker của request đang upload - handler phía sau lấy ra để chốt done/fail. */
const uploadTrackers = new WeakMap<Request, UploadTracker>();

const UPLOAD_THROTTLE_MS = 400;
/** Chỉ soi ~64KB đầu stream để tìm field projectId (client gửi field trước file). */
const HEAD_SNIFF_LIMIT = 65536;
/** Quá lâu không nhận thêm byte nào (điện thoại tắt màn hình, WiFi rớt ngầm) → coi là stall. */
const UPLOAD_STALL_MS = 45_000;

/**
 * Middleware ĐẶT TRƯỚC multer: đếm bytes nhận được của request multipart và
 * broadcast SSE `upload` (throttle ~400ms) để web UI hiện thanh tiến trình
 * realtime. Listener "data" chạy song song, không tiêu thụ stream - multer
 * (pipe vào busboy) vẫn nhận đủ dữ liệu.
 *
 * projectId được đọc từ đầu stream multipart (client append scope/projectId
 * TRƯỚC file) để các event progress lọc được theo project; event done cuối
 * cùng luôn dùng projectId chính xác từ req.body sau khi multer parse xong.
 */
function uploadProgress(req: Request, res: Response, next: NextFunction): void {
  const id = `up_${nanoid(10)}`;
  const total = Number(req.headers["content-length"]) || 0;
  let received = 0;
  let projectId: string | undefined;
  let head = "";
  let settled = false;
  let lastSent = 0;

  // Stall watchdog: timer reset mỗi chunk - hết UPLOAD_STALL_MS mà không nhận
  // thêm data thì phát event lỗi (PC không kẹt thanh tiến trình) + hủy request
  // (điện thoại nhận lỗi thay vì treo). Node requestTimeout đã tắt cho upload
  // dài nên đây là lưới duy nhất bắt kết nối chết ngầm.
  let stallTimer: NodeJS.Timeout | null = null;
  const clearStall = () => {
    if (stallTimer) {
      clearTimeout(stallTimer);
      stallTimer = null;
    }
  };
  const armStall = () => {
    clearStall();
    stallTimer = setTimeout(() => {
      if (settled || req.complete) return;
      uploadTrackers.get(req)?.fail();
      req.destroy(new Error("Upload stall: 45s không nhận thêm dữ liệu"));
    }, UPLOAD_STALL_MS);
  };
  armStall();

  uploadTrackers.set(req, {
    done(finalProjectId, file) {
      if (settled) return;
      settled = true;
      clearStall();
      broadcast("upload", {
        id,
        projectId: finalProjectId ?? projectId,
        file,
        received: total,
        total,
        done: true,
      });
    },
    fail(finalProjectId) {
      if (settled) return;
      settled = true;
      clearStall();
      broadcast("upload", {
        id,
        projectId: finalProjectId ?? projectId,
        done: true,
        error: true,
      });
    },
  });

  req.on("data", (chunk: Buffer) => {
    armStall();
    received += chunk.length;
    if (!projectId && head.length < HEAD_SNIFF_LIMIT) {
      head += chunk.toString("latin1", 0, Math.min(chunk.length, HEAD_SNIFF_LIMIT));
      const m = /name="projectId"\r\n\r\n([^\r]*)\r\n/.exec(head);
      if (m?.[1]) projectId = m[1];
    }
    const now = Date.now();
    if (now - lastSent >= UPLOAD_THROTTLE_MS) {
      lastSent = now;
      broadcast("upload", { id, projectId, received, total, done: false });
    }
  });

  // Client rớt mạng giữa chừng - body chưa nhận đủ mà socket đã đóng
  req.on("close", () => {
    clearStall();
    if (!settled && !req.complete) uploadTrackers.get(req)?.fail();
  });

  // Lưới an toàn: response đã gửi mà chưa chốt (vd multer lỗi file quá lớn,
  // FILE_REQUIRED…) - chốt theo status code để web UI không kẹt thanh tiến trình
  res.on("finish", () => {
    if (!settled && res.statusCode >= 400) uploadTrackers.get(req)?.fail();
  });

  next();
}

/** Xác định thư mục theo scope; ném HttpError nếu scope không hợp lệ */
function resolveScopeDir(scope: string, projectId: string, forUpload: boolean): string {
  switch (scope) {
    case "imports":
      return paths.importsDir;
    case "outputs":
      if (forUpload) {
        throw new HttpError(400, "INVALID_SCOPE", "Không upload trực tiếp vào outputs");
      }
      return paths.outputsDir;
    case "project": {
      if (!projectId) throw new HttpError(400, "PROJECT_ID_REQUIRED", "Thiếu projectId");
      if (!projectExists(projectId)) {
        throw new HttpError(404, "PROJECT_NOT_FOUND", `Không tìm thấy project "${projectId}"`);
      }
      return path.join(projectDirOf(projectId), "assets");
    }
    default:
      throw new HttpError(400, "INVALID_SCOPE", "scope phải là imports | outputs | project");
  }
}

// GET /api/assets?scope=imports|outputs  |  ?scope=project&projectId=<id>
router.get("/", (req, res) => {
  const scope = qs(req.query.scope);
  const projectId = qs(req.query.projectId);
  const dir = resolveScopeDir(scope, projectId, false); // validate scope + project tồn tại
  if (scope === "project") {
    // FileInfo + description? merge từ assets/assets.json của project
    res.json(listProjectAssets(projectId));
    return;
  }
  res.json(listFilesRecursive(dir));
});

// POST /api/assets - multipart: file + scope (+projectId) → FileInfo (tên ép ASCII kebab-case)
// Tiến trình nhận file phát realtime qua SSE kênh "upload" (middleware uploadProgress)
router.post("/", uploadProgress, upload.single("file"), (req, res) => {
  const uploaded = req.file;
  if (!uploaded) throw new HttpError(400, "FILE_REQUIRED", "Thiếu file (field `file`)");

  const body = (req.body ?? {}) as Record<string, unknown>;
  const projectId = qs(body.projectId) || undefined;
  try {
    const scope = qs(body.scope);
    const dir = resolveScopeDir(scope, projectId ?? "", true);

    // Bảo mật "Kết nối điện thoại": upload từ máy KHÁC máy chủ (điện thoại
    // LAN/tunnel) bắt buộc kèm token phiên upload còn hiệu lực - áp cho MỌI
    // scope, không riêng "project" (imports cũng là ghi file vào repo).
    // Token lấy từ field `token` (client append TRƯỚC file) hoặc query `?k=`;
    // do modal QR tạo, ĐÓNG modal là thu hồi ngay → link hết hiệu lực.
    // Sai/thiếu → 403, file tạm đã nhận bị xóa ở catch bên dưới.
    // Dashboard mở qua tunnel mang TOKEN CHÍNH - đã là chủ máy, không phải
    // bắt quét thêm mã QR (token chính vốn mở được cả agent lẫn xóa project).
    if (!isLocalRequest(req) && !hasMasterToken(req)) {
      const token = qs(body.token) || qs(req.query.k);
      // Token gắn với đúng project khi scope=project; scope khác chỉ cần token
      // của một phiên còn hiệu lực (phiên nào cũng do người dùng vừa mở QR).
      const ok =
        scope === "project"
          ? isValidUploadToken(token, projectId ?? "")
          : isKnownUploadToken(token);
      if (!ok) {
        throw new HttpError(
          403,
          "UPLOAD_TOKEN_INVALID",
          "Link upload đã hết hạn - mở lại mã QR trên máy tính."
        );
      }
    }

    ensureDir(dir);
    const safeName = sanitizeFileName(uploaded.originalname);
    const ext = path.extname(safeName).toLowerCase();
    if (!ALLOWED_UPLOAD_EXT.has(ext)) {
      throw new HttpError(
        400,
        "FILE_TYPE_NOT_ALLOWED",
        `Không hỗ trợ định dạng "${ext || "(không có đuôi)"}" - chỉ nhận video, audio, ảnh, font, srt/vtt/txt/md/json.`
      );
    }
    let finalName = safeName;
    const base = path.basename(safeName, ext);
    // assets.json của project là file metadata (mô tả/preset màu đưa vào prompt AI) -
    // upload trùng tên khi nó chưa tồn tại không được chiếm chỗ của nó
    const reserved = (name: string): boolean => scope === "project" && name === "assets.json";
    for (let n = 2; reserved(finalName) || fs.existsSync(path.join(dir, finalName)); n++) {
      finalName = `${base}-${n}${ext}`;
    }

    const destAbs = path.join(dir, finalName);
    moveFile(uploaded.path, destAbs);
    if (scope === "project" && projectId) {
      maybeCreateVideoProxy(projectId, `assets/${finalName}`, destAbs);
    }
    uploadTrackers.get(req)?.done(projectId, finalName);
    res.status(201).json(fileInfoOf(destAbs));
  } catch (err) {
    uploadTrackers.get(req)?.fail(projectId);
    if (uploaded?.path && fs.existsSync(uploaded.path)) {
      try {
        fs.unlinkSync(uploaded.path);
      } catch {
        /* ignore */
      }
    }
    throw err;
  }
});

// POST /api/assets/import-to-project { projectId, relPath }
// Chép thẳng 1 file từ imports/ (bao gồm kho Google Drive gắn qua symlink)
// sang video-projects/<projectId>/assets/ mà không cần upload lại qua trình duyệt.
router.post("/import-to-project", (req, res) => {
  const body = (req.body ?? {}) as Record<string, unknown>;
  const projectId = typeof body.projectId === "string" ? body.projectId.trim() : "";
  const relPath = typeof body.relPath === "string" ? body.relPath.trim() : "";
  if (!projectId) throw new HttpError(400, "MISSING_PROJECT_ID", "Thiếu projectId");
  if (!relPath || !relPath.startsWith("imports/")) {
    throw new HttpError(400, "INVALID_REL_PATH", "relPath phải bắt đầu bằng imports/");
  }

  const normalized = path.posix.normalize(relPath);
  if (normalized.includes("..") || !normalized.startsWith("imports/")) {
    throw new HttpError(400, "INVALID_REL_PATH", "Đường dẫn không hợp lệ");
  }
  const subRel = normalized.slice("imports/".length);
  const srcAbs = path.join(paths.importsDir, ...subRel.split("/"));
  if (!fs.existsSync(srcAbs) || !fs.statSync(srcAbs).isFile()) {
    throw new HttpError(404, "ASSET_NOT_FOUND", `Không tìm thấy file nguồn: ${relPath}`);
  }

  const destDir = resolveScopeDir("project", projectId, true);
  ensureDir(destDir);
  const srcStat = fs.statSync(srcAbs);
  const safeName = sanitizeFileName(path.basename(srcAbs));
  const ext = path.extname(safeName).toLowerCase();
  if (!ALLOWED_UPLOAD_EXT.has(ext)) {
    throw new HttpError(400, "FILE_TYPE_NOT_ALLOWED", `Không hỗ trợ định dạng "${ext}"`);
  }

  const base = path.basename(safeName, ext);
  let finalName = safeName;
  let destAbs = path.join(destDir, finalName);
  // Nếu file cùng tên & cùng dung lượng đã nằm sẵn trong project → tái sử dụng ngay
  if (fs.existsSync(destAbs) && fs.statSync(destAbs).size === srcStat.size) {
    res.status(200).json({ relPath: `assets/${finalName}`, file: fileInfoOf(destAbs) });
    return;
  }
  for (let n = 2; finalName === "assets.json" || fs.existsSync(path.join(destDir, finalName)); n++) {
    finalName = `${base}-${n}${ext}`;
  }
  destAbs = path.join(destDir, finalName);
  fs.copyFileSync(srcAbs, destAbs);
  maybeCreateVideoProxy(projectId, `assets/${finalName}`, destAbs);
  res.status(201).json({ relPath: `assets/${finalName}`, file: fileInfoOf(destAbs) });
});

export default router;
