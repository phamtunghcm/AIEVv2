// Chạy: npx tsx --test src/manifest.test.ts
import assert from "node:assert/strict";
import { test } from "node:test";
import {
  manifestSchema,
  resolveSceneDurationInFrames,
  sceneSchema,
  totalDurationInFrames,
  type Manifest,
} from "./manifest";

const base = (over: Record<string, unknown> = {}) => ({
  id: "p",
  name: "P",
  width: 1080,
  height: 1920,
  fps: 30,
  status: "draft",
  scenes: [{ id: "a", srcVideo: "assets/a.mov", from: 0, to: 2 }],
  ...over,
});
const parse = (o: Record<string, unknown>) => manifestSchema.parse(o) as Manifest;

test("manifest tối thiểu hợp lệ và có mặc định an toàn", () => {
  const m = parse(base());
  assert.deepEqual(m.captions, []);
  assert.deepEqual(m.subtitles, []);
  assert.deepEqual(m.overlays, []);
  assert.deepEqual(m.layers, []);
  assert.equal(m.watermark, null);
  assert.deepEqual(m.audio.sfx, []);
  assert.equal(m.audio.music, null);
  assert.equal(m.scenes[0].srcImage, null);
});

test("field lạ được GIỮ NGUYÊN (meta.json có thể chứa thứ editor chưa biết)", () => {
  const m = parse(base({ futureField: { x: 1 }, scenes: [{ id: "a", srcVideo: "a.mov", from: 0, to: 1, note: "keep" }] }));
  assert.deepEqual((m as Record<string, unknown>).futureField, { x: 1 });
  assert.equal((m.scenes[0] as Record<string, unknown>).note, "keep");
});

test("dữ liệu sai bị từ chối", () => {
  const bad: Array<[string, Record<string, unknown>]> = [
    ["không có scene", base({ scenes: [] })],
    ["fps <= 0", base({ fps: 0 })],
    ["width không nguyên", base({ width: 1080.5 })],
    ["height âm", base({ height: -1 })],
    ["thiếu id", { ...base(), id: undefined }],
    ["scene id rỗng", base({ scenes: [{ id: "", srcVideo: "a", from: 0, to: 1 }] })],
    ["speed ngoài khoảng", base({ scenes: [{ id: "a", srcVideo: "a", from: 0, to: 1, speed: 9 }] })],
    ["volume > 2", base({ scenes: [{ id: "a", srcVideo: "a", from: 0, to: 1, volume: 3 }] })],
    ["transitionOverlap âm", base({ scenes: [{ id: "a", srcVideo: "a", from: 0, to: 1, transitionOverlap: -1 }] })],
    ["durationInFrames = 0", base({ scenes: [{ id: "a", src: "x", durationInFrames: 0 }] })],
    ["from âm", base({ scenes: [{ id: "a", srcVideo: "a", from: -1, to: 1 }] })],
  ];
  for (const [name, input] of bad) {
    assert.equal(manifestSchema.safeParse(input).success, false, `phải từ chối: ${name}`);
  }
});

test("resolveSceneDurationInFrames: ưu tiên durationInFrames, nếu không thì from/to (có speed), thiếu hết thì ném lỗi rõ", () => {
  assert.equal(resolveSceneDurationInFrames(sceneSchema.parse({ id: "a", src: "x", durationInFrames: 45 }), 30), 45);
  assert.equal(resolveSceneDurationInFrames(sceneSchema.parse({ id: "a", srcVideo: "a", from: 0, to: 2 }), 30), 60);
  assert.equal(resolveSceneDurationInFrames(sceneSchema.parse({ id: "a", srcVideo: "a", from: 0, to: 2, speed: 2 }), 30), 30);
  // làm tròn từng đầu như SceneClip: 1.02→31, 3.98→119 ⇒ 88 (không phải round(2.96*30)=89)
  assert.equal(resolveSceneDurationInFrames(sceneSchema.parse({ id: "a", srcVideo: "a", from: 1.02, to: 3.98 }), 30), 88);
  assert.throws(() => resolveSceneDurationInFrames(sceneSchema.parse({ id: "zz", srcVideo: "a" }), 30), /zz/);
});

test("totalDurationInFrames: cộng dồn trừ chồng lấn; luôn >= 1", () => {
  const m = parse(
    base({
      scenes: [
        { id: "a", src: "x", durationInFrames: 60, transitionOverlap: 10 },
        { id: "b", src: "y", durationInFrames: 60 },
      ],
    }),
  );
  assert.equal(totalDurationInFrames(m), 110);
  const single = parse(base({ scenes: [{ id: "a", src: "x", durationInFrames: 7 }] }));
  assert.equal(totalDurationInFrames(single), 7);
});

test("totalDurationInFrames: scene ngắn bị chồng lấn không làm tổng nhỏ đi", () => {
  const m = parse(
    base({
      scenes: [
        { id: "a", src: "x", durationInFrames: 100 },
        { id: "b", src: "y", durationInFrames: 5, transitionOverlap: 3 },
        { id: "c", src: "z", durationInFrames: 5 },
      ],
    }),
  );
  assert.ok(totalDurationInFrames(m) >= 100, "không ngắn hơn scene dài nhất");
  // chồng lấn lớn kéo con trỏ lùi: scene cuối kết thúc sớm hơn scene đầu, tổng vẫn là điểm kết thúc xa nhất
  const back = parse(
    base({
      scenes: [
        { id: "a", src: "x", durationInFrames: 100 },
        { id: "b", src: "y", durationInFrames: 5, transitionOverlap: 50 },
        { id: "c", src: "z", durationInFrames: 5 },
      ],
    }),
  );
  assert.equal(totalDurationInFrames(back), 105);
});
