// Chạy: npx tsx --test apps/server/src/queueAgent.test.ts
// Nạp queue/agent trên DB tạm (AIEV_DATA_DIR) - không đụng dữ liệu thật.
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { after, test } from "node:test";

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "aiev-qa-test-"));
process.env.AIEV_DATA_DIR = tmp;
delete process.env.QUEUE_CONCURRENCY;
const q = await import("./queue.js");
const ag = await import("./agent.js");

after(() => {
  fs.rmSync(tmp, { recursive: true, force: true });
  setImmediate(() => process.exit(process.exitCode ?? 0)); // queue/agent có thể giữ handle mở
});

const job = (type: string, projectId = "demo") => ({ type, projectId }) as never;

test("busyKeyOf: namespace theo loại nguồn - 'demo' của ảnh/cắt/t2v/dịch/video không chặn nhau, cùng loại cùng id thì cùng khoá", () => {
  const keys = ["image-gen", "auto-cut", "text-to-video", "translate-video", "assemble-draft"].map((t) => q.busyKeyOf(job(t)));
  assert.deepEqual(keys, ["img:demo", "cut:demo", "t2v:demo", "tvd:demo", "vid:demo"]);
  assert.equal(new Set(keys).size, 5);
  for (const t of ["scene-draft", "scene-final", "assemble-draft", "assemble-final", "auto-trim"]) {
    assert.equal(q.busyKeyOf(job(t)), "vid:demo", `${t} cùng khoá video (auto-trim ghi đè asset của chính project)`);
  }
  assert.notEqual(q.busyKeyOf(job("scene-draft", "a")), q.busyKeyOf(job("scene-draft", "b")));
});

test("stripAnsi: bỏ mã màu/điều khiển con trỏ, giữ nguyên chữ (kể cả tiếng Việt)", () => {
  assert.equal(q.stripAnsi("\u001b[31mlỗi\u001b[0m đỏ"), "lỗi đỏ");
  assert.equal(q.stripAnsi("\u001b[2K\u001b[1G50%"), "50%");
  assert.equal(q.stripAnsi("không có mã"), "không có mã");
});

test("maxConcurrent: biến môi trường QUEUE_CONCURRENCY thắng, kẹp tối đa 4; giá trị sai bị bỏ qua", () => {
  process.env.QUEUE_CONCURRENCY = "3";
  assert.equal(q.maxConcurrent(), 3);
  process.env.QUEUE_CONCURRENCY = "99";
  assert.equal(q.maxConcurrent(), 4);
  for (const bad of ["0", "-2", "abc", ""]) {
    process.env.QUEUE_CONCURRENCY = bad;
    const n = q.maxConcurrent();
    assert.ok(n >= 1 && n <= 4, `${bad} → ${n}`);
  }
  delete process.env.QUEUE_CONCURRENCY;
});

test("isBuildGoal: chỉ phiên dựng video (final/draft) mới bị giới hạn lượt chạy lại", () => {
  assert.equal(ag.isBuildGoal("final"), true);
  assert.equal(ag.isBuildGoal("draft"), true);
  for (const g of [null, undefined, "", "chat", "FINAL"]) assert.equal(ag.isBuildGoal(g as never), false, String(g));
});

test("isoAtOrAfter: a hỏng → false; b hỏng → true; bằng nhau → true", () => {
  assert.equal(ag.isoAtOrAfter("2026-01-02T00:00:00Z", "2026-01-01T00:00:00Z"), true);
  assert.equal(ag.isoAtOrAfter("2026-01-01T00:00:00Z", "2026-01-01T00:00:00Z"), true);
  assert.equal(ag.isoAtOrAfter("2026-01-01T00:00:00Z", "2026-01-02T00:00:00Z"), false);
  for (const bad of [null, undefined, "rác"]) assert.equal(ag.isoAtOrAfter(bad, "2026-01-01T00:00:00Z"), false, String(bad));
  assert.equal(ag.isoAtOrAfter("2026-01-01T00:00:00Z", "rác"), true);
  assert.equal(ag.isoAtOrAfter("2026-01-01T00:00:00Z", null), true);
});
