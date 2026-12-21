import assert from "node:assert/strict";
import { test } from "node:test";
import type { Timeline } from "@/lib/api";
import {
  addLayer,
  addLayerKeyframe,
  duplicateSelection,
  layersOf,
  moveLayer,
  moveLayerZ,
  newLayerId,
  newLayerPlacement,
  newShapeLayer,
  normalizeTimeline,
  removeLayer,
  removeLayerKeyframe,
  resizeLayer,
  setLayerDuration,
  splitLayerAt,
  uniqueLayerId,
  type OpsContext,
  type TimelineLayer,
} from "./ops";

const FPS = 30;
const ctx: OpsContext = { fps: FPS, mediaDurationSec: () => 10, sceneRender: () => null };
const L = (id: string, from: number, dur: number, extra: Record<string, unknown> = {}): TimelineLayer =>
  ({ id, kind: "shape", from, durationInFrames: dur, ...extra }) as unknown as TimelineLayer;
const tl = (layers?: TimelineLayer[]): Timeline =>
  normalizeTimeline({
    scenes: [{ id: "a", srcVideo: "assets/a.mov", from: 0, to: 10 }],
    audio: { voice: null, sfx: [], music: null },
    ...(layers ? { layers } : {}),
  } as unknown as Timeline);
const ids = (t: Timeline) => layersOf(t).map((l) => l.id).join(",");

test("project cũ không có `layers` không bị tự ghi layers: []", () => {
  const t = tl();
  assert.equal("layers" in t && Array.isArray(t.layers) && t.layers.length > 0, false);
  assert.equal(removeLayer(t, "x"), t);
  assert.equal(moveLayer(t, "x", 5), t);
});

test("addLayer: lên trên cùng; id rỗng/trùng không thêm. removeLayer đúng layer", () => {
  let t = tl([L("a", 0, 30)]);
  t = addLayer(t, L("b", 0, 30));
  assert.equal(ids(t), "a,b");
  assert.equal(addLayer(t, L("a", 0, 5)), t);
  assert.equal(addLayer(t, L("", 0, 5)), t);
  assert.equal(ids(removeLayer(t, "a")), "b");
  assert.equal(removeLayer(t, "zzz"), t);
});

test("moveLayerZ: chỉ vượt layer CHỒNG THỜI GIAN; không còn layer chồng → không đổi", () => {
  const t = tl([L("a", 0, 30), L("far", 100, 30), L("b", 10, 30)]);
  assert.equal(ids(moveLayerZ(t, "a", 1)), "far,b,a", "nhảy qua 'far' (không chồng) để đổi chỗ với 'b'");
  assert.equal(moveLayerZ(t, "b", 1), t, "đã trên cùng");
  assert.equal(moveLayerZ(t, "far", -1), t, "dưới 'far' không có layer nào chồng thời gian");
  assert.equal(moveLayerZ(t, "nope", 1), t);
});

test("moveLayer: không âm; maxStart chặn; delta 0/NaN không đổi", () => {
  const t = tl([L("a", 20, 30)]);
  assert.equal(layersOf(moveLayer(t, "a", -999))[0].from, 0);
  assert.equal(layersOf(moveLayer(t, "a", 999, 100))[0].from, 100);
  assert.equal(moveLayer(t, "a", 0), t);
  assert.equal(moveLayer(t, "a", NaN), t);
});

test("resizeLayer: luôn >= 1 frame; kéo mép đầu giữ mép cuối", () => {
  const t = tl([L("a", 20, 30)]);
  assert.ok(layersOf(resizeLayer(t, "a", "end", -9999, ctx))[0].durationInFrames >= 1);
  const head = layersOf(resizeLayer(t, "a", "start", 10, ctx))[0];
  assert.equal(head.from + head.durationInFrames, 50);
  const headFar = layersOf(resizeLayer(t, "a", "start", 9999, ctx))[0];
  assert.equal(headFar.from + headFar.durationInFrames, 50);
  assert.ok(headFar.durationInFrames >= 1);
  assert.equal(layersOf(setLayerDuration(t, "a", 0, ctx))[0].durationInFrames, 1);
});

test("splitLayerAt: hai nửa cộng đúng độ dài; keyframe liền mạch; id trùng/ngoài biên không đổi", () => {
  const kf = [{ frame: 0, x: 0 }, { frame: 30, x: 100 }];
  const t = tl([L("a", 10, 30, { keyframes: kf, animation: { in: "fade", out: "fade" } })]);
  const out = splitLayerAt(t, "a", 25, "a-2", FPS);
  const [first, second] = layersOf(out);
  assert.equal(first.durationInFrames + second.durationInFrames, 30);
  assert.equal(second.from, 25);
  assert.equal(first.animation?.out, undefined, "nửa đầu bỏ hiệu ứng ra");
  assert.equal(second.animation?.in, undefined, "nửa sau bỏ hiệu ứng vào");
  assert.equal(second.keyframes?.[0].frame, 0, "keyframe nửa sau đánh lại mốc từ 0");
  const mid = first.keyframes?.find((k) => k.frame === 15);
  assert.ok(mid && Math.abs((mid.x as number) - 50) < 1, "giá trị nội suy tại điểm cắt");
  for (const f of [10, 40, 0, 999]) assert.equal(splitLayerAt(t, "a", f, "a-3", FPS), t, `frame ${f}`);
  assert.equal(splitLayerAt(t, "a", 25, "a", FPS), t);
  assert.equal(splitLayerAt(t, "a", 25, "", FPS), t);
});

