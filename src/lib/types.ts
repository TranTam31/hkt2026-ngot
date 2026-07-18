export const TYPE_COLORS: Record<string, string> = {
  decision: "bg-blue-100 text-blue-800",
  blocker: "bg-red-100 text-red-800",
  status: "bg-slate-100 text-slate-800",
  risk: "bg-amber-100 text-amber-800",
  duplication: "bg-purple-100 text-purple-800",
  action_item: "bg-green-100 text-green-800",
  question: "bg-cyan-100 text-cyan-800",
  policy: "bg-emerald-100 text-emerald-800",
  procedure: "bg-teal-100 text-teal-800",
  guideline: "bg-lime-100 text-lime-800",
  definition: "bg-indigo-100 text-indigo-800",
  reference: "bg-orange-100 text-orange-800",
};

export function typeColor(type: string): string {
  return TYPE_COLORS[type] ?? "bg-slate-100 text-slate-800";
}

export function fmtDate(iso: string): string {
  const d = new Date(iso);
  if (isNaN(d.getTime())) return iso;
  return d.toLocaleDateString("vi-VN", {
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  });
}
