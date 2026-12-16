/**
 * Công thức thời lượng scene - THUẦN, không zod, không React, để mọi nơi cùng
 * import được (engine, trình phát của web qua `@engine/duration`).
 *
 * Bản sao song sinh: `sceneDurationFrames` trong apps/server/src/timeline.ts
 * (server không import được file ngoài `src/` của nó - rootDir của tsc). Sửa
 * công thức ở đây thì PHẢI sửa bên đó, lệch một frame là bản xem trước, bản
 * render và file XML xuất ra trượt khỏi nhau. Test: duration.test.ts.
 */

export const SPEED_MIN = 0.25;
export const SPEED_MAX = 4;

/**
 * Tốc độ phát hiệu dụng của một scene footage: số hữu hạn trong
 * [SPEED_MIN, SPEED_MAX], còn lại (thiếu, sai kiểu, ngoài khoảng) = 1.
 * Validator của server từ chối giá trị ngoài khoảng trước khi lưu, nên nhánh
 * "rơi về 1" chỉ để engine không bao giờ chia cho 0 / số âm.
 */
export const sceneSpeedOf = (scene: { speed?: unknown }): number => {
  const v = scene.speed;
  return typeof v === "number" && Number.isFinite(v) && v >= SPEED_MIN && v <= SPEED_MAX ? v : 1;
};

/**
 * Số frame TIMELINE của một đoạn footage [from, to] (giây) phát ở `speed`.
 *
 * Làm tròn TỪNG ĐẦU trước (như SceneClip truyền startFrom/endAt cho
 * OffthreadVideo) rồi mới chia tốc độ: from=1.02, to=3.98 @30fps thì
 * round(2.96*30)=89 nhưng video chỉ phát 119-31=88 frame nguồn. speed = 1
 * → đúng công thức cũ từng frame (round của số nguyên là chính nó).
 */
export const footageDurationFrames = (
  from: number,
  to: number,
  fps: number,
  speed = 1,
): number => {
  const sourceFrames = Math.round(to * fps) - Math.round(from * fps);
  const rate = Number.isFinite(speed) && speed > 0 ? speed : 1;
  return Math.max(1, Math.round(sourceFrames / rate));
};

/**
 * Độ dài frame của một scene nhìn từ dữ liệu thô (không qua zod): ưu tiên
 * `durationInFrames`, rồi tới scene `srcVideo` có đủ from/to (tính cả `speed`).
 * null = chưa suy ra được (engine sẽ báo lỗi khi render).
 */
export const rawSceneDurationFrames = (
  scene: {
    durationInFrames?: unknown;
    srcVideo?: unknown;
    from?: unknown;
    to?: unknown;
    speed?: unknown;
  },
  fps: number,
): number | null => {
  if (typeof scene.durationInFrames === "number") return scene.durationInFrames;
  if (
    typeof scene.srcVideo === "string" &&
    scene.srcVideo &&
    typeof scene.from === "number" &&
    typeof scene.to === "number"
  ) {
    return footageDurationFrames(scene.from, scene.to, fps, sceneSpeedOf(scene));
  }
  return null;
};

/**
 * Kẹp mảng `transitionOverlap` an toàn cho chuỗi scene liên tiếp:
 * ngoài `overlap(i) <= min(dur(i), dur(i+1))`, còn đảm bảo tổng chồng lấn
 * vào + ra của scene `i` không vượt quá độ dài của chính nó (`prevOverlap +
 * overlap(i) <= dur(i)`), tránh 3 scene chồng lên nhau cùng lúc khi ghép
 * nhiều clip ngắn. Scene cuối luôn trả 0.
 */
export const resolveSceneOverlaps = (
  durations: readonly (number | null)[],
  rawOverlaps: readonly (number | undefined)[],
): number[] => {
  const n = durations.length;
  const out: number[] = new Array(n).fill(0);
  for (let i = 0; i < n - 1; i += 1) {
    const raw = rawOverlaps[i];
    if (typeof raw !== "number" || !(raw > 0)) continue;
    const cur = durations[i];
    const next = durations[i + 1];
    if (cur === null || next === null) {
      out[i] = raw;
      continue;
    }
    const prevOverlap = i > 0 ? out[i - 1] : 0;
    const maxForCur = Math.max(0, cur - prevOverlap);
    const limit = Math.max(0, Math.min(maxForCur, next));
    out[i] = Math.min(raw, limit);
  }
  return out;
};
