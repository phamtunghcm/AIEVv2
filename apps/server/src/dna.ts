import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import zlib from "node:zlib";
import { execFileCapture, execFileCaptureAll } from "./util.js";
import { ffmpegSafeArgs, ffprobeSafeArgs } from "./ffmpegSafe.js";

/**
 * DNA của video/ảnh mẫu: số đo THẬT (ffprobe + ffmpeg) chứ không phải AI đoán.
 * Phần màu quy ra đúng schema `color` của timeline (colorAdjustSchema) nên áp được
 * thẳng lên scene; nhịp cắt, nền tảng âm thanh trả kèm để AI/UI làm theo.
 */

const GRID = 64; // mỗi khung thu nhỏ còn 64x64 để đo - đủ cho thống kê màu, rẻ
const MAX_SAMPLES = 80;

export interface DnaColorAdjust {
  brightness: number;
  contrast: number;
  saturation: number;
  temperature: number;
  tint: number;
  vignette: number;
  blur: number;
}

export interface ReferenceDna {
  kind: "video" | "image";
  durationSec: number;
  width: number;
  height: number;
  fps: number;
  aspect: string;
  /** số đo thô (0..1 trừ khi ghi khác) */
  stats: {
    luma: number;
    contrastSpread: number;
    saturation: number;
    warmth: number;
    vignette: number;
    sharpness: number;
  };
  /** màu quy về colorAdjust của timeline - áp thẳng được */
  colorAdjust: DnaColorAdjust;
  cuts: { count: number; avgShotSec: number; perMinute: number; pace: "rất nhanh" | "nhanh" | "vừa" | "chậm"; times: number[] } | null;
  audio: { meanDb: number | null; maxDb: number | null } | null;
  palette: string[];
}

const clamp = (v: number, a: number, b: number) => Math.min(b, Math.max(a, v));
const r2 = (v: number) => Math.round(v * 100) / 100;

async function probe(abs: string) {
  const out = await execFileCapture(
    "ffprobe",
    ffprobeSafeArgs(["-v", "error", "-show_entries", "stream=codec_type,width,height,r_frame_rate:format=duration", "-of", "json", abs]),
    { timeoutMs: 20_000 },
  );
  const j = JSON.parse(out) as { streams?: { codec_type?: string; width?: number; height?: number; r_frame_rate?: string }[]; format?: { duration?: string } };
  const v = j.streams?.find((s) => s.codec_type === "video");
  const hasAudio = !!j.streams?.some((s) => s.codec_type === "audio");
  const [n, d] = (v?.r_frame_rate ?? "30/1").split("/").map(Number);
  return {
    width: v?.width ?? 0,
    height: v?.height ?? 0,
    fps: d ? n / d : 30,
    duration: Number(j.format?.duration) || 0,
    hasAudio,
  };
}

/**
 * Lấy khung hình mẫu: ffmpeg đóng gói của dự án rất tối giản (không có filter fps/select/signalstats,
 * không muxer rawvideo) nên mỗi mẫu là một lệnh `-ss t -frames:v 1` ra PNG 64x64, chạy song song theo lô.
 * Trả kèm mốc thời gian để dò điểm cắt.
 */
async function sampleFrames(abs: string, durationSec: number, isImage: boolean, big: boolean): Promise<{ t: number; px: Buffer }[]> {
  const cap = big ? 40 : MAX_SAMPLES; // 4K/HEVC giải mã nặng: ít mẫu hơn để không chờ hàng phút
  const count = isImage ? 1 : Math.max(8, Math.min(cap, Math.floor(durationSec / 0.25)));
  const step = isImage ? 0 : durationSec / count;
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "aiev-dna-"));
  const out: { t: number; px: Buffer }[] = [];
  const one = async (i: number) => {
    const t = Math.min(durationSec - 0.05, i * step + step / 2);
    const file = path.join(dir, `f${i}.png`);
    await execFileCaptureAll(
      "ffmpeg",
      ffmpegSafeArgs(["-v", "error", "-y", ...(isImage ? [] : ["-ss", t.toFixed(3)]), "-i", abs, "-vf", `scale=${GRID}:${GRID}:flags=area,format=rgb24`, "-frames:v", "1", "-c:v", "png", file]),
      { timeoutMs: 30_000 },
    ).catch(() => null);
    if (!fs.existsSync(file)) return;
    const px = decodePng64(fs.readFileSync(file));
    if (px && px.length === GRID * GRID * 3) out.push({ t: isImage ? 0 : t, px });
  };
  try {
    for (let i = 0; i < count; i += 8) await Promise.all(Array.from({ length: Math.min(8, count - i) }, (_, k) => one(i + k)));
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
  return out.sort((a, b) => a.t - b.t);
}

