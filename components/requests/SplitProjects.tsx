"use client";

import { useState } from "react";

/** Optional split of a request on more than one project: the main project (fields of the form) keeps the remaining share. */
export function SplitProjects({ project }: { project: string }) {
  const [extraRows, setExtraRows] = useState<{ project: string; budget: string; share: string; note: string }[]>([]);
  const extraTotal = extraRows.reduce((t, r) => t + (parseFloat(r.share.replace(",", ".")) || 0), 0);
  const mainShare = Math.round((100 - extraTotal) * 100) / 100;
  const updateRow = (i: number, key: "project" | "budget" | "share" | "note", value: string) =>
    setExtraRows((rows) => rows.map((r, j) => (j === i ? { ...r, [key]: value } : r)));
  return (
      <div className="field" style={{ gap: 6 }}>
        <label>Charged to more than one project? (optional)</label>
        {extraRows.length === 0 ? (
          <div className="hint">
            By default the whole request is charged to the project above. Use this if it must be split (for example a
            consultant whose first months are charged to another project).
          </div>
        ) : (
          <>
            <div className="hint">
              {project || "Main project"} keeps the remaining share:{" "}
              <strong style={{ color: mainShare <= 0 ? "var(--brick)" : undefined }}>{mainShare}%</strong>
            </div>
            <input
              name="alloc_note_0"
              placeholder={`Note for ${project || "the main project"} (e.g. from March)`}
            />
            {extraRows.map((r, i) => (
              <div key={i} style={{ display: "flex", gap: 6, flexWrap: "wrap", alignItems: "center" }}>
                <input
                  name={`alloc_project_${i + 1}`}
                  placeholder="Project code"
                  value={r.project}
                  onChange={(e) => updateRow(i, "project", e.target.value)}
                  style={{ width: 130 }}
                />
                <input
                  name={`alloc_budget_${i + 1}`}
                  placeholder="Budget line"
                  value={r.budget}
                  onChange={(e) => updateRow(i, "budget", e.target.value)}
                  style={{ width: 110 }}
                />
                <input
                  name={`alloc_share_${i + 1}`}
                  placeholder="%"
                  inputMode="decimal"
                  value={r.share}
                  onChange={(e) => updateRow(i, "share", e.target.value)}
                  style={{ width: 70 }}
                />
                <input
                  name={`alloc_note_${i + 1}`}
                  placeholder="Note (e.g. January-February)"
                  value={r.note}
                  onChange={(e) => updateRow(i, "note", e.target.value)}
                  style={{ flex: 1, minWidth: 160 }}
                />
                <button type="button" className="ghost" onClick={() => setExtraRows((rows) => rows.filter((_, j) => j !== i))}>
                  Remove
                </button>
              </div>
            ))}
          </>
        )}
        {extraRows.length < 8 && (
          <div>
            <button
              type="button"
              className="btn"
              onClick={() => setExtraRows((rows) => [...rows, { project: "", budget: "", share: "", note: "" }])}
            >
              + Charge part to another project
            </button>
          </div>
        )}
      </div>
  );
}
