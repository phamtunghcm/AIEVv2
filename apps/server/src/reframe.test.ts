// Chạy: npx tsx --test apps/server/src/reframe.test.ts
import assert from "node:assert/strict";
import { test } from "node:test";
import { buildReframeArgs, computeCropBox, sameAspect } from "./reframe.js";

const box = (src: [number, number], dst: [number, number], c?: { x: number; y: number } | null) =>
  computeCropBox({ width: src[0], height: src[1] }, { width: dst[0], height: dst[1] }, c);

test("computeCropBox: 16:9 → 9:16 giữ trọn chiều cao, cắt hai bên, chiều chẵn", () => {
  const b = box([1920, 1080], [1080, 1920]);
  assert.equal(b.height, 1080);
  assert.equal(b.width, 608, "1080*9/16=607.5 → ép chẵn");
  assert.equal(b.width % 2, 0);
  assert.equal(b.y, 0);
  assert.equal(b.x, Math.round(0.5 * 1920 - 608 / 2), "tâm mặc định ở giữa");
});

test("computeCropBox: 9:16 → 16:9 giữ trọn chiều rộng, cắt trên dưới", () => {
  const b = box([1080, 1920], [1920, 1080]);
  assert.equal(b.width, 1080);
  assert.equal(b.height, 608);
  assert.equal(b.x, 0);
});

test("computeCropBox: tâm sát mép bị kẹp để khung không lòi ra ngoài ảnh", () => {
  const left = box([1920, 1080], [1080, 1920], { x: 0, y: 0.5 });
  assert.equal(left.x, 0, "không âm");
  const right = box([1920, 1080], [1080, 1920], { x: 1, y: 0.5 });
  assert.equal(right.x + right.width, 1920, "dính mép phải, không vượt");
  const lowTall = box([1080, 1920], [1920, 1080], { x: 0.5, y: 1 });
  assert.equal(lowTall.y + lowTall.height, 1920);
  const nan = box([1920, 1080], [1080, 1920], { x: NaN, y: Infinity });
  assert.ok(nan.x >= 0 && nan.y >= 0, "tâm vô nghĩa rơi về giữa/kẹp, không ném lỗi");
});

test("computeCropBox (fuzz): luôn nằm trọn trong nguồn, chiều chẵn dương, đúng tỉ lệ đích (±1 px chẵn)", () => {
  let a = 8642;
  const rnd = () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  for (let i = 0; i < 1000; i++) {
    // Tỉ lệ thực tế (1:3 .. 3:1), không phải 1:19 - ở cực đoan thì làm tròn chẵn mới thành sai số lớn
    const src = { width: 400 + Math.floor(rnd() * 3600), height: 400 + Math.floor(rnd() * 1600) };
    const dst = { width: 360 + Math.floor(rnd() * 1560), height: 360 + Math.floor(rnd() * 1560) };
    if (src.width / src.height > 3 || src.height / src.width > 3 || dst.width / dst.height > 3 || dst.height / dst.width > 3) continue;
    const b = computeCropBox(src, dst, { x: rnd() * 1.4 - 0.2, y: rnd() * 1.4 - 0.2 });
    assert.ok(b.width >= 2 && b.height >= 2 && b.width % 2 === 0 && b.height % 2 === 0, "chẵn dương");
    assert.ok(b.x >= 0 && b.y >= 0 && b.x + b.width <= src.width && b.y + b.height <= src.height, "trong nguồn");
    const ar = b.width / b.height;
    assert.ok(Math.abs(ar - dst.width / dst.height) / (dst.width / dst.height) < 0.03, `đúng tỉ lệ đích: ${ar}`);
  }
});

test("sameAspect: lệch dưới 1% coi như trùng; số vô nghĩa thì không trùng", () => {
  assert.equal(sameAspect({ width: 1920, height: 1080 }, { width: 1280, height: 720 }), true);
  assert.equal(sameAspect({ width: 1920, height: 1080 }, { width: 1080, height: 1920 }), false);
  assert.equal(sameAspect({ width: 1000, height: 1000 }, { width: 1005, height: 1000 }), true);
  assert.equal(sameAspect({ width: 1000, height: 1000 }, { width: 1050, height: 1000 }), false);
  assert.equal(sameAspect({ width: 1000, height: 1000 }, { width: 1050, height: 1000 }, 0.1), true);
  assert.equal(sameAspect({ width: 0, height: 10 }, { width: 10, height: 10 }), false);
  assert.equal(sameAspect({ width: 10, height: -1 }, { width: 10, height: 10 }), false);
});

