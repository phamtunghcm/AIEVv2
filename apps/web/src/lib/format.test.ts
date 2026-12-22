// Chạy: npx tsx --test src/lib/format.test.ts
import assert from "node:assert/strict";
import { test } from "node:test";
import { KEBAB_RE, clock, formatBytes, formatDurationMs, formatJobDuration, formatRelative, formatTokens, formatUsd, httpUrlOrNull, isRecentFile, setFormatLang, slugify } from "./format.js";

test("formatBytes: B/KB/MB/GB/TB, lẻ 1 chữ số dưới 100, số âm/NaN → '-'", () => {
  assert.equal(formatBytes(0), "0 B");
  assert.equal(formatBytes(1023), "1023 B");
  assert.equal(formatBytes(1024), "1.0 KB");
  assert.equal(formatBytes(1536), "1.5 KB");
  assert.equal(formatBytes(150 * 1024), "150 KB");
  assert.equal(formatBytes(5 * 1024 ** 3), "5.0 GB");
  assert.equal(formatBytes(5000 * 1024 ** 4), "5000 TB", "không có đơn vị lớn hơn TB");
  for (const bad of [-1, NaN, Infinity]) assert.equal(formatBytes(bad), "-");
});

test("formatTokens / formatUsd", () => {
  assert.deepEqual([0, -5, NaN, 950, 1234, 1000, 99_999, 150_000, 3_400_000, 2_500_000_000].map(formatTokens), ["0", "0", "0", "950", "1.2K", "1K", "100K", "150K", "3.4M", "2.5B"]);
  assert.deepEqual([0, -1, NaN, 0.00123, 0.0099, 0.01, 1.236].map(formatUsd), ["$0", "$0", "$0", "$0.0012", "$0.0099", "$0.01", "$1.24"]);
});

test("clock: m:ss luôn hai chữ số phút; qua giờ thì h:mm:ss; số lạ → 00:00", () => {
  assert.deepEqual([0, 5, 65.9, 600, 3599, 3600, 3661, -3, NaN, Infinity].map(clock), ["00:00", "00:05", "01:05", "10:00", "59:59", "1:00:00", "1:01:01", "00:00", "00:00", "00:00"]);
});

test("slugify: bỏ dấu tiếng Việt, đ→d, kebab, cắt gạch đầu/cuối; kết quả khớp KEBAB_RE", () => {
  assert.equal(slugify("Giới thiệu Chung Phát Lâm!"), "gioi-thieu-chung-phat-lam");
  assert.equal(slugify("  Đường  Đẹp -- ĐÔ "), "duong-dep-do");
  assert.equal(slugify("a___b"), "a-b");
  assert.equal(slugify("!!!"), "");
  assert.equal(slugify("viet".normalize("NFD")), "viet");
  for (const s of ["Hoa Hồng", "tiktok-paper-GPT5", "Ôn tập 2026"]) assert.match(slugify(s), KEBAB_RE);
});

test("httpUrlOrNull: chỉ http(s); javascript:/data:/file:/rác/rỗng → null", () => {
  assert.equal(httpUrlOrNull("https://example.com/a?b=1"), "https://example.com/a?b=1");
  assert.equal(httpUrlOrNull("http://example.com"), "http://example.com/");
  for (const bad of ["javascript:alert(1)", "JaVaScRiPt:alert(1)", "data:text/html,x", "file:///etc/passwd", "ftp://x.com", "//evil.com", "example.com", "", null, undefined]) assert.equal(httpUrlOrNull(bad as never), null, String(bad));
});

test("formatDurationMs / formatJobDuration: không ra '60.0s' hay '1p 60s'; theo ngôn ngữ", () => {
  setFormatLang("vi");
  assert.equal(formatDurationMs(null), "-");
  assert.equal(formatDurationMs(NaN), "-");
  assert.equal(formatDurationMs(1500), "1.5s");
  assert.equal(formatDurationMs(59_940), "59.9s");
  assert.equal(formatDurationMs(59_960), "1p 0s", "59.96s không ra 60.0s");
  assert.equal(formatDurationMs(119_600), "2p 0s", "không ra 1p 60s");
  setFormatLang("en");
  assert.equal(formatDurationMs(125_000), "2m 5s");
  assert.equal(formatJobDuration("2026-01-01T00:00:00Z", "2026-01-01T00:02:05Z"), "2m 5s");
  assert.equal(formatJobDuration("2026-01-01T00:00:00Z", "2026-01-01T00:00:09Z"), "9s");
  assert.equal(formatJobDuration(null, null), "-");
  assert.equal(formatJobDuration("rác", null), "-");
  assert.equal(formatJobDuration("2026-01-01T00:00:10Z", "2026-01-01T00:00:00Z"), "0s", "kết thúc trước bắt đầu → 0, không âm");
  setFormatLang("vi");
});

test("formatRelative: vừa xong/phút/giờ/ngày theo ngôn ngữ, số ít/nhiều, quá 30 ngày → ngày giờ đầy đủ", () => {
  const ago = (ms: number) => new Date(Date.now() - ms).toISOString();
  setFormatLang("vi");
  assert.equal(formatRelative(ago(10_000)), "vừa xong");
  assert.equal(formatRelative(ago(5 * 60_000)), "5 phút trước");
  assert.equal(formatRelative(ago(3 * 3600_000)), "3 giờ trước");
  assert.equal(formatRelative(ago(2 * 86400_000)), "2 ngày trước");
  assert.match(formatRelative(ago(90 * 86400_000)), /^\d\d:\d\d:\d\d \d\d\/\d\d\/\d{4}$/);
  setFormatLang("en");
  assert.equal(formatRelative(ago(10_000)), "just now");
  assert.equal(formatRelative(ago(60_000)), "1 minute ago");
  assert.equal(formatRelative(ago(5 * 60_000)), "5 minutes ago");
  assert.equal(formatRelative(ago(3600_000)), "1 hour ago");
  assert.equal(formatRelative(ago(86400_000)), "1 day ago");
  assert.equal(formatRelative(null), "-");
  assert.equal(formatRelative("rác"), "-");
  setFormatLang("vi");
});

test("isRecentFile: trong 3 phút là mới; cửa sổ tuỳ chỉnh; ngày rác → false", () => {
  assert.equal(isRecentFile(new Date(Date.now() - 60_000).toISOString()), true);
  assert.equal(isRecentFile(new Date(Date.now() - 4 * 60_000).toISOString()), false);
  assert.equal(isRecentFile(new Date(Date.now() - 4 * 60_000).toISOString(), 10 * 60_000), true);
  assert.equal(isRecentFile("rác"), false);
});
