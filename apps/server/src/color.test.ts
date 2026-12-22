// Chạy: npx tsx --test apps/server/src/color.test.ts
import assert from "node:assert/strict";
import { test } from "node:test";
import { DEFAULT_ADJUST, GRADE_PRESETS, TONEMAP_FILTER, adjustFilter, buildFilterChain, isDefaultAdjust, normAdjust } from "./color.js";

test("normAdjust: thiếu/sai kiểu → mặc định; ngoài khoảng → kẹp; không sửa DEFAULT_ADJUST", () => {
  for (const bad of [null, undefined, 5, "x"]) assert.deepEqual(normAdjust(bad), DEFAULT_ADJUST);
  assert.deepEqual(normAdjust({ brightness: "0.2", contrast: NaN, saturation: Infinity }), DEFAULT_ADJUST);
  const r = normAdjust({ brightness: 9, contrast: 0, saturation: 99, gamma: -3, temperature: 100000, vibrance: -9 });
  assert.deepEqual(r, { brightness: 0.3, contrast: 0.7, saturation: 2, gamma: 0.7, temperature: 9500, vibrance: -0.5 });
  assert.equal(normAdjust({ temperature: 100 }).temperature, 4000);
  r.brightness = 1;
  assert.equal(DEFAULT_ADJUST.brightness, 0, "trả bản sao");
});

test("isDefaultAdjust / adjustFilter: mặc định thì rỗng; chỉ in field khác mặc định", () => {
  assert.equal(isDefaultAdjust(DEFAULT_ADJUST), true);
  assert.equal(adjustFilter(DEFAULT_ADJUST), "");
  for (const k of Object.keys(DEFAULT_ADJUST) as Array<keyof typeof DEFAULT_ADJUST>) {
    const a = { ...DEFAULT_ADJUST, [k]: DEFAULT_ADJUST[k] + 0.1 };
    assert.equal(isDefaultAdjust(a), false, k);
    assert.notEqual(adjustFilter(a), "", k);
  }
  assert.equal(adjustFilter({ ...DEFAULT_ADJUST, brightness: 0.1, contrast: 1.2 }), "eq=brightness=0.1:contrast=1.2");
  assert.equal(adjustFilter({ ...DEFAULT_ADJUST, saturation: 0 }), "eq=saturation=0", "bão hoà 0 (đen trắng) vẫn phải in");
  assert.equal(adjustFilter({ ...DEFAULT_ADJUST, gamma: 1.1, temperature: 5000.4, vibrance: 0.2 }), "eq=gamma=1.1,colortemperature=temperature=5000,vibrance=intensity=0.2");
});

test("buildFilterChain: thứ tự tonemap → preset → chỉnh tay; không có gì thì null; preset lạ bị bỏ", () => {
  assert.equal(buildFilterChain(null, false), null);
  assert.equal(buildFilterChain(null, false, DEFAULT_ADJUST), null);
  assert.equal(buildFilterChain("khong-co", false), null, "preset lạ không chèn gì");
  assert.equal(buildFilterChain(null, true), TONEMAP_FILTER);
  const p = GRADE_PRESETS[0];
  assert.equal(buildFilterChain(p.id, false), p.filter);
  assert.equal(buildFilterChain(p.id, true, { ...DEFAULT_ADJUST, brightness: 0.1 }), `${TONEMAP_FILTER},${p.filter},eq=brightness=0.1`);
});

test("GRADE_PRESETS: id duy nhất kebab, có nhãn và filter, filter không chứa ký tự phá lệnh", () => {
  const ids = GRADE_PRESETS.map((p) => p.id);
  assert.equal(new Set(ids).size, ids.length);
  for (const p of GRADE_PRESETS) {
    assert.match(p.id, /^[a-z0-9]+(-[a-z0-9]+)*$/);
    assert.ok(p.label.trim() && p.filter.trim());
    assert.ok(!/[;\n`$]/.test(p.filter), `filter an toàn: ${p.id}`);
  }
});
