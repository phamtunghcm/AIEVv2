"use client";

import { AlertTriangle } from "lucide-react";
import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { getMetrics, type Metrics } from "@/lib/api";
import { useT } from "@/lib/i18n";

/**
 * Đồng hồ CPU/GPU realtime trên header.
 *
 * VÌ SAO poll chứ không SSE: đo GPU phải spawn nvidia-smi, chỉ nên chạy khi có
 * người đang nhìn. Tab bị ẩn (chuyển tab, thu nhỏ cửa sổ) là DỪNG hẳn - nếu không
 * thì mở 5 tab dashboard rồi bỏ đó sẽ spawn nvidia-smi mãi mãi cho không ai xem.
 */

const POLL_MS = 5_000;
/** Trên ngưỡng này coi là tải cao - đổi màu + hiện cảnh báo trực quan để giảm concurrency nếu cần */
const HOT_PERCENT = 80;

function Meter({
  label,
  percent,
  title,
}: {
  label: string;
  percent: number;
  title: string;
}) {
  const hot = percent >= HOT_PERCENT;
  return (
    <span className="flex items-center gap-2" title={title}>
      <span className="text-xs font-medium text-[var(--text-muted)]">
        {label}
      </span>
      {/* Thanh mức - nền luôn hiện để biết đâu là 100%.
          Phần fill bo TRÒN y như track: trước đây fill để rounded-sm nằm trong
          ống rounded-full, nên mép trái vuông thò ra trong cái ống bo tròn. */}
      <span className="h-1.5 w-14 overflow-hidden rounded-full bg-[var(--border)]">
        <span
          className="block h-full rounded-full transition-[width] duration-500"
          style={{
            width: `${Math.max(2, Math.min(100, percent))}%`,
            background: hot ? "var(--danger)" : "var(--primary)",
          }}
        />
      </span>
      <span
        className="w-8 text-right font-mono text-xs tabular-nums"
        style={hot ? { color: "var(--danger)" } : undefined}
      >
        {percent}%
      </span>
    </span>
  );
}

export function HardwareMeter() {
  const { t, tf } = useT();
  const [data, setData] = useState<Metrics | null>(null);
  const timer = useRef<ReturnType<typeof setInterval> | null>(null);

  useEffect(() => {
    let alive = true;

    const tick = async () => {
      // Tab ẩn thì bỏ lượt này - không đo cho màn hình không ai nhìn
      if (document.visibilityState !== "visible") return;
      try {
        const m = await getMetrics();
        if (alive) setData(m);
      } catch {
        // Backend chưa lên hoặc mất kết nối - giữ số cũ, header không được vỡ
      }
    };

    const start = () => {
      if (timer.current) return;
      void tick();
      timer.current = setInterval(() => void tick(), POLL_MS);
    };
    const stop = () => {
      if (!timer.current) return;
      clearInterval(timer.current);
      timer.current = null;
    };

    const onVisible = () => {
      if (document.visibilityState === "visible") start();
      else stop();
    };

    onVisible();
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      alive = false;
      stop();
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, []);

  if (!data) return null;

  const gpu = data.gpu;
  const vram =
    gpu.vramUsedMb !== null && gpu.vramTotalMb !== null
      ? tf("meter.vram", {
          used: String(Math.round(gpu.vramUsedMb / 102.4) / 10),
          total: String(Math.round(gpu.vramTotalMb / 102.4) / 10),
        })
      : "";

  const isHot =
    data.cpu.percent >= HOT_PERCENT ||
    (gpu.available && gpu.percent !== null && gpu.percent >= HOT_PERCENT);

  return (
    // Màn hẹp: giấu hẳn - header đã chật vì còn trạng thái backend, cờ, theme
    <div
      className={`hidden items-center gap-3 lg:flex ${
        isHot
          ? "rounded-full border border-[var(--danger)]/40 bg-[var(--danger)]/10 px-2.5 py-1"
          : ""
      }`}
    >
      <Meter
        label={t("meter.cpu")}
        percent={data.cpu.percent}
        title={tf("meter.cpu-title", {
          model: data.cpu.model || t("meter.unknown"),
          threads: String(data.cpu.threads),
        })}
      />
      {gpu.available && gpu.percent !== null && (
        <Meter
          label={t("meter.gpu")}
          percent={gpu.percent}
          title={`${gpu.name ?? t("meter.unknown")}${vram ? ` · ${vram}` : ""}`}
        />
      )}
      {isHot && (
        <Link
          href="/config"
          title="Hệ thống đang tải cao (>= 80%). Bấm để giảm Workers / Concurrency trong Cấu hình nếu bị giật hoặc crash."
          className="flex items-center gap-1 text-[11px] font-medium text-[var(--danger)] hover:underline"
        >
          <AlertTriangle size={12} strokeWidth={2} />
          <span>Tải cao</span>
        </Link>
      )}
    </div>
  );
}
