// Chạy: npx tsx --test apps/server/src/security.test.ts
import assert from "node:assert/strict";
import { test } from "node:test";
import type { Request } from "express";
import { ffmpegSafeArgs, ffprobeSafeArgs, isPlaylistFormat } from "./ffmpegSafe.js";
import { isBlockedIp, SafeFetchError, validateUrl } from "./safeFetch.js";
import { cookieAuthAllowed, cookieValue, isKebabCase, isLocalRequest, sanitizeFileName, secretEquals, toKebabAscii } from "./util.js";

const codeOf = (url: string): string | null => {
  try {
    validateUrl(url);
    return null;
  } catch (e) {
    return e instanceof SafeFetchError ? e.code : "OTHER";
  }
};

test("isBlockedIp: chặn loopback/private/link-local/metadata/IPv6 nội bộ, rác; cho IP công cộng", () => {
  for (const ip of ["127.0.0.1", "10.1.2.3", "192.168.1.1", "172.16.0.1", "172.31.255.255", "169.254.169.254", "0.0.0.0", "::1", "fe80::1", "fc00::1", "::ffff:127.0.0.1", "not-an-ip", ""]) {
    assert.equal(isBlockedIp(ip), true, ip);
  }
  for (const ip of ["8.8.8.8", "1.1.1.1", "93.184.216.34", "172.32.0.1"]) assert.equal(isBlockedIp(ip), false, ip);
});

test("validateUrl: chặn scheme lạ, user:pass, cổng lạ, IP nội bộ, tên nội bộ", () => {
  assert.equal(codeOf("file:///etc/passwd"), "BAD_SCHEME");
  assert.equal(codeOf("ftp://example.com/x"), "BAD_SCHEME");
  assert.equal(codeOf("javascript:alert(1)"), "BAD_SCHEME");
  assert.equal(codeOf("không phải url"), "BAD_URL");
  assert.equal(codeOf("https://user:pw@example.com/"), "BAD_URL");
  assert.equal(codeOf("http://example.com:22/"), "BAD_PORT");
  assert.equal(codeOf("http://example.com:6869/"), "BAD_PORT");
  assert.equal(codeOf("http://127.0.0.1/"), "BLOCKED_IP");
  assert.equal(codeOf("http://[::1]/"), "BLOCKED_IP");
  assert.equal(codeOf("http://169.254.169.254/latest/meta-data"), "BLOCKED_IP");
  assert.equal(codeOf("http://localhost/"), "BLOCKED_IP");
  assert.equal(codeOf("http://app.localhost/"), "BLOCKED_IP");
  assert.equal(codeOf("http://printer.local/"), "BLOCKED_IP");
  assert.equal(codeOf("http://x.internal/"), "BLOCKED_IP");
  assert.equal(codeOf("http://2130706433/"), "BLOCKED_IP", "127.0.0.1 viết dạng số nguyên");
  assert.equal(codeOf("http://0x7f.0.0.1/"), "BLOCKED_IP", "127.0.0.1 viết dạng hex");
  assert.equal(codeOf("https://example.com/path?q=1"), null);
  assert.equal(codeOf("http://example.com:8080/"), null);
});

test("ffmpegSafeArgs: chèn whitelist trước MỖI -i; không đụng gì khác", () => {
  assert.deepEqual(ffmpegSafeArgs(["-y", "-i", "a.mp4", "-i", "b.mp4", "out.mp4"]), [
    "-y", "-protocol_whitelist", "file,pipe,fd", "-i", "a.mp4", "-protocol_whitelist", "file,pipe,fd", "-i", "b.mp4", "out.mp4",
  ]);
  assert.deepEqual(ffmpegSafeArgs(["-version"]), ["-version"]);
  assert.deepEqual(ffprobeSafeArgs(["-v", "error", "x.mp4"]).slice(0, 2), ["-protocol_whitelist", "file,pipe,fd"]);
});

