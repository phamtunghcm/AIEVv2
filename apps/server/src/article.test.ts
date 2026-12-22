// Chạy: npx tsx --test apps/server/src/article.test.ts
import assert from "node:assert/strict";
import { test } from "node:test";
import { extractArticleFromHtml } from "./article.js";

const para = (n: number) => `<p>Đây là đoạn văn số ${n} của bài viết, đủ dài để được coi là nội dung thật chứ không phải rác điều hướng của trang web. Nó nói về chăm sóc sức khoẻ.</p>`;
const ARTICLE = `<!doctype html><html lang="vi"><head><title>Tiêu đề trang | Site</title>
<meta property="og:title" content="Bài viết thử nghiệm"><meta property="og:site_name" content="Báo Thử">
<meta property="og:image" content="/img/lead.jpg"><link rel="canonical" href="https://example.com/bai-viet">
<meta property="article:published_time" content="2026-12-01T08:00:00+07:00">
</head><body><nav>Trang chủ | Tin tức</nav><article><h1>Bài viết thử nghiệm</h1>${[1, 2, 3, 4, 5, 6].map(para).join("")}</article><footer>Bản quyền</footer></body></html>`;

test("extractArticleFromHtml: bóc đủ tiêu đề, đoạn văn, metadata; giải link tương đối theo baseUrl", () => {
  const a = extractArticleFromHtml(ARTICLE, "https://example.com/x");
  assert.equal(a.title, "Bài viết thử nghiệm");
  assert.ok(a.blocks.length >= 5, `nhiều đoạn: ${a.blocks.length}`);
  assert.ok(a.blocks.some((b) => b.includes("đoạn văn số 3")));
  assert.ok(!a.blocks.join(" ").includes("Bản quyền"), "bỏ footer");
  assert.equal(a.siteName, "Báo Thử");
  assert.equal(a.canonicalUrl, "https://example.com/bai-viet");
  assert.equal(a.leadImage, "https://example.com/img/lead.jpg");
  assert.equal(a.lang, "vi");
  assert.equal(a.chars, a.blocks.reduce((s, b) => s + b.length, 0));
});

test("extractArticleFromHtml: không có canonical thì dùng baseUrl; không có siteName thì lấy hostname", () => {
  const html = `<html><body><article><h1>Một bài</h1>${[1, 2, 3, 4, 5].map(para).join("")}</article></body></html>`;
  const a = extractArticleFromHtml(html, "https://tin.example.org/p/1");
  assert.equal(a.canonicalUrl, "https://tin.example.org/p/1");
  assert.match(a.siteName ?? "", /tin\.example\.org/);
});

test("extractArticleFromHtml: script/style không lọt vào nội dung", () => {
  const html = ARTICLE.replace("<footer>", `<script>window.SECRET_TOKEN="abc123"</script><style>.x{color:red}</style><footer>`);
  const a = extractArticleFromHtml(html, "https://example.com/");
  const all = a.blocks.join(" ");
  assert.ok(!all.includes("SECRET_TOKEN") && !all.includes("color:red"));
});

test("extractArticleFromHtml: fallback JSON-LD articleBody khi thân trang trống (trang SPA)", () => {
  const body = "Đoạn đầu tiên của bài viết nằm trong JSON-LD và đủ dài. Đoạn thứ hai cũng nằm trong JSON-LD và cũng đủ dài. Đoạn thứ ba kết thúc bài viết này.";
  const html = `<html><head><title>SPA</title><script type="application/ld+json">${JSON.stringify({ "@type": "NewsArticle", headline: "Bài SPA", articleBody: body })}</script></head><body><div id="root"></div></body></html>`;
  const a = extractArticleFromHtml(html, "https://spa.example.com/");
  assert.ok(a.blocks.length >= 2);
  assert.ok(a.blocks.join(" ").includes("Đoạn thứ hai"));
});

test("extractArticleFromHtml: trang rỗng/rác/trang chặn bot ném lỗi rõ ràng chứ không trả bài ma", () => {
  for (const html of ["", "<html><body></body></html>", "<html><body><p>ngắn</p></body></html>", "không phải html", `<html><body>${"Access denied. Verify you are human. ".repeat(10)}</body></html>`]) {
    assert.throws(() => extractArticleFromHtml(html, "https://example.com/"), (e: unknown) => e instanceof Error && /\S/.test(e.message), html.slice(0, 30));
  }
});
