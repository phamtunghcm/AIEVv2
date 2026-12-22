// Chạy: npx tsx --test apps/server/src/modelEffort.test.ts
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { after, test } from "node:test";

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "aiev-me-test-"));
process.env.AIEV_DATA_DIR = tmp;
const { parseModelEffort, CLAUDE_MODEL_IDS, EFFORT_LEVELS } = await import("./routes/providers.js");
after(() => {
  fs.rmSync(tmp, { recursive: true, force: true });
  setImmediate(() => process.exit(process.exitCode ?? 0));
});

const code = (f: () => unknown): string => {
  try {
    f();
  } catch (e) {
    return (e as { code?: string }).code ?? "ERR";
  }
  return "OK";
};

test("parseModelEffort: không gửi / rỗng / null → giữ nguyên lựa chọn cũ (trả {})", () => {
  assert.deepEqual(parseModelEffort({}), {});
  assert.deepEqual(parseModelEffort({ model: "", effort: "" }), {});
  assert.deepEqual(parseModelEffort({ model: null, effort: null }), {});
  assert.deepEqual(parseModelEffort({ model: undefined }), {});
});

test("parseModelEffort: model trong danh sách và effort hợp lệ được nhận", () => {
  const m = CLAUDE_MODEL_IDS[0];
  assert.deepEqual(parseModelEffort({ model: m, effort: "high" }), { model: m, effort: "high" });
  for (const e of EFFORT_LEVELS) assert.equal(parseModelEffort({ effort: e }).effort, e);
  assert.equal(parseModelEffort({ model: "claude-future-model-9" }).model, "claude-future-model-9", "id dạng claude-* của model mới vẫn nhận");
});

test("parseModelEffort: model/effort lạ hoặc sai kiểu bị từ chối bằng 400 có mã rõ ràng", () => {
  for (const bad of ["gpt-5", "claude-", "claude-x y", "../claude-x", 5, {}, ["claude-x"]]) assert.equal(code(() => parseModelEffort({ model: bad as never })), "INVALID_MODEL", JSON.stringify(bad));
  for (const bad of ["extreme", "HIGH", 3, {}]) assert.equal(code(() => parseModelEffort({ effort: bad as never })), "INVALID_EFFORT", JSON.stringify(bad));
  assert.equal(code(() => parseModelEffort({ model: 0 as never })), "INVALID_MODEL", "0 không phải 'không gửi'");
});
