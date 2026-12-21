import assert from "node:assert/strict";
import { test } from "node:test";
import type { Timeline } from "@/lib/api";
import { fileKindOf, projectRelPath } from "./library";
import { lockedChange, type LockableTrack } from "./locks";
import { normalizeTimeline } from "./ops";

const base = (): Timeline =>
  normalizeTimeline({
    scenes: [{ id: "a", srcVideo: "assets/a.mov", from: 0, to: 3 }],
    audio: { voice: "assets/v.wav", voiceVolume: 1, sfx: [{ file: "x.mp3", atFrame: 10 }], music: { file: "m.mp3", volume: 0.3 } },
  } as unknown as Timeline);
const L = (...t: LockableTrack[]) => new Set<LockableTrack>(t);

test("lockedChange: không khóa gì / cùng tham chiếu → null", () => {
  const t = base();
  assert.equal(lockedChange(t, { ...t, scenes: [] }, L()), null);
  assert.equal(lockedChange(t, t, L("scene")), null);
});

test("lockedChange: sửa track khóa bị bắt, sửa track khác thì cho qua", () => {
  const t = base();
  const editedScene = { ...t, scenes: [{ ...t.scenes[0], to: 5 }] };
  assert.equal(lockedChange(t, editedScene, L("scene")), "scene");
  assert.equal(lockedChange(t, editedScene, L("sfx", "music", "voice")), null);
});

test("lockedChange: mảng dựng lại nhưng nội dung y hệt → không tính là đổi", () => {
  const t = base();
  const rebuilt = { ...t, scenes: t.scenes.map((s) => ({ ...s })) };
  assert.equal(lockedChange(t, rebuilt, L("scene")), null);
});

test("lockedChange: sfx/music/voice tách bạch nhau trong cùng object audio", () => {
  const t = base();
  const sfxEdit = { ...t, audio: { ...t.audio, sfx: [] } };
  assert.equal(lockedChange(t, sfxEdit, L("sfx")), "sfx");
  assert.equal(lockedChange(t, sfxEdit, L("music", "voice")), null);
  const musicEdit = { ...t, audio: { ...t.audio, music: null } };
  assert.equal(lockedChange(t, musicEdit, L("music")), "music");
  assert.equal(lockedChange(t, musicEdit, L("sfx", "voice")), null);
  const voiceEdit = { ...t, audio: { ...t.audio, voiceVolume: 0.5 } };
  assert.equal(lockedChange(t, voiceEdit, L("voice")), "voice");
  assert.equal(lockedChange(t, voiceEdit, L("sfx", "music")), null);
});

test("lockedChange: phụ đề khóa bắt cả đổi style", () => {
  const t = base();
  const styled = { ...t, subtitleStyle: { ...(t.subtitleStyle ?? {}), fontSize: 99 } } as Timeline;
  assert.equal(lockedChange(t, styled, L("subtitle")), "subtitle");
});

test("fileKindOf: ưu tiên MIME, rơi về đuôi file (MIME trống trên Windows), không nhận bậy", () => {
  assert.equal(fileKindOf({ name: "x", type: "video/quicktime" }), "video");
  assert.equal(fileKindOf({ name: "x.bin", type: "image/png" }), "image");
  assert.equal(fileKindOf({ name: "CLIP.MOV", type: "" }), "video");
  assert.equal(fileKindOf({ name: "a.JPG", type: "" }), "image");
  assert.equal(fileKindOf({ name: "a.m4a", type: "" }), "audio");
  assert.equal(fileKindOf({ name: "a.exe", type: "" }), "other");
  assert.equal(fileKindOf({ name: "noext", type: "" }), "other");
  assert.equal(fileKindOf({ name: "mp4", type: "" }), "other", "tên trùng đuôi nhưng không có dấu chấm");
});

test("projectRelPath: bỏ tiền tố project, chấp nhận dấu \\ Windows, giữ nguyên nếu là project khác", () => {
  assert.equal(projectRelPath("video-projects/p1/assets/x.mp4", "p1"), "assets/x.mp4");
  assert.equal(projectRelPath("video-projects\\p1\\assets\\x.mp4", "p1"), "assets/x.mp4");
  assert.equal(projectRelPath("video-projects/p2/assets/x.mp4", "p1"), "video-projects/p2/assets/x.mp4");
  assert.equal(projectRelPath("assets/x.mp4", "p1"), "assets/x.mp4");
});
