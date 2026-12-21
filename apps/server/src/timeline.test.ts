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
