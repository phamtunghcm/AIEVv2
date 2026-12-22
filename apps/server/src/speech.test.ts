// Chạy: npx tsx --test apps/server/src/speech.test.ts
// Hàm thuần của TTS/STT: không gọi mạng, không tốn phí.
import assert from "node:assert/strict";
import { test } from "node:test";
import { planChunks, sonioxTokensToSegments } from "./stt.js";
import { chunkForTts, pcmToWavBuffer } from "./tts.js";
import { TTS_SPEED_MAX, TTS_SPEED_MIN, normTtsSpeed } from "./textToVideoMeta.js";

const norm = (s: string) => s.replace(/\s+/g, " ").trim();

test("normTtsSpeed: kẹp trong khoảng, làm tròn 2 chữ số, rác thành 1", () => {
  assert.equal(normTtsSpeed(1.234), 1.23);
  assert.equal(normTtsSpeed(0.1), TTS_SPEED_MIN);
  assert.equal(normTtsSpeed(99), TTS_SPEED_MAX);
  for (const junk of [NaN, Infinity, -Infinity, "1.2", null, undefined, {}]) assert.equal(normTtsSpeed(junk), 1);
});

test("planChunks: phủ kín [0,total], không chồng, khúc cuối ngắn đúng phần dư", () => {
  assert.deepEqual(planChunks(25, 10), [
    { start: 0, dur: 10 },
    { start: 10, dur: 10 },
    { start: 20, dur: 5 },
  ]);
  assert.deepEqual(planChunks(10, 10), [{ start: 0, dur: 10 }]);
  assert.deepEqual(planChunks(0, 10), [{ start: 0, dur: 10 }], "không biết độ dài thì một khúc");
  assert.deepEqual(planChunks(NaN, 10), [{ start: 0, dur: 10 }]);
  for (const total of [1, 59.9, 600, 3601.5]) {
    const plan = planChunks(total, 30);
    let end = 0;
    for (const c of plan) {
      assert.ok(Math.abs(c.start - end) < 1e-9, "liền kề, không hở không chồng");
      assert.ok(c.dur > 0 && c.dur <= 30);
      end = c.start + c.dur;
    }
    assert.ok(Math.abs(end - total) < 1e-9, "phủ đủ tới cuối");
  }
});

test("pcmToWavBuffer: header WAV 44 byte đúng thông số", () => {
  const pcm = Buffer.alloc(480, 1);
  const wav = pcmToWavBuffer(pcm, 24000, 1);
  assert.equal(wav.length, 44 + 480);
  assert.equal(wav.toString("ascii", 0, 4), "RIFF");
  assert.equal(wav.readUInt32LE(4), 36 + 480);
  assert.equal(wav.toString("ascii", 8, 16), "WAVEfmt ");
  assert.equal(wav.readUInt16LE(20), 1, "PCM");
  assert.equal(wav.readUInt16LE(22), 1, "mono");
  assert.equal(wav.readUInt32LE(24), 24000);
  assert.equal(wav.readUInt32LE(28), 48000, "byteRate = rate * ch * 2");
  assert.equal(wav.readUInt16LE(32), 2, "block align");
  assert.equal(wav.readUInt16LE(34), 16);
  assert.equal(wav.toString("ascii", 36, 40), "data");
  assert.equal(wav.readUInt32LE(40), 480);
  assert.equal(pcmToWavBuffer(pcm, 44100, 2).readUInt32LE(28), 176400);
});

test("chunkForTts: không mất chữ, không đoạn rỗng, đoạn không quá dài, cắt ở ranh giới câu", () => {
  const sentence = "Hana Wellness là nơi chăm sóc sức khỏe bằng liệu trình trị liệu nhẹ nhàng và khoa học.";
  const text = Array.from({ length: 40 }, () => sentence).join(" ");
  const chunks = chunkForTts(text);
  assert.ok(chunks.length > 1, "văn bản dài phải được chia");
  assert.equal(norm(chunks.join(" ")), norm(text), "ghép lại đúng nguyên văn");
  for (const c of chunks) {
    assert.ok(c.trim().length > 0);
    assert.ok(c.length <= 1000, `đoạn không quá dài: ${c.length}`);
    assert.match(c.trim(), /[.!?…]$/, "mỗi đoạn kết thúc ở cuối câu");
  }
});

test("chunkForTts: văn bản ngắn một đoạn; rỗng thì không có đoạn; một câu cực dài vẫn bị chia", () => {
  assert.deepEqual(chunkForTts("Xin chào các bạn."), ["Xin chào các bạn."]);
  assert.deepEqual(chunkForTts("   \n\n  "), []);
  assert.deepEqual(chunkForTts(""), []);
  const long = Array.from({ length: 600 }, (_, i) => `từ${i}`).join(" ");
  const chunks = chunkForTts(long);
  assert.ok(chunks.length > 1);
  assert.equal(norm(chunks.join(" ")), long);
});

