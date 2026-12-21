import assert from "node:assert/strict";
import { test } from "node:test";
import { createPlaybackStore } from "./playback";

test("playback store: frame làm tròn, không âm, chỉ báo khi đổi thật", () => {
  const s = createPlaybackStore();
  let calls = 0;
  s.subscribe(() => calls++);
  assert.equal(s.getFrame(), 0);
  s.setFrame(0);
  assert.equal(calls, 0, "cùng giá trị thì im lặng");
  s.setFrame(10.6);
  assert.equal(s.getFrame(), 11);
  assert.equal(calls, 1);
  s.setFrame(11.2);
  assert.equal(calls, 1, "làm tròn ra cùng frame thì không báo");
  s.setFrame(-5);
  assert.equal(s.getFrame(), 0, "kẹp về 0");
  assert.equal(calls, 2);
});

test("playback store: playing + hủy đăng ký", () => {
  const s = createPlaybackStore();
  let calls = 0;
  const off = s.subscribe(() => calls++);
  s.setPlaying(true);
  s.setPlaying(true);
  assert.equal(s.isPlaying(), true);
  assert.equal(calls, 1);
  off();
  s.setPlaying(false);
  assert.equal(s.isPlaying(), false);
  assert.equal(calls, 1, "đã hủy thì không nhận nữa");
});

test("playback store: nhiều listener cùng nhận, hai store độc lập", () => {
  const a = createPlaybackStore();
  const b = createPlaybackStore();
  let n1 = 0;
  let n2 = 0;
  a.subscribe(() => n1++);
  a.subscribe(() => n2++);
  a.setFrame(3);
  assert.deepEqual([n1, n2], [1, 1]);
  assert.equal(b.getFrame(), 0);
});
