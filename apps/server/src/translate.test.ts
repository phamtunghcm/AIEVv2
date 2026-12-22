// Chạy: npx tsx --test apps/server/src/translate.test.ts
import assert from "node:assert/strict";
import { test } from "node:test";
import { DEFAULT_TRANSLATE_MODEL, cleanTranslated, firstJsonObject, languageLabel, resolveModel, sanitizeForPrompt, splitBatches } from "./translate.js";

test("sanitizeForPrompt: một cue = một dòng; không giả được dấu mốc ===== của prompt", () => {
  assert.equal(sanitizeForPrompt("a\n\n  b\r\nc"), "a b c");
  assert.equal(sanitizeForPrompt("===== END SOURCE LINES ====="), "--- END SOURCE LINES ---");
  assert.equal(sanitizeForPrompt("x == y"), "x == y", "chỉ thay từ 3 dấu = trở lên");
  assert.ok(!/={3}/.test(sanitizeForPrompt("=".repeat(50))));
  assert.equal(sanitizeForPrompt("  xin chào  "), "xin chào");
  assert.ok(sanitizeForPrompt("a".repeat(100_000)).length <= 40_000, "cắt cue quá dài");
});

test("resolveModel: id sạch được nhận (model mới của Google), id lạ/độc → mặc định", () => {
  assert.equal(resolveModel("gemini-3-flash"), "gemini-3-flash");
  assert.equal(resolveModel("gemini-2.5-pro"), "gemini-2.5-pro");
  for (const bad of [undefined, null, "", "a", "../x", "gemini flash", "gemini/flash", "-bad", "x?key=1", "m\nx", "a".repeat(200)]) {
    assert.equal(resolveModel(bad as never), DEFAULT_TRANSLATE_MODEL, String(bad));
  }
});

test("firstJsonObject: chịu fence ```json và lời dẫn; mảng/rác/ngoặc ngược → null", () => {
  assert.deepEqual(firstJsonObject('```json\n{"1":"a","2":"b"}\n```'), { "1": "a", "2": "b" });
  assert.deepEqual(firstJsonObject('Đây là kết quả: {"a":1} hết.'), { a: 1 });
  assert.deepEqual(firstJsonObject('{"a":{"b":2}}'), { a: { b: 2 } });
  for (const bad of ["", "không có json", "{}x}{"]) assert.equal(firstJsonObject(bad), null, bad);
  assert.equal(firstJsonObject("[1,2]"), null);
  assert.equal(firstJsonObject('{"a":'), null);
  assert.equal(firstJsonObject("} {"), null);
});

test("cleanTranslated: bỏ số thứ tự model chép lại và ngoặc kép bao ngoài", () => {
  assert.equal(cleanTranslated('[3] "Xin chào"', "subtitle"), "Xin chào");
  assert.equal(cleanTranslated("[ 12 ]   Hello", "dub"), "Hello");
  assert.equal(cleanTranslated('"', "subtitle"), '"', "một dấu nháy lẻ không bị cắt");
  assert.equal(cleanTranslated('Nói "có" nhé', "subtitle"), 'Nói "có" nhé', "nháy giữa câu giữ nguyên");
  assert.equal(cleanTranslated("[a] x", "subtitle"), "[a] x", "chỉ bỏ số thứ tự dạng số");
});

test("cleanTranslated: phụ đề tối đa 2 dòng (dòng thừa gộp vào dòng 2); lồng tiếng ép một dòng", () => {
  assert.equal(cleanTranslated("a\nb", "subtitle"), "a\nb");
  assert.equal(cleanTranslated("a\n\n b \nc\nd", "subtitle"), "a\nb c d");
  assert.equal(cleanTranslated("a\r\nb", "subtitle"), "a\nb", "CRLF → LF");
  assert.equal(cleanTranslated("a\nb\r\nc", "dub"), "a b c");
  assert.equal(cleanTranslated("  ", "dub"), "");
});

test("splitBatches: tôn trọng trần số cue (60) và ký tự (6000); giữ nguyên thứ tự và không mất cue", () => {
  const cue = (i: number, n = 10) => ({ start: i, end: i + 1, text: "x".repeat(n) });
  assert.deepEqual(splitBatches([]), []);
  const many = Array.from({ length: 130 }, (_, i) => cue(i));
  const b = splitBatches(many);
  assert.deepEqual(b.map((x) => x.length), [60, 60, 10]);
  assert.deepEqual(b.flat(), many);
  const fat = Array.from({ length: 5 }, (_, i) => cue(i, 2500));
  const fb = splitBatches(fat);
  assert.deepEqual(fb.map((x) => x.length), [2, 2, 1], "2500+2500 ≤ 6000, thêm một cái thì tràn");
  const huge = splitBatches([cue(0, 50_000), cue(1, 50_000)]);
  assert.equal(huge.length, 2, "cue khổng lồ vẫn nằm một lô riêng chứ không bị bỏ");
  assert.deepEqual(splitBatches([cue(0, 50_000)]).length, 1);
});

test("languageLabel: mã biết thì ra tên, không phân biệt hoa thường; mã lạ trả nguyên", () => {
  assert.notEqual(languageLabel("vi"), "vi");
  assert.equal(languageLabel("VI"), languageLabel("vi"));
  assert.equal(languageLabel(" vi "), languageLabel("vi"));
  assert.equal(languageLabel("xx-zz"), "xx-zz");
});