/** Câu có đúng `len` ký tự, kết thúc bằng dấu chấm. */
const sentenceOf = (len: number, tag: string) => {
  const words: string[] = [];
  let used = 0;
  while (used + tag.length + 2 < len) {
    words.push(tag);
    used += tag.length + 1;
  }
  const body = words.join(" ");
  return body.padEnd(len - 1, "x").slice(0, len - 1) + ".";
};

test("chunkForTts: đủ dài và đúng cuối đoạn văn thì chốt luôn, không nhồi sang đoạn kế", () => {
  const p1 = [sentenceOf(220, "alpha"), sentenceOf(220, "beta")].join(" "); // ~441 >= 400
  const p2 = sentenceOf(300, "gamma");
  const chunks = chunkForTts(`${p1}\n\n${p2}`);
  assert.equal(chunks.length, 2, "hai đoạn văn không bị trộn thành một");
  assert.equal(chunks[0], p1);
  assert.equal(chunks[1], p2);
});

test("chunkForTts: mảnh cuối < 30 ký tự được gộp ngược vào đoạn trước (nếu không vượt trần + 30)", () => {
  const body = [sentenceOf(260, "alpha"), sentenceOf(260, "beta"), sentenceOf(255, "gamma")].join(" "); // 777
  const tail = sentenceOf(25, "z");
  const chunks = chunkForTts(`${body} ${tail}`);
  assert.equal(chunks.length, 1, `mảnh cuối ngắn không đứng một mình: ${JSON.stringify(chunks.map((c) => c.length))}`);
  assert.equal(chunks[0], `${body} ${tail}`);
});

test("chunkForTts: mảnh cuối quá ngắn được gộp ngược (đoạn < ~30 ký tự hay bị model trả rỗng)", () => {
  const body = Array.from({ length: 12 }, (_, i) => `Đây là câu số ${i + 1} của kịch bản dùng để kiểm tra việc chia đoạn đọc.`).join(" ");
  const chunks = chunkForTts(`${body} Hết.`);
  const last = chunks[chunks.length - 1];
  assert.ok(last.length >= 10 && last.endsWith("Hết."));
  assert.ok(last.length > 12, `"Hết." không đứng một mình: ${JSON.stringify(last)}`);
});

const tok = (text: string, s: number, e: number, speaker?: string | number) => ({ text, start_ms: s, end_ms: e, ...(speaker !== undefined ? { speaker } : {}) });

test("sonioxTokensToSegments: nối token dưới-từ đúng, đổi từ ms sang giây", () => {
  const segs = sonioxTokensToSegments([tok("Hel", 0, 200), tok("lo", 200, 400), tok(" wor", 450, 600), tok("ld", 600, 800)]);
  assert.equal(segs.length, 1);
  assert.equal(segs[0].text, "Hello world");
  assert.equal(segs[0].start, 0);
  assert.equal(segs[0].end, 0.8);
  assert.equal(segs[0].words.length, 4, "giữ nguyên token làm words");
});

test("sonioxTokensToSegments: ngắt câu khi lặng dài, đổi người nói, hoặc quá 15 giây", () => {
  const gap = sonioxTokensToSegments([tok("a", 0, 300), tok(" b", 400, 700), tok(" c", 1500, 1800)]);
  assert.equal(gap.length, 2, "lặng > 0,6s là ranh giới câu");
  const spk = sonioxTokensToSegments([tok("a", 0, 300, 1), tok(" b", 300, 600, 2)]);
  assert.equal(spk.length, 2);
  assert.deepEqual(spk.map((s) => s.speaker), ["1", "2"], "speaker số được chuẩn hoá thành chuỗi");
  const longTokens = Array.from({ length: 40 }, (_, i) => tok(i === 0 ? "w" : " w", i * 500, i * 500 + 450));
  const longSegs = sonioxTokensToSegments(longTokens);
  assert.ok(longSegs.length >= 2);
  for (const s of longSegs) assert.ok(s.end - s.start <= 15.5, `segment không quá ~15s: ${s.end - s.start}`);
});

test("sonioxTokensToSegments: token hỏng bị bỏ, không ném lỗi", () => {
  const segs = sonioxTokensToSegments([
    tok("ok", 0, 200),
    { text: "  ", start_ms: 200, end_ms: 300 },
    { text: "x", start_ms: 500, end_ms: 100 },
    { text: "y" },
    { start_ms: 0, end_ms: 1 },
    tok(" tiếp", 250, 500),
  ] as never);
  assert.equal(segs.length, 1);
  assert.equal(segs[0].text, "ok tiếp");
  assert.deepEqual(sonioxTokensToSegments([]), []);
});
