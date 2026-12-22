// Chạy: npx tsx --test apps/server/src/autoTrim.test.ts
import assert from "node:assert/strict";
import { test } from "node:test";
import { MIN_PIECE_SEC, buildTrimFilter, remapWordTimestamps, toKeepRanges } from "./autoTrim.js";

const cut = (start: number, end: number) => ({ start, end, duration: end - start });
const sum = (r: Array<[number, number]>) => r.reduce((a, [s, e]) => a + (e - s), 0);

test("toKeepRanges: phần bù của các đoạn cắt", () => {
  assert.deepEqual(toKeepRanges([cut(2, 3), cut(5, 6)], 10), [
    [0, 2],
    [3, 5],
    [6, 10],
  ]);
  assert.deepEqual(toKeepRanges([], 4), [[0, 4]]);
  assert.deepEqual(toKeepRanges([cut(0, 4)], 4), [], "cắt hết thì không giữ gì");
  assert.deepEqual(toKeepRanges([cut(0, 1)], 4), [[1, 4]], "cắt từ đầu");
  assert.deepEqual(toKeepRanges([cut(3, 4)], 4), [[0, 3]], "cắt tới cuối");
});

test("toKeepRanges: đoạn cắt chồng nhau không sinh mảnh âm; mảnh quá ngắn bị bỏ", () => {
  assert.deepEqual(toKeepRanges([cut(1, 5), cut(2, 3)], 6), [
    [0, 1],
    [5, 6],
  ]);
  const tiny = toKeepRanges([cut(1, 2), cut(2 + MIN_PIECE_SEC / 2, 3)], 4);
  assert.deepEqual(tiny, [
    [0, 1],
    [3, 4],
  ]);
});

test("toKeepRanges (fuzz): mảnh tăng dần, không chồng, nằm trong [0,dur], tổng = dur - tổng vùng cắt hợp nhất", () => {
  let a = 987;
  const rnd = () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  for (let n = 0; n < 500; n++) {
    const dur = 5 + rnd() * 60;
    const cuts = Array.from({ length: Math.floor(rnd() * 12) }, () => {
      const s = rnd() * dur;
      return cut(s, Math.min(dur, s + rnd() * 3));
    }).sort((x, y) => x.start - y.start);
    const keep = toKeepRanges(cuts, dur);
    let prevEnd = 0;
    for (const [s, e] of keep) {
      assert.ok(s >= prevEnd - 1e-3 && e > s && e <= dur + 1e-3, `mảnh hợp lệ [${s},${e}]`);
      prevEnd = e;
    }
    // vùng cắt hợp nhất
    let cutTotal = 0;
    let cur = 0;
    for (const c of cuts) {
      const s = Math.max(c.start, cur);
      if (c.end > s) cutTotal += c.end - s;
      cur = Math.max(cur, c.end);
    }
    assert.ok(sum(keep) <= dur - cutTotal + 1e-2, "giữ không vượt quá phần bù");
    assert.ok(sum(keep) >= dur - cutTotal - cuts.length * MIN_PIECE_SEC - 1e-2, "chỉ mất các mảnh vụn");
  }
});

test("buildTrimFilter: một nhánh trim/atrim cho mỗi mảnh + concat đúng số mảnh", () => {
  const keep: Array<[number, number]> = [
    [0, 2],
    [3.5, 5.25],
  ];
  const both = buildTrimFilter(keep, true, true);
  assert.match(both.filter, /\[0:v\]trim=start=0\.000000:end=2\.000000,setpts=PTS-STARTPTS\[v0\]/);
  assert.match(both.filter, /\[0:a\]atrim=start=3\.500000:end=5\.250000,asetpts=PTS-STARTPTS/);
  assert.match(both.filter, /\[v0\]\[a0\]\[v1\]\[a1\]concat=n=2:v=1:a=1\[vout\]\[aout\]$/);
  assert.deepEqual(both.maps, ["-map", "[vout]", "-map", "[aout]"]);
  const vOnly = buildTrimFilter(keep, true, false);
  assert.ok(!vOnly.filter.includes("atrim"));
  assert.match(vOnly.filter, /concat=n=2:v=1:a=0\[vout\]$/);
  assert.deepEqual(vOnly.maps, ["-map", "[vout]"]);
  const aOnly = buildTrimFilter(keep, false, true);
  assert.ok(!aOnly.filter.includes("trim=start") || !aOnly.filter.includes("[0:v]"));
  assert.match(aOnly.filter, /concat=n=2:v=0:a=1\[aout\]$/);
});