const spec = (o: Record<string, unknown> = {}) =>
  ({
    srcAbs: "/p/a.mov",
    outAbs: "/p/out.mp4",
    start: 2,
    end: 5,
    source: { width: 1920, height: 1080 },
    target: { width: 1080, height: 1920 },
    layout: "crop",
    encoder: "x264",
    fps: 30,
    ...o,
  }) as never;
const argAfter = (a: string[], flag: string) => a[a.indexOf(flag) + 1];

test("buildReframeArgs (crop): -ss/-to trước -i, filter crop+scale, giữ audio tuỳ chọn, x264", () => {
  const a = buildReframeArgs(spec());
  assert.ok(a.indexOf("-ss") < a.indexOf("-i") && a.indexOf("-to") < a.indexOf("-i"), "seek trước input");
  assert.equal(argAfter(a, "-ss"), "2.000");
  assert.equal(argAfter(a, "-to"), "5.000");
  assert.equal(argAfter(a, "-i"), "/p/a.mov");
  assert.match(argAfter(a, "-filter_complex"), /^\[0:v\]crop=608:1080:\d+:0,scale=1080:1920,setsar=1\[v\]$/);
  assert.equal(argAfter(a, "-map"), "[v]");
  assert.ok(a.includes("0:a?"), "audio là tuỳ chọn (nguồn câm không lỗi)");
  assert.ok(a.includes("libx264") && !a.includes("h264_nvenc"));
  assert.equal(argAfter(a, "-r"), "30");
  assert.equal(a[a.length - 1], "/p/out.mp4");
});

test("buildReframeArgs: NVENC khi chọn nvenc; fps rác rơi về 30; end <= start vẫn có đoạn tối thiểu; kích thước đích ép chẵn", () => {
  assert.ok(buildReframeArgs(spec({ encoder: "nvenc" })).includes("h264_nvenc"));
  assert.equal(argAfter(buildReframeArgs(spec({ fps: NaN })), "-r"), "30");
  assert.equal(argAfter(buildReframeArgs(spec({ fps: 29.97003 })), "-r"), "29.97");
  const tiny = buildReframeArgs(spec({ start: 3, end: 3 }));
  assert.equal(argAfter(tiny, "-ss"), "3.000");
  assert.equal(argAfter(tiny, "-to"), "3.040", "đoạn tối thiểu 0,04s");
  const neg = buildReframeArgs(spec({ start: -4, end: 1 }));
  assert.equal(argAfter(neg, "-ss"), "0.000", "start âm kẹp về 0");
  assert.match(argAfter(buildReframeArgs(spec({ target: { width: 1081, height: 1921 } })), "-filter_complex"), /scale=1080:1920/);
});

test("buildReframeArgs (fit): nền mờ mặc định, nền màu theo Style Design, ảnh nền thiếu file thì rơi về nền mờ", () => {
  const blur = argAfter(buildReframeArgs(spec({ layout: "fit" })), "-filter_complex");
  assert.match(blur, /split=2.*boxblur.*overlay=\(W-w\)\/2:\(H-h\)\/2\[v\]/);
  const style = argAfter(buildReframeArgs(spec({ layout: "fit", backgroundKind: "style", backgroundColor: "#101113" })), "-filter_complex");
  assert.match(style, /color=c=0x101113:s=1080x1920:r=30\[bg\]/);
  assert.match(style, /shortest=1/, "nền màu vô hạn phải dừng cùng video");
  const badColor = argAfter(buildReframeArgs(spec({ layout: "fit", backgroundKind: "style", backgroundColor: "đỏ; rm -rf" })), "-filter_complex");
  assert.match(badColor, /color=c=0x000000/, "màu hỏng → đen, không chèn chuỗi lạ vào filter");
  const missingImg = buildReframeArgs(spec({ layout: "fit", backgroundKind: "gemini", backgroundAbs: "/khong/co/anh.png" }));
  assert.ok(!missingImg.includes("-loop"), "không có file ảnh thì không dùng làm input");
  assert.match(argAfter(missingImg, "-filter_complex"), /boxblur/);
});
