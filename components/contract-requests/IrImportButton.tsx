"use client";

import { useState, type MouseEvent } from "react";
import { createClient } from "@/lib/supabase/client";
import { irKey } from "@/lib/domain/irRefs";
import { allocationLabel, readAllocations } from "@/lib/domain/allocations";

/** Writes into a field of the form as if typed, so controlled and uncontrolled inputs both see it. */
function fill(form: HTMLFormElement, name: string, value: string) {
  const el = form.elements.namedItem(name);
  if (!(el instanceof HTMLInputElement) && !(el instanceof HTMLTextAreaElement)) return;
  const proto = el instanceof HTMLInputElement ? HTMLInputElement.prototype : HTMLTextAreaElement.prototype;
  Object.getOwnPropertyDescriptor(proto, "value")?.set?.call(el, value);
  el.dispatchEvent(new Event("input", { bubbles: true }));
  // ProjectInput opens its list on input: leaving the field closes it
  el.dispatchEvent(new FocusEvent("focusout", { bubbles: true }));
}

/** "Import from IR": reads project and budget line of the IR typed in "ir_code" (only IRs the user can see). */
export default function IrImportButton() {
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);

  async function load(e: MouseEvent<HTMLButtonElement>) {
    const form = e.currentTarget.form;
    if (!form) return;
    const input = form.elements.namedItem("ir_code") as HTMLInputElement | null;
    // "36-IT" is accepted as "36/IT"
    const key = irKey(input?.value).replace(/^(\d+)\s*-\s*([A-Z])/, "$1/$2");
    if (!key) return setMessage("Type the IR number first.");

    setBusy(true);
    setMessage("");
    // columns not all in the generated types
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const supabase = createClient() as any;
    const find = (column: string) =>
      supabase.from("requests").select("project_code, budget_line, allocations").eq(column, key).limit(1);
    // the historic register wins, as for the invoices (see irRefs)
    let { data } = await find("legacy_ir_number");
    if (!data?.[0]) ({ data } = await find("ir_number"));
    setBusy(false);

    const ir = data?.[0];
    if (!ir) return setMessage(`IR ${key} not found (or you cannot see it): type project and budget line by hand.`);

    const others = readAllocations(ir.allocations).slice(1);
    fill(form, "internal_code", ir.project_code ?? "");
    fill(form, "budget_line", ir.budget_line ?? "");
    fill(form, "other_projects", others.map(allocationLabel).join("\n"));
    setMessage(
      `Imported from IR ${key}: project ${ir.project_code || "—"}, budget line ${ir.budget_line || "—"}` +
        (others.length ? ` and ${others.length} other project(s).` : "."),
    );
  }

  return (
    <>
      <button type="button" className="ghost" onClick={load} disabled={busy} style={{ marginTop: 4 }}>
        {busy ? "Importing…" : "Import from IR"}
      </button>
      {message && <div className="hint">{message}</div>}
    </>
  );
}
