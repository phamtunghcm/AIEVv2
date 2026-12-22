// Chạy: npx tsx --test apps/server/src/imagePrompt.test.ts
// Prompt ảnh Gemini: chỉ dựng chuỗi, KHÔNG gọi API (không tốn tiền).
import assert from "node:assert/strict";
import { test } from "node:test";
import { buildImagePrompt } from "./gemini.js";
import { defaultStyle } from "./styles.js";
import { isTtsEngine, previewTextFor } from "./ttsTypes.js";

const design = (over: Record<string, unknown> = {}) => ({ ...defaultStyle(), name: "Hana", tone: "ấm áp", ...over }) as never;
const base = { prompt: "một spa yên tĩnh", kind: "background", aspect: "9:16", design: design() } as never;
const P = (over: Record<string, unknown> = {}) => buildImagePrompt({ ...(base as object), ...over } as never);
const style = (over: Record<string, unknown> = {}) => ({ id: "s", name: "Mực tàu", art: "ART_DIRECTION_X", avoid: "AVOID_Y", palette: "brand", ...over }) as never;

test("mặc định: cấm chữ ở ĐẦU và nhắc lại ở CUỐI; có màu brand; có tone; có hiệu ứng", () => {
  const p = P();
  assert.ok(p.startsWith("Create a BACKGROUND IMAGE ONLY"));
  assert.ok(p.includes("FINAL RULE (most important): the image must contain absolutely NO text"));
  assert.ok(p.indexOf("ZERO typography") < p.indexOf("một spa yên tĩnh"), "ràng buộc đứng trước nội dung");
  for (const c of ["#ed3c47", "#ff7849", "#101113", "#37bdf8"]) assert.ok(p.includes(c), c);
  assert.match(p, /Brand tone and mood: ấm áp/);
  assert.match(p, /Liquid glass/);
  assert.match(p, /Smooth color gradients/);
  assert.match(p, /STRICT BRAND COMPLIANCE/);
  assert.match(p, /No logos, no icons/);
});

test("allowText=true: cho chữ, không có lệnh FINAL RULE cấm chữ", () => {
  const p = P({ allowText: true });
  assert.match(p, /Text in the image IS allowed/);
  assert.ok(!p.includes("absolutely NO text"));
  assert.ok(!p.includes("ZERO typography"));
});

test("phong cách dựng THAY THẾ chỉ đạo mỹ thuật, bỏ tone/hiệu ứng của Style Design (không nửa nọ nửa kia)", () => {
  const p = P({ videoStyle: style() });
  assert.ok(p.includes("ART_DIRECTION_X") && p.includes("Avoid: AVOID_Y."));
  assert.ok(!p.includes("High quality, professional advertising background"), "câu mặc định bị thay");
  assert.ok(!p.includes("Brand tone and mood") && !p.includes("Liquid glass") && !p.includes("Smooth color gradients"));
  assert.match(p, /STRICT BRAND COMPLIANCE/, "palette brand vẫn cưỡng chế màu");
});

test("palette 'loose': màu brand hạ xuống điểm nhấn, không cưỡng chế bảng màu", () => {
  const p = P({ videoStyle: style({ palette: "loose" }) });
  assert.match(p, /Brand colours appear only as accents/);
  assert.ok(!p.includes("STRICT BRAND COMPLIANCE") && !p.includes("dark background #101113"));
});

test("logo: style có file logo thật → cấm vẽ logo hai lần (giữa và cuối); xin logo trong prompt → cho icon nhỏ; còn lại cấm", () => {
  const real = P({ design: design({ logoPath: "assets/styles/logo.png" }), prompt: "bức tường có logo" });
  assert.match(real, /Do NOT draw, invent, recreate or approximate any logo/);
  assert.match(real, /FINAL RULE: absolutely no "Hana" logo/);
  assert.ok(!real.includes("Decorative brand logos/icons requested"), "có logo thật thì bỏ HẲN nhánh cho phép");
  const wants = P({ prompt: "thêm icon tiktok" });
  assert.match(wants, /Decorative brand logos\/icons requested above are allowed/);
  assert.ok(!wants.includes("No logos, no icons"));
  assert.match(P(), /No logos, no icons/);
  assert.ok(!P({ prompt: "logosphere" }).includes("Decorative brand"), "chỉ khớp nguyên từ logo/icon");
});

test("bố cục: poster khác video; video + vị trí chủ thể auto khác vị trí cụ thể; prompt rỗng không để lại khoảng trắng thừa", () => {
  const poster = P();
  const video = P({ layout: "video" });
  const top = P({ layout: "video", subjectPosition: "top-center" });
  assert.notEqual(poster, video);
  assert.notEqual(video, top);
  assert.ok(!/\s{2,}/.test(P({ prompt: "   " })), "không có hai khoảng trắng liền");
  assert.ok(!P({ prompt: "   " }).includes("một spa"));
});

test("previewTextFor / isTtsEngine", () => {
  assert.match(previewTextFor("en"), /^This is/);
  for (const l of ["vi", "fr", undefined, null, 5]) assert.match(previewTextFor(l), /^Đây là/, String(l));
  for (const e of ["edge", "gemini", "vieneu"]) assert.equal(isTtsEngine(e), true);
  for (const e of ["", "google", null, 5, "Edge"]) assert.equal(isTtsEngine(e), false, String(e));
});
