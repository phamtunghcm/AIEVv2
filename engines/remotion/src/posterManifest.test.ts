// Chạy: npx tsx --test engines/remotion/src/posterManifest.test.ts
import assert from "node:assert/strict";
import { test } from "node:test";
import { ASPECT_SIZE } from "../../../apps/server/src/autoCutMeta";
import { IMAGE_ASPECTS, IMAGE_TEXT_POSITIONS } from "../../../apps/server/src/imageMeta";
import { POSTER_DIMENSIONS, posterSchema, posterTextPositionSchema } from "./posterManifest";
import { THUMBNAIL_DIMENSIONS, thumbnailSchema } from "./thumbnailManifest";

test("khớp với server: aspect, vị trí chữ và kích thước canvas (hai bên phải luôn đồng bộ)", () => {
  assert.deepEqual([...IMAGE_TEXT_POSITIONS].sort(), [...posterTextPositionSchema.options].sort(), "IMAGE_TEXT_POSITIONS ↔ posterTextPositionSchema");
  assert.deepEqual(Object.keys(POSTER_DIMENSIONS).sort(), [...IMAGE_ASPECTS].sort());
  assert.deepEqual(Object.keys(THUMBNAIL_DIMENSIONS).sort(), [...IMAGE_ASPECTS].sort());
  assert.deepEqual(THUMBNAIL_DIMENSIONS, POSTER_DIMENSIONS);
  for (const a of IMAGE_ASPECTS) {
    const [w, h] = a.split(":").map(Number);
    const d = POSTER_DIMENSIONS[a];
    assert.ok(Math.abs(d.width / d.height - w / h) < 0.001, `${a} đúng tỉ lệ`);
  }
  for (const [k, v] of Object.entries(ASPECT_SIZE)) {
    const poster = POSTER_DIMENSIONS[k as keyof typeof POSTER_DIMENSIONS];
    assert.ok(poster, `${k} có ở Poster`);
    assert.equal(poster.width / poster.height, v.width / v.height, `${k}: cùng tỉ lệ với bên cắt video`);
  }
});

test("posterSchema: {} parse được và mọi field có mặc định an toàn", () => {
  const p = posterSchema.parse({});
  assert.equal(p.aspect, "1:1");
  assert.equal(p.background, null);
  assert.equal(p.design.logoFile, null);
  assert.equal(p.design.fontFiles.heading, null);
  assert.equal(p.design.fonts.heading, "Inter");
  assert.deepEqual(p.overlay, { title: "", subtitle: "", stats: [], cta: "", showLogo: true, position: "auto" });
  assert.equal(p.design.effects.gradient, true);
  assert.match(p.design.colors.primary, /^#[0-9a-f]{6}$/i);
});

test("posterSchema: giữ field lạ (passthrough), từ chối aspect/vị trí sai và kiểu sai", () => {
  const p = posterSchema.parse({ aspect: "4:5", futureField: 1, overlay: { title: "T", extra: "x" } }) as Record<string, unknown>;
  assert.equal(p.futureField, 1);
  assert.equal((p.overlay as Record<string, unknown>).extra, "x");
  assert.throws(() => posterSchema.parse({ aspect: "3:2" }));
  assert.throws(() => posterSchema.parse({ overlay: { position: "giua-troi" } }));
  assert.throws(() => posterSchema.parse({ overlay: { title: 5 } }));
  assert.throws(() => posterSchema.parse({ overlay: { stats: [{ label: 1 }] } }));
});

test("thumbnailSchema: mặc định 9:16, dùng chung design với Poster, giữ field lạ", () => {
  const t = thumbnailSchema.parse({});
  assert.equal(t.aspect, "9:16");
  assert.equal(t.title, "");
  assert.equal(t.frame, null);
  assert.equal(t.design.fonts.body, "Inter");
  const x = thumbnailSchema.parse({ title: "Giật tít", frame: "staging/a/f.png", zzz: true }) as Record<string, unknown>;
  assert.equal(x.zzz, true);
  assert.equal(x.title, "Giật tít");
  assert.throws(() => thumbnailSchema.parse({ aspect: "21:9" }));
});
