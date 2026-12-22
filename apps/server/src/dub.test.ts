// Chạy: npx tsx --test apps/server/src/dub.test.ts
// Toán co giãn lồng tiếng + gán giọng: hàm thuần, không gọi TTS.
import assert from "node:assert/strict";
import { test } from "node:test";
import { DUB_ALL_SPEAKERS, F0_GENDER_BOUNDARY, autoAssignVoices, cueSpeechText, fitCue, gapAfter, genderFromF0, ttsLanguageFor, voiceForCue } from "./dub.js";

const v = (name: string, gender: "nam" | "nu" | "trung-tinh", f0 = 0, engine = "gemini") => ({ engine, name, title: name, gender, f0 }) as never;

test("genderFromF0: ranh giới 165Hz; số vô nghĩa thì nói không biết", () => {
  assert.equal(genderFromF0(120), "nam");
  assert.equal(genderFromF0(F0_GENDER_BOUNDARY - 0.1), "nam");
  assert.equal(genderFromF0(F0_GENDER_BOUNDARY), "nu");
  assert.equal(genderFromF0(220), "nu");
  for (const bad of [0, -5, NaN, Infinity, -Infinity]) assert.equal(genderFromF0(bad), "trung-tinh");
});

test("fitCue: vừa chỗ thì không co; dài hơn thì co tới trần rồi để TRÀN chứ không cắt", () => {
  const fit = fitCue(2, 2, 1);
  assert.equal(fit.tempo, 1);
  assert.equal(fit.clipped, false);
  assert.equal(fit.overflowed, false);
  const squeeze = fitCue(3, 2, 0);
  assert.ok(squeeze.tempo > 1 && squeeze.tempo <= 4);
  assert.ok(squeeze.finalSec < 3, "co lại ngắn hơn bản tự nhiên");
  assert.ok(Math.abs(squeeze.tempo * squeeze.finalSec - 3) < 0.01, "finalSec = natural / tempo");
  const huge = fitCue(60, 2, 0);
  assert.equal(huge.clipped, true, "vượt trần co");
  assert.equal(huge.overflowed, true);
  assert.ok(huge.finalSec > 2, "tràn ra, không bị cắt cụt");
});

test("fitCue: số vô nghĩa không ném lỗi, tempo luôn trong khoảng, finalSec không âm", () => {
  for (const [n, s, g] of [[0, 1, 1], [-1, 1, 1], [1, 0, 0], [1, -3, NaN], [5, 0.001, Infinity], [NaN, 1, 1]] as Array<[number, number, number]>) {
    const f = fitCue(n, s, g);
    assert.ok(Number.isFinite(f.tempo) && Number.isFinite(f.finalSec), JSON.stringify([n, s, g]));
    assert.ok(f.finalSec >= 0);
    assert.ok(f.tempo >= 1 && f.tempo <= 1.25, `tempo trong khoảng: ${f.tempo}`);
  }
});

test("fitCue (fuzz): finalSec ≈ natural/tempo, tempo đơn điệu theo độ dài, đủ chỗ thì tempo 1", () => {
  let a = 1357;
  const rnd = () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  for (let i = 0; i < 500; i++) {
    const span = 0.5 + rnd() * 6;
    const gap = rnd() * 3;
    const natural = rnd() * 12;
    const f = fitCue(natural, span, gap);
    assert.ok(Math.abs(f.finalSec - natural / f.tempo) < 0.01, "finalSec khớp natural/tempo");
    const longer = fitCue(natural + 1, span, gap);
    assert.ok(longer.tempo >= f.tempo - 1e-9, "dài hơn thì tempo không giảm");
    if (natural <= span) assert.equal(f.tempo, 1, "vừa khít thì không co");
  }
});

test("gapAfter: tới cue kế; câu cuối thì tới hết video; không âm", () => {
  const cues = [{ start: 0, end: 2 }, { start: 3, end: 5 }] as never;
  assert.equal(gapAfter(cues, 0, 10), 1);
  assert.equal(gapAfter(cues, 1, 10), 5);
  assert.equal(gapAfter(cues, 1, 4), 0, "video ngắn hơn cue cuối thì 0");
  const overlap = [{ start: 0, end: 4 }, { start: 3, end: 5 }] as never;
  assert.equal(gapAfter(overlap, 0, 10), 0, "chồng nhau không cho khoảng nghỉ âm");
});

test("autoAssignVoices: một người nói → một giọng; không phân vai → khoá DUB_ALL_SPEAKERS", () => {
  const voices = [v("Kore", "nu", 210), v("Puck", "nam", 120)];
  assert.deepEqual(autoAssignVoices([], { engine: "gemini" as never, voices }).map((x) => x.speaker), [DUB_ALL_SPEAKERS]);
  assert.equal(autoAssignVoices(["1"], { engine: "gemini" as never, voices }).length, 1);
});

