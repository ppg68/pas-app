"use client";

import { useState } from "react";
import MoneyInput from "@/components/MoneyInput";
import SubmitButton from "@/components/SubmitButton";
import { createPaymentRequest } from "@/lib/domain/workflow";
import { SplitProjects } from "@/components/requests/SplitProjects";
import { cupForProject, type ProjectOption } from "@/lib/domain/projectCups";
import type { Candidate } from "@/components/requests/NewRequestForm";
import {
  PAYMENT_ONLY_CATEGORIES,
  paymentOnlyPmRequired,
  paymentSlots,
  byProjectCode,
  slotLabel,
  type Role,
} from "@/lib/domain/procedures";

const REQUIRED = <span style={{ color: "var(--brick)" }} title="Required"> *</span>;

/**
 * Payment-only request: no IR, no offers. Utilities, insurance, flights, annual subscriptions.
 * Only the payment authorization is requested: CAR or RAC, plus the PM above 200 EUR.
 */
export default function NewPaymentForm({
  candidates,
  assignments,
  projectCups,
  projectList,
  creatorHasPmRole,
}: {
  candidates: Partial<Record<Role, Candidate[]>>;
  assignments: Record<string, Partial<Record<"PM" | "CAR", string>>>;
  projectCups: Record<string, string>;
  projectList: ProjectOption[];
  creatorHasPmRole: boolean;
}) {
  const [project, setProject] = useState("");
  const [amount, setAmount] = useState("");
  const [coordination, setCoordination] = useState(false);
  const [compileAsPm, setCompileAsPm] = useState(false);
  const [chosen, setChosen] = useState<Record<string, string>>({});

  const projectCup = cupForProject(projectCups, project);
  const price = parseFloat(amount);
  const validPrice = Number.isFinite(price) && price > 0;
  const creatorIsPm = creatorHasPmRole && compileAsPm;
  const pmRequired = validPrice && paymentOnlyPmRequired(price, coordination, creatorIsPm);
  const slots = validPrice ? paymentSlots({ procCode: "DIR", coordinationCost: coordination, pmRequired }) : [];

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
    <form action={createPaymentRequest} className="card" style={{ display: "flex", flexDirection: "column", gap: 12 }}>
      <div className="hint">
        For expenses that need no IR (nothing to choose between suppliers): utilities, insurance, flights, annual
        subscriptions. Only the authorization of the payment is requested: administration (CAR or RAC) and, above 200 EUR,
        the PM as well. For purchases that need quotations use a normal request.
      </div>
      {/* country hidden for now: always IT (HQ numbering) */}
      <input type="hidden" name="country" value="IT" />
      <datalist id="pas-project-list">
        {projectList.map((o) => (
          <option key={o.code} value={o.code}>
            {o.title ?? ""}
          </option>
        ))}
      </datalist>
      {creatorHasPmRole && (
        <div className="field" style={{ gap: 4 }}>
          <label>I am compiling this request as{REQUIRED}</label>
          <label className="checkbox-row">
            <input type="radio" name="compile_as" value="bh" checked={!compileAsPm} onChange={() => setCompileAsPm(false)} /> Budget Holder — a PM signs as well (above 200 EUR)
          </label>
          <label className="checkbox-row">
            <input type="radio" name="compile_as" value="pm" checked={compileAsPm} onChange={() => setCompileAsPm(true)} /> PM — only the administration (CAR or RAC) signs
          </label>
        </div>
      )}
      <div className="field">
        <label>Category{REQUIRED}</label>
        <select name="category" required defaultValue="">
          <option value="" disabled>
            — choose the category —
          </option>
          {Object.entries(PAYMENT_ONLY_CATEGORIES).map(([k, v]) => (
            <option key={k} value={k}>
              {v}
            </option>
          ))}
        </select>
      </div>
      <div style={{ display: "flex", gap: 12, flexWrap: "wrap" }}>
        <div className="field" style={{ width: 160 }}>
          <label>Project code{REQUIRED}</label>
          <input name="project_code" list="pas-project-list" autoComplete="off" required value={project} onChange={(e) => setProject(e.target.value.toUpperCase())} />
        </div>
        <div className="field" style={{ width: 140 }}>
          <label>Budget line{!coordination && REQUIRED}</label>
          <input name="budget_line" required={!coordination} />
        </div>
      </div>
      <div className="field" style={{ marginTop: -6 }}>
        <label className="checkbox-row" style={{ marginTop: 6 }}>
          <input type="checkbox" name="coordination_cost" checked={coordination} onChange={(e) => setCoordination(e.target.checked)} />{" "}
          Coordination cost (no linked project) — only the RAC authorizes
        </label>
      </div>
      {!coordination && <SplitProjects project={project} />}
      <div className="field">
        <label>Supplier / beneficiary{REQUIRED}</label>
        <input name="supplier" required />
      </div>
      <div className="field">
        <label>Description{REQUIRED}</label>
        <input name="description" required placeholder="e.g. Electricity bill January 2027" />
      </div>
      <div style={{ display: "flex", gap: 10 }}>
        <div className="field" style={{ flex: 1 }}>
          <label>Amount to be paid{REQUIRED}</label>
          <MoneyInput name="estimated_price" required value={amount} onValueChange={(v) => setAmount(v)} />
        </div>
        <div className="field" style={{ width: 90 }}>
          <label>Currency</label>
          <input name="currency" defaultValue="EUR" />
        </div>
      </div>
      <div className="field">
        <label>CUP\AID{projectCup ? " (from Approved projects)" : ""}</label>
        {projectCup ? <input name="cup_code" value={projectCup} readOnly /> : <input name="cup_code" />}
      </div>

      {slots.length > 0 && (
        <div style={{ borderTop: "1px solid var(--line)", paddingTop: 12, display: "flex", flexDirection: "column", gap: 12 }}>
          <div style={{ fontSize: 13, fontWeight: 500 }}>Payment approvers (required)</div>
          <div style={{ fontSize: 12, color: "var(--ink-soft)" }}>
            The PM signs first, then the administration. Each person signs once and must be different. They receive an email when
            you prepare the payment authorization.
          </div>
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

      <SubmitButton style={{ marginTop: 6, width: "fit-content" }}>Create payment request</SubmitButton>
    </form>
  );
}