const word = (text: string, start: number, end: number) => ({ text, start, end, conf: 0.9 });
const transcript = () => ({
  language: "vi",
  duration: 10,
  segments: [
    { id: 1, text: "xin chào các bạn", start: 0, end: 2, words: [word("xin", 0, 0.5), word("chào", 0.5, 1), word("các", 1.2, 1.6), word("bạn", 1.6, 2)] },
    { id: 2, text: "ừm à", start: 2, end: 3, words: [word("ừm", 2, 2.5), word("à", 2.5, 3)] },
    { id: 3, text: "tiếp tục", start: 4, end: 6, words: [word("tiếp", 4, 5), word("tục", 5, 6)] },
  ],
});

test("remapWordTimestamps: câu nằm trong phần cắt biến mất, mốc còn lại dời đúng, trường lạ giữ nguyên", () => {
  const keep: Array<[number, number]> = [
    [0, 2],
    [4, 10],
  ]; // cắt 2..4
  const out = remapWordTimestamps(transcript(), keep);
  assert.equal(out.segments.length, 2, "câu 'ừm à' bị cắt trọn");
  assert.equal(out.segments[1].id, 3);
  assert.equal(out.segments[1].words[0].start, 2, "4s gốc → 2s sau khi cắt 2s");
  assert.equal(out.segments[1].words[1].end, 4);
  assert.equal(out.segments[1].words[0].conf, 0.9, "trường lạ được sao nguyên");
  assert.equal(out.language, "vi");
  assert.equal(out.duration, 8, "duration khớp file mới");
});

test("remapWordTimestamps: không cắt gì thì trả nguyên vẹn; không phải transcript thì không đụng", () => {
  const t = transcript();
  assert.equal(remapWordTimestamps(t, []), t);
  for (const junk of [null, undefined, 5, "x", {}, { segments: "no" }]) {
    assert.equal(remapWordTimestamps(junk as never, [[0, 1]]), junk);
  }
});

test("remapWordTimestamps: chữ bị cắt quá nửa bị bỏ; câu giữ start/end theo chữ còn sống; không sửa bản gốc", () => {
  const t = transcript();
  const before = JSON.stringify(t);
  const keep: Array<[number, number]> = [
    [0, 0.75],
    [1.4, 10],
  ];
  // "chào" (0.5-1) giữ 0.25/0.5 = đúng nửa → còn; "các" (1.2-1.6) giữ 0.2/0.4 = nửa → còn.
  const out = remapWordTimestamps(t, keep);
  const seg1 = out.segments[0];
  assert.ok(seg1.words.length >= 2);
  for (let i = 1; i < seg1.words.length; i++) assert.ok(seg1.words[i].start >= seg1.words[i - 1].start, "tăng dần");
  assert.equal(seg1.start, seg1.words[0].start);
  assert.equal(seg1.end, seg1.words[seg1.words.length - 1].end);
  assert.equal(JSON.stringify(t), before, "không đột biến input");
});

test("remapWordTimestamps: chữ chỉ còn dưới nửa độ dài thì bị bỏ (không hiện lại chữ đã cắt)", () => {
  const keep: Array<[number, number]> = [
    [0, 0.6],
    [1.4, 10],
  ]; // "chào" 0.5-1 chỉ còn 0.1/0.5
  const out = remapWordTimestamps(transcript(), keep);
  const texts = out.segments[0].words.map((w: { text: string }) => w.text);
  assert.ok(texts.includes("xin"));
  assert.ok(!texts.includes("chào"), "chữ bị cắt gần hết phải biến mất");
});

test("remapWordTimestamps (fuzz): mốc đầu ra tăng dần, không âm, không vượt tổng độ dài giữ", () => {
  let a = 4242;
  const rnd = () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let x = a;
    x = Math.imul(x ^ (x >>> 15), x | 1);
    x ^= x + Math.imul(x ^ (x >>> 7), x | 61);
    return ((x ^ (x >>> 14)) >>> 0) / 4294967296;
  };
  for (let n = 0; n < 300; n++) {
    const dur = 20;
    const words = [];
    let t = 0;
    while (t < dur - 1) {
      const s = t + rnd() * 0.4;
      const e = s + 0.1 + rnd() * 0.5;
      words.push(word("w", s, e));
      t = e;
    }
    const tr = { duration: dur, segments: [{ id: 1, start: 0, end: dur, words }] };
    const cuts = Array.from({ length: Math.floor(rnd() * 8) + 1 }, () => {
      const s = rnd() * dur;
      return cut(s, Math.min(dur, s + 0.2 + rnd() * 2));
    }).sort((x, y) => x.start - y.start);
    const keep = toKeepRanges(cuts, dur);
    if (keep.length === 0) continue;
    const total = sum(keep);
    const out = remapWordTimestamps(tr, keep);
    let prev = 0;
    for (const seg of out.segments) {
      for (const w of seg.words) {
        assert.ok(w.start >= 0 && w.end >= w.start, "không âm, end >= start");
        assert.ok(w.start >= prev - 1e-9, "tăng dần");
        assert.ok(w.end <= total + 1e-2, `không vượt tổng giữ ${total}`);
        prev = w.start;
      }
    }
  }
});
