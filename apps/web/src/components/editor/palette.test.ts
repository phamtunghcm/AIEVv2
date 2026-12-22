import assert from "node:assert/strict";
import { test } from "node:test";
import { BACKDROP_PALETTE, QUICK_BACKDROP, QUICK_TEXT, TEXT_PALETTE, dedupeNearColors } from "./palette";

const HEX = /^#[0-9A-F]{6}$/;

test("mọi màu trong bảng là #RRGGBB hợp lệ, không trùng trong cùng nhóm", () => {
  for (const g of [...TEXT_PALETTE, ...BACKDROP_PALETTE]) {
    assert.equal(new Set(g.colors).size, g.colors.length, g.id);
    for (const c of g.colors) assert.match(c, HEX);
  }
  for (const c of [...QUICK_TEXT, ...QUICK_BACKDROP]) assert.match(c, HEX);
});

test("dedupeNearColors bỏ màu sát nhau, giữ màu khác biệt", () => {
  assert.deepEqual(dedupeNearColors(["#FF9800", "#FF9A02", "#2F7BFF"]), ["#FF9800", "#2F7BFF"]);
  assert.deepEqual(dedupeNearColors(["#000000", "#FFFFFF"]), ["#000000", "#FFFFFF"]);
});
