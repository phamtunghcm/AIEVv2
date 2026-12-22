// Chạy: npx tsx --test apps/server/src/meta.test.ts
import assert from "node:assert/strict";
import { test } from "node:test";
import {
  activeVideoStyleId,
  applyBriefPatch,
  briefOf,
  defaultBrief,
  isAssetRelPath,
  normOutput,
  normTags,
  type ProjectMeta,
} from "./meta.js";
import { readVideoStyles } from "./videoStyles.js";

const metaWith = (brief: unknown) => ({ brief }) as unknown as ProjectMeta;
const patch = (body: Record<string, unknown>) => applyBriefPatch(defaultBrief(), body);
const rejects = (body: Record<string, unknown>, code = "INVALID_BRIEF") =>
  assert.throws(
    () => patch(body),
    (e: unknown) => (e as { code?: string }).code === code,
    `phải từ chối ${JSON.stringify(body).slice(0, 80)}`,
  );
const realStyleId = readVideoStyles().styles[0]?.id ?? null;

test("isAssetRelPath: chặn traversal, ổ đĩa, luồng NTFS, file ẩn, NUL", () => {
  for (const ok of ["assets/a.mp3", "assets/sub/b c.wav"]) assert.equal(isAssetRelPath(ok), true, ok);
  for (const bad of [
    "assets/../secret",
    "assets/.env",
    "assets/a/.hidden",
    "assets/x.mp3:ads",
    "assets/a\\b.mp3",
    "assets/a\0b",
    "assets/",
    "assets//a.mp3",
    "../assets/a.mp3",
    "/etc/passwd",
    "other/a.mp3",
    "",
  ]) {
    assert.equal(isAssetRelPath(bad), false, JSON.stringify(bad));
  }
});

test("normTags / normOutput chịu được dữ liệu rác", () => {
  assert.deepEqual(normTags([" a ", "a", "", 5, null, "b"]), ["a", "b"]);
  assert.deepEqual(normTags("x"), []);
  assert.deepEqual(normTags(undefined), []);
  assert.equal(normOutput("outputs/x.mp4"), "outputs/x.mp4");
  assert.equal(normOutput({ file: "f.mp4", renderPath: "r.mp4" }), "f.mp4");
  assert.equal(normOutput({ renderPath: "r.mp4" }), "r.mp4");
  for (const junk of ["", null, undefined, 3, [], {}, { file: 1 }]) assert.equal(normOutput(junk), null);
});

test("briefOf: rác/thiếu → mặc định; không bao giờ ném", () => {
  const def = defaultBrief();
  for (const junk of [undefined, null, 5, "x", [], [1, 2]]) assert.deepEqual(briefOf(metaWith(junk)), def);
  const b = briefOf(
    metaWith({
      sourceKind: "hack",
      narrationMode: 7,
      autoCut: "yes",
      highlightKeywords: ["a", 1, null],
      skill: "../../.env",
      sfxMode: "x",
      illustrationsPerMinute: 99,
      illustrationModel: "a b; rm",
      narrationFile: "../x.mp3",
      notes: { a: 1 },
    }),
  );
  assert.equal(b.sourceKind, def.sourceKind);
  assert.equal(b.narrationMode, def.narrationMode);
  assert.equal(b.autoCut, def.autoCut);
  assert.deepEqual(b.highlightKeywords, ["a"]);
  assert.equal(b.skill, def.skill, "skill không phải kebab-case bị bỏ (chống chèn chỉ thị vào prompt)");
  assert.equal(b.sfxMode, def.sfxMode);
  assert.equal(b.illustrationsPerMinute, def.illustrationsPerMinute);
  assert.equal(b.illustrationModel, def.illustrationModel);
  assert.equal(b.narrationFile, def.narrationFile);
  assert.equal(b.notes, def.notes);
});

test("briefOf: giá trị hợp lệ được giữ, chuỗi được trim", () => {
  const b = briefOf(
    metaWith({ sourceKind: "article", sourceUrl: "  https://a.b/c  ", skill: " noti-tiktok-vn ", sfxMode: "none", illustrationsPerMinute: 5 }),
  );
  assert.equal(b.sourceKind, "article");
  assert.equal(b.sourceUrl, "https://a.b/c");
  assert.equal(b.skill, "noti-tiktok-vn");
  assert.equal(b.sfxMode, "none");
  assert.equal(b.illustrationsPerMinute, 5);
});

test("công tắc phong cách dựng: tắt thì activeVideoStyleId = null dù id còn đó", () => {
  assert.equal(activeVideoStyleId({ ...defaultBrief(), videoStyleEnabled: false, videoStyleId: "x" }), null);
  assert.equal(activeVideoStyleId({ ...defaultBrief(), videoStyleEnabled: true, videoStyleId: "x" }), "x");
  assert.equal(defaultBrief().videoStyleEnabled, false, "mặc định TẮT");
});

