"use client";

import { Command, CornerDownLeft, Search } from "lucide-react";
import { useEffect, useMemo, useState, type KeyboardEvent } from "react";
import { Modal } from "@/components/Modal";
import { Button } from "@/components/Button";

export interface CommandAction {
  id: string;
  group: string;
  label: string;
  hint?: string;
  shortcut?: string;
  disabled?: boolean;
  onSelect: () => void;
}

export function CommandPaletteModal({
  open,
  onClose,
  actions,
}: {
  open: boolean;
  onClose: () => void;
  actions: CommandAction[];
}) {
  const [query, setQuery] = useState("");
  const [activeIndex, setActiveIndex] = useState(0);

  useEffect(() => {
    if (open) {
      setQuery("");
      setActiveIndex(0);
    }
  }, [open]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return actions;
    return actions.filter(
      (a) =>
        a.label.toLowerCase().includes(q) ||
        a.group.toLowerCase().includes(q) ||
        (a.hint && a.hint.toLowerCase().includes(q))
    );
  }, [actions, query]);

  useEffect(() => {
    setActiveIndex(0);
  }, [query]);

  const runAction = (action: CommandAction | undefined) => {
    if (!action || action.disabled) return;
    onClose();
    action.onSelect();
  };

  const onInputKeyDown = (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.key === "ArrowDown") {
      e.preventDefault();
      if (filtered.length > 0) {
        setActiveIndex((i) => (i + 1) % filtered.length);
      }
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      if (filtered.length > 0) {
        setActiveIndex((i) => (i - 1 + filtered.length) % filtered.length);
      }
    } else if (e.key === "Enter") {
      e.preventDefault();
      runAction(filtered[activeIndex]);
    }
  };

  // Nhóm theo thứ tự xuất hiện để giữ trật tự logic của danh sách lệnh
  const grouped = useMemo(() => {
    const map = new Map<string, { action: CommandAction; index: number }[]>();
    filtered.forEach((action, index) => {
      const list = map.get(action.group) ?? [];
      list.push({ action, index });
      map.set(action.group, list);
    });
    return Array.from(map.entries());
  }, [filtered]);

  return (
    <Modal
      open={open}
      onClose={onClose}
      title="Ra lệnh nhanh (Command Palette)"
      footer={
        <Button variant="secondary" onClick={onClose}>
          Đóng (Esc)
        </Button>
      }
    >
      <div className="flex flex-col gap-3">
        <div className="flex items-center gap-2 rounded-[var(--radius)] border border-[var(--border)] bg-[var(--surface-2)] px-3 py-2 focus-within:border-[var(--primary)]">
          <Search size={16} className="shrink-0 text-[var(--text-muted)]" />
          <input
            type="text"
            autoFocus
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={onInputKeyDown}
            placeholder="Gõ tên lệnh, thao tác AI, hoặc tên cảnh (Scene)…"
            className="w-full bg-transparent text-sm text-[var(--text)] outline-none placeholder:text-[var(--text-muted)]"
          />
          <kbd className="hidden shrink-0 items-center gap-0.5 rounded border border-[var(--border)] px-1.5 py-0.5 text-[11px] text-[var(--text-muted)] sm:inline-flex">
            <Command size={11} />K
          </kbd>
        </div>

        <div className="max-h-80 overflow-y-auto pr-1">
          {filtered.length === 0 ? (
            <p className="py-6 text-center text-sm text-[var(--text-muted)]">
              Không tìm thấy lệnh phù hợp với &ldquo;{query}&rdquo;.
            </p>
          ) : (
            <div className="flex flex-col gap-3">
              {grouped.map(([group, items]) => (
                <div key={group} className="flex flex-col gap-1">
                  <div className="px-2 text-[11px] font-semibold uppercase tracking-wider text-[var(--text-muted)]">
                    {group}
                  </div>
                  {items.map(({ action, index }) => {
                    const isActive = index === activeIndex;
                    return (
                      <button
                        key={action.id}
                        type="button"
                        disabled={action.disabled}
                        onMouseEnter={() => setActiveIndex(index)}
                        onClick={() => runAction(action)}
                        className={`flex w-full items-center justify-between gap-3 rounded-[var(--radius)] px-3 py-2 text-left text-sm transition-colors ${
                          action.disabled
                            ? "cursor-not-allowed opacity-45"
                            : isActive
                              ? "bg-[var(--primary-soft)] text-[var(--text)]"
                              : "hover:bg-[var(--surface-2)] text-[var(--text)]"
                        }`}
                      >
                        <div className="min-w-0 flex-1">
                          <div className="truncate font-medium">{action.label}</div>
                          {action.hint && (
                            <div className="truncate text-meta text-[var(--text-muted)]">
                              {action.hint}
                            </div>
                          )}
                        </div>
                        <div className="flex shrink-0 items-center gap-2">
                          {action.shortcut && (
                            <kbd className="rounded border border-[var(--border)] bg-[var(--surface)] px-1.5 py-0.5 text-[11px] text-[var(--text-muted)]">
                              {action.shortcut}
                            </kbd>
                          )}
                          {isActive && !action.disabled && (
                            <CornerDownLeft size={14} className="text-[var(--primary)]" />
                          )}
                        </div>
                      </button>
                    );
                  })}
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </Modal>
  );
}
