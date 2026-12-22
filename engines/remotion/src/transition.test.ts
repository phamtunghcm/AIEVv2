// Chạy: npx tsx --test src/transition.test.ts
import assert from "node:assert/strict";
import { test } from "node:test";
import { RANDOM_TRANSITION_POOL, resolveTransitionType } from "./components/Transition";
import { sceneSchema } from "./manifest";

test("kiểu cố định giữ nguyên, random chọn ổn định theo mã scene", () => {
  assert.equal(resolveTransitionType("slide-left", "s1"), "slide-left");
  assert.equal(resolveTransitionType("none", "s1"), "none");
  const a = resolveTransitionType("random", "scene-abc");
  assert.equal(a, resolveTransitionType("random", "scene-abc"));
  assert.ok(RANDOM_TRANSITION_POOL.includes(a));
});

test("random không bao giờ ra none/random và phủ nhiều kiểu khi nhiều scene", () => {
  const seen = new Set<string>();
  for (let i = 0; i < 60; i++) {
    const r = resolveTransitionType("random", `scene-${i}`);
    assert.ok(r !== "none" && r !== "random");
    seen.add(r);
  }
  assert.ok(seen.size >= 5, `chỉ ra ${seen.size} kiểu`);
});

test("manifest nhận transition.type = random", () => {
  const r = sceneSchema.safeParse({ id: "a", kind: "footage", transition: { type: "random" } });
  assert.equal(r.success, true);
});
