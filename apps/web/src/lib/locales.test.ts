// Chạy: npx tsx --test src/lib/locales.test.ts
// vi và en phải luôn khớp: thêm key một bên mà quên bên kia là lỗi hiển thị chỉ lộ ra khi đổi ngôn ngữ.
import assert from "node:assert/strict";
import { test } from "node:test";
import { en } from "./locales/en.js";
import { vi } from "./locales/vi.js";

const placeholders = (s: string) => [...s.matchAll(/\{(\w+)\}/g)].map((m) => m[1]).sort().join(",");

test("vi và en có đúng cùng một bộ key", () => {
  const missingInEn = Object.keys(vi).filter((k) => !(k in en));
  const extraInEn = Object.keys(en).filter((k) => !(k in vi));
  assert.deepEqual(missingInEn.slice(0, 10), [], `thiếu ở en (${missingInEn.length})`);
  assert.deepEqual(extraInEn.slice(0, 10), [], `thừa ở en (${extraInEn.length})`);
});

test("mọi chuỗi đều không rỗng", () => {
  for (const [name, dict] of [["vi", vi], ["en", en]] as const) {
    const empty = Object.entries(dict).filter(([, v]) => typeof v !== "string" || !v.trim()).map(([k]) => k);
    assert.deepEqual(empty.slice(0, 10), [], `${name} có chuỗi rỗng`);
  }
});

test("placeholder {tên} giống nhau ở hai ngôn ngữ (dịch không được làm mất/đổi biến)", () => {
  const bad = Object.keys(vi).filter((k) => k in en && placeholders(vi[k]) !== placeholders(en[k]));
  assert.deepEqual(bad.slice(0, 10), [], `lệch placeholder (${bad.length})`);
});

test("key theo quy ước: chữ thường/số/chấm/gạch nối, không khoảng trắng", () => {
  const bad = Object.keys(vi).filter((k) => !/^[a-z0-9][a-z0-9._-]*$/i.test(k));
  assert.deepEqual(bad.slice(0, 10), []);
});
