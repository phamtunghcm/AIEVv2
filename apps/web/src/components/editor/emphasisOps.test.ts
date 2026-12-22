import assert from "node:assert/strict";
import { test } from "node:test";
import { autoEmphasisAll, clearEmphasisAll, toggleSubtitleWord } from "./emphasisOps";

const tl = () => ({
  subtitles: [{ from: 0, durationInFrames: 30, text: "Giảm 50% liệu trình massage" }, { from: 30, durationInFrames: 30, text: "Đau cổ", emphasis: ["Đau"] }],
  captions: [{ from: 0, durationInFrames: 30, words: [{ text: "Giảm", start: 0, end: 5 }, { text: "50%", start: 5, end: 10 }] }],
  overlays: [{ from: 0, durationInFrames: 30, parts: [{ t: "Ưu đãi" }, { t: "giảm 50% hôm nay" }] }],
  scenes: [],
}) as never;

test("toggle adds then removes a word", () => {
  const a = toggleSubtitleWord(tl(), 0, "massage,");
  assert.deepEqual(a.subtitles[0].emphasis, ["massage"]);
  const b = toggleSubtitleWord(a, 0, "Massage");
  assert.equal(b.subtitles[0].emphasis, undefined);
});

test("auto keeps manual picks unless overwrite, covers karaoke and hook", () => {
  const a = autoEmphasisAll(tl());
  assert.ok((a.subtitles[0].emphasis as string[] | undefined)?.includes("50%"));
  assert.deepEqual(a.subtitles[1].emphasis, ["Đau"]);
  assert.equal(a.captions[0].words[1].hi, true);
  assert.ok((a.overlays[0].emphasis as string[] | undefined)?.includes("50%"));
  const o = autoEmphasisAll(tl(), true);
  assert.deepEqual(o.subtitles[1].emphasis, ["Đau"]);
  assert.ok((o.subtitles[0].emphasis as string[] | undefined)?.includes("50%"));
  const c = clearEmphasisAll(a);
  assert.equal(c.subtitles[0].emphasis, undefined);
  assert.equal(c.captions[0].words[1].hi, undefined);
  assert.equal(c.overlays[0].emphasis, undefined);
});
