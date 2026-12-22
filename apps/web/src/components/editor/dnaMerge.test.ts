import assert from "node:assert/strict";
import { test } from "node:test";
import { mergeDna } from "./dnaMerge";

const mk = (b: number, shot: number | null, pal: string[]) => ({
  kind: shot === null ? "image" : "video",
  durationSec: 10, width: 1080, height: 1920, fps: 30, aspect: "9:16",
  stats: { luma: 0.4, contrastSpread: 0.7, saturation: 0.4, warmth: 0.1, vignette: 0.1, sharpness: 0.02 },
  colorAdjust: { brightness: b, contrast: 0, saturation: 0, temperature: 0, tint: 0, vignette: 0, blur: 0 },
  cuts: shot === null ? null : { count: 5, avgShotSec: shot, perMinute: 60 / shot, pace: "vừa", times: [] },
  audio: null, palette: pal,
}) as never;

test("mergeDna averages colors, ignores images for pacing, interleaves palette", () => {
  assert.equal(mergeDna([]), null);
  const m = mergeDna([mk(0.2, 2, ["#111111", "#222222"]), mk(-0.2, 4, ["#333333"]), mk(0, null, ["#444444"])])!;
  assert.equal(m.colorAdjust.brightness, 0);
  assert.equal(m.cuts?.avgShotSec, 3);
  assert.deepEqual(m.palette.slice(0, 4), ["#111111", "#333333", "#444444", "#222222"]);
});
