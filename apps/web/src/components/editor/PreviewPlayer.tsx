"use client";

/**
 * Trình phát XEM TRƯỚC của trình chỉnh sửa: chạy thẳng composition `Assemble`
 * của engine Remotion trong trình duyệt bằng `@remotion/player` - không render,
 * không mã hóa gì ở trình duyệt (docs/EDITOR-PLAN.md mục 3).
 *
 * Khác bản render qua CLI ở đúng một chỗ: đường dẫn media. Render dùng
 * props.resolved.json (đường dẫn `staging/...`, nạp bằng staticFile), còn ở đây
 * timeline giữ đường dẫn TƯƠNG ĐỐI PROJECT và resolver đổi chúng sang
 * `/media/video-projects/<id>/...` của backend; font overlay `fonts/...` đi qua
 * `/media/remotion-fonts/...`.
 *
 * Cách dùng (cha phải cho khung một kích thước xác định khi fit="contain"):
 *
 *   const playerRef = useRef<PlayerRef>(null);
 *   <div className="min-h-0 flex-1">
 *     <PreviewPlayer ref={playerRef} projectId={id} timeline={timeline}
 *       project={project} preview={preview} />
 *   </div>
 *   playerRef.current?.seekTo(frame); playerRef.current?.play();
 *   playerRef.current?.addEventListener("frameupdate", (e) => e.detail.frame);
 *
 * `ref` là null khi timeline không hợp lệ (đang hiện danh sách lỗi thay vì
 * Player) và ở nhịp render đầu tiên (Player chỉ gắn vào sau khi đo xong khung)
 * - muốn đăng ký sự kiện ngay khi Player có mặt thì dùng callback ref (React 19
 * cho callback ref trả về hàm dọn dẹp).
 */

import { AlertTriangle, X } from "lucide-react";
import { Player, type ErrorFallback, type PlayerRef } from "@remotion/player";
import {
  useCallback,
  useLayoutEffect,
  useMemo,
  useState,
  type CSSProperties,
  type Ref,
} from "react";
import { Assemble } from "@engine/Assemble";
import { rawSceneDurationFrames, resolveSceneOverlaps } from "@engine/duration";
import {
  manifestSchema,
  resolveSceneDurationInFrames,
  totalDurationInFrames,
  type Manifest,
} from "@engine/manifest";
import {
  MediaErrorContext,
  MediaResolverProvider,
  type MediaErrorHandler,
  type MediaResolver,
} from "@engine/media";
import { Banner } from "@/components/Banner";
import { encodeMediaPath, mediaUrl } from "@/lib/api";
import { useT } from "@/lib/i18n";
import type {
  EditorPreview,
  EditorProjectInfo,
  EditorScene,
  EditorTimeline,
} from "./types";

export type { PlayerRef } from "@remotion/player";

// ---------------------------------------------------------------- resolver

/** Mã hóa TỪNG đoạn đường dẫn (tên file có dấu cách, `#`, `?`, chữ có dấu…). */
const encodeSegments = encodeMediaPath;

const FONT_PREFIX = "fonts/";
const VIDEO_EXT_RE = /\.(mp4|mov|mkv|webm|m4v|avi)$/i;

/**
 * Resolver media cho trình phát: `fonts/…` → font overlay của engine, còn lại
 * là đường dẫn tương đối thư mục project.
 *
 * `mediaVersions` (relPath → mtimeMs, từ `preview.mediaVersions`) thêm `?v=` vào
 * URL: scene render lại GHI ĐÈ đúng đường dẫn cũ (renders/<id>.mp4), không có
 * phiên bản thì trình duyệt phát mãi bản trong cache. Thiếu version = không `?v`.
 * Video dùng `?proxy=1` để backend phục vụ bản proxy 720p (nếu có cho file 4K).
 * Font không bao giờ gắn version (file tĩnh của engine).
 */
