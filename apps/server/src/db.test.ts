// Chạy: npx tsx --test apps/server/src/db.test.ts
// DB thật nhưng ở THƯ MỤC TẠM (AIEV_DATA_DIR) - tuyệt đối không đụng app.sqlite của người dùng.
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { after, test } from "node:test";

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "aiev-db-test-"));
process.env.AIEV_DATA_DIR = tmp;
const db = await import("./db.js");
const { paths } = await import("./config.js");

after(() => fs.rmSync(tmp, { recursive: true, force: true }));

test("an toàn: test dùng thư mục tạm, không phải DB thật", () => {
  assert.equal(paths.dataDir, tmp);
  assert.ok(fs.existsSync(path.join(tmp, "app.sqlite")));
});

test("createJob/getJob/updateJob: job mới 'queued', patch chỉ đổi field được phép", () => {
  const j = db.createJob({ id: "j1", projectId: "p1", type: "assemble-draft" });
  assert.equal(j.status, "queued");
  assert.equal(j.progress, 0);
  assert.equal(j.sceneId, null);
  db.updateJob("j1", { status: "running", progress: 40, step: "đang dựng", startedAt: "2026-01-01T00:00:00.000Z" });
  const r = db.getJob("j1")!;
  assert.deepEqual([r.status, r.progress, r.step, r.startedAt, r.projectId], ["running", 40, "đang dựng", "2026-01-01T00:00:00.000Z", "p1"]);
  db.updateJob("j1", {});
  db.updateJob("j1", { id: "hack", projectId: "evil" } as never);
  assert.equal(db.getJob("j1")!.projectId, "p1", "không đổi được projectId/id qua patch");
  assert.equal(db.getJob("nope"), undefined);
});

test("appendJobLog nối từng dòng; jobToApi bỏ log", () => {
  db.appendJobLog("j1", "một");
  db.appendJobLog("j1", "hai");
  const row = db.getJob("j1")!;
  assert.equal(row.log, "một\nhai\n");
  assert.ok(!("log" in db.jobToApi(row)));
});

test("listJobs: mới nhất trước, lọc theo project, limit được kẹp [1,500] và làm tròn", () => {
  for (let i = 0; i < 5; i++) db.createJob({ id: `l${i}`, projectId: i % 2 ? "pa" : "pb", type: "scene-draft", sceneId: `s${i}` });
  const all = db.listJobs(500);
  assert.equal(all[0].id, "l4", "mới nhất đứng đầu (kể cả cùng mili giây nhờ rowid)");
  assert.deepEqual(db.listJobs(50, "pa").map((j) => j.id), ["l3", "l1"]);
  assert.equal(db.listJobs(2.5).length, 2, "limit lẻ không làm SQLite ném lỗi");
  assert.equal(db.listJobs(0).length, 1, "limit 0 kẹp lên 1");
  assert.equal(db.listJobs(-9).length, 1);
  assert.ok(db.listJobs(99999).length <= 500);
});

test("hasActiveJobForProject: phải đúng owner (cùng id 'demo' của video và phiên dịch không chặn nhau)", () => {
  db.createJob({ id: "d1", projectId: "demo", type: "assemble-draft" });
  assert.equal(db.hasActiveJobForProject("demo", "video"), true);
  assert.equal(db.hasActiveJobForProject("demo", "translate-video"), false);
  assert.equal(db.hasActiveJobForProject("khac", "video"), false);
  db.createJob({ id: "d2", projectId: "demo", type: "translate-video" });
  assert.equal(db.hasActiveJobForProject("demo", "translate-video"), true);
  db.updateJob("d1", { status: "done" });
  assert.equal(db.hasActiveJobForProject("demo", "video"), false, "job xong thì không còn chặn");
});

test("hasActiveRenderJobForProject: chỉ tính job render, không tính auto-trim", () => {
  db.createJob({ id: "r1", projectId: "rp", type: "auto-trim" as never });
  assert.equal(db.hasActiveRenderJobForProject("rp"), false);
  db.createJob({ id: "r2", projectId: "rp", type: "assemble-final" });
  assert.equal(db.hasActiveRenderJobForProject("rp"), true);
  db.updateJob("r2", { status: "failed" });
  assert.equal(db.hasActiveRenderJobForProject("rp"), false);
});

