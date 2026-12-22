import assert from "node:assert/strict";
import { test } from "node:test";
import { colorNameVi } from "./colorName";

test("colorNameVi names common palette colors", () => {
  assert.equal(colorNameVi("#FFFFFF"), "Trắng");
  assert.equal(colorNameVi("#000000"), "Đen");
  assert.equal(colorNameVi("#FF0033"), "Đỏ");
  assert.equal(colorNameVi("#FFEA00"), "Vàng");
  assert.equal(colorNameVi("#00FF66"), "Xanh lá");
  assert.equal(colorNameVi("#0A84FF"), "Xanh dương");
  assert.equal(colorNameVi("#00E5FF"), "Xanh lơ");
  assert.equal(colorNameVi("#D500F9"), "Tím hồng");
  assert.equal(colorNameVi("#808080"), "Xám");
  assert.equal(colorNameVi("rgba(0,0,0,0.5)"), "rgba(0,0,0,0.5)");
});