test("briefOf: id phong cách chết lùi về null; brief cũ có style hợp lệ giữ hiệu lực", { skip: !realStyleId }, () => {
  assert.equal(briefOf(metaWith({ videoStyleId: "khong-ton-tai-xyz" })).videoStyleId, null);
  const old = briefOf(metaWith({ videoStyleId: realStyleId })); // không có field videoStyleEnabled
  assert.equal(old.videoStyleId, realStyleId);
  assert.equal(old.videoStyleEnabled, true);
  const off = briefOf(metaWith({ videoStyleId: realStyleId, videoStyleEnabled: false }));
  assert.equal(off.videoStyleEnabled, false, "công tắc tắt tường minh được tôn trọng");
  assert.equal(activeVideoStyleId(off), null);
});

test("applyBriefPatch: sai kiểu/giá trị → INVALID_BRIEF", () => {
  rejects({ autoCut: "true" });
  rejects({ subtitles: 1 });
  rejects({ notes: 5 });
  rejects({ highlightKeywords: ["a", 2] });
  rejects({ highlightKeywords: "a" });
  rejects({ sourceKind: "x" });
  rejects({ sourceUrl: "ftp://x" });
  rejects({ sourceUrl: "javascript:alert(1)" });
  rejects({ sourceText: "a".repeat(20_001) });
  rejects({ narrationMode: "x" });
  rejects({ narrationVoice: "x" });
  rejects({ narrationVoice: { engine: "nope" } });
  rejects({ narrationFile: "../../.env" });
  rejects({ skill: "../../.env" });
  rejects({ skill: "a\nb" });
  rejects({ illustrationModel: "a b; rm -rf" });
  rejects({ illustrationPosition: "giữa" });
  rejects({ illustrationsPerMinute: 0 });
  rejects({ illustrationsPerMinute: 21 });
  rejects({ illustrationsPerMinute: 2.5 });
  rejects({ illustrationsPerMinute: "3" });
  rejects({ autoCutLevel: "x" });
  rejects({ sfxMode: "x" });
  rejects({ musicMode: "x" });
  rejects({ finishMode: "x" });
});

test("applyBriefPatch: hợp lệ thì áp đúng, không đụng field không gửi", () => {
  const base = { ...defaultBrief(), notes: "giữ", autoCut: true };
  const out = applyBriefPatch(base, {
    subtitles: false,
    highlightKeywords: [" a ", "", "b"],
    skill: " noti-tiktok-vn ",
    illustrationsPerMinute: null,
    sourceUrl: " https://x.y ",
  });
  assert.equal(out.notes, "giữ");
  assert.equal(out.autoCut, true);
  assert.equal(out.subtitles, false);
  assert.deepEqual(out.highlightKeywords, ["a", "b"]);
  assert.equal(out.skill, "noti-tiktok-vn");
  assert.equal(out.illustrationsPerMinute, null);
  assert.equal(out.sourceUrl, "https://x.y");
  assert.notEqual(out, base, "trả bản mới, không sửa base");
  assert.equal(base.subtitles, defaultBrief().subtitles);
});

test("applyBriefPatch: giọng đọc là partial; skill rỗng/null → null", () => {
  const base = defaultBrief();
  const out = applyBriefPatch(base, { narrationVoice: { speed: 1.2 } });
  assert.equal(out.narrationVoice.engine, base.narrationVoice.engine);
  assert.equal(out.narrationVoice.name, base.narrationVoice.name);
  assert.equal(applyBriefPatch({ ...base, skill: "abc" }, { skill: "  " }).skill, null);
  assert.equal(applyBriefPatch({ ...base, skill: "abc" }, { skill: null }).skill, null);
});

test("applyBriefPatch: style không có thì STYLE_NOT_FOUND / VIDEO_STYLE_NOT_FOUND", () => {
  assert.throws(
    () => applyBriefPatch(defaultBrief(), { styleId: "x" }, () => false),
    (e: unknown) => (e as { code?: string }).code === "STYLE_NOT_FOUND",
  );
  assert.equal(applyBriefPatch(defaultBrief(), { styleId: "x" }, () => true).styleId, "x");
  rejects({ videoStyleId: "khong-ton-tai-xyz" }, "VIDEO_STYLE_NOT_FOUND");
});

test("applyBriefPatch: chọn phong cách mà không nói công tắc = bật; nói rõ tắt thì tắt", { skip: !realStyleId }, () => {
  assert.equal(patch({ videoStyleId: realStyleId }).videoStyleEnabled, true);
  assert.equal(patch({ videoStyleId: realStyleId, videoStyleEnabled: false }).videoStyleEnabled, false);
  assert.equal(patch({ videoStyleEnabled: true }).videoStyleEnabled, true);
});
