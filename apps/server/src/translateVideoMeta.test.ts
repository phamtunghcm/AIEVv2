// Chạy: npx tsx --test apps/server/src/translateVideoMeta.test.ts
// Các hàm chuẩn hoá đọc từ đĩa/client: không bao giờ ném lỗi, chặn chuỗi lọt vào CSS/đường dẫn.
import assert from "node:assert/strict";
import { test } from "node:test";
import {
  DEFAULT_DUB_ORIGINAL_VOLUME, DUB_ORIGINAL_VOLUME_MAX, defaultBottomPx, defaultDubSettings, defaultSubtitleStyle,
  dubCuesOf, dubLangDiffers, dubSignature, effectiveDubLang, isDefaultBottomPx, isDubVoiceName, normCues, normDubInfo,
  normDubSettings, normLang, normSubtitleStyle, wantsDub, wantsSubtitle,
} from "./translateVideoMeta.js";

test("wantsSubtitle/wantsDub: bảng chân trị theo chế độ", () => {
  assert.deepEqual(["subtitle", "dub", "both"].map((m) => wantsSubtitle(m as never)), [true, false, true]);
  assert.deepEqual(["subtitle", "dub", "both"].map((m) => wantsDub(m as never)), [false, true, true]);
});

test("normLang: chữ thường, chặn ký tự lạ/độ dài, rơi về fallback", () => {
  assert.equal(normLang("VI-vn", "en"), "vi-vn");
  assert.equal(normLang("  en ", "x"), "en");
  for (const bad of ["", " ", "v", "a".repeat(17), "vi_VN", "vi;rm", "vi vn", 5, null, undefined, {}]) {
    assert.equal(normLang(bad, "fb"), "fb", String(bad));
  }
});

test("normSubtitleStyle: kẹp số vào khoảng, chặn màu lọt vào CSS, font/backdrop lạ về mặc định", () => {
  const fb = defaultSubtitleStyle();
  assert.equal(normSubtitleStyle(null, fb), fb);
  assert.equal(normSubtitleStyle([], fb), fb);
  const s = normSubtitleStyle({ fontSizePx: 9999, blurPx: -5, bottomPx: 1e9, color: "#fff", backdropColor: "rgba(0, 0, 0, 0.5)", backdrop: "solid", fontFamily: "vietnamese" }, fb);
  assert.equal(s.fontSizePx, 200);
  assert.equal(s.blurPx, 0);
  assert.equal(s.bottomPx, 1600);
  assert.equal(s.color, "#fff");
  assert.equal(s.backdropColor, "rgba(0, 0, 0, 0.5)");
  assert.equal(s.backdrop, "solid");
  assert.equal(normSubtitleStyle({ fontSizePx: 1 }, fb).fontSizePx, 16, "nhỏ quá thì kẹp lên 16");
  const evil = normSubtitleStyle({ color: "red; background:url(//evil)", backdropColor: "expression(alert(1))", backdrop: "weird", fontFamily: "Comic Sans" }, fb);
  assert.equal(evil.color, fb.color);
  assert.equal(evil.backdropColor, fb.backdropColor);
  assert.equal(evil.backdrop, fb.backdrop);
  assert.equal(evil.fontFamily, fb.fontFamily);
  assert.equal(normSubtitleStyle({ fontSizePx: NaN, blurPx: "20" }, fb).fontSizePx, fb.fontSizePx, "NaN → giữ cũ");
});

test("defaultBottomPx/isDefaultBottomPx: dọc 320, ngang 130", () => {
  assert.equal(defaultBottomPx(true), 320);
  assert.equal(defaultBottomPx(false), 130);
  assert.equal(isDefaultBottomPx(320) && isDefaultBottomPx(130), true);
  assert.equal(isDefaultBottomPx(200), false);
});

test("normCues: bỏ cue hỏng, kẹp thời gian, sắp xếp, chuẩn hoá xuống dòng, giữ speaker/dubText/original", () => {
  const r = normCues([
    { start: 5, end: 6, text: "sau", speaker: " A " },
    { start: 1.23456, end: 2, text: "a\r\n\n\nb", dubText: " đọc ", original: "orig" },
    { start: 3, end: 3, text: "end = start" },
    { start: 4, end: 3, text: "end < start" },
    { start: 1, end: 2, text: "   " },
    { start: "1", end: 2, text: "x" },
    { start: NaN, end: 2, text: "x" },
    { start: -3, end: 0.5, text: "âm" },
    null, 7, [], "str",
  ]);
  assert.deepEqual(r.map((c) => c.text), ["âm", "a\nb", "sau"]);
  assert.equal(r[0].start, 0, "start âm kẹp về 0");
  assert.equal(r[1].start, 1.235, "làm tròn mili giây");
  assert.equal(r[1].dubText, "đọc");
  assert.equal(r[1].original, "orig");
  assert.equal(r[2].speaker, "A");
  assert.equal("dubText" in r[0], false);
  assert.deepEqual(normCues("nope"), []);
});

