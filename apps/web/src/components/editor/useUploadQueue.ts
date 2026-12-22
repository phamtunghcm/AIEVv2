"use client";

import { useCallback, useEffect, useRef, useState, type MutableRefObject } from "react";
import { uploadAsset } from "@/lib/api";
import { useUploadEvents } from "@/lib/useEvents";
import { fileKindOf, projectRelPath, type DropTarget } from "./library";

/** Một file đang/đã tải lên từ thả-file hoặc nút "Tải lên" của thư viện. */
export interface UploadRow {
  id: number;
  name: string;
  status: "queued" | "uploading" | "done" | "error";
  received: number;
  /** 0 = chưa biết tổng (chưa có event tiến độ) → thanh vô định */
  total: number;
  error?: string;
}

/** Một file trong hàng đợi tải lên + chỗ chèn (null = chỉ vào thư viện). */
export interface UploadJob {
  row: number;
  file: File;
  /** Dùng CHUNG cho mọi file của một lượt thả: chèn xong một file thì dời tiếp (scene kế / sau layer trước) */
  target: { drop: DropTarget; nextSceneIndex: number; nextFrame: number } | null;
}

/**
 * Hàng đợi tải file lên assets của project (thả từ máy / nút "Tải lên"): TUẦN TỰ, có tiến độ
 * (SSE `upload`), dòng xong tự ẩn sau 4s, dòng lỗi ở lại tới khi người dùng đóng.
 * Chỗ chèn vào timeline do `insertUploaded` của trình chỉnh sửa lo.
 */
export function useUploadQueue({
  projectId,
  readOnlyRef,
  insertUploaded,
  onUploaded,
  flashNotice,
  dropReadonlyMessage,
}: {
  projectId: string;
  readOnlyRef: MutableRefObject<boolean>;
  insertUploaded: (rel: string, kind: "video" | "image" | "audio" | "other", target: UploadJob["target"]) => Promise<void>;
  /** Một file đã nằm trên đĩa - làm mới thư viện */
  onUploaded: () => void;
  flashNotice: (message: string) => void;
  dropReadonlyMessage: string;
}) {
  const [uploads, setUploads] = useState<UploadRow[]>([]);
  const uploadQueue = useRef<UploadJob[]>([]);
  const uploadRunning = useRef(false);
  /** Dòng đang tải - event SSE `upload` của project (server nhận file) đổ tiến độ vào đây */
  const activeUploadRow = useRef<number | null>(null);
  const uploadSeq = useRef(0);

  const patchUpload = useCallback((id: number, patch: Partial<UploadRow>) => {
    setUploads((rows) => rows.map((r) => (r.id === id ? { ...r, ...patch } : r)));
  }, []);

  // Tải tuần tự nên tại mỗi lúc chỉ có MỘT request của trang này đang gửi: mọi
  // event tiến độ của project trong lúc đó là của nó (tải từ điện thoại cùng lúc
  // thì có thể lẫn - chỉ là thanh tiến độ, file nào vẫn đúng file đó)
  useUploadEvents((e) => {
    const row = activeUploadRow.current;
    if (row === null || e.projectId !== projectId || e.done) return;
    patchUpload(row, { received: e.received ?? 0, total: e.total ?? 0 });
  });

  const runUploads = useCallback(async () => {
    if (uploadRunning.current) return;
    uploadRunning.current = true;
    try {
      for (let job = uploadQueue.current.shift(); job; job = uploadQueue.current.shift()) {
        activeUploadRow.current = job.row;
        patchUpload(job.row, { status: "uploading" });
        try {
          const saved = await uploadAsset(job.file, "project", projectId);
          activeUploadRow.current = null;
          patchUpload(job.row, { status: "done" });
          onUploaded();
          const rel = projectRelPath(saved.relPath, projectId);
          const kind = saved.kind !== "other" ? saved.kind : fileKindOf(job.file);
          await insertUploaded(rel, kind, job.target);
        } catch (err) {
          activeUploadRow.current = null;
          patchUpload(job.row, { status: "error", error: err instanceof Error ? err.message : String(err) });
        }
      }
    } finally {
      activeUploadRow.current = null;
      uploadRunning.current = false;
    }
  }, [insertUploaded, onUploaded, patchUpload, projectId]);

  /**
   * Tải các file vào assets của project, TUẦN TỰ (một file lớn không tranh băng
   * thông với file sau, tiến độ đọc được). `target` = chỗ thả trên timeline;
   * null = chỉ vào thư viện. Đang chỉ đọc (AI sửa) thì vẫn tải vào thư viện
   * nhưng không chèn gì vào timeline.
   */
  const uploadFiles = useCallback(
    (files: File[], target: DropTarget | null) => {
      if (files.length === 0) return;
      const shared =
        target && !readOnlyRef.current
          ? { drop: target, nextSceneIndex: target.sceneIndex, nextFrame: target.frame }
          : null;
      if (target && readOnlyRef.current) flashNotice(dropReadonlyMessage);
      const rows: UploadRow[] = files.map((f) => {
        uploadSeq.current += 1;
        return { id: uploadSeq.current, name: f.name, status: "queued", received: 0, total: f.size };
      });
      setUploads((cur) => [...cur.filter((r) => r.status !== "done"), ...rows]);
      files.forEach((file, i) => uploadQueue.current.push({ row: rows[i].id, file, target: shared }));
      void runUploads();
    },
    [dropReadonlyMessage, flashNotice, runUploads],
  );

  // Dòng xong tự ẩn sau 4s; dòng lỗi ở lại tới khi người dùng đóng
  useEffect(() => {
    if (!uploads.some((r) => r.status === "done") || uploads.some((r) => r.status === "uploading" || r.status === "queued")) return;
    const timer = window.setTimeout(() => setUploads((cur) => cur.filter((r) => r.status !== "done")), 4000);
    return () => window.clearTimeout(timer);
  }, [uploads]);

  const uploadingNow = uploads.some((r) => r.status === "uploading" || r.status === "queued");

  return { uploads, setUploads, uploadFiles, uploadingNow };
}
