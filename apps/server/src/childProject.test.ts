// Chạy: npx tsx --test apps/server/src/childProject.test.ts
import assert from "node:assert/strict";
import path from "node:path";
import { test } from "node:test";
import { escapeHtml, sceneAssetPath, scaffoldIndexHtml } from "./childProject.js";

test("escapeHtml: thoát & < > \" và không thoát hai lần thứ tự sai", () => {
  assert.equal(escapeHtml(`<a href="x">&</a>`), "&lt;a href=&quot;x&quot;&gt;&amp;&lt;/a&gt;");
  assert.equal(escapeHtml("&lt;"), "&amp;lt;", "& phải được thoát trước nên không bị mất");
  assert.equal(escapeHtml("Việt Nam đẹp"), "Việt Nam đẹp", "giữ nguyên tiếng Việt");
  assert.equal(escapeHtml(""), "");
});

test("scaffoldIndexHtml: tên/id độc hại không phá được HTML hay thoát khỏi chuỗi JS", () => {
  const evil = `</title><script>alert(1)</script>"`;
  const html = scaffoldIndexHtml(`id"];alert(1);//`, evil, 1080, 1920);
  assert.ok(!html.includes("<script>alert(1)"), "không chèn được thẻ script");
  assert.ok(!html.includes(`id"];alert`), "id không thoát được khỏi chuỗi JS/thuộc tính");
  assert.match(html, /<title>&lt;\/title&gt;/);
});

test("scaffoldIndexHtml: kích thước và composition id đúng chuẩn HyperFrames", () => {
  const html = scaffoldIndexHtml("demo-video", "Demo", 1080, 1920);
  assert.match(html, /data-composition-id="demo-video"/);
  assert.match(html, /data-width="1080"/);
  assert.match(html, /data-height="1920"/);
  assert.match(html, /width: 1080px;/);
  assert.match(html, /window\.__timelines\["demo-video"\] = tl;/);
  assert.match(html, /<h1>Demo<\/h1>/);
  assert.ok(html.startsWith("<!doctype html>") && html.trimEnd().endsWith("</html>"));
});

test("sceneAssetPath: luôn tiền tố assets/ và dùng dấu / theo path.sep của máy", () => {
  assert.equal(sceneAssetPath("a.mov"), "assets/a.mov");
  assert.equal(sceneAssetPath(["sub", "b.mov"].join(path.sep)), "assets/sub/b.mov", "dấu phân cách của hệ điều hành → /");
  assert.equal(sceneAssetPath("sub/b.mov"), "assets/sub/b.mov");
});
