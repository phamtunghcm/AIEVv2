import type { ReferenceDna } from "@/lib/api";

const r2 = (v: number) => Math.round(v * 100) / 100;
const avg = (xs: number[]) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : 0);

/**
 * Gộp DNA của NHIỀU mẫu thành một "DNA chung": màu = trung bình các mẫu, nhịp cắt =
 * trung bình giây/cảnh của các VIDEO (ảnh không có nhịp), bảng màu = các màu nổi nhất
 * mỗi mẫu xen kẽ. Một mẫu thì trả đúng mẫu đó.
 */
export function mergeDna(list: ReferenceDna[]): ReferenceDna | null {
  if (list.length === 0) return null;
  if (list.length === 1) return list[0];
  const c = (k: keyof ReferenceDna["colorAdjust"]) => r2(avg(list.map((d) => d.colorAdjust[k])));
  const videos = list.filter((d) => d.cuts);
  const avgShot = videos.length ? r2(avg(videos.map((d) => d.cuts!.avgShotSec))) : 0;
  const palette: string[] = [];
  for (let i = 0; palette.length < 6 && i < 5; i++) {
    for (const d of list) {
      const hex = d.palette[i];
      if (hex && !palette.includes(hex) && palette.length < 6) palette.push(hex);
    }
  }
  const loud = list.map((d) => d.audio?.meanDb).filter((v): v is number => typeof v === "number");
  const peak = list.map((d) => d.audio?.maxDb).filter((v): v is number => typeof v === "number");
  const first = videos[0] ?? list[0];
  return {
    kind: videos.length ? "video" : "image",
    durationSec: r2(avg(videos.map((d) => d.durationSec))),
    width: first.width,
    height: first.height,
    fps: first.fps,
    aspect: first.aspect,
    stats: {
      luma: r2(avg(list.map((d) => d.stats.luma))),
      contrastSpread: r2(avg(list.map((d) => d.stats.contrastSpread))),
      saturation: r2(avg(list.map((d) => d.stats.saturation))),
      warmth: r2(avg(list.map((d) => d.stats.warmth))),
      vignette: r2(avg(list.map((d) => d.stats.vignette))),
      sharpness: r2(avg(list.map((d) => d.stats.sharpness))),
    },
    colorAdjust: {
      brightness: c("brightness"), contrast: c("contrast"), saturation: c("saturation"),
      temperature: c("temperature"), tint: c("tint"), vignette: c("vignette"), blur: c("blur"),
    },
    cuts: videos.length
      ? {
          count: Math.round(avg(videos.map((d) => d.cuts!.count))),
          avgShotSec: avgShot,
          perMinute: avgShot > 0 ? r2(60 / avgShot) : 0,
          pace: avgShot < 1.5 ? "rất nhanh" : avgShot < 3 ? "nhanh" : avgShot < 6 ? "vừa" : "chậm",
          times: [],
        }
      : null,
    audio: loud.length ? { meanDb: r2(avg(loud)), maxDb: peak.length ? r2(avg(peak)) : null } : null,
    palette,
  };
}
