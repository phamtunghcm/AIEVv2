// Chạy: npx tsx --test apps/server/src/svgAndStyle.test.ts
// SVG logo tải từ mạng sẽ được nạp vào Chromium lúc render → bộ lọc phải kín.
import assert from "node:assert/strict";
import { test } from "node:test";
import { sanitizeSvg, svgLooksDangerous } from "./brandLogos.js";
import { isStyleFileRel, normHexColor, normStyleTags, HEX_RE, LOGO_EXTS, FONT_EXTS } from "./styles.js";

const CLEAN = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24"><path d="M0 0h24v24H0z" fill="#101113"/></svg>`;

test("sanitizeSvg: SVG sạch giữ nguyên (kể cả xmlns http bên trong thẻ svg)", () => {
  assert.equal(sanitizeSvg(CLEAN), CLEAN);
});

test("sanitizeSvg: bỏ script (có/không tự đóng), foreignObject, iframe/object/embed/audio/video", () => {
  const bad = `<svg><script>alert(1)</script><SCRIPT src="x"/><foreignObject><div/></foreignObject><iframe src="x"></iframe><object></object><embed></embed><video></video><path d="M0 0"/></svg>`;
  const out = sanitizeSvg(bad);
  assert.equal(out, `<svg><path d="M0 0"/></svg>`);
});

test("sanitizeSvg: bỏ on* handler ba kiểu nháy và javascript:/http(s) trong href/src", () => {
  const out = sanitizeSvg(`<svg onload="a()" ><path onclick='b()' onmouseover=c() d="M0 0"/><a href="javascript:alert(1)"/><image href="https://evil/x.png"/><image xlink:href='http://evil/y'/></svg>`);
  assert.ok(!/onload|onclick|onmouseover/i.test(out), out);
  assert.ok(!/javascript:|evil/i.test(out), out);
  assert.match(out, /d="M0 0"/, "giữ nguyên thuộc tính lành");
});

test("svgLooksDangerous: logo sạch không bị coi là nguy hiểm", () => {
  assert.equal(svgLooksDangerous(CLEAN), false);
  assert.equal(svgLooksDangerous(sanitizeSvg(CLEAN)), false);
  assert.equal(svgLooksDangerous(`<svg><title>onclick</title><path d="M1 1"/></svg>`), false, "chữ 'onclick' trong nội dung không phải thuộc tính");
});

test("svgLooksDangerous: bắt các kiểu lách mà regex lọc bỏ sót", () => {
  const bypass: Record<string, string> = {
    "namespace prefix": `<svg:script>alert(1)</svg:script>`,
    "entity thập phân": `<a href="&#106;avascript:alert(1)">x</a>`,
    "entity hex": `<a href="&#x6a;avascript:alert(1)">x</a>`,
    "ký tự điều khiển chen giữa": `<a href="java\tscript:alert(1)">x</a>`,
    "set onload": `<set attributeName="onload" to="alert(1)"/>`,
    "animate href": `<animate attributeName="href" values="javascript:alert(1)"/>`,
    "@import": `<style>@import url(//evil/x.css);</style>`,
    "url() ngoài": `<rect style="fill:url(https://evil/p)"/>`,
    "href ngoài": `<image href="//evil/x.png"/>`,
    "ENTITY (XXE)": `<!DOCTYPE svg [<!ENTITY x SYSTEM "file:///etc/passwd">]><svg/>`,
    "@import chuỗi": `<style>@import "x.css";</style>`,
    "animateTransform": `<animateTransform attributeName="href" values="x"/>`,
    "scheme bị chẻ bằng xuống dòng": `<a href="java\nscript:alert(1)">x</a>`,
    "vbscript": `<a href="vbscript:msgbox(1)"/>`,
    "data html": `<a href="data:text/html,<script>1</script>"/>`,
    "on* còn sót": `<svg onload="x()"/>`,
    "foreignObject": `<foreignObject/>`,
    "handler": `<handler type="load"/>`,
  };
  for (const [name, svg] of Object.entries(bypass)) assert.equal(svgLooksDangerous(svg), true, name);
});

test("styles: HEX_RE + normHexColor (nở 3→6, hạ chữ thường, giữ 8 ký tự)", () => {
  for (const ok of ["#fff", "#FFFFFF", "#ed3c47", "#ed3c47cc"]) assert.match(ok, HEX_RE);
  for (const bad of ["fff", "#ff", "#ffff", "#fffff", "#ggg", "#ed3c47c", "red", ""]) assert.doesNotMatch(bad, HEX_RE, bad);
  assert.equal(normHexColor("#FA0"), "#ffaa00");
  assert.equal(normHexColor("#ED3C47"), "#ed3c47");
  assert.equal(normHexColor("#ED3C47CC"), "#ed3c47cc");
});

test("isStyleFileRel: chỉ file dưới assets/, đúng đuôi, không .. / ẩn / ký tự lạ", () => {
  assert.equal(isStyleFileRel("assets/styles/logo.png", LOGO_EXTS), true);
  assert.equal(isStyleFileRel("assets/styles/Logo.SVG", LOGO_EXTS), true, "đuôi không phân biệt hoa thường");
  assert.equal(isStyleFileRel("assets/fonts/a.woff2", FONT_EXTS), true);
  assert.equal(isStyleFileRel("assets/fonts/a.woff2", LOGO_EXTS), false, "sai loại đuôi");
  for (const bad of ["../../.ssh/id_rsa", ".env", "/etc/passwd", "assets/../.env", "assets/../../x.png", "assets/.hidden/x.png", "assets/styles/.x.png", "assets//x.png", "assets/a b.png", "assets/x.png\0", "assets/styles/x.exe", "assets/x", "other/x.png", "assets/a\\b.png"]) {
    assert.equal(isStyleFileRel(bad, LOGO_EXTS), false, bad);
  }
});

test("normStyleTags: chỉ chuỗi, trim, bỏ rỗng, bỏ trùng giữ thứ tự", () => {
  assert.deepEqual(normStyleTags([" a ", "b", "a", "", "  ", 5, null, "b"]), ["a", "b"]);
  assert.deepEqual(normStyleTags("x"), []);
  assert.deepEqual(normStyleTags(undefined), []);
});
