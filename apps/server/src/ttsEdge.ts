import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import crypto from "node:crypto";
import { repoRoot } from "./config.js";
import type { TtsGender, TtsRegion, TtsVoice } from "./ttsTypes.js";
import { execFileCaptureAll, HttpError } from "./util.js";

/**
 * Engine giọng đọc thứ 3: "edge" (Flow Neural — Microsoft Edge Neural TTS).
 * - 100% MIỄN PHÍ, KHÔNG cần API key, KHÔNG cần Python 3.13.
 * - Chạy qua venv độc lập tại `.runtime/edge-tts-venv/bin/edge-tts`.
 * - Cung cấp 20 giọng đa sắc thái kiểu Google Flow (10 giọng Việt đa phong cách
 *   + 10 giọng Đa ngôn ngữ / Anh / Hàn / Nhật).
 */

export interface EdgeVoiceSpec {
  id: string;
  title: string;
  label: string;
  gender: TtsGender;
  region: TtsRegion | null;
  edgeVoice: string;
  /** Tốc độ đọc (0.85..1.15), áp cục bộ bằng FFmpeg atempo */
  tempo: number;
  /** Độ trầm/bổng (0.94..1.06), áp cục bộ bằng FFmpeg asetrate+aresample */
  pitchFactor: number;
}

export const EDGE_VOICES: readonly EdgeVoiceSpec[] = [
  // ---- 10 giọng Tiếng Việt đa sắc thái (kiểu Google Flow) ----
  {
    id: "flow-hoaimy-spa",
    title: "Hoài My · Dưỡng sinh êm dịu",
    label: "Nữ · Êm dịu, chậm rãi, ấm áp (chuẩn Spa/HANA)",
    gender: "nu",
    region: "nam",
    edgeVoice: "vi-VN-HoaiMyNeural",
    tempo: 0.92,
    pitchFactor: 0.97,
  },
  {
    id: "flow-hoaimy-podcast",
    title: "Hoài My · Podcast tâm sự",
    label: "Nữ · Tự sự gần gũi, kể chuyện nhẹ nhàng",
    gender: "nu",
    region: "nam",
    edgeVoice: "vi-VN-HoaiMyNeural",
    tempo: 0.96,
    pitchFactor: 0.985,
  },
  {
    id: "flow-hoaimy-natural",
    title: "Hoài My · Tự nhiên chuẩn",
    label: "Nữ · Tự nhiên, rõ chữ, cân bằng",
    gender: "nu",
    region: "nam",
    edgeVoice: "vi-VN-HoaiMyNeural",
    tempo: 1.0,
    pitchFactor: 1.0,
  },
  {
    id: "flow-hoaimy-review",
    title: "Hoài My · Review năng lượng",
    label: "Nữ · Nhịp nhanh, sôi nổi (TikTok/Reels)",
    gender: "nu",
    region: "nam",
    edgeVoice: "vi-VN-HoaiMyNeural",
    tempo: 1.08,
    pitchFactor: 1.02,
  },
  {
    id: "flow-hoaimy-bright",
    title: "Hoài My · Tươi sáng trẻ trung",
    label: "Nữ · Tươi tắn, cao giọng nhẹ, thu hút",
    gender: "nu",
    region: "nam",
    edgeVoice: "vi-VN-HoaiMyNeural",
    tempo: 1.04,
    pitchFactor: 1.04,
  },
  {
    id: "flow-namminh-story",
    title: "Nam Minh · Kể chuyện trầm ấm",
    label: "Nam · Trầm ấm, chậm rãi, sâu lắng (Podcast)",
    gender: "nam",
    region: "bac",
    edgeVoice: "vi-VN-NamMinhNeural",
    tempo: 0.93,
    pitchFactor: 0.96,
  },
  {
    id: "flow-namminh-natural",
    title: "Nam Minh · Tự nhiên chuẩn",
    label: "Nam · Giọng chuẩn, rõ ràng, chuyên nghiệp",
    gender: "nam",
    region: "bac",
    edgeVoice: "vi-VN-NamMinhNeural",
    tempo: 1.0,
    pitchFactor: 1.0,
  },
  {
    id: "flow-namminh-news",
    title: "Nam Minh · Chuyên gia / Tin tức",
    label: "Nam · Dứt khoát, tự tin, thuyết phục",
    gender: "nam",
    region: "bac",
    edgeVoice: "vi-VN-NamMinhNeural",
    tempo: 1.05,
    pitchFactor: 0.99,
  },
  {
    id: "flow-namminh-relax",
    title: "Nam Minh · Thiền & Thư giãn",
    label: "Nam · Rất chậm, trầm sâu, dẫn thiền",
    gender: "nam",
    region: "bac",
    edgeVoice: "vi-VN-NamMinhNeural",
    tempo: 0.88,
    pitchFactor: 0.94,
  },
  {
    id: "flow-namminh-energetic",
    title: "Nam Minh · Review sôi nổi",
    label: "Nam · Nhịp nhanh, năng lượng cao",
    gender: "nam",
    region: "bac",
    edgeVoice: "vi-VN-NamMinhNeural",
    tempo: 1.1,
    pitchFactor: 1.02,
  },

  // ---- 10 giọng Đa ngôn ngữ / Quốc tế (hỗ trợ cả khách quốc tế) ----
  {
    id: "flow-ava-multi",
    title: "Ava · Multilingual Ấm áp",
    label: "Nữ · Đa ngôn ngữ (Việt/Anh/Hàn/Nhật), rất tự nhiên",
    gender: "nu",
    region: null,
    edgeVoice: "en-US-AvaMultilingualNeural",
    tempo: 1.0,
    pitchFactor: 1.0,
  },
  {
    id: "flow-andrew-multi",
    title: "Andrew · Multilingual Chuyên gia",
    label: "Nam · Đa ngôn ngữ (Việt/Anh), trầm ấm tin cậy",
    gender: "nam",
    region: null,
    edgeVoice: "en-US-AndrewMultilingualNeural",
    tempo: 1.0,
    pitchFactor: 1.0,
  },
  {
    id: "flow-emma-multi",
    title: "Emma · Multilingual Tự nhiên",
    label: "Nữ · Đa ngôn ngữ, trong trẻo thân thiện",
    gender: "nu",
    region: null,
    edgeVoice: "en-US-EmmaMultilingualNeural",
    tempo: 1.0,
    pitchFactor: 1.0,
  },
  {
    id: "flow-brian-multi",
    title: "Brian · Multilingual Trầm tĩnh",
    label: "Nam · Đa ngôn ngữ, nhịp điềm tĩnh kể chuyện",
    gender: "nam",
    region: null,
    edgeVoice: "en-US-BrianMultilingualNeural",
    tempo: 0.96,
    pitchFactor: 0.99,
  },
  {
    id: "flow-aria-story",
    title: "Aria · Kể chuyện (EN-US)",
    label: "Nữ · Tiếng Anh Mỹ giàu cảm xúc",
    gender: "nu",
    region: null,
    edgeVoice: "en-US-AriaNeural",
    tempo: 1.0,
    pitchFactor: 1.0,
  },
  {
    id: "flow-guy-podcast",
    title: "Guy · Podcast (EN-US)",
    label: "Nam · Tiếng Anh Mỹ tự nhiên, dẫn chuyện",
    gender: "nam",
    region: null,
    edgeVoice: "en-US-GuyNeural",
    tempo: 1.0,
    pitchFactor: 1.0,
  },
  {
    id: "flow-sonia-uk",
    title: "Sonia · Anh-Anh sang trọng (EN-GB)",
    label: "Nữ · Tiếng Anh chuẩn UK, sang trọng spa",
    gender: "nu",
    region: null,
    edgeVoice: "en-GB-SoniaNeural",
    tempo: 0.97,
    pitchFactor: 1.0,
  },
  {
    id: "flow-ryan-uk",
    title: "Ryan · Anh-Anh lịch lãm (EN-GB)",
    label: "Nam · Tiếng Anh chuẩn UK, lịch lãm",
    gender: "nam",
    region: null,
    edgeVoice: "en-GB-RyanNeural",
    tempo: 1.0,
    pitchFactor: 1.0,
  },
  {
    id: "flow-sunhi-kr",
    title: "SunHi · Hàn Quốc (KO-KR)",
    label: "Nữ · Tiếng Hàn tự nhiên cho khách Hàn",
    gender: "nu",
    region: null,
    edgeVoice: "ko-KR-SunHiNeural",
    tempo: 1.0,
    pitchFactor: 1.0,
  },
  {
    id: "flow-nanami-jp",
    title: "Nanami · Nhật Bản (JA-JP)",
    label: "Nữ · Tiếng Nhật dịu nhẹ cho khách Nhật",
    gender: "nu",
    region: null,
    edgeVoice: "ja-JP-NanamiNeural",
    tempo: 1.0,
    pitchFactor: 1.0,
  },
];

