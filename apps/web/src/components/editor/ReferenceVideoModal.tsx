"use client";

import { Dna, Film, Loader2, Palette, Sparkles, Upload } from "lucide-react";
import { useRef, useState } from "react";
import { Banner } from "@/components/Banner";
import { Button } from "@/components/Button";
import { Modal } from "@/components/Modal";
import { Panel } from "@/components/Panel";
import { analyzeReferenceDna, uploadAsset, type ReferenceDna } from "@/lib/api";

const ASPECTS = [
  { id: "all", label: "Toàn bộ phong cách (tổng thể)" },
  { id: "color", label: "Tone màu & ánh sáng" },
  { id: "audio", label: "Âm thanh & nhạc nền" },
  { id: "subtitles", label: "Kiểu phụ đề & chữ nổi" },
  { id: "effects", label: "Hiệu ứng & chuyển cảnh" },
  { id: "pacing", label: "Nhịp cắt & bố cục khung" },
] as const;

/**
 * Modal upload Video mẫu để AI phân tích và áp dụng tone màu, âm thanh,
 * kiểu phụ đề, hiệu ứng hoặc toàn bộ phong cách sang video hiện tại.
 */
export function ReferenceVideoModal({
  open,
  onClose,
  projectId,
  onApplyPrompt,
  onApplyColor,
  aiDisabled = false,
}: {
  /** Chưa đăng nhập Claude: nút giao cho AI bị khóa, áp màu trực tiếp vẫn dùng được */
  aiDisabled?: boolean;
  onApplyColor?: (color: Record<string, unknown>) => void;
  open: boolean;
  onClose: () => void;
  projectId: string;
  onApplyPrompt: (prompt: string) => void;
}) {
  const inputRef = useRef<HTMLInputElement>(null);
  const [file, setFile] = useState<File | null>(null);
  const [selected, setSelected] = useState<string[]>(["color", "subtitles", "effects"]);
  const [notes, setNotes] = useState("");
  const [uploading, setUploading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [dna, setDna] = useState<ReferenceDna | null>(null);
  const [dnaRel, setDnaRel] = useState<string | null>(null);
  const [analyzing, setAnalyzing] = useState(false);

  const analyze = async () => {
    if (!file || analyzing) return;
    setAnalyzing(true);
    setError(null);
    try {
      const uploaded = await uploadAsset(file, "project", projectId);
      const rel = uploaded.relPath.startsWith("video-projects/")
        ? uploaded.relPath.replace(`video-projects/${projectId}/`, "")
        : uploaded.relPath;
      setDnaRel(rel);
      setDna(await analyzeReferenceDna(projectId, rel));
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setAnalyzing(false);
    }
  };

  const dnaPrompt = (d: ReferenceDna, rel: string) => {
    const c = d.colorAdjust;
    const lines = [
      `[Làm theo DNA của ${d.kind === "video" ? "video" : "ảnh"} mẫu "${rel}"]`,
      `Số đo THẬT đã phân tích (không đoán lại): khung ${d.aspect}, tone màu chủ đạo ${d.palette.join(" ")}.`,
      `- Màu (thang -1..1 của timeline): sáng ${c.brightness}, tương phản ${c.contrast}, bão hòa ${c.saturation}, nhiệt độ ${c.temperature}, tối viền ${c.vignette}.`,
    ];
    if (d.cuts) lines.push(`- Nhịp cắt: ${d.cuts.count} cảnh trong ${d.durationSec}s, trung bình ${d.cuts.avgShotSec}s/cảnh (${d.cuts.pace}). Dựng video của project theo đúng nhịp này.`);
    if (d.audio?.meanDb != null) lines.push(`- Âm thanh: độ ồn ${d.audio.meanDb} LUFS, đỉnh ${d.audio.maxDb} dBTP - nhạc/giọng của project mix gần mức này.`);
    lines.push("Áp các thông số này sang video hiện tại (KHÔNG chèn file mẫu vào timeline).");
    if (notes.trim()) lines.push(`Ghi chú thêm: ${notes.trim()}`);
    return lines.join("\n");
  };

  const toggle = (id: string) => {
    if (id === "all") {
      setSelected((prev) => (prev.includes("all") ? [] : ["all"]));
      return;
    }
    setSelected((prev) => {
      const withoutAll = prev.filter((x) => x !== "all");
      return withoutAll.includes(id)
        ? withoutAll.filter((x) => x !== id)
        : [...withoutAll, id];
    });
  };

  const handleSubmit = async () => {
    if (!file || selected.length === 0 || uploading) return;
    setUploading(true);
    setError(null);
    try {
      const uploaded = await uploadAsset(file, "project", projectId);
      const relPath = uploaded.relPath.startsWith("video-projects/")
        ? uploaded.relPath.replace(`video-projects/${projectId}/`, "")
        : uploaded.relPath;
      const chosenLabels = ASPECTS.filter((a) => selected.includes(a.id)).map((a) => a.label);
      const prompt = [
        `[Học theo Video mẫu "${relPath}"]:`,
        `Hãy phân tích video mẫu tại "${relPath}" (dùng ffprobe / trích frame kiểm tra màu sắc, ánh sáng, nhịp cắt, kiểu chữ/phụ đề, hiệu ứng và âm thanh) rồi áp dụng các yếu tố sau sang video hiện tại của project (KHÔNG chèn video mẫu vào timeline chính):`,
        `- Các yếu tố cần làm theo: ${chosenLabels.join(", ")}.`,
        notes.trim() ? `- Ghi chú thêm: ${notes.trim()}` : "",
      ]
        .filter(Boolean)
        .join("\n");
      onApplyPrompt(prompt);
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setUploading(false);
    }
  };

  return (
    <Modal open={open} onClose={onClose} title="Học phong cách từ Video mẫu" wide>
      <div className="flex flex-col gap-3">
        <p className="text-meta text-[var(--text-muted)]">
          Tải lên 1 video mẫu bạn thích (TikTok, Reels, clip đối thủ hoặc clip cũ của kênh) và chọn những yếu tố muốn AI học theo.
        </p>

        {/* Vùng chọn file video mẫu */}
        <div className="flex items-center justify-between gap-3 rounded-[var(--radius)] border border-dashed border-[var(--border)] bg-[var(--bg-subtle)]/60 p-3">
          <div className="flex min-w-0 items-center gap-3">
            <Film size={20} strokeWidth={1.75} className="shrink-0 text-[var(--primary)]" />
            <div className="min-w-0">
              <p className="truncate text-sm font-medium">
                {file ? file.name : "Chưa chọn video/ảnh mẫu (.mp4, .mov, .jpg, .png)"}
              </p>
              {file && (
                <p className="text-meta text-[var(--text-muted)]">
                  {(file.size / (1024 * 1024)).toFixed(1)} MB
                </p>
              )}
            </div>
          </div>
          <Button variant="secondary" small onClick={() => inputRef.current?.click()}>
            <Upload size={14} strokeWidth={1.75} />
            {file ? "Đổi video khác" : "Chọn video mẫu"}
          </Button>
          <input
            ref={inputRef}
            type="file"
            accept="video/*,image/*,.mp4,.mov,.mkv,.m4v"
            hidden
            onChange={(e) => {
              const f = e.target.files?.[0] ?? null;
              e.target.value = "";
              setFile(f);
              setDna(null);
              setDnaRel(null);
            }}
          />
        </div>

        {/* Chọn các yếu tố muốn làm theo */}
        <div className="flex flex-col gap-2">
          <p className="text-xs font-semibold text-[var(--text)]">Chọn phần muốn làm theo:</p>
          <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
            {ASPECTS.map((a) => {
              const active = selected.includes(a.id);
              return (
                <label
                  key={a.id}
                  className={`flex cursor-pointer items-center gap-2 rounded-[var(--radius)] border px-3 py-2 text-xs font-medium transition-colors ${
                    active
                      ? "border-[var(--primary)] bg-[var(--primary-soft)] text-[var(--primary)]"
                      : "border-[var(--border)] bg-[var(--surface)] text-[var(--text)] hover:border-[var(--primary)]/50"
                  }`}
                >
                  <input
                    type="checkbox"
                    checked={active}
                    onChange={() => toggle(a.id)}
                    className="accent-[var(--primary)]"
                  />
                  <span>{a.label}</span>
                </label>
              );
            })}
          </div>
        </div>

        {/* Ghi chú thêm */}
        <div className="flex flex-col gap-1">
          <label className="text-xs font-medium text-[var(--text-muted)]">
            Ghi chú thêm cho AI (tùy chọn):
          </label>
          <input
            className="input"
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
            placeholder="Ví dụ: giữ nguyên giọng đọc hiện tại, chỉ lấy tone màu ấm và kiểu phụ đề vàng..."
          />
        </div>

        {dna && dnaRel && (
          <Panel title={`DNA đã đo (${dna.aspect}, ${dna.durationSec}s${dna.cuts ? `, ${dna.cuts.count} cảnh - nhịp ${dna.cuts.pace}` : ""})`}>
            <div className="flex flex-wrap items-center gap-2">
              {dna.palette.map((hex) => (
                <span key={hex} title={hex} className="h-5 w-8 rounded border border-[var(--border)]" style={{ background: hex }} />
              ))}
            </div>
            <p className="text-meta text-[var(--text-muted)]">
              Sáng {dna.colorAdjust.brightness} · Tương phản {dna.colorAdjust.contrast} · Bão hòa {dna.colorAdjust.saturation} · Nhiệt độ {dna.colorAdjust.temperature} · Tối viền {dna.colorAdjust.vignette}
              {dna.audio?.meanDb != null ? ` · Âm thanh ${dna.audio.meanDb} LUFS` : ""}
            </p>
            <div className="flex flex-wrap gap-2">
              {onApplyColor && (
                <Button
                  variant="secondary"
                  small
                  onClick={() => {
                    onApplyColor({ ...dna.colorAdjust });
                    onClose();
                  }}
                >
                  <Palette size={14} strokeWidth={1.75} />
                  Áp màu này cho mọi cảnh (xem ngay)
                </Button>
              )}
              <Button
                variant="secondary"
                small
                disabled={aiDisabled}
                onClick={() => {
                  onApplyPrompt(dnaPrompt(dna, dnaRel));
                  onClose();
                }}
              >
                <Sparkles size={14} strokeWidth={1.75} />
                Giao AI dựng theo DNA (cả nhịp cắt, âm thanh)
              </Button>
            </div>
          </Panel>
        )}

        {error && <Banner tone="danger" message={error} />}

        <div className="flex items-center justify-end gap-2 pt-1">
          <Button variant="secondary" onClick={onClose} disabled={uploading}>
            Hủy
          </Button>
          <Button variant="secondary" disabled={!file || analyzing || uploading} onClick={() => void analyze()}>
            {analyzing ? <Loader2 size={14} strokeWidth={2} className="animate-spin" /> : <Dna size={14} strokeWidth={2} />}
            {analyzing ? "Đang đo DNA..." : "Phân tích DNA"}
          </Button>
          <Button
            variant="primary"
            disabled={!file || selected.length === 0 || uploading || aiDisabled}
            onClick={() => void handleSubmit()}
          >
            {uploading ? (
              <Loader2 size={14} strokeWidth={2} className="animate-spin" />
            ) : (
              <Sparkles size={14} strokeWidth={2} />
            )}
            {uploading ? "Đang tải video mẫu..." : "Phân tích & Áp dụng ngay"}
          </Button>
        </div>
      </div>
    </Modal>
  );
}
