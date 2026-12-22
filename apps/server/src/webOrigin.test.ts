// Chạy: npx tsx --test apps/server/src/webOrigin.test.ts
// CORS: chỉ localhost + LAN private (RFC1918) + CGNAT Tailscale, đúng cổng 6868.
import assert from "node:assert/strict";
import { test } from "node:test";
import { isAllowedWebOrigin } from "./config.js";

test("isAllowedWebOrigin: cho phép localhost và các dải private/CGNAT đúng cổng 6868", () => {
  for (const o of [
    "http://localhost:6868", "http://127.0.0.1:6868", "http://192.168.1.50:6868", "http://10.0.0.7:6868",
    "http://172.16.0.1:6868", "http://172.31.255.255:6868", "http://100.64.0.1:6868", "http://100.127.1.1:6868", "http://100.100.100.100:6868",
  ]) assert.equal(isAllowedWebOrigin(o), true, o);
});

test("isAllowedWebOrigin: từ chối IP công cộng, sát biên dải, sai cổng/scheme, hậu tố/tiền tố lừa", () => {
  for (const o of [
    "http://8.8.8.8:6868", "http://172.15.0.1:6868", "http://172.32.0.1:6868", "http://100.63.0.1:6868", "http://100.128.0.1:6868",
    "http://192.169.1.1:6868", "http://11.0.0.1:6868",
    "http://192.168.1.50:6869", "http://192.168.1.50", "http://localhost:3000", "https://localhost:6868", "https://192.168.1.50:6868",
    "http://localhost:6868.evil.com", "http://evil.com/http://localhost:6868", "http://evil.com:6868", "http://localhost.evil.com:6868",
    "http://192.168.1.50:6868/", "http://x192.168.1.50:6868", "http://192.168.1.50:68680", "", "null", "*",
  ]) assert.equal(isAllowedWebOrigin(o), false, o);
});
