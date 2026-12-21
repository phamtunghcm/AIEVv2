import assert from "node:assert/strict";
import { test } from "node:test";
import type { Timeline } from "@/lib/api";
import {
  addSfx,
  moveCue,
  normalizeTimeline,
  resizeCue,
  setCueDuration,
  setMusic,
  setSceneSpeed,
  setTransitionOverlap,
  splitCueAt,
  type OpsContext,
} from "./ops";

const FPS = 30;
const ctx: OpsContext = { fps: FPS, mediaDurationSec: () => 20, sceneRender: () => null };
const tl = (): Timeline =>
  normalizeTimeline({
    scenes: [{ id: "a", srcVideo: "assets/a.mov", from: 0, to: 6 }, { id: "b", srcVideo: "assets/a.mov", from: 0, to: 4 }],
    subtitles: [{ from: 30, durationInFrames: 60, text: "xin chào" }],
    overlays: [{ from: 0, durationInFrames: 30, text: "hl" }],
    captions: [
      {
        from: 30,
        durationInFrames: 60,
        words: [
          { text: "một", start: 30, end: 50 },
          { text: "hai", start: 50, end: 70 },
          { text: "ba", start: 70, end: 90 },
        ],
      },
    ],
    audio: { voice: null, sfx: [], music: null },
  } as unknown as Timeline);

test("moveCue: không đi trước frame 0, delta 0/NaN không đổi, maxStart chặn đẩy ra xa", () => {
  const t = tl();
  assert.equal(moveCue(t, "subtitles", 0, -999).subtitles[0].from, 0);
  assert.equal(moveCue(t, "subtitles", 0, 0), t);
  assert.equal(moveCue(t, "subtitles", 0, NaN), t);
  assert.equal(moveCue(t, "subtitles", 0, 9999, 100).subtitles[0].from, 100);
  assert.equal(moveCue(t, "subtitles", 5, 10), t, "index không tồn tại");
});

test("moveCue karaoke: mọi từ dời theo cue, khoảng cách giữa các từ giữ nguyên", () => {
  const out = moveCue(tl(), "captions", 0, 15);
  const c = out.captions[0];
  assert.equal(c.from, 45);
  assert.deepEqual(c.words.map((w: { start: number }) => w.start), [45, 65, 85]);
});

test("resizeCue: luôn còn >= 1 frame, kéo mép đầu giữ nguyên mép cuối", () => {
  const t = tl();
  const shrunk = resizeCue(t, "subtitles", 0, "end", -9999);
  assert.ok(shrunk.subtitles[0].durationInFrames >= 1);
  const head = resizeCue(t, "subtitles", 0, "start", 10);
  assert.equal(head.subtitles[0].from + head.subtitles[0].durationInFrames, 90);
  const headFar = resizeCue(t, "subtitles", 0, "start", 9999);
  assert.ok(headFar.subtitles[0].from + headFar.subtitles[0].durationInFrames === 90 && headFar.subtitles[0].durationInFrames >= 1);
});

test("resizeCue karaoke: không có từ nào lọt ra ngoài cue sau khi thu nhỏ", () => {
  const out = resizeCue(tl(), "captions", 0, "end", -30);
  const c = out.captions[0];
  for (const w of c.words as Array<{ start: number; end: number }>) {
    assert.ok(w.start >= c.from && w.end <= c.from + c.durationInFrames, JSON.stringify(w));
  }
});

test("setCueDuration: đặt tuyệt đối, 0 hoặc âm → 1 frame", () => {
  const t = tl();
  assert.equal(setCueDuration(t, "overlays", 0, 45).overlays[0].durationInFrames, 45);
  assert.equal(setCueDuration(t, "overlays", 0, 0).overlays[0].durationInFrames, 1);
});

test("splitCueAt: phụ đề tách thành hai nửa cộng lại đúng độ dài cũ", () => {
  const out = splitCueAt(tl(), "subtitles", 0, 60);
  assert.equal(out.subtitles.length, 2);
  assert.equal(out.subtitles[0].durationInFrames + out.subtitles[1].durationInFrames, 60);
  assert.equal(out.subtitles[1].from, 60);
  assert.equal(out.subtitles[0].text, out.subtitles[1].text);
});

test("splitCueAt: điểm tách ngoài cue / sát mép → không đổi", () => {
  const t = tl();
  for (const f of [30, 90, 0, 500, -3]) assert.equal(splitCueAt(t, "subtitles", 0, f), t, `frame ${f}`);
});

test("splitCueAt karaoke: từ vắt qua điểm cắt bị cắt đuôi, không từ nào mất/lặp; nửa rỗng thì không tách", () => {
  const out = splitCueAt(tl(), "captions", 0, 60);
  assert.equal(out.captions.length, 2);
  const words = out.captions.flatMap((c: { words: Array<{ text: string }> }) => c.words.map((w) => w.text));
  assert.deepEqual(words, ["một", "hai", "ba"]);
  assert.equal(out.captions[0].words[1].end, 60, "từ 'hai' bị cắt đuôi tại điểm tách");
  assert.equal(splitCueAt(tl(), "captions", 0, 31).captions.length, 2, "nửa đầu có từ 'một', nửa sau có 2 từ → tách được");
  assert.equal(splitCueAt(tl(), "captions", 0, 89).captions.length, 1, "nửa sau không còn từ nào bắt đầu → không tách");
});

