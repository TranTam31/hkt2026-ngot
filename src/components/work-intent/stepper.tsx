const STEPS = [
  { number: 1, label: "Mô tả dự định" },
  { number: 2, label: "Kiểm tra tác động" },
  { number: 3, label: "Xác nhận xử lý" },
  { number: 4, label: "Chốt việc" },
] as const;

export function WorkIntentStepper({ currentStep }: { currentStep: number }) {
  return (
    <nav aria-label="Tiến trình kiểm tra kế hoạch">
      <ol className="grid grid-cols-2 gap-2 sm:grid-cols-4">
        {STEPS.map((step) => {
          const completed = step.number < currentStep;
          const active = step.number === currentStep;
          return (
            <li
              key={step.number}
              aria-current={active ? "step" : undefined}
              className={`rounded-lg border px-3 py-2 text-xs ${
                active
                  ? "border-slate-900 bg-slate-900 text-white"
                  : completed
                    ? "border-green-200 bg-green-50 text-green-800"
                    : "text-muted-foreground"
              }`}
            >
              <span className="mr-1.5 font-semibold" aria-hidden>
                {completed ? "✓" : step.number}
              </span>
              {step.label}
            </li>
          );
        })}
      </ol>
    </nav>
  );
}
