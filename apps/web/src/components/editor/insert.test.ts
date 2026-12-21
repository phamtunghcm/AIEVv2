import assert from "node:assert/strict";
import { test } from "node:test";
import type { Timeline } from "@/lib/api";
import {
  addCue,
  duplicateSelection,
  insertSceneAtFrame,
  newCuePlacement,
  normalizeTimeline,
  sceneInsertIndexAt,
  type OpsContext,
} from "./ops";
import { computeSceneSpans, totalFramesOf } from "./timing";

const FPS = 30;
const ctx: OpsContext = { fps: FPS, mediaDurationSec: () => 30, sceneRender: () => null };
const mk = (extra: Record<string, unknown> = {}): Timeline =>
  normalizeTimeline({
    scenes: [{ id: "a", srcVideo: "assets/a.mov", from: 0, to: 4 }, { id: "b", srcVideo: "assets/a.mov", from: 0, to: 4 }],
    subtitles: [{ from: 10, durationInFrames: 20, text: "s1" }, { from: 150, durationInFrames: 20, text: "s2" }],
    overlays: [],
    captions: [],
    audio: { voice: null, sfx: [{ file: "x.mp3", atFrame: 10 }, { file: "y.mp3", atFrame: 200 }], music: null },
    ...extra,
  } as unknown as Timeline);
const spansOf = (t: Timeline) => computeSceneSpans(t.scenes, FPS);
const newScene = { id: "new", srcVideo: "assets/n.mov", from: 0, to: 2 };

test("newCuePlacement: đủ chỗ = 2s; gần cuối co lại; sát cuối lùi về; video ngắn phủ cả video", () => {
  assert.deepEqual(newCuePlacement(0, 300, FPS), { from: 0, durationInFrames: 60 });
  assert.deepEqual(newCuePlacement(270, 300, FPS), { from: 270, durationInFrames: 30 });
  assert.deepEqual(newCuePlacement(299, 300, FPS), { from: 240, durationInFrames: 60 });
  assert.deepEqual(newCuePlacement(0, 20, FPS), { from: 0, durationInFrames: 20 });
  assert.deepEqual(newCuePlacement(5, 20, FPS), { from: 5, durationInFrames: 15 });
  assert.deepEqual(newCuePlacement(19, 20, FPS), { from: 0, durationInFrames: 20 });
  assert.deepEqual(newCuePlacement(-9, 300, FPS), { from: 0, durationInFrames: 60 });
  const p = newCuePlacement(9999, 300, FPS);
  assert.ok(p.from >= 0 && p.from + p.durationInFrames <= 300 && p.durationInFrames >= 1);
});

test("addCue: chèn đúng thứ tự theo from, chọn đúng bản mới; chữ rỗng không thêm", () => {
  const t = mk();
  const r = addCue(t, { kind: "subtitle", text: "  giữa " }, 100, 30);
  assert.deepEqual(r.timeline.subtitles.map((s: { text: string }) => s.text), ["s1", "giữa", "s2"]);
  assert.deepEqual(r.selection, { kind: "subtitle", index: 1 });
  assert.equal(addCue(t, { kind: "subtitle", text: "   " }, 0, 30).timeline, t);
  assert.equal(addCue(t, { kind: "overlay", text: "" }, 0, 30).timeline, t);
  const k = addCue(t, { kind: "caption", word: "ừ" }, -50, 0);
  assert.equal(k.timeline.captions[0].from, 0);
  assert.equal(k.timeline.captions[0].durationInFrames, 1);
});

test("duplicateSelection: scene chèn ngay sau với id mới; sfx lùi 1 giây; cue nối đuôi, không chồng", () => {
  const t = mk();
  const s = duplicateSelection(t, { kind: "scene", id: "a" }, FPS);
  assert.deepEqual(s.timeline.scenes.map((x) => x.id).slice(0, 2), ["a", s.timeline.scenes[1].id]);
  assert.notEqual(s.timeline.scenes[1].id, "a");
  assert.equal(new Set(s.timeline.scenes.map((x) => x.id)).size, s.timeline.scenes.length);
  assert.deepEqual(s.selection, { kind: "scene", id: s.timeline.scenes[1].id });
  const f = duplicateSelection(t, { kind: "sfx", index: 0 }, FPS);
  assert.equal(f.timeline.audio.sfx[1].atFrame, 40);
  const c = duplicateSelection(t, { kind: "subtitle", index: 0 }, FPS);
  const [first, second] = c.timeline.subtitles;
  assert.ok(second.from >= first.from + first.durationInFrames - 0, "bản sao không chồng bản gốc");
  assert.equal(c.timeline.subtitles.length, 3);
});

test("duplicateSelection: music/voice/không chọn/không tồn tại → không đổi", () => {
  const t = mk();
  assert.equal(duplicateSelection(t, { kind: "music" } as never, FPS).timeline, t);
  assert.equal(duplicateSelection(t, null, FPS).timeline, t);
  assert.equal(duplicateSelection(t, { kind: "scene", id: "zzz" }, FPS).timeline, t);
  assert.equal(duplicateSelection(t, { kind: "subtitle", index: 99 }, FPS).timeline, t);
});

test("sceneInsertIndexAt: trước scene có điểm giữa sau mốc, không có thì cuối", () => {
  const sp = [{ start: 0, end: 100 }, { start: 100, end: 200 }];
  assert.equal(sceneInsertIndexAt(sp, 10), 0);
  assert.equal(sceneInsertIndexAt(sp, 60), 1);
  assert.equal(sceneInsertIndexAt(sp, 160), 2);
  assert.equal(sceneInsertIndexAt([], 5), 0);
});

