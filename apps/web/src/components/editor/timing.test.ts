import assert from "node:assert/strict";
import { test } from "node:test";
import type { Timeline } from "@/lib/api";
import {
  clampPps,
  computeSceneSpans,
  contentEndFrame,
  formatRulerLabel,
  formatSeconds,
  formatTimecode,
  frameToPx,
  packLanes,
  pxToFrame,
  rulerStep,
  totalFramesOf,
  ZOOM_MAX_PPS,
  ZOOM_MIN_PPS,
} from "./timing";
import { normalizeTimeline } from "./ops";

const FPS = 30;
const mk = (scenes: Array<Record<string, unknown>>, extra: Record<string, unknown> = {}): Timeline =>
  normalizeTimeline({ scenes, audio: { voice: null, sfx: [], music: null }, ...extra } as unknown as Timeline);
const sc = (id: string, sec: number, o: Record<string, unknown> = {}) => ({ id, srcVideo: "assets/a.mov", from: 0, to: sec, ...o });

test("spans: scene nối tuần tự, start = tổng độ dài trước đó", () => {
  const t = mk([sc("a", 2), sc("b", 3), sc("c", 1)]);
  const spans = computeSceneSpans(t.scenes, FPS);
  assert.deepEqual(spans.map((s) => [s.start, s.end]), [[0, 60], [60, 150], [150, 180]]);
  assert.equal(totalFramesOf(spans), 180);
  assert.ok(spans.every((s) => !s.invalid));
});

test("spans: scene thiếu độ dài vẽ tạm 1 frame và đánh dấu invalid", () => {
  const t = mk([sc("a", 2), { id: "bad" }]);
  const spans = computeSceneSpans(t.scenes, FPS);
  assert.equal(spans[1].duration, 1);
  assert.equal(spans[1].invalid, true);
});

test("spans: transitionOverlap làm scene sau chồng lên, tổng ngắn đi đúng phần chồng", () => {
  const t = mk([sc("a", 2, { transitionOverlap: 15 }), sc("b", 2)]);
  const spans = computeSceneSpans(t.scenes, FPS);
  assert.equal(spans[0].overlapOut, 15);
  assert.equal(spans[1].start, 60 - 15);
  assert.equal(totalFramesOf(spans), 105);
});

test("spans: overlap quá lớn bị kẹp, không bao giờ làm start âm hay lùi", () => {
  const t = mk([sc("a", 1, { transitionOverlap: 99999 }), sc("b", 1)]);
  const spans = computeSceneSpans(t.scenes, FPS);
  assert.ok(spans[1].start >= 0 && spans[1].start >= spans[0].start);
  assert.ok(totalFramesOf(spans) >= 1);
});

test("totalFramesOf: rỗng → tối thiểu 1", () => {
  assert.equal(totalFramesOf([]), 1);
});

test("contentEndFrame: cue/sfx/layer thò ra ngoài video kéo dài timeline; giá trị NaN bị bỏ qua", () => {
  const t = mk([sc("a", 2)]);
  const spans = computeSceneSpans(t.scenes, FPS);
  const bad = { ...t, subtitles: [{ from: 100, durationInFrames: 50 }, { from: "x", durationInFrames: NaN }], captions: [], overlays: [], audio: { ...t.audio, sfx: [{ atFrame: 300 }] } } as unknown as Timeline;
  assert.equal(contentEndFrame(bad, spans), 301);
  assert.equal(contentEndFrame(t, spans), 60);
});

test("packLanes: không chồng → 1 làn; chồng → làn thấp nhất còn trống; ổn định", () => {
  assert.deepEqual(packLanes([]), { lanes: [], count: 1 });
  assert.deepEqual(packLanes([{ start: 0, end: 10 }, { start: 10, end: 20 }]), { lanes: [0, 0], count: 1 });
  const r = packLanes([{ start: 0, end: 10 }, { start: 5, end: 15 }, { start: 12, end: 20 }]);
  assert.deepEqual(r.lanes, [0, 1, 0]);
  assert.equal(r.count, 2);
  assert.deepEqual(packLanes([{ start: 0, end: 10 }, { start: 5, end: 15 }]), packLanes([{ start: 0, end: 10 }, { start: 5, end: 15 }]));
  assert.equal(packLanes([{ start: 5, end: 5 }, { start: 5, end: 5 }]).count, 2, "độ dài 0 vẫn chiếm ít nhất 1 frame");
});

test("zoom: kẹp trong [MIN,MAX]; frame↔px đảo ngược chính xác", () => {
  assert.equal(clampPps(1), ZOOM_MIN_PPS);
  assert.equal(clampPps(99999), ZOOM_MAX_PPS);
  assert.equal(clampPps(100), 100);
  for (const f of [0, 1, 37, 900]) assert.ok(Math.abs(pxToFrame(frameToPx(f, 120, FPS), 120, FPS) - f) < 1e-9);
});

test("rulerStep: nhãn cách nhau >= minGap px ở mọi mức zoom", () => {
  for (let pps = ZOOM_MIN_PPS; pps <= ZOOM_MAX_PPS; pps += 7) {
    const { major, minor } = rulerStep(pps);
    assert.ok(major * pps >= 72 || major === 600, `pps=${pps}`);
    assert.ok(minor < major);
  }
});

test("format: timecode, giây, nhãn thước", () => {
  assert.equal(formatTimecode(0, FPS), "00:00.00");
  assert.equal(formatTimecode(75, FPS), "00:02.15");
  assert.equal(formatTimecode(30 * 61 + 29, FPS), "01:01.29");
  assert.equal(formatTimecode(-5, FPS), "00:00.00");
  assert.equal(formatSeconds(80, FPS), "2.67s");
  assert.equal(formatSeconds(60, FPS), "2s");
  assert.equal(formatSeconds(0, FPS), "0s");
  assert.equal(formatSeconds(30 * 62, FPS), "1:02.00");
  assert.equal(formatRulerLabel(5), "0:05");
  assert.equal(formatRulerLabel(90), "1:30");
  assert.equal(formatRulerLabel(2.5), "0:02.5");
});