/** Giải PNG RGB 8-bit không interlace (đúng thứ ffmpeg vừa xuất) -> buffer RGB thô, null nếu lạ */
export function decodePng64(png: Buffer): Buffer | null {
  if (png.length < 33 || png.readUInt32BE(0) !== 0x89504e47) return null;
  let o = 8, w = 0, h = 0, bd = 0, ct = 0;
  const idat: Buffer[] = [];
  while (o + 8 <= png.length) {
    const len = png.readUInt32BE(o), type = png.toString("latin1", o + 4, o + 8);
    const data = png.subarray(o + 8, o + 8 + len);
    if (type === "IHDR") { w = data.readUInt32BE(0); h = data.readUInt32BE(4); bd = data[8]; ct = data[9]; }
    else if (type === "IDAT") idat.push(data);
    else if (type === "IEND") break;
    o += 12 + len;
  }
  if (bd !== 8 || ct !== 2 || !w || !h) return null;
  const raw = zlib.inflateSync(Buffer.concat(idat));
  const bpp = 3, stride = w * bpp, out = Buffer.alloc(h * stride);
  for (let y = 0; y < h; y++) {
    const ft = raw[y * (stride + 1)], src = y * (stride + 1) + 1;
    for (let x = 0; x < stride; x++) {
      const a = x >= bpp ? out[y * stride + x - bpp] : 0;
      const b = y > 0 ? out[(y - 1) * stride + x] : 0;
      const c = x >= bpp && y > 0 ? out[(y - 1) * stride + x - bpp] : 0;
      let v = raw[src + x];
      if (ft === 1) v += a;
      else if (ft === 2) v += b;
      else if (ft === 3) v += (a + b) >> 1;
      else if (ft === 4) { const p = a + b - c, pa = Math.abs(p - a), pb = Math.abs(p - b), pc = Math.abs(p - c); v += pa <= pb && pa <= pc ? a : pb <= pc ? b : c; }
      out[y * stride + x] = v & 255;
    }
  }
  return out;
}

/** Điểm cắt ước lượng từ chênh lệch giữa hai mẫu liền nhau (độ phân giải = bước lấy mẫu, ~0,25-0,5s) */
export function cutsFromFrames(frames: { t: number; px: Buffer }[]): number[] {
  const times: number[] = [];
  for (let i = 1; i < frames.length; i++) {
    const a = frames[i - 1].px, b = frames[i].px;
    let d = 0;
    for (let k = 0; k < a.length; k += 3) d += Math.abs(a[k] - b[k]) + Math.abs(a[k + 1] - b[k + 1]) + Math.abs(a[k + 2] - b[k + 2]);
    if (d / (a.length / 3) / 765 > 0.16) times.push(r2((frames[i - 1].t + frames[i].t) / 2));
  }
  return times;
}

async function audioLevels(abs: string): Promise<{ meanDb: number | null; maxDb: number | null }> {
  const r = await execFileCaptureAll("ffmpeg", ffmpegSafeArgs(["-hide_banner", "-nostats", "-t", "90", "-i", abs, "-vn", "-af", "loudnorm=print_format=json", "-f", "null", "-"]), { timeoutMs: 60_000 }).catch(() => null);
  if (!r) return { meanDb: null, maxDb: null };
  // meanDb = độ ồn tổng hợp LUFS, maxDb = đỉnh true-peak dBTP
  const lufs = /"input_i"\s*:\s*"(-?[0-9.]+)"/.exec(r.stderr);
  const tp = /"input_tp"\s*:\s*"(-?[0-9.]+)"/.exec(r.stderr);
  return { meanDb: lufs ? Number(lufs[1]) : null, maxDb: tp ? Number(tp[1]) : null };
}

function aspectLabel(w: number, h: number): string {
  if (!w || !h) return "?";
  const x = w / h;
  if (Math.abs(x - 9 / 16) < 0.03) return "9:16";
  if (Math.abs(x - 16 / 9) < 0.03) return "16:9";
  if (Math.abs(x - 1) < 0.03) return "1:1";
  if (Math.abs(x - 3 / 4) < 0.03) return "3:4";
  if (Math.abs(x - 4 / 5) < 0.03) return "4:5";
  return `${w}:${h}`;
}

