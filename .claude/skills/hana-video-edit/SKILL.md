---
name: hana-video-edit
description: End-to-end 9:16 short-form video production workflow for HANA Wellness (spa dưỡng sinh, District 3, Ho Chi Minh City). Read whenever creating, editing, color-grading, captioning, or reviewing a video for HANA Wellness.
---

# HANA Wellness Video Edit Playbook

## 1. Core Principles (Non-Negotiable)
1. **Zero guessing**: Never invent prices, package names, or customer quotes. Ask if missing.
2. **Zero medical claims & banned words**: NEVER use the word `"trị liệu"`. Always use `"chăm sóc"`, `"phục hồi"`, `"liệu trình"`, or `"dưỡng sinh"`. Never diagnose or promise cures.
3. **One video per session**: Produce one video thoroughly (demo 45–60s first, then iterate).
4. **Local Drive sources (zero API cost)**:
   - Raw media (mounted directly in `imports/hana-media/`): `.../04 Marketing & Nội dung/Media/` (`Video/` and `Hình/`).
   - Final export mirror (auto-copied on Final render via `EXPORT_EXTRA_DIR`): `.../Media/Video/02_Thanh_Pham_Final/`.
   - Production board Excel: `.../04 Marketing & Nội dung/HANA_Wellness_Video_Production_Board.xlsx` (tabs `Kho_Media_Tho`, `Tổng hợp`, `Video_01…80`). Read locally with Python/openpyxl; never call Google Sheets API.

## 2. 6-Step Workflow
1. **Pick raw clip**: List files from `imports/hana-media/Video/` grouped by pillar (`TC1..TC8`).
2. **Read description**: Read `Kho_Media_Tho` in the Excel board (Pillar, Topic, Detail).
3. **Lock goal & content track**: Ask user for 1 of 3 goals (`hút view & đồng cảm` | `giới thiệu trải nghiệm` | `dẫn tới gói`), suggest matching `VID-xx` from tab `Tổng hợp`.
4. **Build Demo (45–60s)**: Keep only the best visual moments; cut setup/dead/repetitive shots. Verify aspect ratio with `ffprobe` (never trust filename `"Doc"`).
5. **User review**: Summarize edits in a concise Before/After table.
6. **Final export**: Render final → auto-saved to `outputs/` and mirrored to `02_Thanh_Pham_Final/`.

## 3. Technical Standards
- **Format**: 9:16 (`1080×1920`), `60 fps` (or project fps), H.264 + AAC, target length **45–60s**.
- **Color looks (HANA presets)**:
  - `hana-clean` (default): bright, crisp, natural spa tone.
  - `hana-golden`: warm amber contrast.
  - `hana-warm-lift`: dark/dim rooms — lift shadows while preserving warm lamp glow.
- **Audio rules**:
  - **All standard videos**: include fitting background music (only user-supplied tracks; never download random music) with `amix ... duration=shortest`.
  - **Sound-healing / singing bowl (`thiền chuông`) videos**: **NO background music**. Keep original bowl audio, cut cleanly at the first strike (e.g. `1.10s` for `VID_07`), apply fixed gain (`+11 dB`) + limiter (`alimiter=limit=0.95:level=disabled`). NEVER use `loudnorm` on bowl videos (it swallows the opening strike).
- **Logo**: Always top-left via Style Design `"HANA Wellness"` (~180px wide, `opacity: 0.92`, lotus + HANA wordmark only; gold logo on dark footage, dark brown logo on bright footage).
- **Subtitles**: Use `sticker-hana` style (bold golden-yellow `#FF9800` text, thin white inner stroke, thin black outer stroke, no opaque box). **One full sentence per screen** (max 2 lines, <= 40 chars/line). Never overlap hook and title card in the first 5 seconds.

## 4. Pre-Delivery 8-Point Checklist
1. Duration 45–60s (`ffprobe`).
2. Dimensions 1080×1920 (`ffprobe`).
3. Bowl videos: opening strike clearly audible in first 3s (`astats`), zero background music.
4. Non-bowl videos: appropriate background music present.
5. HANA logo visible top-left, proper contrast against background.
6. Subtitles readable, within safe margins, 1 sentence per screen.
7. Zero banned words (run Brand Guard / `hana-voice-writer` rules).
8. Every line serves the locked goal from Step 3.