export const DEFAULT_EDGE_VOICE = EDGE_VOICES[0].id;

function edgeCliPath(): string | null {
  const candidates = [
    path.join(repoRoot, ".runtime", "edge-tts-venv", "bin", "edge-tts"),
    path.join(repoRoot, ".runtime", "edge-tts-venv", "Scripts", "edge-tts.exe"),
  ];
  for (const p of candidates) {
    if (fs.existsSync(p)) return p;
  }
  return null;
}

export function probeEdgeEngine(): { available: boolean; reason: string | null; detail: string } {
  const cli = edgeCliPath();
  if (!cli) {
    return {
      available: false,
      reason: "NO_EDGE_TTS",
      detail: "Chưa cài .runtime/edge-tts-venv (edge-tts)",
    };
  }
  return {
    available: true,
    reason: null,
    detail: `Flow Neural TTS sẵn sàng (${EDGE_VOICES.length} giọng miễn phí)`,
  };
}

export function listEdgeVoices(): TtsVoice[] {
  return EDGE_VOICES.map((v) => ({
    engine: "edge",
    name: v.id,
    title: v.title,
    label: v.label,
    gender: v.gender,
    f0: 0,
    kind: "preset",
    region: v.region,
    timbreKey: null,
    note: "",
  }));
}

function findEdgeVoice(voiceId: string): EdgeVoiceSpec {
  const exact = EDGE_VOICES.find((v) => v.id === voiceId);
  if (exact) return exact;
  // Cho phép truyền trực tiếp tên giọng Microsoft Neural (vd vi-VN-HoaiMyNeural)
  if (/^[a-z]{2}-[A-Z]{2}-[A-Za-z0-9]+Neural$/.test(voiceId)) {
    return {
      id: voiceId,
      title: voiceId,
      label: voiceId,
      gender: "nu",
      region: null,
      edgeVoice: voiceId,
      tempo: 1.0,
      pitchFactor: 1.0,
    };
  }
  return EDGE_VOICES[0];
}