export function measureFrames(frames: Buffer[]) {
  let sumLuma = 0, sumSat = 0, sumWarm = 0, sumTint = 0, sumSharp = 0, sumCenter = 0, sumEdge = 0;
  const lumaHist = new Array<number>(256).fill(0);
  const bucket = new Map<string, number>();
  let px = 0, sharpN = 0, cN = 0, eN = 0;
  for (const f of frames) {
    for (let y = 0; y < GRID; y++) {
      for (let x = 0; x < GRID; x++) {
        const i = (y * GRID + x) * 3;
        const R = f[i], G = f[i + 1], B = f[i + 2];
        const L = 0.2126 * R + 0.7152 * G + 0.0722 * B;
        const mx = Math.max(R, G, B), mn = Math.min(R, G, B);
        sumLuma += L;
        sumSat += mx === 0 ? 0 : (mx - mn) / mx;
        sumWarm += (R - B) / 255;
        sumTint += (G - (R + B) / 2) / 255;
        lumaHist[Math.round(L)]++;
        px++;
        if (x > 0) { const j = i - 3; sumSharp += Math.abs(L - (0.2126 * f[j] + 0.7152 * f[j + 1] + 0.0722 * f[j + 2])); sharpN++; }
        const dx = (x - GRID / 2 + 0.5) / (GRID / 2), dy = (y - GRID / 2 + 0.5) / (GRID / 2);
        const rr = Math.sqrt(dx * dx + dy * dy);
        if (rr < 0.35) { sumCenter += L; cN++; } else if (rr > 1.0) { sumEdge += L; eN++; }
        const key = `${R >> 6}${G >> 6}${B >> 6}`;
        bucket.set(key, (bucket.get(key) ?? 0) + 1);
      }
    }
  }
  const pct = (p: number) => { let acc = 0; const t = px * p; for (let v = 0; v < 256; v++) { acc += lumaHist[v]; if (acc >= t) return v; } return 255; };
  const center = cN ? sumCenter / cN : 0, edge = eN ? sumEdge / eN : 0;
  const top = [...bucket.entries()].sort((a, b) => b[1] - a[1]).slice(0, 5).map(([k]) => {
    const c = (n: string) => Math.round((Number(n) + 0.5) * 64).toString(16).padStart(2, "0");
    return `#${c(k[0])}${c(k[1])}${c(k[2])}`;
  });
  return {
    luma: sumLuma / px / 255,
    contrastSpread: (pct(0.95) - pct(0.05)) / 255,
    saturation: sumSat / px,
    warmth: sumWarm / px,
    tint: sumTint / px,
    vignette: center > 8 ? clamp((center - edge) / center, 0, 1) : 0,
    sharpness: sharpN ? sumSharp / sharpN / 255 : 0,
    palette: top,
  };
}

/** Số đo → colorAdjust. Mốc "trung tính" là video thường (luma ~0.45, spread ~0.75, sat ~0.35). */
export function toColorAdjust(m: ReturnType<typeof measureFrames>): DnaColorAdjust {
  return {
    brightness: r2(clamp((m.luma - 0.45) * 1.6, -0.6, 0.6)),
    contrast: r2(clamp((m.contrastSpread - 0.75) * 2.2, -0.7, 0.7)),
    saturation: r2(clamp((m.saturation - 0.35) * 2.2, -0.8, 0.8)),
    temperature: r2(clamp(m.warmth * 3.5, -1, 1)),
    tint: r2(clamp(m.tint * 4, -1, 1)),
    vignette: r2(clamp(m.vignette * 1.6, 0, 0.9)),
    blur: m.sharpness < 0.012 ? 2 : 0,
  };
}

export async function analyzeReference(abs: string, isImage: boolean): Promise<ReferenceDna> {
  const p = await probe(abs);
  if (!isImage && !(p.duration > 0)) throw new Error("Không đọc được thời lượng video mẫu");
  const frames = await sampleFrames(abs, p.duration, isImage, Math.max(p.width, p.height) > 2200);
  if (!frames.length) throw new Error("Không đọc được khung hình nào từ file mẫu");
  const m = measureFrames(frames.map((f) => f.px));
  let cuts: ReferenceDna["cuts"] = null;
  let audio: ReferenceDna["audio"] = null;
  if (!isImage) {
    const times = cutsFromFrames(frames);
    const count = times.length + 1;
    const avg = p.duration > 0 ? p.duration / count : 0;
    cuts = {
      count,
      avgShotSec: r2(avg),
      perMinute: r2(p.duration > 0 ? (count / p.duration) * 60 : 0),
      pace: avg < 1.5 ? "rất nhanh" : avg < 3 ? "nhanh" : avg < 6 ? "vừa" : "chậm",
      times: times.slice(0, 200),
    };
    if (p.hasAudio) audio = await audioLevels(abs);
  }
  return {
    kind: isImage ? "image" : "video",
    durationSec: r2(p.duration),
    width: p.width,
    height: p.height,
    fps: Math.round(p.fps * 100) / 100,
    aspect: aspectLabel(p.width, p.height),
    stats: { luma: r2(m.luma), contrastSpread: r2(m.contrastSpread), saturation: r2(m.saturation), warmth: r2(m.warmth), vignette: r2(m.vignette), sharpness: Math.round(m.sharpness * 1000) / 1000 },
    colorAdjust: toColorAdjust(m),
    cuts,
    audio,
    palette: m.palette,
  };
}