test("hasDoneAssembleDraft: cổng final; draft của project ĐÃ XOÁ (cũ hơn since) không mở cổng cho project mới cùng id", () => {
  db.createJob({ id: "a1", projectId: "gate", type: "assemble-draft" });
  assert.equal(db.hasDoneAssembleDraft("gate"), false, "chưa done");
  db.updateJob("a1", { status: "done" });
  assert.equal(db.hasDoneAssembleDraft("gate"), true);
  assert.equal(db.hasDoneAssembleDraft("gate", "2000-01-01T00:00:00.000Z"), true);
  assert.equal(db.hasDoneAssembleDraft("gate", "2999-01-01T00:00:00.000Z"), false, "project tạo SAU job → job cũ không tính");
  assert.equal(db.hasDoneAssembleDraft("khac"), false);
});

test("failStaleRunningJobs: job running/queued treo từ lần chạy trước đều thành failed; job done giữ nguyên", () => {
  db.createJob({ id: "s1", projectId: "stale", type: "scene-draft" });
  db.createJob({ id: "s2", projectId: "stale", type: "scene-draft" });
  db.createJob({ id: "s3", projectId: "stale", type: "scene-draft" });
  db.updateJob("s1", { status: "running" });
  db.updateJob("s3", { status: "done" });
  assert.ok(db.countQueuedJobs() >= 1);
  db.failStaleRunningJobs();
  assert.equal(db.getJob("s1")!.status, "failed");
  assert.equal(db.getJob("s2")!.status, "failed");
  assert.equal(db.getJob("s3")!.status, "done");
  assert.ok(db.getJob("s1")!.finishedAt);
  assert.equal(db.countQueuedJobs(), 0);
  assert.deepEqual(db.getRunningJobs(), []);
  assert.equal(db.getRunningJob(), undefined);
});

test("token usage: cộng theo project; timeline theo ngày + provider", () => {
  db.addTokenUsage("c1", "tp", 100, 50, 0.5);
  db.addTokenUsage("c1", "tp", 10, 5, 0.25, "gemini");
  db.addTokenUsage("c2", null, 1, 1, 9);
  const byP = db.tokensByProject();
  assert.deepEqual(byP.tp, { tokens: 165, costUsd: 0.75 });
  assert.ok(!("null" in byP), "dòng không có project không vào bảng theo project");
  const tl = db.usageTimeline(7);
  assert.ok(tl.length >= 1);
  const today = tl[tl.length - 1];
  assert.equal(today.tokens, 167);
  assert.equal(today.tokensIn, 111);
  assert.equal(today.tokensOut, 56);
  assert.equal(today.byProvider.gemini, 15);
  assert.equal(today.byProvider.claude, 152);
});

test("chat: tạo phiên, đổi trạng thái, đếm resume, lưu tin nhắn theo thứ tự, tìm chuỗi trong tin người dùng", () => {
  const s = db.createChatSession("cs1", "Phiên thử", "p1");
  assert.equal(s.sessionId, "cs1");
  assert.equal(s.status, "idle");
  assert.equal(db.getChatSession("nope"), undefined);
  db.setChatSessionStatus("cs1", "running");
  assert.equal(db.getChatSession("cs1")!.status, "running");
  assert.equal(db.bumpResumeAttempts("cs1"), 1);
  assert.equal(db.bumpResumeAttempts("cs1"), 2);
  db.resetResumeAttempts("cs1");
  assert.equal(db.getChatSession("cs1")!.resumeAttempts, 0);
  db.addChatMessage("cs1", "user", "text", "xin chào XYZ123");
  db.addChatMessage("cs1", "assistant", "text", "chào anh");
  assert.deepEqual(db.listChatMessages("cs1").map((m) => m.role), ["user", "assistant"]);
  assert.equal(db.chatSessionHasUserMessageContaining("cs1", "XYZ123"), true);
  assert.equal(db.chatSessionHasUserMessageContaining("cs1", "chào anh"), false, "chỉ tìm trong tin của người dùng");
  assert.equal(db.chatSessionHasUserMessageContaining("cs1", "xyz123"), false, "phân biệt hoa thường");
  assert.equal(db.chatSessionHasUserMessageContaining("cs1", "%"), false, "ký tự LIKE không là ký tự đại diện");
});