/** Tổng hợp 1 đoạn văn bản thành WAV 48kHz mono bằng Flow Neural (edge-tts + ffmpeg). */
export async function synthEdgeChunkWav(input: {
  text: string;
  voice: string;
  outWavAbs: string;
}): Promise<{ durationSec: number; model: string }> {
  const cli = edgeCliPath();
  if (!cli) {
    throw new HttpError(503, "NO_EDGE_TTS", "Chưa cài đặt engine Flow Neural (edge-tts).");
  }
  const spec = findEdgeVoice(input.voice);
  const tmpMp3 = path.join(os.tmpdir(), `aiev-edge-${crypto.randomBytes(6).toString("hex")}.mp3`);
  try {
    // Chỉ truyền --voice và --text cho edge-tts (tránh lỗi close 1006 khi gửi prosody rate/pitch),
    // rồi áp sắc thái tốc độ & cao độ cục bộ bằng FFmpeg ngay dưới đây.
    // Nếu cụm giọng cũ vi-VN-*Neural bị Microsoft tạm đóng kết nối 1006, tự động
    // dự phòng sang giọng MultilingualNeural cùng giới tính (đọc tiếng Việt chuẩn & ổn định).
    const fallbackVoice =
      spec.gender === "nam" ? "en-US-AndrewMultilingualNeural" : "en-US-AvaMultilingualNeural";
    const candidates = spec.edgeVoice === fallbackVoice ? [spec.edgeVoice] : [spec.edgeVoice, fallbackVoice];
    let lastErr = "";
    let ok = false;
    for (const voiceName of candidates) {
      const r = await execFileCaptureAll(
        cli,
        ["--voice", voiceName, "--text", input.text, "--write-media", tmpMp3],
        { timeoutMs: 45_000 },
      );
      if (r.code === 0 && fs.existsSync(tmpMp3) && fs.statSync(tmpMp3).size > 256) {
        ok = true;
        break;
      }
      lastErr = r.stderr.slice(-300);
      try {
        fs.rmSync(tmpMp3, { force: true });
      } catch {
        /* ignore */
      }
    }
    if (!ok) {
      throw new HttpError(502, "EDGE_TTS_FAILED", `Flow Neural TTS lỗi: ${lastErr}`);
    }

    const afParts: string[] = [];
    if (spec.pitchFactor !== 1.0) {
      const shiftedRate = Math.round(48000 * spec.pitchFactor);
      const compTempo = Number((spec.tempo / spec.pitchFactor).toFixed(4));
      afParts.push(`aresample=48000`, `asetrate=${shiftedRate}`, `aresample=48000`, `atempo=${compTempo}`);
    } else if (spec.tempo !== 1.0) {
      afParts.push(`atempo=${spec.tempo.toFixed(4)}`);
    }

    const ffArgs = ["-y", "-i", tmpMp3];
    if (afParts.length > 0) ffArgs.push("-af", afParts.join(","));
    ffArgs.push("-ar", "48000", "-ac", "1", "-c:a", "pcm_s16le", input.outWavAbs);

    const conv = await execFileCaptureAll("ffmpeg", ffArgs, { timeoutMs: 30_000 });
    if (conv.code !== 0 || !fs.existsSync(input.outWavAbs)) {
      throw new HttpError(500, "EDGE_TTS_CONVERT_FAILED", `Không chuyển được audio sang WAV: ${conv.stderr.slice(-200)}`);
    }

    const stat = fs.statSync(input.outWavAbs);
    const dataBytes = Math.max(0, stat.size - 44);
    const durationSec = dataBytes / (48000 * 2);
    return { durationSec, model: "edge-neural-flow" };
  } finally {
    try {
      fs.rmSync(tmpMp3, { force: true });
    } catch {
      /* ignore */
    }
  }
}

export async function synthEdgePreviewWav(input: {
  text: string;
  voice: string;
}): Promise<{ wav: Buffer; durationSec: number; model: string }> {
  const tmpWav = path.join(os.tmpdir(), `aiev-edge-prev-${crypto.randomBytes(6).toString("hex")}.wav`);
  try {
    const res = await synthEdgeChunkWav({ text: input.text, voice: input.voice, outWavAbs: tmpWav });
    const wav = fs.readFileSync(tmpWav);
    return { wav, durationSec: res.durationSec, model: res.model };
  } finally {
    try {
      fs.rmSync(tmpWav, { force: true });
    } catch {
      /* ignore */
    }
  }
}
