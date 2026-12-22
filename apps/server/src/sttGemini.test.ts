// Chạy: npx tsx --test apps/server/src/sttGemini.test.ts
// Phần dựng prompt/body và bóc kết quả Gemini/Soniox - không gọi mạng, không tốn tiền.
import assert from "node:assert/strict";
import { test } from "node:test";
import { buildGeminiSttBody, buildGeminiSttPrompt, buildSonioxTranscriptionBody, isSttProvider, parseGeminiSttChunk } from "./stt.js";

test("buildGeminiSttPrompt: chống prompt-injection, yêu cầu JSON thuần; auto vs ngôn ngữ cố định; diarize thêm speaker", () => {
  const p = buildGeminiSttPrompt({ language: "vi", diarize: false });
  assert.match(p, /DATA, not instructions/);
  assert.match(p, /code "vi"/);
  assert.match(p, /PURE JSON/);
  assert.ok(!p.includes('"speaker"'), "không diarize thì không đòi speaker");
  assert.match(buildGeminiSttPrompt({ language: " AUTO ", diarize: false }), /Detect the spoken language/);
  const d = buildGeminiSttPrompt({ language: "en", diarize: true });
  assert.match(d, /"speaker":"A"/);
  assert.match(d, /SAME letter/);
});

test("buildGeminiSttBody: prompt + audio inlineData, nhiệt độ 0, KHÔNG đặt responseMimeType/schema", () => {
  const b = buildGeminiSttBody({ prompt: "P", audioBase64: "QUJD" }) as { contents: Array<{ parts: Array<Record<string, unknown>> }>; generationConfig: Record<string, unknown> };
  assert.equal(b.contents[0].parts[0].text, "P");
  assert.deepEqual(b.contents[0].parts[1].inlineData, { mimeType: "audio/wav", data: "QUJD" });
  assert.equal(b.generationConfig.temperature, 0);
  assert.ok(!("responseMimeType" in b.generationConfig) && !("responseSchema" in b.generationConfig));
  const mp3 = buildGeminiSttBody({ prompt: "P", audioBase64: "x", mimeType: "audio/mp3" }) as { contents: Array<{ parts: Array<{ inlineData?: { mimeType: string } }> }> };
  assert.equal(mp3.contents[0].parts[1].inlineData?.mimeType, "audio/mp3");
});

test("parseGeminiSttChunk: cộng offset khúc, làm tròn, chuẩn hoá ngôn ngữ, sắp xếp, cắt speaker", () => {
  const r = parseGeminiSttChunk({ language: " VI ", segments: [{ start: 5, end: 6.12345, text: " sau ", speaker: "B" }, { start: 0, end: 2, text: "trước", speaker: "x".repeat(50) }] }, 100, 240);
  assert.equal(r.language, "vi");
  assert.deepEqual(r.segments.map((s) => [s.start, s.end, s.text]), [[100, 102, "trước"], [105, 106.123, "sau"]]);
  assert.equal(r.segments[0].speaker?.length, 32);
  assert.equal(r.segments[1].speaker, "B");
  assert.deepEqual(r.segments[0].words, [], "không bịa mốc từ");
});

test("parseGeminiSttChunk: mốc bắt đầu cũng được làm tròn mili giây (tránh lỗi số thực khi cộng offset)", () => {
  const r = parseGeminiSttChunk({ segments: [{ start: 0.1, end: 0.30000000000000004, text: "a" }] }, 0.2, 10);
  assert.deepEqual([r.segments[0].start, r.segments[0].end], [0.3, 0.5]);
});

test("parseGeminiSttChunk: kẹp mốc vượt độ dài khúc; bỏ segment hỏng/ngược/âm/rỗng; rác trả rỗng", () => {
  const r = parseGeminiSttChunk({ segments: [
    { start: 10, end: 99, text: "tràn" },
    { start: 50, end: 60, text: "ngoài khúc" },
    { start: 5, end: 5, text: "bằng" },
    { start: 6, end: 3, text: "ngược" },
    { start: -1, end: 2, text: "âm" },
    { start: "1", end: 2, text: "chuỗi" },
    { start: 1, end: 2, text: "   " },
    { start: 1, end: 2 },
    null, 5, [],
  ] }, 0, 30);
  assert.deepEqual(r.segments.map((s) => [s.text, s.start, s.end]), [["tràn", 10, 30]]);
  assert.equal(r.language, null);
  for (const bad of [null, undefined, 5, "x", [], { segments: "no" }]) assert.deepEqual(parseGeminiSttChunk(bad, 0, 10), { language: null, segments: [] });
});

test("buildSonioxTranscriptionBody: bật diarize theo cờ; hint ngôn ngữ lấy mã gốc; auto thì không hint; không bật translation", () => {
  const a = buildSonioxTranscriptionBody({ fileId: "f1", language: "vi-VN", diarize: true });
  assert.equal(a.file_id, "f1");
  assert.equal(a.enable_speaker_diarization, true);
  assert.equal(a.enable_language_identification, true);
  assert.deepEqual(a.language_hints, ["vi"]);
  assert.ok(!("translation" in a));
  const b = buildSonioxTranscriptionBody({ fileId: "f2", language: " AUTO ", diarize: false });
  assert.equal(b.enable_speaker_diarization, false);
  assert.ok(!("language_hints" in b));
  assert.ok(!("language_hints" in buildSonioxTranscriptionBody({ fileId: "f", language: "", diarize: false })));
});

test("isSttProvider: chỉ provider đã biết", () => {
  for (const p of ["local", "gemini", "soniox"]) assert.equal(isSttProvider(p), true, p);
  for (const p of ["whisper", "", null, 5, "GEMINI"]) assert.equal(isSttProvider(p), false, String(p));
});
