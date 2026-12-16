import assert from "node:assert/strict";
import { test } from "node:test";
import { checkBrandGuard } from "./brandGuard";

test("Brand Guard: câu chuẩn HANA không báo lỗi", () => {
  assert.deepEqual(checkBrandGuard("Hôm nay bạn có mệt không?"), []);
  assert.deepEqual(checkBrandGuard("Chỉ cần thở chậm,\nvà lắng nghe."), []);
});

test("Brand Guard: bắt đúng từ cấm và mẫu dịch thô", () => {
  const r1 = checkBrandGuard("Liệu trình trị liệu cổ vai gáy");
  assert.equal(r1.some((i) => i.kind === "banned" && i.message.includes("trị liệu")), true);

  const r2 = checkBrandGuard("Hôm nay của bạn có nhẹ lòng không?");
  assert.equal(r2.filter((i) => i.kind === "banned").length, 2);

  const r3 = checkBrandGuard("Chữa khỏi mất ngủ sau 1 buổi");
  assert.equal(r3.some((i) => i.kind === "banned"), true);
});

test("Brand Guard: cảnh báo dòng > 40 ký tự hoặc > 2 dòng", () => {
  const longLine = "Đây là một dòng phụ đề rất dài vượt quá bốn mươi ký tự chuẩn";
  assert.equal(checkBrandGuard(longLine).some((i) => i.kind === "length"), true);

  const threeLines = "Dòng một\nDòng hai\nDòng ba";
  assert.equal(checkBrandGuard(threeLines).some((i) => i.kind === "length"), true);
});
