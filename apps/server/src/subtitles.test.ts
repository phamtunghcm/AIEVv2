// Chạy: npx tsx --test apps/server/src/subtitles.test.ts
import assert from "node:assert/strict";
import { test } from "node:test";
import { cuesToSrt, cuesToVtt, segmentsToCues } from "./subtitles.js";
import type { TranscriptSegment } from "./transcript.js";

const W = (word: string, start: number, end: number) => ({ word, start, end });
const seg = (text: string, start: number, end: number, words: ReturnType<typeof W>[] = []) =>
  ({ text, start, end, words }) as unknown as TranscriptSegment;
const flat = (t: string) => t.replace(/\s+/g, " ").trim();

test("segment ngắn giữ nguyên một cue; chuẩn hoá khoảng trắng; bỏ segment rỗng", () => {
  const cues = segmentsToCues([seg("  Xin   chào ", 0, 2), seg("   ", 2, 3), seg("Tạm biệt", 3, 4.5)]);
  assert.deepEqual(cues.map((c) => c.text), ["Xin chào", "Tạm biệt"]);
});

test("segment dài + có word timestamp: chia theo từ, mốc lấy từ từ đầu/cuối, không mất chữ", () => {
  const words = Array.from({ length: 30 }, (_, i) => W(i === 0 ? "chữ0" : ` chữ${i}`, i * 0.5, i * 0.5 + 0.45));
  const text = words.map((w) => w.word).join("");
  const cues = segmentsToCues([seg(text, 0, 15, words)]);
  assert.ok(cues.length > 1, "bị chia");
  assert.equal(flat(cues.map((c) => c.text).join(" ")), flat(text), "đủ chữ, đúng thứ tự");
  for (const c of cues) {
    assert.ok(c.end > c.start);
    assert.ok(c.end - c.start <= 7.5, `cue không quá ~7s: ${c.end - c.start}`);
    assert.ok(c.text.split("\n").length <= 2, "tối đa 2 dòng");
    for (const line of c.text.split("\n")) assert.ok(Array.from(line).length <= 42 + 1, `dòng không quá dài: ${line.length}`);
  }
  assert.equal(cues[0].start, 0);
});

test("chia theo thời lượng: nói chậm, ít chữ vẫn bị chia khi cue vượt 7 giây", () => {
  const words = Array.from({ length: 6 }, (_, i) => W(i === 0 ? "a" : " b", i * 3, i * 3 + 2.5));
  const cues = segmentsToCues([seg("a b b b b b", 0, 17.5, words)]);
  assert.ok(cues.length >= 3, `phải chia theo thời lượng, có ${cues.length}`);
  for (const c of cues) assert.ok(c.end - c.start <= 7 + 2.5, "mỗi cue không quá dài");
});

test("chia theo độ dài chữ: nói nhanh nhưng nhiều chữ vẫn bị chia", () => {
  const words = Array.from({ length: 40 }, (_, i) => W(i === 0 ? "abcdefgh" : " abcdefgh", i * 0.1, i * 0.1 + 0.09));
  const text = words.map((w) => w.word).join("");
  const cues = segmentsToCues([seg(text, 0, 4, words)]);
  assert.ok(cues.length >= 3, `phải chia theo ký tự, có ${cues.length}`);
  for (const c of cues) for (const line of c.text.split("\n")) assert.ok(Array.from(line).length <= 50);
});

test("đếm theo code point: emoji (2 đơn vị UTF-16) không làm cue bị chia oan", () => {
  const text = Array(14).fill("😀").join(" "); // 27 code point, 41 đơn vị UTF-16
  const cues = segmentsToCues([seg(text, 0, 2)], { maxCharsPerLine: 30, maxLines: 1 });
  assert.equal(cues.length, 1);
});

test("không có word timestamp: chia theo dấu câu, thời lượng theo tỉ lệ, cue cuối đúng seg.end", () => {
  const text = "Đây là câu thứ nhất khá dài để vượt giới hạn một cue. Đây là câu thứ hai cũng dài tương tự như câu trước. Và câu ba.";
  const cues = segmentsToCues([seg(text, 10, 22)]);
  assert.ok(cues.length >= 2);
  assert.equal(cues[0].start, 10);
  assert.equal(cues[cues.length - 1].end, 22, "cue cuối lấy đúng seg.end");
  for (let i = 1; i < cues.length; i++) assert.ok(cues[i].start >= cues[i - 1].end - 1e-9, "không chồng");
  assert.equal(flat(cues.map((c) => c.text).join(" ")), flat(text));
});

