// Chạy: npx tsx --test apps/server/src/autoCutMeta.test.ts
import assert from "node:assert/strict";
import { test } from "node:test";
import { ASPECT_SIZE, planByTime, targetSizeOf } from "./autoCutMeta.js";

test("targetSizeOf: tỉ lệ cố định → bảng ASPECT_SIZE; keep → giữ kích thước nguồn, ép chẵn, tối thiểu 2", () => {
  assert.deepEqual(targetSizeOf("9:16", { width: 1920, height: 1080 }), ASPECT_SIZE["9:16"]);
  assert.deepEqual(targetSizeOf("keep", { width: 1920, height: 1080 }), { width: 1920, height: 1080 });
  assert.deepEqual(targetSizeOf("keep", { width: 1921, height: 1081 }), { width: 1922, height: 1082 });
  assert.deepEqual(targetSizeOf("keep", { width: 0, height: 1 }), { width: 2, height: 2 });
  for (const [k, v] of Object.entries(ASPECT_SIZE)) {
    assert.ok(v.width % 2 === 0 && v.height % 2 === 0, `${k} chẵn`);
    const [a, b] = k.split(":").map(Number);
    assert.ok(Math.abs(v.width / v.height - a / b) < 0.01, `${k} đúng tỉ lệ`);
  }
});

test("planByTime: chia đều, có chồng lấn, đoạn cuối chạm hết video", () => {
  const r = planByTime(600, 3, 0);
  assert.deepEqual(r.map((x) => [x.start, x.end]), [[0, 180], [180, 360], [360, 540], [540, 600]], "đoạn cuối 60s = 33% chunk → giữ riêng");
});

test("planByTime: đoạn cuối ngắn hơn 25% chunk thì gộp vào đoạn trước", () => {
  const r = planByTime(370, 3, 0); // 180 + 180 + 10
  assert.deepEqual(r.map((x) => [x.start, x.end]), [[0, 180], [180, 370]]);
});

test("planByTime: overlap kéo lùi điểm bắt đầu đoạn sau; overlap bị kẹp dưới chunk-1", () => {
  const r = planByTime(600, 3, 10);
  assert.equal(r[1].start, 170);
  const huge = planByTime(600, 3, 99999);
  assert.ok(huge.length > 0 && huge.length < 1000, "overlap quá lớn không gây vòng lặp vô hạn");
  assert.ok(huge.every((x) => x.end > x.start));
});

test("planByTime: phút <1 kẹp về 1; video ngắn hơn một chunk → một đoạn; video rỗng/âm → rỗng", () => {
  assert.deepEqual(planByTime(30, 0, 0), [{ start: 0, end: 30 }]);
  assert.deepEqual(planByTime(30, -5, 0), [{ start: 0, end: 30 }]);
  assert.deepEqual(planByTime(30, 3, 0), [{ start: 0, end: 30 }]);
  assert.deepEqual(planByTime(0, 3, 0), []);
  assert.deepEqual(planByTime(0.4, 3, 0), []);
  assert.deepEqual(planByTime(-10, 3, 0), []);
});

test("planByTime (fuzz): phủ trọn video, đoạn hợp lệ, tăng dần, không vượt thời lượng", () => {
  let a = 97531;
  const rnd = () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  for (let i = 0; i < 500; i++) {
    const dur = 1 + rnd() * 7200;
    const min = 1 + Math.floor(rnd() * 10);
    const ov = rnd() * 30;
    const r = planByTime(dur, min, ov);
    assert.ok(r.length >= 1);
    assert.equal(r[0].start, 0);
    assert.ok(Math.abs(r[r.length - 1].end - dur) < 0.01, "đoạn cuối chạm hết video");
    for (let k = 0; k < r.length; k++) {
      assert.ok(r[k].end > r[k].start && r[k].end <= dur + 0.01);
      if (k > 0) assert.ok(r[k].start > r[k - 1].start, "điểm bắt đầu tăng dần");
    }
  }
});
