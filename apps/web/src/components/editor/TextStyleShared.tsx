"use client";

import { Field, SwitchField } from "@/components/Field";
import { Segmented } from "@/components/Segmented";
import { ColorField, SliderField } from "./fields";

/**
 * Nhóm lựa chọn chữ GIỐNG HỆT ở mọi nơi (phụ đề, karaoke, hook, layer chữ): kiểu chữ hoa/thường
 * + kiểu chữ nhấn (màu, độ phóng, nảy). Mỗi nơi chỉ khác NƠI LƯU (`subtitleStyle` hoặc `layer.style`)
 * nên nhận `style` + `set` thay vì tự biết chỗ lưu - một chỗ sửa nhãn/giá trị là cả bốn nơi đổi theo.
 */
export function CaseField({ style, set }: { style: Record<string, unknown>; set: (c: Record<string, unknown>, key?: string) => void }) {
  const textCase = typeof style.textCase === "string" ? style.textCase : "none";
  return (
    <Field label="Kiểu chữ" hint="Chỉ đổi cách hiển thị, nội dung đã gõ giữ nguyên.">
      <Segmented
        label="Kiểu chữ"
        value={textCase}
        onChange={(v) => set({ textCase: v === "none" ? undefined : v })}
        options={[
          { value: "none", label: "Như đã gõ" },
          { value: "upper", label: "IN HOA" },
          { value: "lower", label: "thường" },
          { value: "capitalize", label: "Viết Hoa" },
        ]}
      />
    </Field>
  );
}

export function EmphasisStyleFields({ id, style, set }: { id: string; style: Record<string, unknown>; set: (c: Record<string, unknown>, key?: string) => void }) {
  return (
    <>
      <ColorField
        id={`${id}-em-color`}
        label="Màu chữ nhấn mạnh"
        value={typeof style.emphasisColor === "string" ? style.emphasisColor : null}
        fallback="#FFD400"
        palette="text"
        onChange={(hex) => set({ emphasisColor: hex }, "emphasisColor")}
        onClear={() => set({ emphasisColor: undefined })}
      />
      <SliderField
        id={`${id}-em-scale`}
        label="Độ phóng to chữ nhấn mạnh"
        value={typeof style.emphasisScale === "number" ? style.emphasisScale : 1.12}
        onChange={(v) => set({ emphasisScale: v }, "emphasisScale")}
        min={1}
        max={1.6}
        step={0.02}
        scale={100}
        unit="%"
      />
      <SwitchField
        id={`${id}-em-pop`}
        label="Chữ nhấn mạnh nảy lên khi hiện"
        checked={style.emphasisPop !== false}
        onChange={(v) => set({ emphasisPop: v ? undefined : false })}
      />
    </>
  );
}
