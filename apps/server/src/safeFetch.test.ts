// Chạy: npx tsx --test apps/server/src/safeFetch.test.ts
// Chống SSRF: hàm này là lớp bảo vệ backend khỏi URL do người dùng dán vào.
import assert from "node:assert/strict";
import { test } from "node:test";
import { isBlockedIp, SafeFetchError, safeFetchHtml, validateUrl } from "./safeFetch.js";

test("isBlockedIp: IPv4 nội bộ/đặc biệt đều bị chặn", () => {
  for (const ip of ["0.0.0.0", "10.1.2.3", "100.64.0.1", "100.127.255.255", "127.0.0.1", "127.255.255.254", "169.254.169.254", "172.16.0.1", "172.31.255.255", "192.168.1.1", "198.18.0.1", "198.19.255.255", "224.0.0.1", "240.0.0.1", "255.255.255.255", "192.0.2.5", "203.0.113.9"]) {
    assert.equal(isBlockedIp(ip), true, ip);
  }
});

test("isBlockedIp: IPv4 công cộng và sát biên các dải vẫn được qua", () => {
  for (const ip of ["8.8.8.8", "1.1.1.1", "172.15.255.255", "172.32.0.0", "100.63.255.255", "100.128.0.0", "169.253.0.1", "11.0.0.1", "192.169.0.1", "198.17.255.255", "198.20.0.0", "223.255.255.255"]) {
    assert.equal(isBlockedIp(ip), false, ip);
  }
});

test("isBlockedIp: IPv6 loopback/unspecified/ULA/link-local/multicast bị chặn", () => {
  for (const ip of ["::", "::1", "fc00::1", "fd12:3456::1", "fe80::1", "fe80::1%en0", "febf::1", "fec0::1", "ff02::1", "100::1", "64:ff9b::7f00:1", "2002:7f00:1::1", "2001::1", "2001:db8::1", "2001:10::1"]) {
    assert.equal(isBlockedIp(ip), true, ip);
  }
});

test("isBlockedIp: IPv6 bọc IPv4 nội bộ (mapped/compatible/translated, dạng chấm và hex) bị chặn", () => {
  for (const ip of ["::ffff:127.0.0.1", "::ffff:7f00:1", "::ffff:10.0.0.1", "::ffff:a9fe:a9fe", "::127.0.0.1", "::ffff:0:127.0.0.1", "0:0:0:0:0:ffff:192.168.1.1"]) {
    assert.equal(isBlockedIp(ip), true, ip);
  }
  assert.equal(isBlockedIp("::ffff:8.8.8.8"), false, "mapped IPv4 công cộng được qua");
  assert.equal(isBlockedIp("::ffff:808:808"), false);
});

test("isBlockedIp: IPv6 công cộng được qua; chuỗi không phải IP thì chặn (mặc định từ chối)", () => {
  for (const ip of ["2606:4700:4700::1111", "2a00:1450:4001::200e", "2001:4860:4860::8888"]) assert.equal(isBlockedIp(ip), false, ip);
  for (const bad of ["", "localhost", "example.com", "1.2.3", "999.1.1.1", "1.2.3.4.5", "::g", "0x7f.0.0.1", "2130706433", "127.1"]) assert.equal(isBlockedIp(bad), true, bad);
});

const code = (f: () => unknown): string => {
  try {
    f();
  } catch (e) {
    assert.ok(e instanceof SafeFetchError, String(e));
    return e.code;
  }
  return "OK";
};

test("validateUrl: chỉ http/https, cổng cho phép, không user:pass", () => {
  assert.equal(code(() => validateUrl("https://example.com/a?b=1")), "OK");
  assert.equal(code(() => validateUrl("http://example.com:8080/")), "OK");
  assert.equal(code(() => validateUrl("https://example.com:8443/")), "OK");
  assert.equal(code(() => validateUrl("not a url")), "BAD_URL");
  assert.equal(code(() => validateUrl("")), "BAD_URL");
  for (const u of ["ftp://example.com", "file:///etc/passwd", "javascript:alert(1)", "gopher://example.com", "data:text/html,x"]) assert.equal(code(() => validateUrl(u)), "BAD_SCHEME", u);
  assert.equal(code(() => validateUrl("https://user:pw@example.com")), "BAD_URL");
  assert.equal(code(() => validateUrl("https://user@example.com")), "BAD_URL");
  for (const p of [22, 25, 3000, 6379, 6869, 6868, 9200]) assert.equal(code(() => validateUrl(`http://example.com:${p}/`)), "BAD_PORT", String(p));
});

test("validateUrl: IP nội bộ ở mọi cách viết (thập phân, hex, bát phân, rút gọn, IPv6) đều bị chặn", () => {
  for (const u of [
    "http://127.0.0.1/", "http://127.0.0.1:8080/", "http://[::1]/", "http://[::ffff:127.0.0.1]/", "http://[::ffff:7f00:1]/",
    "http://2130706433/", "http://0x7f000001/", "http://0177.0.0.1/", "http://127.1/", "http://0/", "http://0.0.0.0/",
    "http://169.254.169.254/latest/meta-data/", "http://10.0.0.5/", "http://192.168.0.1/", "http://[fe80::1]/", "http://[fd00::1]/",
  ]) {
    assert.equal(code(() => validateUrl(u)), "BLOCKED_IP", u);
  }
  assert.equal(code(() => validateUrl("http://8.8.8.8/")), "OK");
  assert.equal(code(() => validateUrl("http://[2606:4700:4700::1111]/")), "OK");
});

test("validateUrl: tên miền nội bộ (localhost, .local, .internal, .home.arpa) bị chặn, kể cả viết hoa và dấu chấm cuối", () => {
  for (const u of ["http://localhost/", "http://LOCALHOST/", "http://app.localhost/", "http://printer.local/", "http://db.internal/", "http://router.home.arpa/"]) {
    assert.equal(code(() => validateUrl(u)), "BLOCKED_IP", u);
  }
  assert.equal(code(() => validateUrl("http://localhost./")), "BLOCKED_IP", "dấu chấm cuối FQDN không được lách");
  assert.equal(code(() => validateUrl("http://printer.local./")), "BLOCKED_IP");
  assert.equal(code(() => validateUrl("http://notlocalhost.com/")), "OK", "chỉ chặn đúng tên, không chặn chuỗi con");
  assert.equal(code(() => validateUrl("http://localhost.example.com/")), "OK");
});

test("safeFetchHtml: từ chối ngay URL nội bộ, không mở kết nối (cả API token trên loopback)", async () => {
  for (const u of ["http://127.0.0.1:6869/api/health", "http://localhost:8080/", "http://[::1]:8080/", "file:///etc/passwd", "http://127.0.0.1:22/"]) {
    await assert.rejects(() => safeFetchHtml(u), (e: unknown) => e instanceof SafeFetchError && ["BLOCKED_IP", "BAD_SCHEME", "BAD_PORT"].includes(e.code), u);
  }
});
