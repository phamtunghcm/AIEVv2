import assert from "node:assert/strict";
import { test } from "node:test";
import { scriptToParagraphs, subtitlesToScript } from "./subtitleScript";

const cue = (text: string) => ({ from: 0, durationInFrames: 30, text });

test("subtitlesToScript: mỗi cue một đoạn, cách nhau dòng trống", () => {
  assert.equal(subtitlesToScript([cue("Xin chào"), cue("Tạm biệt")]), "Xin chào\n\nTạm biệt");
});

test("dòng trống trong cue bị gộp để không vỡ ranh giới", () => {
  const s = subtitlesToScript([cue("a\n\n\nb"), cue("c")]);
  assert.deepEqual(scriptToParagraphs(s), ["a\nb", "c"]);
});

test("scriptToParagraphs: rỗng → 0 đoạn, CRLF và khoảng trắng đầu/cuối được xử lý", () => {
  assert.deepEqual(scriptToParagraphs("  \n\n "), []);
  assert.deepEqual(scriptToParagraphs("\r\none\r\n\r\ntwo\r\n"), ["one", "two"]);
});

test("round-trip: tách lại đúng số cue", () => {
  const cues = [cue("một"), cue("hai dòng\nvẫn một cue"), cue("ba")];
  assert.equal(scriptToParagraphs(subtitlesToScript(cues)).length, cues.length);
});