test("keyframe: kẹp vào [0, dur-1], cùng frame thì gộp, sắp theo frame, xoá hết thì bỏ khoá", () => {
  let t = tl([L("a", 0, 30)]);
  t = addLayerKeyframe(t, "a", 99, { x: 1 });
  assert.equal(layersOf(t)[0].keyframes?.[0].frame, 29);
  t = addLayerKeyframe(t, "a", 5, { x: 2 });
  t = addLayerKeyframe(t, "a", 5, { y: 3 });
  const k = layersOf(t)[0].keyframes!;
  assert.deepEqual(k.map((x) => x.frame), [5, 29]);
  assert.equal(k[0].x, 2);
  assert.equal(k[0].y, 3);
  t = addLayerKeyframe(t, "a", 5, { x: NaN });
  assert.equal(layersOf(t)[0].keyframes![0].x, 2, "giá trị NaN bị bỏ qua");
  t = removeLayerKeyframe(removeLayerKeyframe(t, "a", 5), "a", 29);
  assert.equal("keyframes" in layersOf(t)[0], false);
});

test("id layer: uniqueLayerId/newLayerId không trùng, bỏ hậu tố số cũ", () => {
  const ls = [L("text-1", 0, 1), L("text-2", 0, 1)];
  assert.equal(newLayerId(ls, "text"), "text-3");
  assert.equal(uniqueLayerId(ls, "text-1"), "text-3");
  assert.equal(newLayerId([], ""), "layer-1");
});

test("newLayerPlacement: không thò ra sau hết video; newShapeLayer kẹp tối thiểu", () => {
  for (const [f, total] of [[0, 300], [290, 300], [9999, 300], [-5, 20], [0, 5]]) {
    const p = newLayerPlacement(f, total, FPS);
    assert.ok(p.from >= 0 && p.durationInFrames >= 1 && p.from + p.durationInFrames <= Math.max(total, 1), `${f}/${total}`);
  }
  const s = newShapeLayer("s", -4, 0);
  assert.equal(s.from, 0);
  assert.equal(s.durationInFrames, 1);
});

test("duplicateSelection layer: bản sao nối ngay sau gốc, id mới, nằm trên", () => {
  const t = tl([L("a", 10, 30), L("c", 0, 5)]);
  const r = duplicateSelection(t, { kind: "layer", id: "a" }, FPS);
  assert.deepEqual(layersOf(r.timeline).map((l) => l.id), ["a", "a-2", "c"]);
  assert.equal(layersOf(r.timeline)[1].from, 40);
  assert.deepEqual(r.selection, { kind: "layer", id: "a-2" });
});

test("removeAssetReferences: gỡ scene/layer/giọng/sfx/nhạc dùng file; không tham chiếu thì trả nguyên timeline", async () => {
  const { removeAssetReferences } = await import("./ops");
  const t = normalizeTimeline({
    scenes: [
      { id: "a", srcVideo: "assets/x.mov", from: 0, to: 3 },
      { id: "b", srcVideo: "assets/keep.mov", from: 0, to: 3 },
      { id: "c", srcImage: "assets/x.mov" },
    ],
    layers: [{ id: "l1", kind: "image", src: "assets/x.mov", from: 0, durationInFrames: 10 }, { id: "l2", kind: "shape", from: 0, durationInFrames: 10 }],
    audio: { voice: "assets/x.mov", sfx: [{ file: "assets/x.mov", atFrame: 1 }, { file: "k.mp3", atFrame: 2 }], music: { file: "assets/x.mov", volume: 0.2 } },
  } as unknown as Timeline);
  const out = removeAssetReferences(t, "assets/x.mov");
  assert.deepEqual(out.scenes.map((s) => s.id), ["b"]);
  assert.deepEqual(layersOf(out).map((l) => l.id), ["l2"]);
  assert.equal(out.audio.voice, null);
  assert.deepEqual(out.audio.sfx.map((s: { file: string }) => s.file), ["k.mp3"]);
  assert.equal(out.audio.music, null);
  assert.equal(removeAssetReferences(t, "assets/none.mov"), t);
  const noLayers = tl();
  assert.equal("layers" in removeAssetReferences(noLayers, "assets/a.mov") && Array.isArray(removeAssetReferences(noLayers, "assets/a.mov").layers), false, "không tự ghi layers: []");
});
