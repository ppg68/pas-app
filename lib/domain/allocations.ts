/**
 * An IR can be charged to more than one project. requests.project_code / budget_line stay the MAIN project (first row);
 * requests.allocations holds ALL the rows (main included) when the IR is split, [] otherwise. The shares add up to 100.
 */
export type RequestAllocation = {
  project_code: string;
  budget_line: string;
  share: number;
  note?: string;
};

/** Reads the rows of the form: alloc_project_N / alloc_budget_N / alloc_share_N / alloc_note_N (N = 1..), row 0 = main project. */
export function parseAllocations(
  formData: FormData,
  main: { projectCode: string; budgetLine: string },
): { rows: RequestAllocation[]; error?: string } {
  const extra: RequestAllocation[] = [];
  for (let i = 1; i <= 8; i++) {
    const project = String(formData.get(`alloc_project_${i}`) ?? "").trim();
    const budget = String(formData.get(`alloc_budget_${i}`) ?? "").trim();
    const shareRaw = String(formData.get(`alloc_share_${i}`) ?? "").trim().replace(",", ".");
    const note = String(formData.get(`alloc_note_${i}`) ?? "").trim();
    if (!project && !budget && !shareRaw && !note) continue;
    const share = parseFloat(shareRaw);
    if (!project || !Number.isFinite(share) || share <= 0 || share >= 100) {
      return { rows: [], error: `Split row ${i}: enter the project and a share between 0 and 100.` };
    }
    extra.push({ project_code: project, budget_line: budget, share, note: note || undefined });
  }
  if (extra.length === 0) return { rows: [] };

  const extraTotal = extra.reduce((t, r) => t + r.share, 0);
  const mainShare = Math.round((100 - extraTotal) * 100) / 100;
  if (mainShare <= 0) return { rows: [], error: "The shares of the other projects must add up to less than 100." };

  const mainNote = String(formData.get("alloc_note_0") ?? "").trim();
  const rows: RequestAllocation[] = [
    { project_code: main.projectCode, budget_line: main.budgetLine, share: mainShare, note: mainNote || undefined },
    ...extra,
  ];
  const codes = rows.map((r) => r.project_code.toUpperCase() + "|" + r.budget_line);
  if (new Set(codes).size !== codes.length) {
    return { rows: [], error: "The same project and budget line appears twice in the split." };
  }
  return { rows };
}

/** Allocations stored in the request (tolerates null / bad JSON). */
export function readAllocations(value: unknown): RequestAllocation[] {
  if (!Array.isArray(value)) return [];
  return value.filter(
    (r): r is RequestAllocation => !!r && typeof r === "object" && typeof (r as RequestAllocation).project_code === "string",
  );
}

export function allocationLabel(a: RequestAllocation): string {
  const share = Number.isInteger(a.share) ? String(a.share) : a.share.toFixed(2);
  return `${a.project_code}${a.budget_line ? ` · budget line ${a.budget_line}` : ""} — ${share}%${a.note ? ` (${a.note})` : ""}`;
}
