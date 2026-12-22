// Chạy: npx tsx --test apps/server/src/qc.test.ts
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";
import { fmt, isQcPlatform, isQcReportStale, isSilentValue, parseLoudnormJson, parseNum, parseRate, worst } from "./qc.js";

test("worst: fail > warn > pass, đối xứng", () => {
  assert.equal(worst("pass", "warn"), "warn");
  assert.equal(worst("warn", "pass"), "warn");
  assert.equal(worst("warn", "fail"), "fail");
  assert.equal(worst("fail", "pass"), "fail");
  assert.equal(worst("pass", "pass"), "pass");
});

test("parseRate: phân số fps; mẫu số 0/rác → null", () => {
  assert.equal(parseRate("30/1"), 30);
  assert.ok(Math.abs((parseRate("30000/1001") ?? 0) - 29.97) < 0.001);
  assert.equal(parseRate("25"), 25);
  for (const bad of ["0/0", "30/0", "a/b", "", 30, null, undefined]) assert.equal(parseRate(bad), null, String(bad));
});

test("parseNum/fmt: số hợp lệ, chuỗi số, rác → null / '?'", () => {
  assert.equal(parseNum(5), 5);
  assert.equal(parseNum("3.5"), 3.5);
  for (const bad of ["x", "", null, undefined, NaN, Infinity]) assert.equal(parseNum(bad), null, String(bad));
  assert.equal(fmt(1.236), "1.24");
  assert.equal(fmt(1.236, 1), "1.2");
  assert.equal(fmt(NaN), "?");
  assert.equal(fmt(Infinity), "?");
});

test("isSilentValue: -inf và <= -70 LUFS là im lặng (lỗi nặng, không phải 'không đo được')", () => {
  for (const s of ["-inf", "-INF", " -infinity ", "-70", "-70.0", "-91.5", -80]) assert.equal(isSilentValue(s), true, String(s));
  for (const s of ["-69.9", "-23", "0", "-16.0", "abc", "", null, undefined, "nan"]) assert.equal(isSilentValue(s), false, String(s));
});

test("parseLoudnormJson: lấy khối JSON CUỐI có input_i; bỏ khối rác; không có → null", () => {
  const first = '{"input_i":"-30.0","input_tp":"-5"}';
  const last = '{\n"input_i" : "-16.2",\n"input_tp" : "-1.5"\n}';
  assert.equal(parseLoudnormJson(`banner {meta} ${first}\n[Parsed_loudnorm_0] ${last}\n`)?.input_i, "-16.2");
  assert.equal(parseLoudnormJson(`${first} {"khac":1}`)?.input_i, "-30.0", "khối không có input_i bị bỏ qua");
  assert.equal(parseLoudnormJson(`${first} {input_i: không phải json}`)?.input_i, "-30.0", "khối hỏng thì thử khối trước");
  assert.equal(parseLoudnormJson("không có gì"), null);
  assert.equal(parseLoudnormJson(""), null);
  assert.equal(parseLoudnormJson('{"a":1}'), null);
});

test("isQcPlatform: chỉ tiktok/youtube/reels", () => {
  for (const p of ["tiktok", "youtube", "reels"]) assert.equal(isQcPlatform(p), true);
  for (const p of ["facebook", "TikTok", "", null, 5]) assert.equal(isQcPlatform(p), false, String(p));
});

test("isQcReportStale: file render lại sau khi đo → cũ; file không còn → cũ; mtime hỏng → cũ; còn nguyên → mới", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "qc-test-"));
  try {
    const f = path.join(dir, "v.mp4");
    fs.writeFileSync(f, "x");
    const mtime = fs.statSync(f).mtime;
    const rep = (over: object) => ({ file: f, fileMtime: mtime.toISOString(), checks: [], ...over }) as never;
    assert.equal(isQcReportStale(rep({})), false, "còn nguyên");
    assert.equal(isQcReportStale(rep({ fileMtime: new Date(mtime.getTime() - 500).toISOString() })), false, "sai số 1s được bỏ qua");
    assert.equal(isQcReportStale(rep({ fileMtime: new Date(mtime.getTime() - 5000).toISOString() })), true, "file mới hơn lúc đo");
    assert.equal(isQcReportStale(rep({ fileMtime: "không phải ngày" })), true);
    assert.equal(isQcReportStale(rep({ file: path.join(dir, "mat-roi.mp4") })), true, "file bị xoá");
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