export function projectMediaResolver(
  projectId: string,
  mediaVersions?: Record<string, number> | null,
): MediaResolver {
  const projectBase = `video-projects/${encodeURIComponent(projectId)}`;
  return (rel: string) => {
    if (rel.startsWith(FONT_PREFIX)) {
      return mediaUrl(`remotion-fonts/${encodeSegments(rel.slice(FONT_PREFIX.length))}`);
    }
    const version = mediaVersions?.[rel];
    const params: string[] = [];
    if (typeof version === "number" && Number.isFinite(version)) {
      params.push(`v=${encodeURIComponent(String(Math.round(version)))}`);
    }
    if (VIDEO_EXT_RE.test(rel)) {
      params.push("proxy=1");
    }
    const query = params.length > 0 ? `?${params.join("&")}` : "";
    return mediaUrl(`${projectBase}/${encodeSegments(rel)}${query}`);
  };
}

// ---------------------------------------------------------------- manifest

export interface PreviewIssue {
  /** Đường dẫn trong manifest, vd "scenes.2.durationInFrames" ("" = gốc) */
  path: string;
  /** Thông điệp gốc (zod - tiếng Anh) */
  message: string;
  /** Lỗi do trình phát tự kiểm - giao diện dịch theo mã này thay cho `message` */
  code?: "scene-duration";
  sceneId?: string;
}

export type PreviewBuild =
  | {
      ok: true;
      manifest: Manifest;
      durationInFrames: number;
      /** File media timeline tham chiếu mà KHÔNG có trên đĩa - đã thay bằng chỗ trống */
      missing: string[];
    }
  | { ok: false; issues: PreviewIssue[] };

/**
 * Thời lượng frame như jobs/assemble.ts `frameOf` (tính cả `speed`) - helper
 * dùng chung của engine. null = chưa suy ra được.
 */
const sceneFrames = (scene: EditorScene, fps: number): number | null =>
  rawSceneDurationFrames(scene, fps);

/**
 * Dựng manifest cho Assemble từ dữ liệu GET /timeline, theo đúng các bước
 * jobs/assemble.ts làm trước khi render (trừ phần stage file):
 * - scene HyperFrames (`src`): `render` := preview.sceneRenders[id]; chưa
 *   render thì bỏ `render` → SceneClip hiện placeholder sẵn có;
 * - scene footage/ảnh còn sót `render` cũ: bỏ (footage thắng);
 * - kẹp `transitionOverlap` về min(scene này, scene kế) - độ dài scene tính cả
 *   `speed` (rawSceneDurationFrames, cùng helper với engine/server);
 * - layer ảnh/video: `mediaAspect` := tỉ lệ file trong preview.media; sfx có
 *   fade ra: `mediaDurationSec` := độ dài file (assemble đo bằng ffprobe);
 * - watermark := preview.watermark.
 * Không bao giờ ném lỗi: sai schema → `{ ok: false, issues }`.
 * Khóa top-level `null` (captions/subtitles/overlays/subtitleStyle/audio - meta
 * do agent ghi tay có thể có) coi như VẮNG MẶT → mặc định, đúng như server
 * chuẩn hóa trước khi render.
 *
 * File media không có trên đĩa (theo `preview.mediaVersions` - server chỉ ghi
 * khóa cho file tồn tại) được GỠ khỏi manifest xem trước: scene giữ nguyên độ
 * dài nhưng thành khung trống (placeholder sẵn có của SceneClip), audio bỏ đi.
 * Để nguyên thì thẻ <video>/<audio> 404 → Remotion ném lỗi không bắt được và
 * cả trình phát đen. CHỈ ở bản xem trước - render CLI không đi qua hàm này.
 *
 * Không đụng vào object đầu vào (scene được sao nông trước khi sửa).
 */