test("setSceneSpeed: kẹp tốc độ, đổi độ dài timeline tỉ lệ nghịch, 1× thì xoá khoá", () => {
  const t = tl();
  const fast = setSceneSpeed(t, 0, 2, ctx);
  assert.equal(fast.scenes[0].speed, 2);
  const absurd = setSceneSpeed(t, 0, 1e9, ctx);
  assert.ok((absurd.scenes[0].speed ?? 1) <= 100);
  const slow0 = setSceneSpeed(t, 0, -5, ctx);
  assert.ok((slow0.scenes[0].speed ?? 1) > 0, "tốc độ không bao giờ <= 0");
  assert.equal(setSceneSpeed(fast, 0, 1, ctx).scenes[0].speed, undefined);
  assert.equal(setSceneSpeed(t, 0, NaN, ctx), t);
  assert.equal(setSceneSpeed(t, 9, 2, ctx), t);
});

test("setTransitionOverlap: 0/âm xoá khoá, số lẻ làm tròn, index sai không đổi", () => {
  const t = tl();
  assert.equal(setTransitionOverlap(t, 0, 7.6).scenes[0].transitionOverlap, 8);
  assert.equal(setTransitionOverlap(setTransitionOverlap(t, 0, 8), 0, -3).scenes[0].transitionOverlap, undefined);
  assert.equal(setTransitionOverlap(t, 9, 5), t);
});

test("addSfx: kẹp frame >= 0 và volume [0,1]; file rỗng/NaN không thêm", () => {
  const t = tl();
  const r = addSfx(t, "assets/sound-effects/x.mp3", -50, 5);
  assert.equal(r.timeline.audio.sfx[0].atFrame, 0);
  assert.equal(r.timeline.audio.sfx[0].volume, 1);
  assert.deepEqual(r.selection, { kind: "sfx", index: 0 });
  assert.equal(addSfx(t, "", 10).timeline, t);
  assert.equal(addSfx(t, "x.mp3", NaN).timeline, t);
});

test("setMusic: lần đầu dùng mức mặc định; đổi bài giữ âm lượng người dùng chỉnh; cùng bài không đổi", () => {
  const t = tl();
  const first = setMusic(t, "a.mp3");
  assert.deepEqual(first.audio.music, { file: "a.mp3", volume: 0.25, duckVolume: 0.1 });
  const tuned = { ...first, audio: { ...first.audio, music: { ...first.audio.music!, volume: 0.6, extra: "keep" } } } as Timeline;
  const swapped = setMusic(tuned, "b.mp3");
  assert.equal(swapped.audio.music?.file, "b.mp3");
  assert.equal(swapped.audio.music?.volume, 0.6);
  assert.equal((swapped.audio.music as unknown as { extra: string }).extra, "keep");
  assert.equal(setMusic(tuned, "a.mp3"), tuned);
  assert.equal(setMusic(t, ""), t);
});

test("selectionFromIssuePath: đường dẫn lỗi của server → phần tử cần chọn; không hiểu thì null", async () => {
  const { selectionFromIssuePath } = await import("./ops");
  const t = normalizeTimeline({
    scenes: [{ id: "a", srcVideo: "assets/a.mov", from: 0, to: 3 }],
    layers: [{ id: "l1", kind: "shape", from: 0, durationInFrames: 10 }],
    audio: { voice: null, sfx: [{ file: "x.mp3", atFrame: 1 }], music: null },
  } as unknown as Timeline);
  assert.deepEqual(selectionFromIssuePath("scenes[0].from", t), { kind: "scene", id: "a" });
  assert.equal(selectionFromIssuePath("scenes[9].from", t), null, "index vượt");
  assert.deepEqual(selectionFromIssuePath("captions[2].words[0]", t), { kind: "caption", index: 2 });
  assert.deepEqual(selectionFromIssuePath("subtitles[0].text", t), { kind: "subtitle", index: 0 });
  assert.deepEqual(selectionFromIssuePath("overlays[1]", t), { kind: "overlay", index: 1 });
  assert.deepEqual(selectionFromIssuePath("audio.sfx[0].file", t), { kind: "sfx", index: 0 });
  assert.deepEqual(selectionFromIssuePath("layers[0].from", t), { kind: "layer", id: "l1" });
  assert.equal(selectionFromIssuePath("layers[5]", t), null);
  assert.deepEqual(selectionFromIssuePath("audio.music.file", t), { kind: "music" });
  assert.deepEqual(selectionFromIssuePath("audio.voice", t), { kind: "voice" });
  assert.equal(selectionFromIssuePath("timeline.__proto__", t), null);
  assert.equal(selectionFromIssuePath("", t), null);
});
