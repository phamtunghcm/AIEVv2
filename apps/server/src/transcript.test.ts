// Chạy: npx tsx --test apps/server/src/transcript.test.ts
import assert from "node:assert/strict";
import { test } from "node:test";
import { parseTranscriptJson, sliceSegments, transcriptToTimedText } from "./transcript.js";

const T = (segments: Array<{ start: number; end: number; text: string }>) =>
  ({ segments: segments.map((s) => ({ ...s, words: [] })) }) as never;

test("dạng faster-whisper {segments:[{words:[{word}]}]}: giữ từ, trim text", () => {
  const r = parseTranscriptJson({ segments: [{ start: 0, end: 2, text: "  xin chào ", words: [{ word: " xin", start: 0, end: 1 }, { word: " chào", start: 1, end: 2 }] }] });
  assert.ok(r);
  assert.equal(r[0].text, "xin chào");
  assert.deepEqual(r[0].words.map((w) => w.word), [" xin", " chào"]);
});

test("nhận mảng segment trần; từ dùng key `text` thay `word`; không có text thì ghép từ", () => {
  const r = parseTranscriptJson([{ start: 0, end: 1, words: [{ text: "a", start: 0, end: 0.5 }, { text: " b", start: 0.5, end: 1 }] }]);
  assert.ok(r);
  assert.equal(r[0].text, "a b");
});

test("dạng chỉ có mảng words: gom thành câu khi lặng > 0,6s", () => {
  const r = parseTranscriptJson({ words: [
    { word: "một", start: 0, end: 0.4 },
    { word: " hai", start: 0.5, end: 0.9 },
    { word: " ba", start: 2, end: 2.4 },
  ] });
  assert.ok(r);
  assert.equal(r.length, 2);
  assert.equal(r[0].text, "một hai");
  assert.equal(r[1].start, 2);
});

test("dữ liệu hỏng: bỏ phần tử xấu, trả null nếu không còn gì, không ném lỗi", () => {
  for (const junk of [null, undefined, 5, "x", {}, [], { segments: "no" }, { segments: [null, 3, { start: "a", end: 1, text: "x" }] }, { words: [] }, { words: [{ word: "", start: 0, end: 1 }] }]) {
    assert.equal(parseTranscriptJson(junk), null, JSON.stringify(junk));
  }
  const r = parseTranscriptJson({ segments: [{ start: 0, end: 1, text: "ok" }, { start: 1 , text: "thiếu end" }, { start: 2, end: 3 , text: ""}] });
  assert.ok(r);
  assert.equal(r.length, 1);
  assert.equal(r[0].text, "ok");
});

test("transcriptToTimedText: định dạng [start-end] text; cắt bớt khi quá dài", () => {
  const t = T([{ start: 0, end: 1.25, text: "a" }, { start: 2, end: 3, text: "b" }]);
  assert.equal(transcriptToTimedText(t), "[0.0-1.3] a\n[2.0-3.0] b");
  const long = T(Array.from({ length: 50 }, (_, i) => ({ start: i, end: i + 1, text: "x".repeat(30) })));
  const out = transcriptToTimedText(long, 300);
  assert.ok(out.length < 400);
  assert.match(out, /transcript bị cắt bớt/);
  assert.ok(!out.includes("[49.0"), "không in hết");
});

test("sliceSegments: lấy segment giao với [from,to], mép chạm nhau không tính", () => {
  const t = T([{ start: 0, end: 2, text: "a" }, { start: 2, end: 4, text: "b" }, { start: 4, end: 6, text: "c" }]);
  assert.deepEqual(sliceSegments(t, 1, 3).map((s) => s.text), ["a", "b"]);
  assert.deepEqual(sliceSegments(t, 2, 4).map((s) => s.text), ["b"], "chạm mép không tính");
  assert.deepEqual(sliceSegments(t, 10, 20), []);
});

test("từ rỗng/thiếu mốc bị bỏ ở cả hai dạng", () => {
  const a = parseTranscriptJson({ segments: [{ start: 0, end: 2, text: "xin chào", words: [{ word: "  ", start: 0, end: 1 }, { word: "xin", start: 0 }, { word: "chào", start: 1, end: 2 }] }] });
  assert.ok(a);
  assert.deepEqual(a[0].words.map((w) => w.word), ["chào"]);
  const b = parseTranscriptJson({ words: [{ word: " ", start: 0, end: 1 }, { word: "a", start: 1 }, { word: "b", start: 1, end: 2 }] });
  assert.ok(b);
  assert.deepEqual(b[0].words.map((w) => w.word), ["b"]);
});
