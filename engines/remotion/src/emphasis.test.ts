import assert from "node:assert/strict";
import { test } from "node:test";
import { autoPickEmphasis, splitEmphasis } from "./emphasis";

test("splitEmphasis marks whole words, ignores punctuation/case, keeps spaces", () => {
  const segs = splitEmphasis("Giảm 50% trong hôm nay!", ["50%", "NAY"]);
  assert.equal(segs.map((s) => s.t).join(""), "Giảm 50% trong hôm nay!");
  assert.deepEqual(segs.filter((s) => s.em).map((s) => s.t), ["50%", "nay!"]);
  assert.deepEqual(splitEmphasis("abc", undefined), [{ t: "abc", em: false }]);
});

test("autoPickEmphasis prefers numbers and long content words, skips stopwords", () => {
  assert.ok(autoPickEmphasis("Chỉ còn 3 ngày để nhận ưu đãi", 2).includes("3"));
  assert.ok(!autoPickEmphasis("Bước 1: Mở trục lưng, đánh thức cơ thể", 2).includes("1"));
  const a = autoPickEmphasis("Giảm 50% liệu trình massage cổ vai gáy", 2);
  assert.ok(a.includes("50%"));
  assert.ok(a.length <= 2);
  assert.deepEqual(autoPickEmphasis("và của là", 2), []);
  assert.equal(autoPickEmphasis("Đau cổ vai", 2).length, 1);
});

test("adjacent emphasised words merge into one phrase segment", () => {
  const segs = splitEmphasis("Liệu trình toàn thân", ["toàn", "thân"]);
  assert.deepEqual(segs.filter((x) => x.em).map((x) => x.t), ["toàn thân"]);
  assert.equal(segs.map((x) => x.t).join(""), "Liệu trình toàn thân");
});
