import assert from "node:assert/strict";
import { test } from "node:test";
import type { Timeline } from "@/lib/api";
import {
  addCue,
  addSfx,
  appendCutScenes,
  deleteSelection,
  duplicateSelection,
  insertSceneAtFrame,
  moveCue,
  moveSceneBy,
  normalizeTimeline,
  reorderScene,
  resizeCue,
  setSceneSpeed,
  setTransitionOverlap,
  splitAtPlayhead,
  splitCueAt,
  splitSceneAt,
  trimScene,
  type OpsContext,
  type Selection,
} from "./ops";
import { computeSceneSpans, sceneDurationFrames, totalFramesOf } from "./timing";

const FPS = 30;
const ctx: OpsContext = { fps: FPS, mediaDurationSec: () => 40, sceneRender: () => null };

/** PRNG xác định (mulberry32) - lỗi tái hiện được theo seed */
function rng(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const start = (): Timeline =>
  normalizeTimeline({
    scenes: [
      { id: "a", srcVideo: "assets/a.mov", from: 0, to: 6 },
      { id: "b", srcVideo: "assets/b.mov", from: 2, to: 9 },
      { id: "c", srcVideo: "assets/c.mov", from: 0, to: 3 },
    ],
    subtitles: [{ from: 10, durationInFrames: 40, text: "x" }],
    overlays: [{ from: 60, durationInFrames: 30, parts: [{ t: "hi" }] }],
    captions: [{ from: 0, durationInFrames: 90, words: [{ text: "a", start: 0, end: 30 }, { text: "b", start: 30, end: 60 }, { text: "c", start: 60, end: 90 }] }],
    audio: { voice: null, sfx: [{ file: "s.mp3", atFrame: 20 }], music: null },
  } as unknown as Timeline);

function invariants(t: Timeline, where: string): void {
  const ids = t.scenes.map((s) => s.id);
  assert.equal(new Set(ids).size, ids.length, `${where}: id scene trùng ${ids.join(",")}`);
  const spans = computeSceneSpans(t.scenes, FPS);
  for (const s of t.scenes) {
    const d = sceneDurationFrames(s, FPS);
    assert.ok(d !== null && d >= 1 && Number.isFinite(d), `${where}: scene ${s.id} độ dài ${d}`);
    if (typeof s.from === "number" && typeof s.to === "number") assert.ok(s.to > s.from, `${where}: ${s.id} to<=from`);
    if (s.speed !== undefined) assert.ok(s.speed > 0 && Number.isFinite(s.speed), `${where}: speed ${s.speed}`);
  }
  assert.ok(Number.isFinite(totalFramesOf(spans)) && totalFramesOf(spans) >= 1, `${where}: tổng frame`);
  for (const sp of spans) assert.ok(sp.start >= 0 && sp.end > sp.start, `${where}: span ${sp.id}`);
  for (const list of [t.subtitles, t.overlays, t.captions] as Array<Array<{ from: number; durationInFrames: number }>>) {
    for (const c of list) {
      assert.ok(Number.isFinite(c.from) && c.from >= 0, `${where}: cue.from ${c.from}`);
      assert.ok(Number.isFinite(c.durationInFrames) && c.durationInFrames >= 1, `${where}: cue.dur ${c.durationInFrames}`);
    }
  }
  for (const c of t.captions as unknown as Array<{ from: number; durationInFrames: number; words: Array<{ start: number; end: number }> }>) {
    for (const w of c.words) assert.ok(Number.isFinite(w.start) && Number.isFinite(w.end) && w.end >= w.start, `${where}: từ karaoke ${JSON.stringify(w)}`);
  }
  for (const s of t.audio.sfx) assert.ok(Number.isFinite(s.atFrame) && s.atFrame >= 0, `${where}: sfx ${s.atFrame}`);
  assert.equal(JSON.stringify(t).includes("null,null"), false);
}

test("fuzz: 400 chuỗi × 40 thao tác ngẫu nhiên - bất biến luôn đúng, op không bao giờ ném lỗi", () => {
  const stats = { scenes: 0, max: 0 };
  for (let seed = 1; seed <= 400; seed++) {
    const r = rng(seed);
    const pick = (n: number) => Math.floor(r() * n);
    const num = () => [0, 1, -1, 7, -13, 45, 120, 999, -999][pick(9)];
    let t = start();
    let sel: Selection | null = null;
    const log: string[] = [];
    for (let step = 0; step < 40; step++) {
      const n = t.scenes.length;
      const op = pick(15);
      log.push(String(op));
      const where = `seed=${seed} step=${step} ops=${log.join(",")}`;
      try {
        switch (op) {
          case 0: t = splitSceneAt(t, pick(n + 1), pick(400), `n${seed}-${step}`, ctx); break;
          case 1: t = trimScene(t, pick(n + 1), r() < 0.5 ? "start" : "end", num(), ctx); break;
          case 2: t = reorderScene(t, pick(n + 1), pick(n + 2) - 1); break;
          case 3: if (n) t = moveSceneBy(t, t.scenes[pick(n)].id, r() < 0.5 ? -1 : 1); break;
          case 4: if (n > 1) t = deleteSelection(t, { kind: "scene", id: t.scenes[pick(n)].id }, FPS); break;
          case 5: if (n) { const d = duplicateSelection(t, { kind: "scene", id: t.scenes[pick(n)].id }, FPS); t = d.timeline; sel = d.selection; } break;
          case 6: t = setSceneSpeed(t, pick(n + 1), [0.25, 0.5, 1, 2, 4, 1e9, -2, NaN][pick(8)], ctx); break;
          case 7: t = setTransitionOverlap(t, pick(n + 1), num()); break;
          case 8: t = moveCue(t, (["subtitles", "overlays", "captions"] as const)[pick(3)], 0, num()); break;
          case 9: t = resizeCue(t, (["subtitles", "overlays", "captions"] as const)[pick(3)], 0, r() < 0.5 ? "start" : "end", num()); break;
          case 10: t = splitCueAt(t, (["subtitles", "overlays", "captions"] as const)[pick(3)], 0, pick(300)); break;
          case 11: t = addCue(t, { kind: "subtitle", text: "t" }, num(), num()).timeline; break;
          case 12: t = addSfx(t, "x.mp3", num()).timeline; break;
          case 13: t = appendCutScenes(t, [{ rel: `assets/f${pick(3)}.mov`, from: 0, to: 1 + pick(5) }]); break;
          case 14: {
            const spans = computeSceneSpans(t.scenes, FPS);
            t = insertSceneAtFrame(t, { id: `i${seed}-${step}`, srcVideo: "assets/i.mov", from: 0, to: 1 + pick(4) } as never, pick(600), spans, ctx);
            break;
          }
        }
        if (sel) { const sp = splitAtPlayhead(t, sel, pick(300), computeSceneSpans(t.scenes, FPS), ctx); if (sp && r() < 0.3) t = sp.timeline; }
      } catch (e) {
        assert.fail(`${where}: op ${op} ném lỗi: ${(e as Error).message}`);
      }
      invariants(t, where);
    }
    stats.scenes += t.scenes.length;
    stats.max = Math.max(stats.max, t.scenes.length);
  }
  assert.ok(stats.max >= 8, `fuzz phải thực sự biến đổi timeline (max scene ${stats.max})`);
  assert.ok(stats.scenes / 400 > 3, `trung bình ${stats.scenes / 400} scene`);
});

test("fuzz store: sau N thao tác, undo N lần về đúng bản gốc, redo N lần về đúng bản cuối; không bao giờ ném lỗi", async () => {
  const { editorReducer, initialEditorState } = await import("./store");
  let totalSteps = 0;
  for (let seed = 1; seed <= 150; seed++) {
    const r = rng(seed * 7919);
    const pick = (n: number) => Math.floor(r() * n);
    let s = editorReducer(initialEditorState, { type: "loaded", version: "v1", timeline: start() });
    const original = JSON.stringify(s.timeline);
    let now = 0;
    for (let i = 0; i < 25; i++) {
      const before = s.timeline!;
      s = editorReducer(s, {
        type: "edit",
        now: (now += 5000),
        apply: (t: Timeline) => {
          switch (pick(5)) {
            case 0: return splitSceneAt(t, pick(t.scenes.length + 1), pick(300), `z${seed}-${i}`, ctx);
            case 1: return trimScene(t, pick(t.scenes.length + 1), "end", [-20, 15, 999][pick(3)], ctx);
            case 2: return t.scenes.length > 1 ? deleteSelection(t, { kind: "scene", id: t.scenes[pick(t.scenes.length)].id }, FPS) : t;
            case 3: return addSfx(t, "x.mp3", pick(200)).timeline;
            default: return setTransitionOverlap(t, pick(t.scenes.length + 1), pick(40));
          }
        },
      } as never);
      assert.ok(s.timeline, `seed ${seed}`);
      void before;
    }
    const finalJson = JSON.stringify(s.timeline);
    const steps = s.past.length;
    totalSteps += steps;
    for (let i = 0; i < steps; i++) s = editorReducer(s, { type: "undo" } as never);
    assert.equal(JSON.stringify(s.timeline), original, `seed ${seed}: undo hết không về bản gốc`);
    assert.equal(s.past.length, 0);
    for (let i = 0; i < steps; i++) s = editorReducer(s, { type: "redo" } as never);
    assert.equal(JSON.stringify(s.timeline), finalJson, `seed ${seed}: redo hết không về bản cuối`);
  }
  assert.ok(totalSteps > 150 * 5, `phải có thao tác thật vào lịch sử (tổng ${totalSteps})`);
});