test("isPlaylistFormat: nhận HLS/concat trá hình, không nhận mp4/mov thật", () => {
  for (const f of ["hls", "applehttp", "concat", "ffconcat", "dash", "HLS", "mov,mp4,hls"]) assert.equal(isPlaylistFormat(f), true, f);
  for (const f of ["mov,mp4,m4a,3gp,3g2,mj2", "matroska,webm", "wav", "", undefined, null, 42]) assert.equal(isPlaylistFormat(f), false, String(f));
});

test("secretEquals: đúng/sai/rỗng/khác độ dài", () => {
  assert.equal(secretEquals("abc", "abc"), true);
  assert.equal(secretEquals("abc", "abd"), false);
  assert.equal(secretEquals("abc", "abcd"), false);
  assert.equal(secretEquals("", ""), false, "chuỗi rỗng không bao giờ là token hợp lệ");
});

const req = (o: { ip?: string; headers?: Record<string, string | undefined>; method?: string }) =>
  ({ ip: o.ip ?? "127.0.0.1", socket: { remoteAddress: o.ip ?? "127.0.0.1" }, headers: { host: "localhost:6869", ...(o.headers ?? {}) }, method: o.method ?? "GET" }) as unknown as Request;

test("isLocalRequest: nhận loopback trực tiếp; từ chối proxy header (kể cả rỗng), host lạ, origin lạ, cross-site, IP ngoài", () => {
  assert.equal(isLocalRequest(req({})), true);
  assert.equal(isLocalRequest(req({ ip: "::1" })), true);
  assert.equal(isLocalRequest(req({ ip: "192.168.1.50" })), false);
  assert.equal(isLocalRequest(req({ headers: { "x-forwarded-for": "1.2.3.4" } })), false);
  assert.equal(isLocalRequest(req({ headers: { "x-forwarded-host": "" } })), false, "header proxy RỖNG vẫn là có mặt");
  assert.equal(isLocalRequest(req({ headers: { host: "evil.example.com" } })), false, "DNS rebinding");
  assert.equal(isLocalRequest(req({ headers: { host: "" } })), false);
  assert.equal(isLocalRequest(req({ headers: { origin: "https://evil.example.com" } })), false);
  assert.equal(isLocalRequest(req({ headers: { "sec-fetch-site": "cross-site" } })), false);
  assert.equal(isLocalRequest(req({ headers: { "cf-connecting-ip": "1.2.3.4" } })), false);
});

test("cookie: cookieValue đọc đúng tên, bỏ qua tên giống; cookie chỉ cho GET/HEAD", () => {
  const r = req({ headers: { cookie: "a=1; aiev_token=xyz%20k; aiev_token_x=no" } });
  assert.equal(cookieValue(r, "aiev_token"), "xyz k");
  assert.equal(cookieValue(r, "missing"), "");
  assert.equal(cookieValue(req({}), "aiev_token"), "");
  assert.equal(cookieAuthAllowed(req({ method: "GET" })), true);
  assert.equal(cookieAuthAllowed(req({ method: "HEAD" })), true);
  for (const m of ["POST", "PUT", "PATCH", "DELETE"]) assert.equal(cookieAuthAllowed(req({ method: m })), false, m);
});

test("id/tên file: kebab-case chặn tên thiết bị Windows & ký tự lạ; sanitize giữ đuôi, bỏ dấu, không ra ../", () => {
  for (const ok of ["tiktok-paper-gpt5", "a", "a1-b2"]) assert.equal(isKebabCase(ok), true, ok);
  for (const bad of ["", "-a", "a-", "A", "a_b", "a b", "nul", "con", "com1", "lpt9", "../x", "a--b"]) assert.equal(isKebabCase(bad), false, bad);
  assert.equal(toKebabAscii("Đồng hồ Việt Nam!"), "dong-ho-viet-nam");
  assert.equal(sanitizeFileName("Cảnh quay (1).MOV"), "canh-quay-1.mov");
  assert.equal(sanitizeFileName("../../etc/passwd"), "passwd");
  assert.equal(sanitizeFileName("!!!.mp4"), "file.mp4");
});