test("effectiveDubLang/dubLangDiffers/dubCuesOf: null nghĩa là 'giống phụ đề'; dubText thay text", () => {
  const m = { dubLang: null, targetLang: "vi", cues: [{ start: 0, end: 1, text: "a", dubText: "b" }, { start: 1, end: 2, text: "c" }] } as never;
  assert.equal(effectiveDubLang(m), "vi");
  assert.equal(dubLangDiffers(m), false);
  const m2 = { ...(m as object), dubLang: "en" } as never;
  assert.equal(effectiveDubLang(m2), "en");
  assert.equal(dubLangDiffers(m2), true);
  assert.deepEqual(dubCuesOf(m).map((c) => c.text), ["b", "c"]);
  assert.equal((m as { cues: Array<{ text: string }> }).cues[0].text, "a", "không sửa bản gốc");
});

test("isDubVoiceName: cho tên có dấu, chặn ký tự đường dẫn/xuống dòng/NUL/quá dài/rỗng", () => {
  assert.equal(isDubVoiceName("Kore"), true);
  assert.equal(isDubVoiceName("Minh Đức"), true);
  for (const bad of ["", "  ", "a/b", "a\\b", "a\nb", "a\rb", "a\0b", "x".repeat(81), 5, null]) assert.equal(isDubVoiceName(bad), false, JSON.stringify(bad));
  assert.equal(isDubVoiceName("x".repeat(80)), true);
});

test("normDubSettings: giữ fallback khi sai, bỏ giọng rác, khoá rỗng hợp lệ, âm lượng gốc không vượt trần", () => {
  const fb = defaultDubSettings();
  assert.equal(normDubSettings("x", fb), fb);
  const r = normDubSettings({ voices: { "": "Kore", "1": "Minh Đức", "2": "../etc", "3": 5, ["k".repeat(81)]: "X" }, originalVolume: 9, keepOriginal: true, model: "  m1 ", language: "vi-VN" }, fb);
  assert.deepEqual(r.voices, { "": "Kore", "1": "Minh Đức" });
  assert.equal(r.originalVolume, DUB_ORIGINAL_VOLUME_MAX, "kẹp ở trần an toàn");
  assert.equal(r.keepOriginal, true);
  assert.equal(r.model, "m1");
  assert.equal(r.language, "vi-VN");
  assert.equal(normDubSettings({ language: "bad lang!" }, fb).language, fb.language);
  assert.equal(normDubSettings({ language: null }, { ...fb, language: "en" }).language, null, "null là hợp lệ: giống phụ đề");
  assert.equal(normDubSettings({ model: null }, { ...fb, model: "x" }).model, null);
  assert.equal(normDubSettings({ keepOriginal: "yes" }, fb).keepOriginal, false, "không phải boolean thì giữ cũ");
  assert.equal(normDubSettings({ voices: "no" }, { ...fb, voices: { a: "B" } }).voices.a, "B");
  assert.equal(defaultDubSettings().originalVolume, DEFAULT_DUB_ORIGINAL_VOLUME);
  assert.ok(DEFAULT_DUB_ORIGINAL_VOLUME <= DUB_ORIGINAL_VOLUME_MAX);
});

test("normDubInfo: thiếu file → null; số âm → 0; tempo mặc định 1; bỏ gán giọng hỏng; F0 chỉ số dương", () => {
  assert.equal(normDubInfo(null), null);
  assert.equal(normDubInfo({}), null);
  assert.equal(normDubInfo({ file: "" }), null);
  const r = normDubInfo({ file: "d.wav", durationSec: -1, cues: 3, minTempo: 0, assignments: [{ speaker: "1", voice: " Kore " }, { speaker: 1, voice: "x" }, { speaker: "2", voice: "a/b" }, null], speakerF0: { a: 120, b: -1, c: "x", d: NaN } });
  assert.ok(r);
  assert.equal(r.durationSec, 0);
  assert.equal(r.cues, 3);
  assert.equal(r.minTempo, 1);
  assert.deepEqual(r.assignments.map((a) => a.voice), ["Kore"]);
  assert.deepEqual(r.speakerF0, { a: 120 });
  assert.equal(r.signature, "");
});

test("dubSignature: đổi chữ/mốc/giọng/engine/model/ngôn ngữ thì đổi; thứ tự gán giọng thì không; 16 hex", () => {
  const base = { cues: [{ start: 0, end: 1, text: "xin chào" }], assignments: [{ speaker: "1", voice: "A", engine: "gemini" }, { speaker: "2", voice: "B", engine: "gemini" }], engine: "gemini", model: null, language: "vi-VN" } as never;
  const sig = dubSignature(base);
  assert.match(sig, /^[0-9a-f]{16}$/);
  assert.equal(dubSignature({ ...(base as object), assignments: [...(base as { assignments: unknown[] }).assignments].reverse() } as never), sig, "thứ tự gán không đổi vân tay");
  const variants = [
    { cues: [{ start: 0, end: 1, text: "xin chao" }] },
    { cues: [{ start: 0, end: 1.5, text: "xin chào" }] },
    { cues: [{ start: 0, end: 1, text: "xin chào", speaker: "1" }] },
    { assignments: [{ speaker: "1", voice: "Z", engine: "gemini" }] },
    { engine: "vieneu" },
    { model: "m" },
    { language: "en-US" },
  ];
  for (const v of variants) assert.notEqual(dubSignature({ ...(base as object), ...v } as never), sig, JSON.stringify(v));
});
