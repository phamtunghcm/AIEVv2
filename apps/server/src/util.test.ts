// Chạy: npx tsx --test apps/server/src/util.test.ts
import assert from "node:assert/strict";
import { test } from "node:test";
import { CUT_FADE_SEC, audioCutFade, fileKind } from "./util.js";

test("audioCutFade: đoạn dài → fade vào/ra 30ms, fade ra bắt đầu ở (dur - 30ms)", () => {
  assert.equal(audioCutFade(2), "afade=t=in:st=0:d=0.030,afade=t=out:st=1.970:d=0.030");
  assert.equal(CUT_FADE_SEC, 0.03);
});

test("audioCutFade: đoạn ngắn → fade bị kẹp dur/2 để hai fade không giẫm nhau", () => {
  assert.equal(audioCutFade(0.04), "afade=t=in:st=0:d=0.020,afade=t=out:st=0.020:d=0.020");
});

test("audioCutFade: quá ngắn (<5ms mỗi fade) hoặc số vô nghĩa → chuỗi rỗng, không NaN", () => {
  for (const d of [0, -1, 0.009, NaN, Infinity, -Infinity]) assert.equal(audioCutFade(d), "", String(d));
  assert.notEqual(audioCutFade(0.011), "", "biên: 0,011s → fade 5,5ms vẫn giữ");
});

test("fileKind: theo đuôi, không phân biệt hoa thường, đuôi lạ là other", () => {
  assert.equal(fileKind("a.MP4"), "video");
  assert.equal(fileKind("a.mov"), "video");
  for (const e of ["webm", "mkv", "avi", "m4v"]) assert.equal(fileKind(`x.${e}`), "video", e);
  for (const e of ["mp3", "ogg", "aac"]) assert.equal(fileKind(`x.${e}`), "audio", e);
  for (const e of ["jpg", "jpeg", "gif", "webp", "bmp"]) assert.equal(fileKind(`x.${e}`), "image", e);
  assert.equal(fileKind("b.WAV"), "audio");
  assert.equal(fileKind("b.m4a"), "audio");
  assert.equal(fileKind("c.PNG"), "image");
  assert.equal(fileKind("c.svg"), "image");
  for (const n of ["d.txt", "noext", ".mp4x", "video", "x.mp4.exe"]) assert.equal(fileKind(n), "other", n);
  assert.equal(fileKind(".mp4"), "other", "tên file ẩn không có đuôi");
});
