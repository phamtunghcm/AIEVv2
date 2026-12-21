import assert from "node:assert/strict";
import { test } from "node:test";
import type { Timeline } from "@/lib/api";
import {
  appendCutScenes,
  deleteSelection,
  moveSceneBy,
  normalizeTimeline,
  reorderScene,
  sceneIdFromFile,
  splitSceneAt,
  trimScene,
  type OpsContext,
} from "./ops";
import { sceneDurationFrames, totalFramesOf, computeSceneSpans } from "./timing";

const FPS = 30;
const ctx: OpsContext = { fps: FPS, mediaDurationSec: () => 10, sceneRender: () => null };

function tl(n = 3, to = 4): Timeline {
  const scenes = Array.from({ length: n }, (_, i) => ({ id: `s${i + 1}`, srcVideo: "assets/a.mov", from: 0, to }));
  return normalizeTimeline({ scenes, audio: { voice: null, sfx: [], music: null } } as unknown as Timeline);
}
const ids = (t: Timeline): string => t.scenes.map((s) => s.id).join(",");
const frames = (t: Timeline): number => totalFramesOf(computeSceneSpans(t.scenes, FPS));

test("split: hai nửa cộng lại đúng độ dài cũ, id không trùng", () => {
  const t = tl();
  const before = frames(t);
  const out = splitSceneAt(t, 1, 45, "s2b", ctx);
  assert.equal(ids(out), "s1,s2,s2b,s3");
  assert.equal(frames(out), before);
  assert.equal(new Set(out.scenes.map((s) => s.id)).size, out.scenes.length);
});

test("split: điểm cắt ngoài biên, id trùng, scene không tồn tại → không đổi", () => {
  const t = tl();
  assert.equal(splitSceneAt(t, 0, 0, "x", ctx), t);
  assert.equal(splitSceneAt(t, 0, 120, "x", ctx), t, "cắt đúng cuối scene (4s=120f)");
  assert.equal(splitSceneAt(t, 0, 999, "x", ctx), t);
  assert.equal(splitSceneAt(t, 0, 30, "s2", ctx), t, "id mới trùng id có sẵn");
  assert.equal(splitSceneAt(t, 9, 30, "x", ctx), t, "index vượt");
  assert.equal(splitSceneAt(t, 0, 30, "", ctx), t, "id rỗng");
});

test("split liên tiếp nhiều lần vẫn bảo toàn tổng độ dài và không có scene độ dài 0", () => {
  let t = tl(1, 6);
  const total = frames(t);
  const cuts: Array<[number, string]> = [[0, "a"], [1, "b"], [0, "c"], [3, "d"]];
  for (const [i, id] of cuts) {
    const s = t.scenes[i];
    const dur = sceneDurationFrames(s, FPS) ?? 0;
    t = splitSceneAt(t, i, Math.floor(dur / 2), id, ctx);
  }
  assert.equal(frames(t), total);
  for (const s of t.scenes) assert.ok((sceneDurationFrames(s, FPS) ?? 0) > 0, `scene ${s.id} độ dài > 0`);
  assert.equal(new Set(t.scenes.map((s) => s.id)).size, t.scenes.length);
});

test("trim: không bao giờ cho scene ngắn hơn 1 frame hay dài quá file nguồn", () => {
  const t = tl(1, 4);
  const tooShort = trimScene(t, 0, "end", -100000, ctx);
  const d1 = sceneDurationFrames(tooShort.scenes[0], FPS) ?? 0;
  assert.ok(d1 >= 1, "kéo mép về âm vô cực vẫn còn >= 1 frame");
  const tooLong = trimScene(t, 0, "end", 100000, ctx);
  const d2 = sceneDurationFrames(tooLong.scenes[0], FPS) ?? 0;
  assert.ok(d2 <= 10 * FPS, "không vượt độ dài file nguồn (10s)");
});

test("trim ripple: scene phía sau dời theo, tổng đổi đúng bằng delta", () => {
  const t = tl(3, 4);
  const out = trimScene(t, 0, "end", -30, ctx);
  assert.equal(frames(out), frames(t) - 30);
});

test("reorder: kẹp biên, bảo toàn tập scene", () => {
  const t = tl(4);
  assert.equal(ids(reorderScene(t, 0, 99)), "s2,s3,s4,s1");
  assert.equal(ids(reorderScene(t, 3, -5)), "s4,s1,s2,s3");
  assert.equal(reorderScene(t, -1, 2), t);
  assert.equal(reorderScene(t, 9, 2), t);
  assert.equal(reorderScene(t, 2, 2), t);
  assert.equal(ids(moveSceneBy(t, "s1", -1)), "s1,s2,s3,s4", "đã ở đầu thì giữ nguyên");
  assert.equal(ids(moveSceneBy(t, "s2", 1)), "s1,s3,s2,s4");
});

test("xoá scene: giữ thứ tự còn lại; xoá thứ không tồn tại / selection rỗng → không đổi", () => {
  const t = tl(3);
  assert.equal(ids(deleteSelection(t, { kind: "scene", id: "s2" }, FPS)), "s1,s3");
  assert.equal(deleteSelection(t, null, FPS), t);
  assert.equal(deleteSelection(t, { kind: "scene", id: "nope" }, FPS), t);
});

test("sceneIdFromFile: bỏ dấu tiếng Việt, kebab-case, không trùng, an toàn làm tên file", () => {
  const t = tl(1);
  assert.equal(sceneIdFromFile([], "assets/Cảnh quay 1.mp4"), "canh-quay-1");
  assert.equal(sceneIdFromFile([], "assets/Đồng hồ (bản 2).MOV"), "dong-ho-ban-2");
  assert.equal(sceneIdFromFile([], "assets/!!!.mp4"), "scene");
  assert.equal(sceneIdFromFile(t.scenes, "assets/s1.mov"), "s1-2");
  const long = sceneIdFromFile([], `assets/${"a".repeat(200)}.mp4`);
  assert.ok(long.length <= 40);
  assert.match(sceneIdFromFile([], "assets/../../etc/passwd.mp4"), /^[a-z0-9-]+$/);
});

test("appendCutScenes: nối đúng thứ tự xuyên video, đếm -cN riêng từng file, id không trùng", () => {
  const t = tl(1);
  const out = appendCutScenes(t, [
    { rel: "assets/B roll.mp4", from: 0, to: 2 },
    { rel: "assets/a.mov", from: 1, to: 3 },
    { rel: "assets/B roll.mp4", from: 5, to: 6 },
  ]);
  assert.deepEqual(
    out.scenes.slice(1).map((s) => [s.id, s.srcVideo, s.from, s.to]),
    [
      ["b-roll-c1", "assets/B roll.mp4", 0, 2],
      ["a-c1", "assets/a.mov", 1, 3],
      ["b-roll-c2", "assets/B roll.mp4", 5, 6],
    ],
  );
  assert.equal(new Set(out.scenes.map((s) => s.id)).size, out.scenes.length);
  assert.equal(out.scenes[0].id, "s1", "scene cũ giữ nguyên");
});

test("appendCutScenes: rỗng trả nguyên timeline; gọi nhiều lần vẫn không trùng id", () => {
  const t = tl(1);
  assert.equal(appendCutScenes(t, []), t);
  const once = appendCutScenes(t, [{ rel: "assets/a.mov", from: 0, to: 1 }]);
  const twice = appendCutScenes(once, [{ rel: "assets/a.mov", from: 0, to: 1 }]);
  assert.equal(new Set(twice.scenes.map((s) => s.id)).size, twice.scenes.length);
  assert.equal(frames(twice), frames(once) + 30);
});
