// Chạy: npx tsx --test apps/server/src/progressAndTrim.test.ts
import assert from "node:assert/strict";
import { test } from "node:test";
import { guardWordMidpoints, mergeCutRanges } from "./jobs/autoTrim.js";
import { parseProgressLine, shortenStep } from "./jobs/progress.js";

test("parseProgressLine: Remotion a/b, phần trăm, lấy giá trị lớn nhất; không parse được → null", () => {
  assert.equal(parseProgressLine("Rendered 123/456"), 26);
  assert.equal(parseProgressLine("Rendered 456/456"), 100);
  assert.equal(parseProgressLine("progress 45.7%"), 45);
  assert.equal(parseProgressLine("frame 10/100 (10%) overall 42%"), 42, "lấy lớn nhất");
  assert.equal(parseProgressLine("12 / 48"), 25, "có khoảng trắng quanh dấu /");
  for (const none of ["", "đang khởi động", "1/1", "5/3", "ngày 3/1/2026 xong", "chỉ số 150%", "0/1"]) {
    const r = parseProgressLine(none);
    assert.ok(r === null || (r >= 0 && r <= 100), `${none} → ${r}`);
  }
  assert.equal(parseProgressLine("1/1"), null, "cặp 1/1 vô nghĩa");
  assert.equal(parseProgressLine("5/3"), null, "a > b bị bỏ");
  assert.equal(parseProgressLine("150%"), null, "trên 100% bị bỏ");
  assert.equal(parseProgressLine("0%"), 0);
});

test("shortenStep: gộp khoảng trắng, cắt có dấu …, đúng độ dài tối đa", () => {
  assert.equal(shortenStep("  a \n\t b  "), "a b");
  assert.equal(shortenStep("x".repeat(120)).length, 120);
  const cut = shortenStep("x".repeat(500));
  assert.equal(cut.length, 120);
  assert.ok(cut.endsWith("…"));
  assert.equal(shortenStep("abcdef", 4), "abc…");
  assert.equal(shortenStep(""), "");
});

test("mergeCutRanges: gộp chồng/liền, sắp xếp, bỏ khoảng hỏng, kẹp start âm, tính duration", () => {
  const r = mergeCutRanges([
    { start: 5, end: 7 },
    { start: 1, end: 2 },
    { start: 2, end: 3 },
    { start: 6, end: 9 },
    { start: -4, end: 0.5 },
    { start: 10, end: 10 },
    { start: 12, end: 11 },
    { start: NaN, end: 20 },
  ]);
  assert.deepEqual(r.map((x) => [x.start, x.end, x.duration]), [[0, 0.5, 0.5], [1, 3, 2], [5, 9, 4]]);
  assert.deepEqual(mergeCutRanges([]), []);
  assert.deepEqual(mergeCutRanges([{ start: 1, end: 5 }, { start: 2, end: 3 }]).map((x) => [x.start, x.end]), [[1, 5]], "khoảng nằm trọn trong khoảng khác");
});

test("mergeCutRanges (fuzz): kết quả không chồng, tăng dần, phủ đúng hợp các khoảng đầu vào", () => {
  let a = 24680;
  const rnd = () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  for (let i = 0; i < 300; i++) {
    const input = Array.from({ length: 1 + Math.floor(rnd() * 12) }, () => {
      const s = rnd() * 50;
      return { start: s, end: s + 0.1 + rnd() * 6 };
    });
    const out = mergeCutRanges(input);
    for (let k = 0; k < out.length; k++) {
      assert.ok(out[k].end > out[k].start);
      if (k > 0) assert.ok(out[k].start > out[k - 1].end, "không chồng/liền nhau");
    }
    for (let probe = 0; probe < 60; probe += 0.37) {
      const inInput = input.some((r) => probe >= r.start && probe < r.end);
      const inOut = out.some((r) => probe >= r.start && probe < r.end);
      assert.equal(inOut, inInput, `điểm ${probe} phủ giống nhau`);
    }
  }
});

test("guardWordMidpoints: bỏ khoảng cắt NGANG chữ; giữ khoảng phủ trọn chữ hoặc nằm giữa các chữ; không có chữ thì không lọc", () => {
  const words = [{ start: 1, end: 2 }, { start: 3, end: 4 }] as never;
  const cut = (start: number, end: number) => ({ start, end, duration: end - start }) as never;
  const r = guardWordMidpoints([cut(1.4, 2.5), cut(2.1, 2.9), cut(0.9, 2.1), cut(3.5, 5), cut(1.6, 2.5)], words);
  assert.deepEqual(r.dropped.map((c: { start: number }) => c.start), [1.4, 3.5], "cắt ngang chữ 1 (trung điểm 1.5 nằm trong 1.4→) và chữ 2");
  assert.deepEqual(r.kept.map((c: { start: number }) => c.start), [2.1, 0.9, 1.6], "khoảng giữa chữ, phủ trọn chữ, hoặc chỉ cắt đuôi sau trung điểm (1.6) được giữ");
  const edge = guardWordMidpoints([cut(1.01, 2.01)], words);
  assert.equal(edge.kept.length, 1, "lệch mép trong dung sai 20ms vẫn được giữ");
  const none = guardWordMidpoints([cut(1.6, 2.5)], [] as never);
  assert.equal(none.kept.length, 1);
  assert.equal(none.dropped.length, 0);
  const bad = guardWordMidpoints([cut(1.6, 2.5)], [{ start: NaN, end: 2 }, { start: 5, end: 4 }] as never);
  assert.equal(bad.kept.length, 1, "chữ hỏng bị bỏ qua");
});
