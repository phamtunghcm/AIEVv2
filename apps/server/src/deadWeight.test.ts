// Chạy: npx tsx --test apps/server/src/deadWeight.test.ts
import assert from "node:assert/strict";
import { test } from "node:test";
import { findDeadWeight } from "./deadWeight.js";

const w = (word: string, start: number, end: number) => ({ word, start, end });
const seg = (words: ReturnType<typeof w>[]) => ({
  text: words.map((x) => x.word).join(" "),
  start: words[0].start,
  end: words[words.length - 1].end,
  words,
});

test("vấp: một cụm lặp liền nhau bị đề xuất cắt lượt đầu", () => {
  const r = findDeadWeight({
    segments: [seg([w("hôm", 0, 0.3), w("nay", 0.3, 0.6), w("mình", 0.7, 1), w("mình", 1.05, 1.4), w("sẽ", 1.4, 1.6), w("nói", 1.6, 2)])],
  });
  const s = r.candidates.find((c) => c.kind === "stutter");
  assert.ok(s, "phải thấy một lỗi vấp");
  assert.equal(s.text, "mình");
  assert.ok(s.start >= 0.7 - 0.01 && s.end <= 1.06, `cắt đúng lượt đầu: ${s.start}-${s.end}`);
  assert.equal(r.byKind.stutter.count, 1);
});

test("lặp có dấu câu chen giữa (điệp ngữ) không bị coi là vấp", () => {
  const r = findDeadWeight({
    segments: [seg([w("hôm", 0, 0.3), w("nay", 0.3, 0.6), w("mình,", 0.7, 1), w("mình", 1.05, 1.4), w("nói", 1.4, 1.8)])],
  });
  assert.equal(r.candidates.filter((c) => c.kind === "stutter").length, 0);
});

test("văn bản sạch thì không có gì để cắt", () => {
  const r = findDeadWeight({
    segments: [seg([w("chào", 0, 0.4), w("các", 0.4, 0.7), w("bạn", 0.7, 1), w("đến", 1, 1.3), w("với", 1.3, 1.6), w("hana", 1.6, 2)])],
  });
  assert.deepEqual(r.candidates, []);
  assert.equal(r.totalSec, 0);
});

test("đầu vào hỏng: không bao giờ ném, luôn trả báo cáo hợp lệ", () => {
  for (const junk of [null, undefined, 5, "x", [], {}, { segments: "no" }, { segments: [null, 1, "a", { words: "x" }] }, { segments: [{ words: [{ word: "a", start: -1, end: 5 }, { word: "b", start: 3, end: 1 }] }] }]) {
    const r = findDeadWeight(junk);
    assert.ok(Array.isArray(r.candidates));
    assert.equal(r.totalSec, 0);
    assert.deepEqual(Object.keys(r.byKind).sort(), ["filler", "hesitation", "repeat-take", "stutter"]);
  }
});

test("fuzz: ứng viên tăng dần, không chồng nhau, totalSec = tổng, byKind khớp", () => {
  let a = 31337;
  const rnd = () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let x = a;
    x = Math.imul(x ^ (x >>> 15), x | 1);
    x ^= x + Math.imul(x ^ (x >>> 7), x | 61);
    return ((x ^ (x >>> 14)) >>> 0) / 4294967296;
  };
  const vocab = ["ừm", "à", "mình", "là", "cái", "này", "nói", "về", "hana", "spa", "thì", "ờ", "đó"];
  for (let n = 0; n < 200; n++) {
    let t = 0;
    const segs = [];
    for (let s = 0; s < 1 + Math.floor(rnd() * 5); s++) {
      const words = [];
      for (let i = 0; i < 3 + Math.floor(rnd() * 12); i++) {
        t += rnd() < 0.2 ? 0.5 + rnd() : rnd() * 0.1;
        const dur = 0.15 + rnd() * 0.6;
        words.push(w(vocab[Math.floor(rnd() * vocab.length)], t, t + dur));
        t += dur;
      }
      segs.push(seg(words));
    }
    const r = findDeadWeight({ segments: segs });
    let prevEnd = -1;
    let total = 0;
    const counts = { filler: 0, stutter: 0, "repeat-take": 0, hesitation: 0 };
    for (const c of r.candidates) {
      assert.ok(c.end > c.start && c.start >= 0, "đoạn hợp lệ");
      assert.ok(c.start >= prevEnd - 1e-9, "không chồng nhau, sắp theo thời gian");
      assert.ok(c.confidence >= 0.5 && c.confidence <= 1, "độ tin cậy trong khoảng");
      prevEnd = c.end;
      total += c.end - c.start;
      counts[c.kind]++;
    }
    assert.ok(Math.abs(total - r.totalSec) < 0.011 * Math.max(1, r.candidates.length), "totalSec khớp tổng");
    for (const k of Object.keys(counts) as Array<keyof typeof counts>) assert.equal(r.byKind[k].count, counts[k]);
  }
});

test("minConfidence: nâng ngưỡng thì chỉ còn ít ứng viên hơn hoặc bằng", () => {
  const input = { segments: [seg([w("hôm", 0, 0.3), w("nay", 0.3, 0.6), w("mình", 0.7, 1), w("mình", 1.05, 1.4), w("ừm", 2.2, 2.9), w("nói", 3.6, 4)])] };
  const low = findDeadWeight(input, { minConfidence: 0.1 }).candidates.length;
  const hi = findDeadWeight(input, { minConfidence: 0.99 }).candidates.length;
  assert.ok(hi <= low);
  assert.equal(hi, 0);
});

test("hai lượt lặp cách nhau quá xa (nói lại có chủ ý) không bị coi là vấp", () => {
  const r = findDeadWeight({
    segments: [seg([w("hôm", 0, 0.3), w("nay", 0.3, 0.6), w("mình", 0.7, 1), w("mình", 2.6, 3), w("nói", 3, 3.4)])],
  });
  assert.equal(r.candidates.filter((c) => c.kind === "stutter").length, 0);
});

test("từ có mốc âm bị bỏ, không sinh ứng viên bắt đầu từ thời điểm âm", () => {
  const r = findDeadWeight({
    segments: [{ text: "mình mình đi", start: 0, end: 1, words: [w("mình", -1, 0.2), w("mình", 0.25, 0.5), w("đi", 0.5, 1)] }],
  });
  for (const c of r.candidates) assert.ok(c.start >= 0, `start không âm: ${c.start}`);
});
