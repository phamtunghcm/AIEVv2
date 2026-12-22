// Chạy: npx tsx --test apps/server/src/videoStyles.test.ts
// Kiểm hợp đồng của DỮ LIỆU hạt giống (50 phong cách dựng sẵn) - đây là thứ đi thẳng vào prompt ảnh.
import assert from "node:assert/strict";
import { test } from "node:test";
import { BUILTIN_VIDEO_STYLES, VIDEO_STYLE_PALETTES, builtinVideoStyle, isBuiltinVideoStyle } from "./videoStyles.js";
import { isKebabCase } from "./util.js";

test("hạt giống: id duy nhất, kebab-case, đủ 50 phong cách", () => {
  const ids = BUILTIN_VIDEO_STYLES.map((s) => s.id);
  assert.equal(new Set(ids).size, ids.length, "id không trùng");
  assert.equal(ids.length, 50);
  for (const id of ids) assert.ok(isKebabCase(id), `id kebab-case: ${id}`);
});

test("hạt giống: mỗi phong cách đủ trường, palette hợp lệ, art viết tiếng Anh", () => {
  for (const s of BUILTIN_VIDEO_STYLES) {
    assert.ok(s.name.trim(), `${s.id}: có tên`);
    assert.ok(s.art.trim().length >= 40, `${s.id}: art đủ dài để chỉ đạo`);
    assert.ok(s.avoid.trim(), `${s.id}: có phần cần tránh`);
    assert.ok(s.motion.trim(), `${s.id}: có chỉ đạo chuyển động`);
    assert.ok(VIDEO_STYLE_PALETTES.includes(s.palette), `${s.id}: palette hợp lệ`);
    // art cho Gemini: không dấu tiếng Việt (model bám tiếng Anh tốt hơn)
    assert.ok(!/[\u00C0-\u1EF9]/.test(s.art), `${s.id}: art phải là tiếng Anh (không chữ có dấu)`);
  }
});

test("hạt giống: không có chuỗi chèn lệnh/URL/đường dẫn vào prompt", () => {
  for (const s of BUILTIN_VIDEO_STYLES) {
    for (const f of [s.name, s.art, s.avoid, s.motion]) {
      assert.ok(!/https?:\/\//i.test(f), `${s.id}: không URL`);
      assert.ok(!/\.\.[\\/]/.test(f), `${s.id}: không đường dẫn tương đối`);
      assert.ok(!/ignore (all|previous)|system prompt/i.test(f), `${s.id}: không câu chèn chỉ thị`);
    }
  }
});

test("phong cách loose có ít nhất vài cái (mực tàu, Đông Hồ, ảnh thật đã nêu trong CLAUDE.md)", () => {
  const loose = BUILTIN_VIDEO_STYLES.filter((s) => s.palette === "loose");
  assert.ok(loose.length >= 3, `loose=${loose.length}`);
});

test("isBuiltinVideoStyle / builtinVideoStyle: nhận đúng id, trả bản mới có mốc thời gian", () => {
  const first = BUILTIN_VIDEO_STYLES[0];
  assert.equal(isBuiltinVideoStyle(first.id), true);
  assert.equal(isBuiltinVideoStyle("khong-co-xyz"), false);
  const b = builtinVideoStyle(first.id);
  assert.ok(b);
  assert.equal(b.id, first.id);
  assert.ok(Date.parse(b.createdAt) > 0 && Date.parse(b.updatedAt) > 0);
  assert.equal(builtinVideoStyle("khong-co-xyz"), null);
  b.art = "đã sửa";
  assert.notEqual(BUILTIN_VIDEO_STYLES[0].art, "đã sửa", "không làm bẩn hạt giống");
});
