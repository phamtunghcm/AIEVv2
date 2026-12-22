// Chạy: npx tsx --test apps/server/src/voiceStore.test.ts
// Tên giọng người dùng đặt → id thư mục: không bao giờ được thành đường dẫn.
import assert from "node:assert/strict";
import { test } from "node:test";
import { cleanGender, cleanName, cleanNote, makeId } from "./voiceStore.js";

const code = (f: () => unknown): string => {
  try {
    f();
  } catch (e) {
    return (e as { code?: string }).code ?? "ERR";
  }
  return "OK";
};

test("cleanName: gộp khoảng trắng, bắt buộc có, tối đa 80 ký tự", () => {
  assert.equal(cleanName("  Giọng   của  Tùng "), "Giọng của Tùng");
  for (const bad of ["", "   ", null, undefined, 5, {}]) assert.equal(code(() => cleanName(bad)), "VOICE_NAME_REQUIRED", String(bad));
  assert.equal(cleanName("x".repeat(80)).length, 80);
  assert.equal(code(() => cleanName("x".repeat(81))), "VOICE_NAME_TOO_LONG");
});

test("cleanNote: tuỳ chọn, trim, tối đa 500; không phải chuỗi → rỗng", () => {
  assert.equal(cleanNote(undefined), "");
  assert.equal(cleanNote(5), "");
  assert.equal(cleanNote("  ghi chú "), "ghi chú");
  assert.equal(cleanNote("n".repeat(500)).length, 500);
  assert.equal(code(() => cleanNote("n".repeat(501))), "VOICE_NOTE_TOO_LONG");
});

test("cleanGender: mặc định trung tính; chỉ nhận giá trị trong danh sách", () => {
  for (const empty of [undefined, null, ""]) assert.equal(cleanGender(empty), "trung-tinh");
  assert.equal(cleanGender("nam"), "nam");
  assert.equal(cleanGender("nu"), "nu");
  for (const bad of ["male", "NAM", 1, {}]) assert.equal(code(() => cleanGender(bad)), "INVALID_GENDER", String(bad));
});

test("makeId: bỏ dấu tiếng Việt, kebab-case; tên toàn ký tự lạ → 'giong'; tên độc hại không thoát khỏi thư mục", () => {
  assert.equal(makeId("Giọng Đẹp của Tùng", new Set()), "giong-dep-cua-tung");
  assert.equal(makeId("???", new Set()), "giong");
  for (const evil of ["../../etc/passwd", "..\\..\\x", "/abs/path", "a/b", "a\0b"]) {
    const id = makeId(evil, new Set());
    assert.match(id, /^[a-z0-9]+(-[a-z0-9]+)*$/, `${JSON.stringify(evil)} → ${id}`);
    assert.ok(!id.includes("..") && !id.includes("/") && !id.includes("\\"));
  }
  for (const reserved of ["con", "NUL", "com1"]) assert.equal(code(() => makeId(reserved, new Set())), "INVALID_VOICE_NAME", `${reserved}: tên thiết bị Windows bị từ chối`);
});

test("makeId: trùng id thì thêm hậu tố -2, -3...", () => {
  assert.equal(makeId("Mẫu", new Set(["mau"])), "mau-2");
  assert.equal(makeId("Mẫu", new Set(["mau", "mau-2"])), "mau-3");
  assert.equal(makeId("Mẫu", new Set(["khac"])), "mau");
});
