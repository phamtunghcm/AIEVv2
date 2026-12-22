"use client";

/**
 * Chat AI của trình chỉnh sửa - nằm trong panel phải của shell (ShellRightPanel),
 * dùng lại nguyên <ChatThread>, chỉ đổi đường gửi sang POST /editor/chat (phiên
 * chat thường goal null, lượt đầu kèm ngữ cảnh "đang ở trình chỉnh sửa").
 *
 * Mở lại editor thì tiếp tục phiên editor gần nhất của project (server đặt tiêu
 * đề "Trình chỉnh sửa: …" cho mọi phiên tạo từ đây); nút "Cuộc trò chuyện mới"
 * để bắt đầu lại từ đầu.
 */

import { Crosshair, Film, Globe, MessageSquarePlus, Sparkles } from "lucide-react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Banner } from "@/components/Banner";
import { ChatThread } from "@/components/ChatThread";
import { IconButton } from "@/components/IconButton";
import { LinkButton } from "@/components/LinkButton";
import { ShellRightPanel, useRevealShellPanel } from "@/components/Shell";
import {
  getChatSessions,
  getHealth,
  sendEditorChat,
  type AgentEffort,
  type ChatSession,
  type Timeline,
} from "@/lib/api";
import { useT } from "@/lib/i18n";
import { useEvents } from "@/lib/useEvents";
import { layerById, sceneIndexById, type Selection } from "./ops";
import { ReferenceVideoModal } from "./ReferenceVideoModal";
import { Panel } from "@/components/Panel";

/** Tiền tố tiêu đề server đặt cho phiên tạo từ /editor/chat (routes/timeline.ts). */
const EDITOR_TITLE_PREFIX = "Trình chỉnh sửa:";

interface QuickPrompt {
  label: string;
  prompt: string;
}

const GLOBAL_PROMPTS: QuickPrompt[] = [
  { label: "✨ Màu ấm & sang", prompt: "Chỉnh màu toàn video ấm áp, dịu mắt và sang trọng hơn." },
  { label: "✂️ Nhịp nhanh hơn", prompt: "Cắt gọn các khoảng lặng/chuyển cảnh để nhịp video nhanh và cuốn hút hơn." },
  { label: "🎵 Nhạc nền dịu", prompt: "Liệt kê các bài nhạc dịu nhẹ hiện có trong assets/music/ kèm mô tả để mình chọn, hoặc nếu mình chưa có sẵn thì gợi ý các từ khóa để tìm trong Kho Online." },
  { label: "💬 Phụ đề nổi bật", prompt: "Kiểm tra phụ đề và highlight các từ khóa quan trọng." },
];

const SCENE_PROMPTS: QuickPrompt[] = [
  { label: "🎨 Chỉnh màu cảnh", prompt: "Chỉnh màu và ánh sáng cho cảnh này hài hòa, da sáng mịn hơn." },
  { label: "⚡ Chuyển cảnh mượt", prompt: "Thêm hoặc điều chỉnh hiệu ứng chuyển cảnh mượt mà cho cảnh này." },
  { label: "🔍 Zoom nhấn (Punch-in)", prompt: "Thêm hiệu ứng zoom nhẹ (punch-in) để tạo điểm nhấn cho cảnh này." },
  { label: "✂️ Rút gọn thời lượng", prompt: "Rút gọn thời lượng cảnh này cho gọn nhịp hơn." },
];

const LAYER_PROMPTS: QuickPrompt[] = [
  { label: "✨ Hiệu ứng vào/ra", prompt: "Thêm hiệu ứng xuất hiện và biến mất mượt mà (fade/slide) cho lớp này." },
  { label: "📐 Căn giữa nổi bật", prompt: "Căn chỉnh vị trí và kích thước lớp này cho cân đối, dễ đọc." },
  { label: "🎨 Chuẩn màu thương hiệu", prompt: "Đổi màu sắc và font chữ của lớp này theo bộ nhận diện thương hiệu." },
];

