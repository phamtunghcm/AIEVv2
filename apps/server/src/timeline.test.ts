// Chạy: npx tsx --test apps/server/src/timeline.test.ts
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";
import { sceneSourceRangeIssues, validateTimelinePatch } from "./timeline.js";

const dir = fs.mkdtempSync(path.join(os.tmpdir(), "tl-test-"));
const scene = (o: Record<string, unknown> = {}) => ({ id: "s1", srcVideo: "assets/a.mov", from: 0, to: 3, ...o });
const issues = (scenes: unknown[]) => validateTimelinePatch({ scenes }, dir);
const msgs = (scenes: unknown[]) => issues(scenes).map((i) => `${i.path}: ${i.message}`);

test("scene hợp lệ không có lỗi", () => {
  assert.deepEqual(
    issues([scene()]).filter((i) => !i.path.endsWith("srcVideo")),
    [],
  );
});

test("scene.id: chặn ../, ký tự lệnh, quá dài, rỗng; nhận id an toàn", () => {
  for (const bad of ["../../x", "a';rm -rf /;'", "a".repeat(81), "", "a..b", "-x", "a b", "<img src=x>"]) {
    assert.ok(msgs([scene({ id: bad })]).some((m) => m.includes(".id")), `phải chặn id ${JSON.stringify(bad)}`);
  }
  for (const ok of ["s1", "vid-50-tc8-d-c1", "scene_2.final", "a".repeat(80)]) {
    assert.ok(!msgs([scene({ id: ok })]).some((m) => m.includes(".id")), `phải nhận id ${ok}`);
  }
});

test("scene.id trùng bị báo", () => {
  assert.ok(msgs([scene(), scene()]).some((m) => m.includes("trùng")));
});

test("to <= from và from âm bị chặn", () => {
  assert.ok(msgs([scene({ from: 2, to: 2 })]).some((m) => m.includes(".to")));
  assert.ok(msgs([scene({ from: 4, to: 1 })]).some((m) => m.includes(".to")));
  assert.ok(msgs([scene({ from: -5, to: 2 })]).length > 0);
});

test("đường dẫn media: chặn ../, URL, file://", () => {
  for (const bad of ["../../../etc/hosts", "http://example.com/x.mp4", "file:///etc/hosts"]) {
    assert.ok(msgs([scene({ srcVideo: bad })]).length > 0, `phải chặn ${bad}`);
  }
});

test("sceneSourceRangeIssues: không phát hiện gì khi file thiếu / không đo được", async () => {
  const out = await sceneSourceRangeIssues({ scenes: [scene({ to: 99 })] } as never, dir);
  assert.deepEqual(out, []);
});

// Cần một clip thật; lấy từ project mẫu, không có thì bỏ qua (ffmpeg rút gọn không tự tạo clip được).
const SAMPLE = path.resolve(import.meta.dirname, "../../../video-projects/gioi-thieu-chung-phat-lam/assets/vid-37-tc5-chamsoc-canhtay-doc-01.mov");
test("sceneSourceRangeIssues: file thật - to vượt độ dài bị báo, to hợp lệ thì không", { skip: !fs.existsSync(SAMPLE) }, async () => {
  const proj = fs.mkdtempSync(path.join(os.tmpdir(), "tl-real-"));
  try {
    fs.mkdirSync(path.join(proj, "assets"));
    fs.copyFileSync(SAMPLE, path.join(proj, "assets", "a.mov"));
    const bad = await sceneSourceRangeIssues({ scenes: [scene({ to: 99 })] } as never, proj);
    assert.equal(bad.length, 1);
    assert.equal(bad[0].path, "scenes[0].to");
    const ok = await sceneSourceRangeIssues({ scenes: [scene({ from: 0, to: 3 })] } as never, proj);
    assert.deepEqual(ok, []);
  } finally {
    fs.rmSync(proj, { recursive: true, force: true });
  }
});

test("fuzz validateTimelinePatch: dữ liệu rác bất kỳ không bao giờ ném lỗi và luôn trả mảng", () => {
  let a = 12345;
  const rnd = () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  const junk = (depth = 0): unknown => {
    const k = Math.floor(rnd() * 12);
    if (depth > 3) return k % 2 ? "x" : 0;
    switch (k) {
      case 0: return null;
      case 1: return undefined;
      case 2: return NaN;
      case 3: return Infinity;
      case 4: return -1e308;
      case 5: return "../../etc/passwd";
      case 6: return "a".repeat(1 + Math.floor(rnd() * 300));
      case 7: return Math.floor(rnd() * 1000) - 500;
      case 8: return [junk(depth + 1), junk(depth + 1)];
      case 9: return { id: junk(depth + 1), from: junk(depth + 1), to: junk(depth + 1), srcVideo: junk(depth + 1), speed: junk(depth + 1), zoom: junk(depth + 1) };
      case 10: return { __proto__: { polluted: 1 }, constructor: junk(depth + 1) };
      default: return {};
    }
  };
  const keys = ["scenes", "subtitles", "captions", "overlays", "audio", "layers", "subtitleStyle", "watermark", "unknownKey", "__proto__"];
  for (let i = 0; i < 3000; i++) {
    const patch: Record<string, unknown> = {};
    for (const k of keys) if (rnd() < 0.5) patch[k] = junk();
    let out: unknown;
    assert.doesNotThrow(() => {
      out = validateTimelinePatch(patch as never, dir);
    }, `iter ${i}: ${JSON.stringify(patch).slice(0, 200)}`);
    assert.ok(Array.isArray(out), `iter ${i}: phải trả mảng`);
  }
  assert.equal(({} as Record<string, unknown>).polluted, undefined, "không ô nhiễm prototype");
});

test("trần số phần tử: mảng khổng lồ bị từ chối sớm, mảng lớn hợp lý vẫn nhận", () => {
  const many = (n: number) => Array.from({ length: n }, (_, i) => scene({ id: `s${i}`, to: 3 }));
  const big = validateTimelinePatch({ scenes: many(2001) }, dir);
  assert.ok(big.some((i) => i.path === "scenes" && i.message.includes("quá nhiều")));
  assert.equal(big.length, 1, "chỉ báo một lỗi, không soi từng phần tử");
  assert.ok(!validateTimelinePatch({ scenes: many(500) }, dir).some((i) => i.message.includes("quá nhiều")));
  const cues = Array.from({ length: 20001 }, (_, i) => ({ from: i, durationInFrames: 1, text: "x" }));
  assert.ok(validateTimelinePatch({ subtitles: cues }, dir).some((i) => i.path === "subtitles"));
});