export function buildPreviewManifest({
  timeline,
  project,
  preview,
}: {
  timeline: EditorTimeline;
  project: EditorProjectInfo;
  preview: EditorPreview;
}): PreviewBuild {
  const versions = preview.mediaVersions;
  const missing = new Set<string>();
  /** File có tên mà không có trên đĩa (server cũ không gửi mediaVersions → không biết, coi như có) */
  const gone = (rel: unknown): boolean => {
    if (typeof rel !== "string" || !rel || !versions) return false;
    if (Object.prototype.hasOwnProperty.call(versions, rel)) return false;
    missing.add(rel);
    return true;
  };

  const scenes: EditorScene[] = (timeline.scenes ?? []).map((original) => {
    const scene: EditorScene = { ...original };
    if (typeof scene.src === "string" && scene.src) {
      const render = preview.sceneRenders?.[scene.id];
      if (typeof render === "string" && render) scene.render = render;
      else delete scene.render;
    } else if (
      (typeof scene.srcVideo === "string" && scene.srcVideo) ||
      (typeof scene.srcImage === "string" && scene.srcImage)
    ) {
      delete scene.render;
    }
    // File nguồn thiếu → khung trống cùng độ dài (timeline và trình phát vẫn khớp frame)
    if (typeof scene.render === "string" && gone(scene.render)) delete scene.render;
    if (typeof scene.srcVideo === "string" && scene.srcVideo && gone(scene.srcVideo)) {
      const frames = sceneFrames(scene, project.fps);
      delete scene.srcVideo;
      if (frames !== null) scene.durationInFrames = frames;
    }
    if (typeof scene.srcImage === "string" && scene.srcImage && gone(scene.srcImage)) delete scene.srcImage;
    return scene;
  });

  const resolvedOverlaps = resolveSceneOverlaps(
    scenes.map((s) => sceneFrames(s, project.fps)),
    scenes.map((s) => s.transitionOverlap),
  );
  for (let i = 0; i < scenes.length - 1; i += 1) {
    const overlap = scenes[i].transitionOverlap;
    if (typeof overlap !== "number" || overlap <= 0) continue;
    const limit = resolvedOverlaps[i] ?? 0;
    if (overlap > limit) scenes[i].transitionOverlap = limit;
  }

  const audioIn = timeline.audio ?? { voice: null, sfx: [], music: null };
  const audio = {
    ...audioIn,
    voice: gone(audioIn.voice) ? null : audioIn.voice,
    sfx: Array.isArray(audioIn.sfx)
      ? audioIn.sfx
          .filter((x) => !gone(x?.file))
          // Fade ra tính từ CUỐI file: điền độ dài đo được như jobs/assemble.ts
          .map((x) => {
            const dur = x && typeof x.fadeOutSec === "number" && x.fadeOutSec > 0
              ? preview.media?.[x.file]?.durationSec
              : null;
            return dur ? { ...x, mediaDurationSec: dur } : x;
          })
      : audioIn.sfx,
    music: audioIn.music && gone(audioIn.music.file) ? null : audioIn.music,
  };

  // Layer chồng: như jobs/assemble.ts - điền `mediaAspect` (tỉ lệ thật của file,
  // từ preview.media) để hộp layer khớp bản render. File thiếu → bỏ `src`: hộp
  // vẫn chiếm chỗ nhưng trống, không làm sập trình phát.
  const layers = (Array.isArray(timeline.layers) ? timeline.layers : []).map((original) => {
    if (!original || typeof original !== "object") return original;
    const layer = { ...original };
    if (typeof layer.src === "string" && layer.src) {
      if (gone(layer.src)) {
        delete layer.src;
      } else {
        const info = preview.media?.[layer.src];
        if (info?.width && info.height) layer.mediaAspect = info.width / info.height;
      }
    }
    return layer;
  });
  const raw = {
    id: project.id,
    name: project.name,
    width: project.width,
    height: project.height,
    fps: project.fps,
    status: project.status ?? "draft",
    scenes,
    audio: {
      ...audio,
      voice: audio.voice ?? null,
      sfx: audio.sfx ?? [],
      music: audio.music ?? null,
    },
    captions: timeline.captions ?? [],
    subtitles: timeline.subtitles ?? [],
    // schema chỉ nhận object hoặc thiếu hẳn - null nghĩa là "mặc định"
    ...(timeline.subtitleStyle ? { subtitleStyle: timeline.subtitleStyle } : {}),
    overlays: timeline.overlays ?? [],
    layers,
    watermark: preview.watermark && !gone(preview.watermark.file) ? preview.watermark : null,
  };

  const parsed = manifestSchema.safeParse(raw);
  if (!parsed.success) {
    return {
      ok: false,
      issues: parsed.error.issues.map((issue) => ({
        path: issue.path.map(String).join("."),
        message: issue.message,
      })),
    };
  }

  // Schema không bắt được scene thiếu thời lượng (Assemble ném lỗi lúc dựng
  // timeline) - kiểm trước để hiện thành lỗi thay vì làm sập trình phát.
  const issues: PreviewIssue[] = [];
  parsed.data.scenes.forEach((scene, index) => {
    try {
      resolveSceneDurationInFrames(scene, parsed.data.fps);
    } catch (err) {
      issues.push({
        path: `scenes.${index}`,
        message: err instanceof Error ? err.message : String(err),
        code: "scene-duration",
        sceneId: scene.id,
      });
    }
  });
  if (issues.length > 0) return { ok: false, issues };

  return {
    ok: true,
    manifest: parsed.data,
    durationInFrames: Math.max(1, totalDurationInFrames(parsed.data)),
    missing: [...missing],
  };
}

