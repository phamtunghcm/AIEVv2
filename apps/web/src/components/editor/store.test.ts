import assert from "node:assert/strict";
import { test } from "node:test";
import type { Timeline } from "@/lib/api";
import { deleteSelection, normalizeTimeline, splitSceneAt, trimScene, type OpsContext } from "./ops";
import { editorReducer, initialEditorState, isDirty, type EditorAction, type EditorState } from "./store";

const FPS = 30;
const ctx: OpsContext = { fps: FPS, mediaDurationSec: () => 10, sceneRender: () => null };

/** 3 clip footage 4s liền nhau (đủ cho split/trim/delete) */
function fixture(): Timeline {
  const scenes = [1, 2, 3].map((n) => ({ id: `s${n}`, srcVideo: "assets/a.mov", from: 0, to: 4 }));
  return normalizeTimeline({ scenes, audio: { voice: null, sfx: [], music: null } } as unknown as Timeline);
}

const ids = (s: EditorState): string => (s.timeline?.scenes ?? []).map((x) => x.id).join(",");
const total = (s: EditorState): number =>
  (s.timeline?.scenes ?? []).reduce((a, x) => a + ((x.to ?? 0) - (x.from ?? 0)), 0);

let now = 0;
const edit = (s: EditorState, apply: (t: Timeline) => Timeline, extra: Partial<EditorAction> = {}): EditorState =>
  editorReducer(s, { type: "edit", apply, now: (now += 5000), ...extra } as EditorAction);

function loaded(): EditorState {
  return editorReducer(initialEditorState, { type: "loaded", version: "v1", timeline: fixture() });
}

test("tải timeline: sạch, không có lịch sử, chưa bẩn", () => {
  const s = loaded();
  assert.equal(s.past.length, 0);
  assert.equal(isDirty(s), false);
});

test("split → xoá → trim rồi undo/redo từng bước giữ đúng trạng thái", () => {
  let s = loaded();
  const t0 = s.timeline;
  s = edit(s, (t) => splitSceneAt(t, 1, 60, "s2b", ctx));
  assert.equal(ids(s), "s1,s2,s2b,s3");
  const afterSplit = s.timeline;
  s = edit(s, (t) => deleteSelection(t, { kind: "scene", id: "s2b" }, FPS));
  assert.equal(ids(s), "s1,s2,s3");
  const afterDelete = s.timeline;
  s = edit(s, (t) => trimScene(t, 0, "end", -15, ctx));
  assert.ok(total(s) < 12, "trim làm ngắn timeline");
  assert.equal(s.past.length, 3);

  s = editorReducer(s, { type: "undo" });
  assert.equal(s.timeline, afterDelete);
  s = editorReducer(s, { type: "undo" });
  assert.equal(s.timeline, afterSplit);
  s = editorReducer(s, { type: "undo" });
  assert.equal(s.timeline, t0);
  assert.equal(isDirty(s), false, "undo hết về đúng bản đã lưu thì hết bẩn");
  // undo thừa không làm hỏng state
  const same = editorReducer(s, { type: "undo" });
  assert.equal(same.timeline, t0);

  s = editorReducer(s, { type: "redo" });
  s = editorReducer(s, { type: "redo" });
  s = editorReducer(s, { type: "redo" });
  assert.equal(ids(s), "s1,s2,s3");
  assert.ok(total(s) < 12);
  assert.equal(s.future.length, 0);
});

test("sửa mới sau undo xoá nhánh redo (không phục hồi nhầm)", () => {
  let s = loaded();
  s = edit(s, (t) => splitSceneAt(t, 0, 30, "x1", ctx));
  s = editorReducer(s, { type: "undo" });
  assert.equal(s.future.length, 1);
  s = edit(s, (t) => splitSceneAt(t, 2, 30, "x2", ctx));
  assert.equal(s.future.length, 0);
  assert.equal(ids(s), "s1,s2,s3,x2");
});

test("kéo (coalesce cùng key) chỉ tạo MỘT bước hoàn tác", () => {
  let s = loaded();
  const co = { key: "drag:s1", windowMs: null as number | null };
  for (let i = 1; i <= 8; i++) s = edit(s, (t) => trimScene(t, 0, "end", -i, ctx), { coalesce: co });
  assert.equal(s.past.length, 1);
  s = editorReducer(s, { type: "undo" });
  assert.equal(isDirty(s), false);
  assert.equal(total(s), 12);
});

test("lịch sử bị chặn ở 200 bước, bước cũ nhất bị bỏ", () => {
  let s = loaded();
  for (let i = 0; i < 230; i++) s = edit(s, (t) => ({ ...t, name: `n${i}` }) as unknown as Timeline);
  assert.equal(s.past.length, 200);
});

test("thao tác làm no-op (không đổi gì) không ghi lịch sử", () => {
  let s = loaded();
  s = edit(s, (t) => t);
  assert.equal(s.past.length, 0);
  assert.equal(isDirty(s), false);
});

test("op ném lỗi giữa reducer không làm sập: giữ nguyên state", () => {
  const s = loaded();
  const orig = console.error;
  console.error = () => {};
  try {
    const next = edit(s, () => {
      throw new Error("meta lạ");
    });
    assert.equal(next, s);
  } finally {
    console.error = orig;
  }
});

test("tải bản mới từ server bỏ lịch sử cũ (không áp lên bản khác)", () => {
  let s = loaded();
  s = edit(s, (t) => splitSceneAt(t, 0, 30, "x1", ctx));
  s = editorReducer(s, { type: "loaded", version: "v2", timeline: fixture() });
  assert.equal(s.past.length, 0);
  assert.equal(s.future.length, 0);
});
