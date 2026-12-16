// Chạy: npx tsx --test src/duration.test.ts (trong engines/remotion)
// Không nằm trong bundle Remotion (không ai import) và bị loại khỏi tsc (tsconfig exclude).
import assert from "node:assert/strict";
import { test } from "node:test";
import { footageDurationFrames, rawSceneDurationFrames, resolveSceneOverlaps, sceneSpeedOf } from "./duration";
import { resolveSceneDurationInFrames, sceneSchema } from "./manifest";

test("speed 1 = công thức cũ (làm tròn từng đầu)", () => {
  // from=1.02, to=3.98 @30fps: round(119.4)=119, round(30.6)=31 → 88 (không phải 89)
  assert.equal(footageDurationFrames(1.02, 3.98, 30), 88);
  assert.equal(footageDurationFrames(1.02, 3.98, 30, 1), 88);
  assert.equal(footageDurationFrames(0, 10, 30), 300);
});

test("speed chia SAU khi làm tròn hai đầu", () => {
  assert.equal(footageDurationFrames(0, 10, 30, 2), 150);
  assert.equal(footageDurationFrames(0, 10, 30, 0.5), 600);
  assert.equal(footageDurationFrames(0, 1, 30, 4), 8); // 30/4 = 7.5 → 8
  assert.equal(footageDurationFrames(1.02, 3.98, 30, 3), 29); // 88/3 = 29.33
});

test("tối thiểu 1 frame, speed hỏng rơi về 1", () => {
  assert.equal(footageDurationFrames(1, 1, 30, 2), 1);
  assert.equal(footageDurationFrames(0, 2, 30, 0), 60);
  assert.equal(footageDurationFrames(0, 2, 30, Number.NaN), 60);
});

test("sceneSpeedOf: chỉ nhận số trong 0.25..4", () => {
  assert.equal(sceneSpeedOf({}), 1);
  assert.equal(sceneSpeedOf({ speed: 2 }), 2);
  assert.equal(sceneSpeedOf({ speed: 0.25 }), 0.25);
  assert.equal(sceneSpeedOf({ speed: 0.1 }), 1);
  assert.equal(sceneSpeedOf({ speed: 5 }), 1);
  assert.equal(sceneSpeedOf({ speed: "2" }), 1);
});

test("rawSceneDurationFrames + resolveSceneDurationInFrames cùng kết quả", () => {
  const raw = { id: "a", srcVideo: "assets/a.mp4", from: 2, to: 8, speed: 1.5 };
  assert.equal(rawSceneDurationFrames(raw, 30), 120);
  const scene = sceneSchema.parse(raw);
  assert.equal(resolveSceneDurationInFrames(scene, 30), 120);
  // durationInFrames khai tay thắng
  assert.equal(rawSceneDurationFrames({ ...raw, durationInFrames: 45 }, 30), 45);
  assert.equal(resolveSceneDurationInFrames(sceneSchema.parse({ ...raw, durationInFrames: 45 }), 30), 45);
  // speed chỉ áp cho footage có from/to
  assert.equal(rawSceneDurationFrames({ srcImage: "assets/x.png", speed: 2 }, 30), null);
});

test("resolveSceneOverlaps: kẹp an toàn 3 scene ngắn liên tiếp (enter + exit <= dur)", () => {
  // Scene giữa dài 15f, scene 1 overlap 12f → scene 2 chỉ còn tối đa 3f để overlap sang scene 3
  assert.deepEqual(resolveSceneOverlaps([30, 15, 30], [12, 12, 10]), [12, 3, 0]);
  // Bình thường không vượt quá → giữ nguyên, scene cuối luôn 0
  assert.deepEqual(resolveSceneOverlaps([60, 60, 60], [15, 10, 5]), [15, 10, 0]);
  // Scene 2 ngắn hơn overlap của scene 1 → kẹp theo next trước, phần còn lại = 0
  assert.deepEqual(resolveSceneOverlaps([30, 8, 30], [15, 10, 0]), [8, 0, 0]);
});