// ---------------------------------------------------------------- player

type PreviewInputProps = {
  manifest: Manifest;
  projectId: string;
  /** relPath → mtimeMs; identity giữ ổn định theo NỘI DUNG (xem PreviewPlayer) */
  mediaVersions: Record<string, number> | null;
  /** File media trình duyệt không nạp/giải được (identity ổn định - useCallback) */
  onMediaError: MediaErrorHandler;
};

/**
 * Composition chạy trong Player: Assemble bọc resolver media của project + bộ
 * nhận lỗi media (chỉ có ở đây - render CLI không có Provider này nên hành vi
 * render không đổi, xem engine media.tsx).
 */
const PreviewComposition = ({ manifest, projectId, mediaVersions, onMediaError }: PreviewInputProps) => {
  const resolve = useMemo(
    () => projectMediaResolver(projectId, mediaVersions),
    [projectId, mediaVersions],
  );
  return (
    <MediaResolverProvider resolve={resolve}>
      <MediaErrorContext.Provider value={onMediaError}>
        <Assemble {...manifest} />
      </MediaErrorContext.Provider>
    </MediaResolverProvider>
  );
};

export interface PreviewPlayerProps {
  projectId: string;
  timeline: EditorTimeline;
  project: EditorProjectInfo;
  preview: EditorPreview;
  /** Điều khiển PlayerRef (seekTo/play/pause/getCurrentFrame, sự kiện frameupdate…) */
  ref?: Ref<PlayerRef>;
  /** Thanh điều khiển có sẵn của Remotion. Mặc định bật. */
  controls?: boolean;
  /**
   * "contain" (mặc định): lấp khung cha theo cả hai chiều, giữ tỉ lệ khung hình
   * - cha PHẢI có chiều cao xác định. "width": rộng 100%, cao theo tỉ lệ.
   */
  fit?: "contain" | "width";
  /** Tốc độ phát (J-K-L shuttle). Mặc định 1. */
  playbackRate?: number;
  className?: string;
}

