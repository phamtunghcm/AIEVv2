// Chạy: npx tsx --test apps/server/src/settingsAndOverlay.test.ts
import assert from "node:assert/strict";
import { test } from "node:test";
import { defaultOverlay, normOverlay } from "./imageMeta.js";
import { DEFAULT_RENDER_SETTINGS, maxWorkers, normalizeSettings } from "./renderSettings.js";

test("normOverlay: dữ liệu rác trả bản sao của base, không sửa base", () => {
  const base = { ...defaultOverlay(), stats: [{ label: "a", value: "1" }] };
  for (const bad of [null, undefined, 3, "x", []]) {
    const r = normOverlay(bad, base);
    assert.deepEqual(r, base);
    assert.notEqual(r.stats, base.stats, "stats là bản sao");
  }
  const r = normOverlay({ title: "T" }, base);
  r.stats.push({ label: "z", value: "z" });
  assert.equal(base.stats.length, 1, "base không bị đổi");
});

test("normOverlay: chỉ nhận đúng kiểu; position lạ giữ base; stats ép về chuỗi, bỏ phần tử không phải object", () => {
  const r = normOverlay({ title: 5, subtitle: "S", cta: "Mua", showLogo: "no", position: "giua-troi", stats: [null, "x", [], { label: 1, value: 99 }, { label: "L", value: "V" }, { label: "n" }] });
  assert.equal(r.title, "", "title không phải chuỗi → giữ base");
  assert.equal(r.subtitle, "S");
  assert.equal(r.cta, "Mua");
  assert.equal(r.showLogo, true, "không phải boolean → giữ base");
  assert.equal(r.position, "auto");
  assert.deepEqual(r.stats, [{ label: "", value: "99" }, { label: "L", value: "V" }, { label: "n", value: "" }]);
  assert.equal(normOverlay({ showLogo: false }).showLogo, false);
  assert.equal(normOverlay({ stats: "no" }, { ...defaultOverlay(), stats: [{ label: "k", value: "v" }] }).stats.length, 1, "stats không phải mảng → giữ base");
});

test("normalizeSettings: rỗng → mặc định; số bị làm tròn và kẹp; kiểu sai bị bỏ qua", () => {
  assert.deepEqual(normalizeSettings({}), DEFAULT_RENDER_SETTINGS);
  const r = normalizeSettings({ workers: 99999, remotionConcurrency: -4, queueConcurrency: 99, draftFps: 5, aiMaxAttempts: 0, aiMaxTurns: 1 });
  assert.equal(r.workers, maxWorkers);
  assert.equal(r.remotionConcurrency, 0);
  assert.equal(r.queueConcurrency, 4);
  assert.equal(r.draftFps, 10);
  assert.equal(r.aiMaxAttempts, 1, "sàn 1: 0 lượt nghĩa là phiên chết ngay");
  assert.equal(r.aiMaxTurns, 20, "sàn 20 lượt");
  const hi = normalizeSettings({ draftFps: 500, aiMaxAttempts: 99, aiMaxTurns: 9999, queueConcurrency: 0 });
  assert.deepEqual([hi.draftFps, hi.aiMaxAttempts, hi.aiMaxTurns, hi.queueConcurrency], [60, 12, 300, 1]);
  assert.equal(normalizeSettings({ workers: 2.6 }).workers, Math.min(3, maxWorkers), "làm tròn");
  assert.deepEqual(normalizeSettings({ workers: "8", qcGate: "yes", browserGpu: 1, updateChannel: "nightly" }), DEFAULT_RENDER_SETTINGS);
});

test("normalizeSettings: boolean, kênh cập nhật hợp lệ, draftFps null được giữ; không sửa DEFAULT", () => {
  const before = JSON.stringify(DEFAULT_RENDER_SETTINGS);
  const r = normalizeSettings({ qcGate: false, fastCapture: true, browserGpu: true, gpuEncodeDraft: true, gpuEncodeFinal: true, updateChannel: "latest", draftFps: null });
  assert.equal(r.qcGate, false);
  assert.equal(r.updateChannel, "latest");
  assert.equal(r.draftFps, null);
  assert.equal(r.fastCapture && r.browserGpu && r.gpuEncodeDraft && r.gpuEncodeFinal, true);
  assert.equal(JSON.stringify(DEFAULT_RENDER_SETTINGS), before);
});