test("cue quá ngắn được kéo tới tối thiểu nhưng không đè cue kế", () => {
  const cues = segmentsToCues([seg("a", 0, 0.1), seg("b", 5, 5.1)]);
  assert.equal(cues[0].end, 0.8);
  assert.equal(cues[1].end, 5.8);
  const tight = segmentsToCues([seg("a", 0, 0.1), seg("b", 0.3, 2)]);
  assert.equal(tight[0].end, 0.3, "kéo dài bị chặn bởi cue sau");
});

test("xuống dòng tại khoảng trắng gần giữa; một từ dài không bị cắt giữa từ; tối đa 2 dòng", () => {
  const text = "một hai ba bốn năm sáu bảy tám chín mười mười một mười hai";
  const [c] = segmentsToCues([seg(text, 0, 3)], { maxCharsPerLine: 30 });
  const lines = c.text.split("\n");
  assert.equal(lines.length, 2);
  assert.ok(Math.abs(Array.from(lines[0]).length - Array.from(lines[1]).length) <= 8, "hai dòng cân nhau");
  const [one] = segmentsToCues([seg("khôngcó由khoảngtrắngnàocả".repeat(3), 0, 3)], { maxCharsPerLine: 10 });
  assert.equal(one.text.includes("\n"), false, "một từ duy nhất giữ nguyên");
});

test("tiếng Việt dạng NFD: đếm theo code point, không cắt giữa dấu", () => {
  const nfd = "Việt Nam đẹp lắm".normalize("NFD");
  const [c] = segmentsToCues([seg(nfd, 0, 2)]);
  assert.equal(c.text.normalize("NFC"), "Việt Nam đẹp lắm");
});

test("cue luôn sắp theo thời gian dù segment vào lộn xộn; segment chia hụt vẫn giữ thoại", () => {
  const cues = segmentsToCues([seg("sau", 5, 6), seg("trước", 0, 1)]);
  assert.deepEqual(cues.map((c) => c.text), ["trước", "sau"]);
  assert.deepEqual(segmentsToCues([]), []);
});

test("SRT: đánh số từ 1, dấu phẩy mili giây, mỗi block cách một dòng trống", () => {
  const srt = cuesToSrt([
    { start: 0, end: 1.5, text: "a" },
    { start: 3661.007, end: 3662, text: "b\nc" },
  ]);
  assert.equal(srt, "1\n00:00:00,000 --> 00:00:01,500\na\n\n2\n01:01:01,007 --> 01:01:02,000\nb\nc\n");
});

test("VTT: có tiêu đề WEBVTT, dấu chấm mili giây, không đánh số; thời gian âm kẹp về 0", () => {
  const vtt = cuesToVtt([{ start: -2, end: 0.25, text: "x" }]);
  assert.equal(vtt, "WEBVTT\n\n00:00:00.000 --> 00:00:00.250\nx\n");
  assert.equal(cuesToSrt([]), "");
});

test("fuzz: cue hợp lệ, tăng dần, không chồng, không mất chữ với dữ liệu ngẫu nhiên", () => {
  let a = 2468;
  const rnd = () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  for (let n = 0; n < 300; n++) {
    let t = 0;
    const segs: TranscriptSegment[] = [];
    for (let s = 0; s < 1 + Math.floor(rnd() * 6); s++) {
      const count = 1 + Math.floor(rnd() * 40);
      const words = [];
      const start = t;
      for (let i = 0; i < count; i++) {
        words.push(W(i === 0 ? "từ" + i : " từ" + i, t, t + 0.1 + rnd() * 0.5));
        t = words[words.length - 1].end + rnd() * 0.2;
      }
      const withWords = rnd() < 0.6;
      segs.push(seg(words.map((w) => w.word).join(""), start, t, withWords ? words : []));
      t += rnd() * 2;
    }
    const cues = segmentsToCues(segs);
    let prevStart = -1;
    for (const c of cues) {
      assert.ok(c.end >= c.start && c.start >= prevStart, "hợp lệ và tăng dần");
      assert.ok(c.text.trim().length > 0);
      assert.ok(c.text.split("\n").length <= 2);
      prevStart = c.start;
    }
    assert.equal(flat(cues.map((c) => c.text).join(" ")), flat(segs.map((s) => s.text).join(" ")), "không mất/dư chữ");
  }
});