test("insertSceneAtFrame giữa lòng scene: tách đôi rồi chèn; tổng dài = cũ + scene mới; cue sau mốc lùi đúng độ dài", () => {
  const t = mk();
  const before = totalFramesOf(spansOf(t));
  const out = insertSceneAtFrame(t, newScene as never, 60, spansOf(t), ctx);
  assert.equal(out.scenes.length, 4);
  assert.deepEqual(out.scenes.map((x) => x.id), ["a", "new", "a-2", "b"]);
  assert.equal(totalFramesOf(spansOf(out)), before + 60);
  const s = out.subtitles.map((x: { from: number }) => x.from);
  assert.equal(s[0], 10, "cue trước mốc không dời");
  assert.equal(s[1], 150 + 60, "cue sau mốc lùi đúng độ dài scene chèn");
  assert.deepEqual(out.audio.sfx.map((x: { atFrame: number }) => x.atFrame), [10, 260]);
});

test("insertSceneAtFrame: có audio.voice thì cue KHÔNG dời (bám giọng); track bị khoá không dời", () => {
  const withVoice = mk({ audio: { voice: "assets/v.wav", sfx: [{ file: "y.mp3", atFrame: 200 }], music: null } });
  const a = insertSceneAtFrame(withVoice, newScene as never, 60, spansOf(withVoice), ctx);
  assert.equal(a.subtitles[1].from, 150);
  assert.equal(a.audio.sfx[0].atFrame, 200);
  const t = mk();
  const b = insertSceneAtFrame(t, newScene as never, 60, spansOf(t), ctx, new Set(["subtitle", "sfx"]));
  assert.equal(b.subtitles[1].from, 150);
  assert.equal(b.audio.sfx[1].atFrame, 200);
});

test("insertSceneAtFrame sát mép: chèn ở ranh giới, không tách; mốc 0 → đầu, mốc quá cuối → cuối", () => {
  const t = mk();
  const edge = insertSceneAtFrame(t, newScene as never, 125, spansOf(t), ctx);
  assert.equal(edge.scenes.length, 3, "cách mép < 0,5s thì không tách");
  assert.equal(insertSceneAtFrame(t, newScene as never, 0, spansOf(t), ctx).scenes[0].id, "new");
  assert.equal(insertSceneAtFrame(t, newScene as never, 99999, spansOf(t), ctx).scenes[2].id, "new");
});

test("insertSceneAtFrame: id scene trùng bị từ chối (không đổi timeline)", () => {
  const t = mk();
  assert.equal(insertSceneAtFrame(t, { ...newScene, id: "a" } as never, 60, spansOf(t), ctx), t);
});

test("copy/paste: bản sao sâu, dán nhiều lần không trùng id, cue bắt đầu tại playhead, karaoke dời theo", async () => {
  const { copySelection, pasteClipboard, layersOf } = await import("./ops");
  const t = normalizeTimeline({
    scenes: [{ id: "a", srcVideo: "assets/a.mov", from: 0, to: 4 }],
    captions: [{ from: 0, durationInFrames: 60, words: [{ text: "x", start: 0, end: 30 }, { text: "y", start: 30, end: 60 }] }],
    subtitles: [{ from: 0, durationInFrames: 30, text: "s" }],
    layers: [{ id: "l", kind: "shape", from: 0, durationInFrames: 30 }],
    audio: { voice: null, sfx: [{ file: "k.mp3", atFrame: 5 }], music: { file: "m.mp3", volume: 0.2 } },
  } as unknown as Timeline);
  const sp = spansOf(t);
  assert.equal(copySelection(t, { kind: "music" } as never), null);
  assert.equal(copySelection(t, null), null);
  assert.equal(copySelection(t, { kind: "scene", id: "zzz" }), null);

  const clip = copySelection(t, { kind: "scene", id: "a" })!;
  t.scenes[0].to = 99;
  assert.equal((clip as { scene: { to: number } }).scene.to, 4, "clipboard là bản sao sâu");
  t.scenes[0].to = 4;
  const p1 = pasteClipboard(t, clip, 60, sp)!;
  const p2 = pasteClipboard(p1.timeline, clip, 60, spansOf(p1.timeline))!;
  assert.equal(new Set(p2.timeline.scenes.map((s) => s.id)).size, 3, "dán 2 lần ra 3 scene id khác nhau");

  const cap = pasteClipboard(t, copySelection(t, { kind: "caption", index: 0 })!, 100, sp)!;
  const pasted = cap.timeline.captions[1];
  assert.equal(pasted.from, 100);
  assert.deepEqual(pasted.words.map((w: { start: number }) => w.start), [100, 130]);

  const lay = pasteClipboard(t, copySelection(t, { kind: "layer", id: "l" })!, 40, sp)!;
  const ls = layersOf(lay.timeline);
  assert.equal(ls.length, 2);
  assert.equal(ls[1].from, 40);
  assert.notEqual(ls[1].id, "l");

  const sfx = pasteClipboard(t, copySelection(t, { kind: "sfx", index: 0 })!, 77, sp)!;
  assert.equal(sfx.timeline.audio.sfx.at(-1)!.atFrame, 77);
  const neg = pasteClipboard(t, copySelection(t, { kind: "subtitle", index: 0 })!, -50, sp)!;
  assert.equal(neg.timeline.subtitles[0].from, 0);
  assert.equal(pasteClipboard(t, clip, NaN, sp), null);
});