export function PreviewPlayer({
  projectId,
  timeline,
  project,
  preview,
  ref,
  controls = true,
  fit = "contain",
  playbackRate = 1,
  className,
}: PreviewPlayerProps) {
  const { t, tf } = useT();

  const build = useMemo(
    () => buildPreviewManifest({ timeline, project, preview }),
    [timeline, project, preview],
  );

  // Version media giữ identity theo NỘI DUNG: GET /timeline trả object mới mỗi
  // lần tải lại dù không file nào đổi - đổi identity là resolver đổi, mọi thẻ
  // media nạp lại từ đầu.
  const versionsKey = JSON.stringify(preview.mediaVersions ?? null);
  const mediaVersions = useMemo<Record<string, number> | null>(
    () => {
      const parsed: unknown = JSON.parse(versionsKey);
      if (!parsed || typeof parsed !== "object") return null;
      const out: Record<string, number> = {};
      for (const [rel, v] of Object.entries(parsed)) {
        if (typeof v === "number") out[rel] = v;
      }
      return out;
    },
    [versionsKey],
  );

  // File trình duyệt không phát được (codec, file hỏng…) - hiện thành pill gọn
  // góc dưới trái (có nút đóng ×), không chèn banner to đè lên màn hình phát
  const [mediaErrors, setMediaErrors] = useState<string[]>([]);
  const [dismissedKey, setDismissedKey] = useState<string>("");
  const [detailOpen, setDetailOpen] = useState(false);
  const onMediaError = useCallback<MediaErrorHandler>((src, err) => {
    console.warn("[preview] không nạp được media:", src, err);
    setMediaErrors((prev) => (prev.includes(src) ? prev : [...prev, src]));
  }, []);
  // Bộ file đổi (render lại, AI thay file) thì cho các file đó cơ hội nạp lại
  useLayoutEffect(() => setMediaErrors([]), [mediaVersions]);

  // inputProps đổi identity là Player render lại cả cây - chỉ đổi khi dữ liệu đổi
  const inputProps = useMemo<PreviewInputProps | null>(
    () => (build.ok ? { manifest: build.manifest, projectId, mediaVersions, onMediaError } : null),
    [build, projectId, mediaVersions, onMediaError],
  );

  const errorFallback: ErrorFallback = useCallback(
    ({ error }) => (
      <div className="p-4">
        <Banner tone="danger" message={t("editor.player.crashed")} detail={error.message} />
      </div>
    ),
    [t],
  );

  // ---- khung: đo kích thước cha, Player lấp vừa theo tỉ lệ composition ----
  // Callback ref (state) chứ không useRef: khung chỉ xuất hiện khi timeline
  // hợp lệ, effect phải chạy lại đúng lúc nó gắn vào DOM.
  const [boxEl, setBoxEl] = useState<HTMLDivElement | null>(null);
  const [box, setBox] = useState<{ w: number; h: number } | null>(null);
  useLayoutEffect(() => {
    const el = boxEl;
    if (!el) return;
    const measure = () => {
      const { width, height } = el.getBoundingClientRect();
      setBox((prev) => {
        // Khung tạm co về 0 (gập panel, đổi bố cục) thì giữ cỡ cũ: bỏ Player
        // ra khỏi cây là mất vị trí phát và phải nạp lại toàn bộ media.
        if (width <= 0 || height <= 0) return prev;
        return prev && prev.w === width && prev.h === height ? prev : { w: width, h: height };
      });
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(el);
    return () => observer.disconnect();
  }, [boxEl]);

  if (!build.ok || !inputProps) {
    const issues = build.ok ? [] : build.issues;
    return (
      <div className={className}>
        <Banner tone="danger" message={t("editor.player.invalid")}>
          <ul className="mt-2 flex flex-col gap-1 text-meta">
            {issues.map((issue, index) => (
              <li key={`${issue.path}-${index}`}>
                <span className="font-mono">{issue.path || t("editor.player.issue-root")}</span>
                {": "}
                {issue.code === "scene-duration"
                  ? tf("editor.player.scene-no-duration", { id: issue.sceneId ?? "" })
                  : issue.message}
              </li>
            ))}
          </ul>
        </Banner>
      </div>
    );
  }

  const { width, height, fps } = build.manifest;
  const aspect = width / height;

  const player = (style: CSSProperties) => (
    <Player
      ref={ref}
      component={PreviewComposition}
      inputProps={inputProps}
      durationInFrames={build.durationInFrames}
      compositionWidth={width}
      compositionHeight={height}
      fps={fps}
      playbackRate={playbackRate}
      controls={controls}
      // Số thẻ <audio> dùng chung KHÔNG được đổi sau khi mount (Remotion ném
      // lỗi), mà mỗi sfx là một <Audio> còn gắn tới hết video - giới hạn mặc
      // định 5 sẽ sập ngay ở project có vài sfx. 0 = mỗi <Audio> tự có thẻ riêng;
      // play() luôn đi từ thao tác của người dùng nên không vướng chặn autoplay.
      numberOfSharedAudioTags={0}
      // Chủ dự án đã đọc điều khoản giấy phép Remotion và tự chịu trách nhiệm
      // (README mục Giấy phép: công ty > 3 người cần gói "Automators") - tắt
      // dòng nhắc giấy phép in ra console mỗi lần mở trình chỉnh sửa
      acknowledgeRemotionLicense
      errorFallback={errorFallback}
      style={style}
    />
  );

  const broken = [...build.missing, ...mediaErrors.filter((f) => !build.missing.includes(f))];
  const brokenKey = broken.join("|");
  const showWarning = broken.length > 0 && dismissedKey !== brokenKey;
  // Pill gọn ở góc dưới trái, có nút xem chi tiết + nút đóng × để không che khung hình phát
  const mediaBanner = showWarning ? (
    <div className="pointer-events-auto absolute bottom-2 left-2 z-10 flex max-w-[calc(100%-16px)] flex-col items-start gap-1">
      {detailOpen && (
        <div className="max-h-36 w-72 overflow-auto rounded-[var(--radius)] border border-[var(--danger)]/40 bg-[var(--surface)]/95 p-2 text-xs text-[var(--text)] shadow-lg backdrop-blur">
          <p className="mb-1 font-medium text-[var(--danger)]">
            {tf("editor.player.media-missing", { n: broken.length })}
          </p>
          <ul className="space-y-0.5 font-mono text-meta text-[var(--text-muted)]">
            {broken.map((f) => (
              <li key={f} className="break-all">
                • {f}
              </li>
            ))}
          </ul>
        </div>
      )}
      <div className="flex items-center gap-2 rounded-full border border-[var(--danger)]/40 bg-[var(--surface)]/90 px-2.5 py-1 text-xs text-[var(--danger)] shadow-sm backdrop-blur">
        <AlertTriangle size={12} strokeWidth={2} className="shrink-0" />
        <button
          type="button"
          onClick={() => setDetailOpen((v) => !v)}
          className="truncate font-medium hover:underline"
        >
          {tf("editor.player.media-pill", { n: broken.length })}
        </button>
        <button
          type="button"
          aria-label={t("editor.player.media-dismiss")}
          onClick={() => {
            setDismissedKey(brokenKey);
            setDetailOpen(false);
          }}
          className="ml-0.5 rounded-full p-1 hover:bg-[var(--danger)]/15"
        >
          <X size={12} strokeWidth={2} />
        </button>
      </div>
    </div>
  ) : null;

  if (fit === "width") {
    return (
      <div className={`relative ${className ?? ""}`}>
        {player({ width: "100%" })}
        {mediaBanner}
      </div>
    );
  }

  let size: { width: number; height: number } | null = null;
  if (box && box.w > 0 && box.h > 0) {
    const w = Math.floor(Math.min(box.w, box.h * aspect));
    size = { width: w, height: Math.floor(w / aspect) };
  }

  return (
    <div ref={setBoxEl} className={`relative h-full w-full min-h-0 min-w-0 ${className ?? ""}`}>
      {size && (
        <div className="absolute inset-0 flex items-center justify-center">
          {player(size)}
        </div>
      )}
      {mediaBanner}
    </div>
  );
}
