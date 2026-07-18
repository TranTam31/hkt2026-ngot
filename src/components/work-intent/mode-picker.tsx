export type CaptureMode = "plan" | "fact";

const OPTIONS: Array<{
  value: CaptureMode;
  title: string;
  description: string;
  eyebrow: string;
}> = [
  {
    value: "plan",
    eyebrow: "Trước khi bắt đầu",
    title: "Kiểm tra kế hoạch",
    description:
      "Đối chiếu dự định với blocker, công việc đang làm và những người có thể bị ảnh hưởng trước khi chốt.",
  },
  {
    value: "fact",
    eyebrow: "Sau khi đã xảy ra",
    title: "Ghi nhận nội dung đã xảy ra",
    description:
      "Bóc tách quyết định, trạng thái và blocker từ chat, biên bản hoặc cập nhật thực tế.",
  },
];

export function CaptureModePicker({
  value,
  onChange,
  disabled = false,
}: {
  value: CaptureMode;
  onChange: (mode: CaptureMode) => void;
  disabled?: boolean;
}) {
  return (
    <fieldset disabled={disabled}>
      <legend className="text-sm font-medium">Bạn muốn làm gì?</legend>
      <div className="mt-3 grid gap-3 sm:grid-cols-2">
        {OPTIONS.map((option) => {
          const selected = value === option.value;
          return (
            <label
              key={option.value}
              className={`cursor-pointer rounded-xl border p-4 shadow-xs transition-colors has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-ring/50 ${
                selected
                  ? "border-slate-900 bg-slate-50"
                  : "hover:border-slate-300 hover:bg-muted/40"
              } ${disabled ? "cursor-not-allowed opacity-60" : ""}`}
            >
              <span className="flex items-start gap-3">
                <input
                  type="radio"
                  name="capture-mode"
                  value={option.value}
                  checked={selected}
                  onChange={() => onChange(option.value)}
                  className="mt-1 h-4 w-4 accent-slate-900"
                />
                <span>
                  <span className="block text-xs font-medium uppercase tracking-wide text-muted-foreground">
                    {option.eyebrow}
                  </span>
                  <span className="mt-1 block font-semibold">{option.title}</span>
                  <span className="mt-1 block text-sm leading-relaxed text-muted-foreground">
                    {option.description}
                  </span>
                </span>
              </span>
            </label>
          );
        })}
      </div>
    </fieldset>
  );
}
