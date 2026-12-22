"use client";

import { Dna, Film, Loader2, Palette, Sparkles, Upload, X } from "lucide-react";
import { useRef, useState } from "react";
import { Banner } from "@/components/Banner";
import { Button } from "@/components/Button";
import { Modal } from "@/components/Modal";
import { Panel } from "@/components/Panel";
import { analyzeReferenceDna, uploadAsset, type ReferenceDna } from "@/lib/api";
import { mergeDna } from "./dnaMerge";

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
  const [files, setFiles] = useState<File[]>([]);
  const [selected, setSelected] = useState<string[]>(["color", "subtitles", "effects"]);
  const [notes, setNotes] = useState("");
  const [uploading, setUploading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  /** Kết quả đo theo từng file: khóa = tên + cỡ file */
  const [results, setResults] = useState<Record<string, { rel: string; dna: ReferenceDna }>>({});
  const [analyzing, setAnalyzing] = useState<string | null>(null);

  const keyOf = (f: File) => `${f.name}:${f.size}`;
  const relOf = (relPath: string) =>
    relPath.startsWith("video-projects/") ? relPath.replace(`video-projects/${projectId}/`, "") : relPath;
  const measured = files.map((f) => results[keyOf(f)]).filter(Boolean);
  const merged = mergeDna(measured.map((m) => m.dna));

  /** Tải + đo lần lượt từng file chưa đo (mỗi file vài chục giây) */
  const analyze = async () => {
    if (!files.length || analyzing) return;
    setError(null);
    try {
      for (const f of files) {
        if (results[keyOf(f)]) continue;
        setAnalyzing(f.name);
        const rel = relOf((await uploadAsset(f, "project", projectId)).relPath);
        const dna = await analyzeReferenceDna(projectId, rel);
        setResults((prev) => ({ ...prev, [keyOf(f)]: { rel, dna } }));
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setAnalyzing(null);
    }
  };

  const dnaPrompt = (d: ReferenceDna, rels: string[]) => {
    const c = d.colorAdjust;
    const lines = [
      rels.length > 1
        ? `[Làm theo DNA CHUNG của ${rels.length} mẫu: ${rels.map((r) => `"${r}"`).join(", ")}]`
        : `[Làm theo DNA của ${d.kind === "video" ? "video" : "ảnh"} mẫu "${rels[0]}"]`,
      `Số đo THẬT đã phân tích${rels.length > 1 ? " (trung bình các mẫu)" : ""} (không đoán lại): khung ${d.aspect}, tone màu chủ đạo ${d.palette.join(" ")}.`,
      `- Màu (thang -1..1 của timeline): sáng ${c.brightness}, tương phản ${c.contrast}, bão hòa ${c.saturation}, nhiệt độ ${c.temperature}, tối viền ${c.vignette}.`,
    ];
    if (d.cuts) lines.push(`- Nhịp cắt: trung bình ${d.cuts.avgShotSec}s/cảnh (${d.cuts.pace}). Dựng video của project theo đúng nhịp này.`);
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
    if (!files.length || selected.length === 0 || uploading) return;
    setUploading(true);
    setError(null);
    try {
      const rels: string[] = [];
      for (const f of files) rels.push(results[keyOf(f)]?.rel ?? relOf((await uploadAsset(f, "project", projectId)).relPath));
      const chosenLabels = ASPECTS.filter((a) => selected.includes(a.id)).map((a) => a.label);
      const list = rels.map((r) => `"${r}"`).join(", ");
      const prompt = [
        `[Học theo ${rels.length} mẫu: ${list}]:`,
        `Hãy phân tích các mẫu tại ${list} (dùng ffprobe / trích frame kiểm tra màu sắc, ánh sáng, nhịp cắt, kiểu chữ/phụ đề, hiệu ứng và âm thanh), tìm điểm CHUNG của chúng rồi áp dụng các yếu tố sau sang video hiện tại của project (KHÔNG chèn file mẫu vào timeline chính):`,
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
          Tải lên một hoặc nhiều video/ảnh mẫu bạn thích (TikTok, Reels, clip đối thủ hoặc clip cũ của kênh) và chọn những yếu tố muốn AI học theo.
        </p>

        {/* Vùng chọn nhiều file mẫu */}
        <div className="flex flex-col gap-2 rounded-[var(--radius)] border border-dashed border-[var(--border)] bg-[var(--bg-subtle)]/60 p-3">
          <div className="flex items-center justify-between gap-3">
            <div className="flex min-w-0 items-center gap-3">
              <Film size={20} strokeWidth={1.75} className="shrink-0 text-[var(--primary)]" />
              <p className="truncate text-sm font-medium">
                {files.length ? `${files.length} mẫu đã chọn` : "Chưa chọn video/ảnh mẫu (chọn được nhiều file)"}
              </p>
            </div>
            <Button variant="secondary" small onClick={() => inputRef.current?.click()}>
              <Upload size={14} strokeWidth={1.75} />
              {files.length ? "Thêm mẫu" : "Chọn mẫu"}
            </Button>
            <input
              ref={inputRef}
              type="file"
              multiple
              accept="video/*,image/*,.mp4,.mov,.mkv,.m4v"
              hidden
              onChange={(e) => {
                const picked = Array.from(e.target.files ?? []);
                e.target.value = "";
                setFiles((prev) => {
                  const seen = new Set(prev.map(keyOf));
                  return [...prev, ...picked.filter((f) => !seen.has(keyOf(f)))];
                });
              }}
            />
          </div>
          {files.map((f) => {
            const done = results[keyOf(f)]?.dna;
            return (
              <div key={keyOf(f)} className="flex items-center justify-between gap-2">
                <p className="min-w-0 truncate text-meta">
                  {f.name} · {(f.size / (1024 * 1024)).toFixed(1)} MB
                  {done ? ` · ${done.aspect}${done.cuts ? `, nhịp ${done.cuts.pace}` : ", ảnh"}` : analyzing === f.name ? " · đang đo..." : ""}
                </p>
                <button
                  type="button"
                  aria-label={`Bỏ ${f.name}`}
                  disabled={analyzing !== null || uploading}
                  onClick={() => setFiles((prev) => prev.filter((x) => keyOf(x) !== keyOf(f)))}
                  className="shrink-0 text-[var(--text-muted)] hover:text-[var(--text)] disabled:opacity-50"
                >
                  <X size={14} strokeWidth={1.75} />
                </button>
              </div>
            );
          })}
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

        {merged && measured.length > 0 && (
          <Panel title={measured.length > 1 ? `DNA chung của ${measured.length} mẫu${merged.cuts ? ` - nhịp ${merged.cuts.pace} (~${merged.cuts.avgShotSec}s/cảnh)` : ""}` : `DNA đã đo (${merged.aspect}, ${merged.durationSec}s${merged.cuts ? `, nhịp ${merged.cuts.pace}` : ""})`}>
            <div className="flex flex-wrap items-center gap-2">
              {merged.palette.map((hex) => (
                <span key={hex} title={hex} className="h-5 w-8 rounded border border-[var(--border)]" style={{ background: hex }} />
              ))}
            </div>
            <p className="text-meta text-[var(--text-muted)]">
              Sáng {merged.colorAdjust.brightness} · Tương phản {merged.colorAdjust.contrast} · Bão hòa {merged.colorAdjust.saturation} · Nhiệt độ {merged.colorAdjust.temperature} · Tối viền {merged.colorAdjust.vignette}
              {merged.audio?.meanDb != null ? ` · Âm thanh ${merged.audio.meanDb} LUFS` : ""}
            </p>
            <div className="flex flex-wrap gap-2">
              {onApplyColor && (
                <Button
                  variant="secondary"
                  small
                  onClick={() => {
                    onApplyColor({ ...merged.colorAdjust });
                    onClose();
                  }}
                >
                  <Palette size={14} strokeWidth={1.75} />
                  Áp màu chung cho mọi cảnh (xem ngay)
                </Button>
              )}
              <Button
                variant="secondary"
                small
                disabled={aiDisabled}
                onClick={() => {
                  onApplyPrompt(dnaPrompt(merged, measured.map((m) => m.rel)));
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
          <Button variant="secondary" disabled={!files.length || analyzing !== null || uploading} onClick={() => void analyze()}>
            {analyzing !== null ? <Loader2 size={14} strokeWidth={2} className="animate-spin" /> : <Dna size={14} strokeWidth={2} />}
            {analyzing !== null ? "Đang đo DNA..." : "Phân tích DNA"}
          </Button>
          <Button
            variant="primary"
            disabled={!files.length || selected.length === 0 || uploading || aiDisabled}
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