const CUE_PROMPTS: QuickPrompt[] = [
  { label: "✍️ Sửa câu từ gọn", prompt: "Chỉnh lại câu chữ của mục này cho ngắn gọn, tự nhiên và thu hút." },
  { label: "📐 Căn vị trí dễ đọc", prompt: "Điều chỉnh vị trí và kích thước chữ để không che chủ thể chính." },
];

const AUDIO_PROMPTS: QuickPrompt[] = [
  { label: "🔊 Cân bằng âm lượng", prompt: "Cân bằng âm lượng và thêm fade in/out mượt cho âm thanh này." },
];

function describeSelection(
  selection: Selection | null | undefined,
  timeline: Timeline | undefined,
): { summary: string; prompts: QuickPrompt[] } | null {
  if (!selection || !timeline) return null;
  switch (selection.kind) {
    case "scene": {
      const idx = sceneIndexById(timeline, selection.id);
      const scene = idx >= 0 ? timeline.scenes[idx] : undefined;
      const label = scene
        ? `Cảnh ${idx + 1} (${scene.id})`
        : `Cảnh ${selection.id}`;
      return { summary: label, prompts: SCENE_PROMPTS };
    }
    case "layer": {
      const layer = layerById(timeline, selection.id);
      const kindLabel =
        layer?.kind === "text"
          ? "Chữ"
          : layer?.kind === "shape"
            ? "Khối"
            : layer?.kind === "image"
              ? "Ảnh"
              : "Video";
      const label = layer
        ? `Layer ${kindLabel} (${layer.id})`
        : `Layer ${selection.id}`;
      return { summary: label, prompts: LAYER_PROMPTS };
    }
    case "caption":
      return { summary: `Phụ đề #${selection.index + 1}`, prompts: CUE_PROMPTS };
    case "subtitle":
      return { summary: `Phụ đề dịch #${selection.index + 1}`, prompts: CUE_PROMPTS };
    case "overlay":
      return { summary: `Chữ nổi #${selection.index + 1}`, prompts: CUE_PROMPTS };
    case "sfx":
      return { summary: `Hiệu ứng âm #${selection.index + 1}`, prompts: AUDIO_PROMPTS };
    case "music":
      return { summary: "Nhạc nền", prompts: AUDIO_PROMPTS };
    case "voice":
      return { summary: "Giọng đọc", prompts: AUDIO_PROMPTS };
  }
}

