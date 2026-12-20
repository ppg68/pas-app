"use client";

import { useState } from "react";
import MoneyInput from "@/components/MoneyInput";
import SubmitButton from "@/components/SubmitButton";
import { createRequest } from "@/lib/domain/workflow";
import { cupForProject } from "@/lib/domain/projectCups";
import ApprovalLevelsTable from "@/components/requests/ApprovalLevelsTable";
import {
  computeProcedure,
  isDerogation,
  PROC_CONFIG,
  type ProcCode,
  irSlots,
  pmSigns,
  byProjectCode,
  slotLabel,
  type Role,
} from "@/lib/domain/procedures";

export type Candidate = { id: string; name: string; email: string };

/**
 * New-request form. The optional "approvers" block follows the procedure: the
 * signers required for the typed amount (and derogation) each get a picker of the
 * registered people who hold that role. Suggestion = the project's assigned PM/CAR
 * (project_assignments) or, failing that, the only person holding the role.
 */
export default function NewRequestForm({
  candidates,
  assignments,
  projectCups,
  creatorHasPmRole,
}: {
  candidates: Partial<Record<Role, Candidate[]>>;
  assignments: Record<string, Partial<Record<"PM" | "CAR", string>>>;
  projectCups: Record<string, string>;
  /** has the PM role: only then can the person choose to compile as PM */
  creatorHasPmRole: boolean;
}) {
  const [project, setProject] = useState("");
  // other projects the IR is charged to (the project above stays the main one)
  const [extraRows, setExtraRows] = useState<{ project: string; budget: string; share: string; note: string }[]>([]);
  const extraTotal = extraRows.reduce((t, r) => t + (parseFloat(r.share.replace(",", ".")) || 0), 0);
  const mainShare = Math.round((100 - extraTotal) * 100) / 100;
  const updateRow = (i: number, key: "project" | "budget" | "share" | "note", value: string) =>
    setExtraRows((rows) => rows.map((r, j) => (j === i ? { ...r, [key]: value } : r)));
  const [amount, setAmount] = useState("");
  const [procChoice, setProcChoice] = useState<ProcCode | "">("");
  const [coordination, setCoordination] = useState(false);
  const [derogationFlag, setDerogationFlag] = useState(false);
  const [chosen, setChosen] = useState<Record<string, string>>({});
  const [compileAsPm, setCompileAsPm] = useState(false);

  const projectCup = cupForProject(projectCups, project);
  // whoever holds the PM role says in which capacity they compile: as PM only the administration signs,
  // as Budget Holder the PM signs as well (the PM of a project can change or delegate: nothing is decided automatically)
  const creatorIsPm = creatorHasPmRole && compileAsPm;
  const askCapacity = creatorHasPmRole;
  const price = parseFloat(amount);
  const validPrice = Number.isFinite(price) && price > 0;
  // the amount only suggests the procedure; whoever compiles the request decides (budget line of the project)
  const indicated = validPrice ? computeProcedure(price) : null;
  const proc: ProcCode | null = procChoice || null;
  // automatic when the amount is in the 3Q range but SQ is chosen; otherwise ticked by hand
  const autoDerogation = !!proc && validPrice && isDerogation(proc, price);
  const derogation = autoDerogation || derogationFlag;
  const slots = proc
    ? irSlots({
        procCode: proc,
        coordinationCost: coordination,
        derogation,
        pmRequired: pmSigns(proc, coordination, creatorIsPm),
      })
    : [];

  // people who can fill a slot: holders of any of its roles (CAR or RAC for the administration slot)
  function slotCandidates(roles: Role[]): Candidate[] {
    const seen = new Set<string>();
    const out: Candidate[] = [];
    for (const r of roles) {
      for (const c of candidates[r] ?? []) {
        if (!seen.has(c.id)) {
          seen.add(c.id);
          out.push(c);
        }
      }
    }
    return out.sort((x, y) => x.name.localeCompare(y.name));
  }

  function suggestion(roles: Role[]): string {
    const list = slotCandidates(roles);
    for (const r of roles) {
      const assigned = r === "PM" || r === "CAR" ? byProjectCode(assignments, project)?.[r] : undefined;
      if (assigned && list.some((c) => c.id === assigned)) return assigned;
    }
    return list.length === 1 ? list[0].id : "";
  }

  return (
    <>
    <ApprovalLevelsTable current={proc} />
    <form action={createRequest} className="card" style={{ display: "flex", flexDirection: "column", gap: 12 }}>
      <div className="field">
        <label>Country (IT for HQ numbering)<span style={{ color: "var(--brick)" }} title="Required"> *</span></label>
        <input name="country" defaultValue="IT" required />
      </div>
      <div className="field">
        <label>Project code<span style={{ color: "var(--brick)" }} title="Required"> *</span></label>
        <input name="project_code" required value={project} onChange={(e) => setProject(e.target.value)} />
        <label className="checkbox-row" style={{ marginTop: 6 }}>
          <input
            type="checkbox"
            name="coordination_cost"
            checked={coordination}
            onChange={(e) => setCoordination(e.target.checked)}
          />{" "}
          Coordination cost (no linked project)
        </label>
      </div>
      {askCapacity && (
        <div className="field" style={{ gap: 4 }}>
          <label>I am compiling this request as<span style={{ color: "var(--brick)" }} title="Required"> *</span></label>
          <label className="checkbox-row">
            <input type="radio" name="compile_as" value="bh" checked={!compileAsPm} onChange={() => setCompileAsPm(false)} />{" "}
            Budget Holder — a PM signs as well
          </label>
          <label className="checkbox-row">
            <input type="radio" name="compile_as" value="pm" checked={compileAsPm} onChange={() => setCompileAsPm(true)} />{" "}
            PM — only the administration (CAR or RAC) signs
          </label>
          {(proc === "DIR" || coordination) && (
            <div className="hint">Direct purchases and coordination costs do not need the PM signature: this choice has no effect.</div>
          )}
        </div>
      )}
      <div className="field">
        <label>Budget line{!coordination && <span style={{ color: "var(--brick)" }} title="Required"> *</span>}</label>
        <input name="budget_line" required={!coordination} />
        {coordination && <div className="hint">Not needed for coordination costs (purchases on the structure).</div>}
      </div>
      {!coordination && (
        <div className="field" style={{ gap: 6 }}>
          <label>Charged to more than one project? (optional)</label>
          {extraRows.length === 0 ? (
            <div className="hint">
              By default the whole IR is charged to the project above. Use this if it must be split (for example a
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
      )}
      <div className="field">
        <label>Description<span style={{ color: "var(--brick)" }} title="Required"> *</span></label>
        <input name="description" required />
      </div>
      {proc === "DIR" && (
        <div className="field">
          <label>Supplier<span style={{ color: "var(--brick)" }} title="Required"> *</span></label>
          <input name="direct_supplier" required />
          <div className="hint">Shown in the Requests table, so the administration can match the invoice to this IR.</div>
        </div>
      )}
      <div style={{ display: "flex", gap: 10 }}>
        <div className="field" style={{ flex: 1 }}>
          <label>Estimated amount<span style={{ color: "var(--brick)" }} title="Required"> *</span></label>
          <MoneyInput name="estimated_price" required value={amount} onValueChange={(v) => setAmount(v)} />
        </div>
        <div className="field" style={{ width: 90 }}>
          <label>Currency</label>
          <input name="currency" defaultValue="EUR" />
        </div>
      </div>
      <div className="field">
        <label>CUP\AID{projectCup ? " (from Approved projects)" : ""}</label>
        {projectCup ? (
          <input name="cup_code" value={projectCup} readOnly title="Read from the project in Approved projects" />
        ) : (
          <input name="cup_code" />
        )}
      </div>

      <div className="field">
        <label>Procedure<span style={{ color: "var(--brick)" }} title="Required"> *</span></label>
        <select name="proc_code" required value={proc ?? ""} onChange={(e) => setProcChoice(e.target.value as ProcCode)}>
          <option value="" disabled>
            — choose the procedure —
          </option>
          {PROC_CONFIG.map((c) => (
            <option key={c.code} value={c.code}>
              {c.code} — {c.label}
            </option>
          ))}
        </select>
        <div style={{ fontSize: 12, color: "var(--ink-soft)", marginTop: 4 }}>
          You decide: it follows the budget line of the project (for example, if the budget line needs Three Quotations,
          every purchase on it does, whatever the amount).
          {indicated && ` The amount alone would indicate ${indicated}.`}
        </div>
      </div>
      <div className="field">
        <label>Donor Procedure Type (if applicable):</label>
        <input name="donor_procedure" />
      </div>
      <label className="checkbox-row">
        <input
          type="checkbox"
          name="derogation"
          checked={derogation}
          disabled={autoDerogation}
          onChange={(e) => setDerogationFlag(e.target.checked)}
        />{" "}
        Derogation from the procedure
      </label>
      {derogation && (
        <div className="field">
          <label>Reason supporting the derogation (required)</label>
          <input name="derogation_reason" required />
          <label style={{ marginTop: 8 }}>Date of the derogation</label>
          <input name="derogation_date" type="date" />
          <div style={{ fontSize: 12, color: "var(--ink-soft)", marginTop: 4 }}>
            CAR and RAC both sign the IR approval.
          </div>
        </div>
      )}

      <label className="checkbox-row">
        <input type="checkbox" name="institutional_activity" /> Institutional activity
      </label>
      <label className="checkbox-row">
        <input type="checkbox" name="occasional_collaborator" /> Occasional collaborator
      </label>

      {slots.length > 0 && (
        <div style={{ borderTop: "1px solid var(--line)", paddingTop: 12, display: "flex", flexDirection: "column", gap: 12 }}>
          <div style={{ fontSize: 13, fontWeight: 500 }}>Approvers (required)</div>
          <div style={{ fontSize: 12, color: "var(--ink-soft)" }}>
            Every expense needs the administration (CAR or RAC); above a direct purchase the PM signs as well.
            Choose who must sign: the request cannot be created without an approver for each signature.
            Each person you pick receives an email as soon as the request is created. Only registered
            users holding the role are listed.
          </div>
          {creatorIsPm && proc && proc !== "DIR" && (
            <div style={{ fontSize: 12, color: "var(--ink-soft)" }}>
              You compile as PM: your signature is not requested, only the administration (CAR or RAC) signs.
            </div>
          )}
          {slots.map((slot) => {
            const list = slotCandidates(slot.roles);
            const value = chosen[slot.id] ?? suggestion(slot.roles);
            return (
              <div className="field" key={slot.id}>
                <label>{slotLabel(slot)}</label>
                <select
                  name={`approver_${slot.id}`}
                  required
                  value={value}
                  onChange={(e) => setChosen((c) => ({ ...c, [slot.id]: e.target.value }))}
                >
                  <option value="">— choose the approver —</option>
                  {list.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name} ({c.email})
                    </option>
                  ))}
                </select>
              </div>
            );
          })}
        </div>
      )}

      <SubmitButton style={{ marginTop: 6, width: "fit-content" }}>Create request</SubmitButton>
    </form>
    </>
  );
}
