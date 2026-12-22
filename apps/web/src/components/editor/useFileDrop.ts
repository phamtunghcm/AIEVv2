"use client";

import { useEffect, useState, type DragEvent as ReactDragEvent } from "react";
import { isFileDrag } from "./library";

/**
 * Thả file từ máy vào trình chỉnh sửa: trạng thái kéo ("true" nhận được / "reject" chỉ đọc),
 * handler cho `.editor-root` và LƯỚI AN TOÀN toàn trang (không cho trình duyệt mở file thả lạc).
 */
export function useFileDrop({
  readOnly,
  uploadFiles,
  flashNotice,
  readonlyBlockedMessage,
}: {
  readOnly: boolean;
  uploadFiles: (files: File[], target: null) => void;
  flashNotice: (message: string) => void;
  readonlyBlockedMessage: string;
}) {
  const [fileDrag, setFileDrag] = useState<"true" | "reject" | null>(null);

  // Thả trong trình chỉnh sửa do handler của `.editor-root` (và TimelinePanel cho
  // track Video/Layer/SFX) lo. Ở đây chỉ là LƯỚI AN TOÀN cho phần còn lại của
  // trang (thanh bên của shell, panel AI…): file thả ra ngoài editor mà không ai
  // nhận thì trình duyệt sẽ MỞ file thay trang - mất trình chỉnh sửa và mọi thay
  // đổi chưa lưu. Handler React chạy trước (gắn ở root của app) nên
  // `defaultPrevented` = đã có nơi nhận.
  useEffect(() => {
    const hasFiles = (e: DragEvent): boolean => !!e.dataTransfer && isFileDrag(Array.from(e.dataTransfer.types));
    const onDragOver = (e: DragEvent) => {
      if (!hasFiles(e) || e.defaultPrevented) return;
      e.preventDefault();
      if (e.dataTransfer) e.dataTransfer.dropEffect = "none";
    };
    const onDrop = (e: DragEvent) => {
      if (hasFiles(e) && !e.defaultPrevented) e.preventDefault();
      setFileDrag(null);
    };
    const onDragEnd = () => setFileDrag(null);
    window.addEventListener("dragover", onDragOver);
    window.addEventListener("drop", onDrop);
    window.addEventListener("dragend", onDragEnd);
    return () => {
      window.removeEventListener("dragover", onDragOver);
      window.removeEventListener("drop", onDrop);
      window.removeEventListener("dragend", onDragEnd);
    };
  }, []);

  const onRootDragOver = (e: ReactDragEvent<HTMLDivElement>) => {
    if (!isFileDrag([...e.dataTransfer.types])) return;
    e.preventDefault();
    e.dataTransfer.dropEffect = readOnly ? "none" : "copy";
    const next = readOnly ? "reject" : "true";
    if (fileDrag !== next) setFileDrag(next);
  };
  const onRootDragLeave = (e: ReactDragEvent<HTMLDivElement>) => {
    const to = e.relatedTarget;
    if (to instanceof Node && e.currentTarget.contains(to)) return;
    setFileDrag(null);
  };
  const onRootDrop = (e: ReactDragEvent<HTMLDivElement>) => {
    if (!isFileDrag([...e.dataTransfer.types])) return;
    e.preventDefault();
    setFileDrag(null);
    if (readOnly) {
      flashNotice(readonlyBlockedMessage);
      return;
    }
    // Ngoài track Video/Layer/SFX (TimelinePanel đã chặn lan khi thả lên đó): chỉ vào thư viện
    uploadFiles(Array.from(e.dataTransfer.files), null);
  };

  return {
    fileDrag,
    rootDragProps: { onDragOver: onRootDragOver, onDragLeave: onRootDragLeave, onDrop: onRootDrop },
  };
}