export function EditorChat({
  projectId,
  selection = null,
  timeline,
  onSessionStarted,
  beforeSend,
  queued = null,
  onApplyColor,
}: {
  /** Áp một cấu hình màu (DNA mẫu) lên toàn bộ cảnh - sửa thẳng timeline, không qua AI */
  onApplyColor?: (color: Record<string, unknown>) => void;
  projectId: string;
  selection?: Selection | null;
  timeline?: Timeline;
  /**
   * Lưu nốt thay đổi chưa lưu TRƯỚC khi AI đọc meta.json - không thì AI sửa trên
   * bản cũ, còn bản của người dùng bị chặn AGENT_BUSY rồi thành xung đột.
   * Trả false = chưa lưu được, không gửi.
   */
  beforeSend: () => Promise<boolean>;
  /** Báo trang biết phiên này thuộc project - để khóa chỉ đọc ngay khi AI chạy */
  onSessionStarted: (sessionId: string) => void;
  /** Việc trang giao thẳng cho AI (vd "Nhờ AI" tại một mốc trên timeline) - gửi ngay */
  queued?: { id: number; text: string } | null;
}) {
  const { t } = useT();
  const reveal = useRevealShellPanel();
  // Có việc mới đẩy sang: mở panel chat cho người dùng thấy AI đang làm
  useEffect(() => {
    if (queued) reveal();
  }, [queued, reveal]);
  const { resyncTick } = useEvents();
  const [session, setSession] = useState<ChatSession | null>(null);
  const [sessionId, setSessionId] = useState<string | null>(null);
  const [ready, setReady] = useState(false);
  const sessionIdRef = useRef<string | null>(null);
  sessionIdRef.current = sessionId;

  const targetInfo = useMemo(
    () => describeSelection(selection, timeline),
    [selection, timeline],
  );
  // Ngữ cảnh prompt: "global" (Toàn bộ video) hoặc "selection" (Phần đang chọn trên timeline)
  const [scope, setScope] = useState<"global" | "selection">("global");
  useEffect(() => {
    if (targetInfo) setScope("selection");
    else setScope("global");
  }, [targetInfo?.summary]);

  const [localQueued, setLocalQueued] = useState<{ id: number; text: string } | null>(null);
  const [refModalOpen, setRefModalOpen] = useState(false);
  const effectiveQueued = useMemo(() => {
    if (!queued && !localQueued) return null;
    if (queued && (!localQueued || queued.id >= localQueued.id)) return queued;
    return localQueued;
  }, [queued, localQueued]);
  const nextLocalQueueId = useRef(10_000);

  const loadSessions = useCallback(
    async (pick: boolean) => {
      try {
        const list = await getChatSessions(projectId);
        if (pick) {
          const latest = list
            .filter((s) => s.title.startsWith(EDITOR_TITLE_PREFIX))
            .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))[0];
          setSessionId(latest?.sessionId ?? null);
          setSession(latest ?? null);
        } else {
          const cur = sessionIdRef.current;
          setSession(list.find((s) => s.sessionId === cur) ?? null);
        }
      } catch {
        // không tải được danh sách phiên - vẫn chat được, bắt đầu phiên mới
      } finally {
        setReady(true);
      }
    },
    [projectId],
  );

  useEffect(() => {
    void loadSessions(true);
  }, [loadSessions]);

  // Mất SSE rồi nối lại: lấy lại trạng thái phiên (ChatThread tự đồng bộ theo prop)
  useEffect(() => {
    if (resyncTick > 0) void loadSessions(false);
  }, [resyncTick, loadSessions]);

  // Chưa kết nối Claude (không OAuth, không API key): gửi chỉ để nhận lỗi ở
  // lượt chạy - chặn nút Gửi và chỉ thẳng tới trang Kết nối
  const [claudeAuth, setClaudeAuth] = useState<boolean | null>(null);
  useEffect(() => {
    let alive = true;
    getHealth()
      .then((h) => {
        if (alive) setClaudeAuth(h.checks?.claudeAuth !== false);
      })
      .catch(() => {
        if (alive) setClaudeAuth(null); // không biết - đừng chặn
      });
    return () => {
      alive = false;
    };
  }, [resyncTick]);

  const send = useCallback(
    async (message: string, current: string | undefined, opts?: { model?: string; effort?: AgentEffort }) => {
      if (!(await beforeSend())) throw new Error(t("editor.chat.save-first"));
      const prefixed =
        scope === "selection" && targetInfo && !message.startsWith("[")
          ? `[Áp dụng cho ${targetInfo.summary}]: ${message}`
          : message;
      return sendEditorChat(projectId, prefixed, current, opts);
    },
    [projectId, beforeSend, t, scope, targetInfo],
  );

  const quickPrompts =
    scope === "selection" && targetInfo ? targetInfo.prompts : GLOBAL_PROMPTS;

  return (
    <ShellRightPanel title={t("editor.chat.title")}>
      <div className="flex shrink-0 items-start justify-between gap-2">
        <p className="min-w-0 text-meta text-[var(--text-muted)]">{t("editor.chat.hint")}</p>
        <IconButton
          label={t("editor.chat.new")}
          disabled={sessionId === null}
          onClick={() => {
            setSessionId(null);
            setSession(null);
          }}
        >
          <MessageSquarePlus size={16} strokeWidth={1.75} />
        </IconButton>
      </div>

      {/* Bộ chọn ngữ cảnh trực quan: Prompt Tổng vs Phần đang chọn */}
      <Panel className="shrink-0">
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => setScope("global")}
            className={`flex flex-1 items-center justify-center gap-2 rounded-[var(--radius)] px-2 py-1 text-xs font-medium transition-colors ${
              scope === "global"
                ? "bg-[var(--primary)] text-white"
                : "bg-[var(--surface)] text-[var(--text-muted)] hover:text-[var(--text)]"
            }`}
          >
            <Globe size={12} strokeWidth={2} />
            <span>Prompt tổng</span>
          </button>
          <button
            type="button"
            disabled={!targetInfo}
            onClick={() => targetInfo && setScope("selection")}
            title={
              targetInfo
                ? `Nhắm tới ${targetInfo.summary}`
                : "Chọn một cảnh, layer hoặc hiệu ứng trên timeline để chỉnh riêng"
            }
            className={`flex flex-1 items-center justify-center gap-2 rounded-[var(--radius)] px-2 py-1 text-xs font-medium transition-colors disabled:cursor-not-allowed disabled:opacity-50 ${
              scope === "selection" && targetInfo
                ? "bg-[var(--primary)] text-white"
                : "bg-[var(--surface)] text-[var(--text-muted)] hover:text-[var(--text)]"
            }`}
          >
            <Crosshair size={12} strokeWidth={2} />
            <span className="truncate">
              {targetInfo ? targetInfo.summary : "Chọn trên timeline"}
            </span>
          </button>
        </div>

        <div className="flex flex-wrap gap-2">
          {quickPrompts.map((qp) => (
            <button
              key={qp.label}
              type="button"
              disabled={claudeAuth === false}
              onClick={() =>
                setLocalQueued({
                  id: ++nextLocalQueueId.current,
                  text: qp.prompt,
                })
              }
              className="inline-flex items-center gap-1 rounded-full border border-[var(--border)] bg-[var(--surface)] px-2.5 py-1 text-xs font-medium text-[var(--text)] transition-colors hover:border-[var(--primary)] hover:text-[var(--primary)] disabled:opacity-50"
            >
              <Sparkles size={10} strokeWidth={2} className="text-[var(--primary)]" />
              <span>{qp.label}</span>
            </button>
          ))}
          <button
            type="button"
            onClick={() => setRefModalOpen(true)}
            className="inline-flex items-center gap-1 rounded-full border border-[var(--primary)]/40 bg-[var(--primary-soft)] px-2.5 py-1 text-xs font-medium text-[var(--primary)] transition-colors hover:border-[var(--primary)] disabled:opacity-50"
          >
            <Film size={10} strokeWidth={2} />
            <span>🎬 Video mẫu</span>
          </button>
        </div>
      </Panel>

      <ReferenceVideoModal
        open={refModalOpen}
        onClose={() => setRefModalOpen(false)}
        projectId={projectId}
        onApplyColor={onApplyColor}
        aiDisabled={claudeAuth === false}
        onApplyPrompt={(prompt) =>
          setLocalQueued({
            id: ++nextLocalQueueId.current,
            text: prompt,
          })
        }
      />

      {claudeAuth === false && (
        <Banner
          tone="info"
          message={t("editor.chat.no-auth")}
          actions={
            <LinkButton href="/connections" small>
              {t("editor.chat.no-auth-link")}
            </LinkButton>
          }
        />
      )}
      {ready && (
        <ChatThread
          sendDisabled={claudeAuth === false}
          compact
          providersEnabled
          sessionId={sessionId}
          projectId={projectId}
          initialStatus={session?.status}
          session={session}
          send={send}
          emptyText={t("editor.chat.empty")}
          queued={effectiveQueued}
          onSessionCreated={(id) => {
            sessionIdRef.current = id;
            setSessionId(id);
            onSessionStarted(id);
            void loadSessions(false);
          }}
        />
      )}
    </ShellRightPanel>
  );
}