test("autoAssignVoices: đo được F0 thì chọn giọng đúng giới, F0 gần nhất; không trùng giọng", () => {
  const voices = [v("Nu1", "nu", 200), v("Nu2", "nu", 240), v("Nam1", "nam", 100), v("Nam2", "nam", 140)];
  const r = autoAssignVoices(["A", "B", "C"], { engine: "gemini" as never, voices, speakerF0: { A: 110, B: 235, C: 105 } });
  const byS = Object.fromEntries(r.map((x) => [x.speaker, x.voice]));
  assert.equal(byS.A, "Nam1", "110Hz gần Nam1(100) hơn Nam2(140)");
  assert.equal(byS.B, "Nu2", "235Hz gần Nu2");
  assert.equal(byS.C, "Nam2", "Nam1 đã dùng nên người thứ ba lấy Nam2");
  assert.equal(new Set(r.map((x) => x.voice)).size, 3, "không ai chung giọng");
});

test("autoAssignVoices: giọng người dùng đã chốt được giữ và bị trừ khỏi kho tự động", () => {
  const voices = [v("Kore", "nu", 210), v("Puck", "nam", 120), v("Zephyr", "nu", 230)];
  const r = autoAssignVoices(["1", "2"], { engine: "gemini" as never, voices, locked: { "2": "kore" }, speakerF0: { "1": 215 } });
  assert.equal(r.find((x) => x.speaker === "2")?.voice, "Kore", "khớp tên không phân biệt hoa thường");
  assert.equal(r.find((x) => x.speaker === "1")?.voice, "Zephyr", "Kore đã bị chốt nên người 1 không được lấy");
  const stale = autoAssignVoices(["1"], { engine: "gemini" as never, voices, locked: { "1": "GiongDaGo" } });
  assert.equal(stale.length, 1, "giọng bị gỡ khỏi kho thì tự gán lại, không chết");
  assert.ok(voices.some((x: { name: string }) => x.name === stale[0].voice));
});

test("autoAssignVoices: mù cao độ thì hai người liền nhau khác giới; kho cạn thì cho trùng chứ không bỏ ai; kho rỗng vẫn chạy", () => {
  const voices = [v("Nu1", "nu"), v("Nam1", "nam")];
  const r = autoAssignVoices(["A", "B"], { engine: "gemini" as never, voices });
  assert.notEqual(r[0].voice, r[1].voice);
  const many = autoAssignVoices(["A", "B", "C", "D"], { engine: "gemini" as never, voices });
  assert.equal(many.length, 4);
  assert.ok(many.every((x) => x.voice), "ai cũng có giọng");
  const empty = autoAssignVoices(["A"], { engine: "gemini" as never, voices: [] });
  assert.equal(empty.length, 1);
  assert.ok(empty[0].voice.length > 0);
  const wrongEngine = autoAssignVoices(["A"], { engine: "vieneu" as never, voices });
  assert.ok(wrongEngine[0].voice.length > 0, "kho của engine khác bị bỏ qua, vẫn có giọng mặc định");
});

test("voiceForCue: ưu tiên đúng người nói, rồi gán chung, cuối cùng là gán đầu tiên", () => {
  const as = [
    { speaker: "1", voice: "A", engine: "gemini" },
    { speaker: DUB_ALL_SPEAKERS, voice: "ALL", engine: "gemini" },
  ] as never;
  assert.equal(voiceForCue(as, "1").voice, "A");
  assert.equal(voiceForCue(as, "9").voice, "ALL");
  assert.equal(voiceForCue(as, undefined).voice, "ALL");
  const noAll = [{ speaker: "1", voice: "A", engine: "gemini" }] as never;
  assert.equal(voiceForCue(noAll, "7").voice, "A");
});

test("cueSpeechText: bỏ xuống dòng của phụ đề; ttsLanguageFor: khớp mã đầy đủ, theo gốc, rơi về mặc định", () => {
  assert.equal(cueSpeechText("xin chào\n  các   bạn\n"), "xin chào các bạn");
  assert.equal(ttsLanguageFor("vi"), ttsLanguageFor("vi-VN"));
  assert.match(ttsLanguageFor("vi"), /^vi-/);
  assert.equal(ttsLanguageFor(""), ttsLanguageFor("zz-unknown"));
});

test("autoAssignVoices: hết giọng cùng giới thì dùng giọng trung tính trước, khác giới là hạng chót", () => {
  const voices = [v("Nam1", "nam", 120), v("Neu", "trung-tinh", 0)];
  const r = autoAssignVoices(["A"], { engine: "gemini" as never, voices, speakerF0: { A: 220 } });
  assert.equal(r[0].voice, "Neu");
});

test("autoAssignVoices: mù cao độ, người thứ hai được giọng KHÁC giới người thứ nhất dù giọng cùng giới đứng trước trong kho", () => {
  const voices = [v("Nu1", "nu"), v("Nu2", "nu"), v("Nam1", "nam")];
  const r = autoAssignVoices(["A", "B"], { engine: "gemini" as never, voices });
  assert.equal(r[0].voice, "Nu1");
  assert.equal(r[1].voice, "Nam1");
});

test("fitCue: được lấn tối đa ~1s vào khoảng nghỉ sau mà không phải co", () => {
  assert.equal(fitCue(2.9, 2, 1).tempo, 1, "2,9s vào chỗ 2s + 1s nghỉ: không co");
  assert.ok(fitCue(2.9, 2, 0).tempo > 1, "không có khoảng nghỉ thì phải co");
});
