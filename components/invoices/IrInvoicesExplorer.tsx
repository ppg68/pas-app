"use client";

import { useMemo, useState } from "react";
import ColumnFilter from "@/components/ColumnFilter";
import MoneyInput from "@/components/MoneyInput";
import { useRowFlash } from "@/lib/useRowFlash";
import Link from "next/link";
import { formatMoney, normalizeContractNumber } from "@/lib/domain/contracts";
import { cupForProject } from "@/lib/domain/projectCups";
import { irKey, type IrRef } from "@/lib/domain/irRefs";
import { updateInvoiceField, deleteInvoice } from "@/app/(dashboard)/invoices/actions";
import type { Database } from "@/types/database.types";

export type IrInvoiceRow = Database["pas"]["Tables"]["invoices"]["Row"];
export type IrInvoiceListRow = IrInvoiceRow & {
  contractUuid: string | null;
  /** sum of the payments with a date / of the authorized payments still without a date */
  paid: number;
  toPay: number;
};

/** Invoice amount minus the paid total (not below zero); follows the amount when it is edited in the list. */
const remainingOf = (r: Pick<IrInvoiceListRow, "paid" | "amount">) => Math.max((r.amount ?? 0) - r.paid, 0);

/** Paid when the dated payments cover the amount (1 currency unit of tolerance, as on the server). */
function payStatus(r: Pick<IrInvoiceListRow, "paid" | "amount">): "unpaid" | "partial" | "paid" {
  if (r.paid > 0 && r.paid >= (r.amount ?? 0) - 1) return "paid";
  return r.paid > 0 ? "partial" : "unpaid";
}

function payText(r: IrInvoiceListRow): string {
  const st = payStatus(r);
  if (st === "paid") return r.payment_date ?? "Paid";
  if (st === "partial") return `Partial ${formatMoney(r.paid)} / ${formatMoney(r.amount ?? 0)}`;
  return "";
}
/** Minimal contract data used to compute "Contract value" and "Balance due" on each invoice. */
export type ContractRef = {
  id: string;
  number: string;
  subject: string;
  amount: number;
  currency: string;
  /** sum of the invoices of the older "Elenco Fatture" list for this contract */
  oldInvoiced: number;
};

type SortBy = "default" | "payment" | "due" | "amount" | "supplier";
type SortDir = "asc" | "desc";
type PaidFilter = "all" | "unpaid" | "partial" | "paid";
type PaFilter = "all" | "signed" | "unsigned";

const cellInputStyle: React.CSSProperties = { minWidth: 90 };

type Col = {
  key: keyof IrInvoiceListRow | "remaining";
  label: string;
  sort?: SortBy;
  align?: "right";
  type: "text" | "date" | "number" | "checkbox";
  width?: number;
};

const COLUMNS: Col[] = [
  { key: "ir_number", label: "IR", type: "text", width: 70 },
  { key: "supplier", label: "Supplier", sort: "supplier", type: "text", width: 200 },
  { key: "protocol", label: "Protocol", type: "text", width: 130 },
  { key: "contract_number", label: "Contract #", type: "text", width: 90 },
  { key: "due_date", label: "Due date", sort: "due", type: "date" },
  { key: "payment_date", label: "Payment date", sort: "payment", type: "date" },
  { key: "currency", label: "Cur.", type: "text", width: 64 },
  { key: "amount", label: "Amount", sort: "amount", align: "right", type: "number" },
  { key: "paid", label: "Paid", align: "right", type: "number" },
  { key: "remaining", label: "Remaining", align: "right", type: "number" },
  { key: "pa_signed", label: "PA signed", type: "checkbox" },
  { key: "project_code", label: "Project", type: "text", width: 90 },
  { key: "budget_line", label: "Budget line", type: "text", width: 120 },
  { key: "cup", label: "CUP\\AID", type: "text", width: 170 },
  { key: "contract_value", label: "Contract value", align: "right", type: "number" },
  { key: "balance_due", label: "Balance due", align: "right", type: "number" },
  { key: "notes", label: "Notes", type: "text", width: 200 },
];

// Frozen columns: link, IR, Supplier (they stay in view while scrolling to the right).
const FROZEN_COLS = 2;
const W_LINK = 34;
const W_IR = 96;
const W_SUPPLIER = 220;
const frozenStyle = (left: number, width: number): React.CSSProperties => ({
  left,
  width,
  minWidth: width,
  maxWidth: width,
});

const NUMERIC_KEYS = new Set(["amount", "contract_value", "balance_due"]);

export default function IrInvoicesExplorer({
  invoices,
  contracts,
  projectCups,
  irRefs,
}: {
  invoices: IrInvoiceListRow[];
  contracts: ContractRef[];
  projectCups: Record<string, string>;
  irRefs: Record<string, IrRef>;
}) {
  const [rows, setRows] = useState(invoices);
  /** CUP of the invoice's project from Approved projects (wins over the value typed on the invoice). */
  const projectCupOf = (r: IrInvoiceListRow) => cupForProject(projectCups, r.project_code);
  const contractById = useMemo(() => new Map(contracts.map((c) => [c.id, c])), [contracts]);
  const contractByNumber = useMemo(() => {
    const m = new Map<string, ContractRef>();
    contracts.forEach((c) => c.number && m.set(normalizeContractNumber(c.number), c));
    return m;
  }, [contracts]);
  // invoiced so far per contract: older list + IR-register invoices in the contract currency
  const invoicedByContract = useMemo(() => {
    const m = new Map<string, number>();
    rows.forEach((r) => {
      if (!r.contractUuid) return;
      const c = contractById.get(r.contractUuid);
      if (c && c.currency === r.currency) m.set(c.id, (m.get(c.id) ?? 0) + (r.amount ?? 0));
    });
    return m;
  }, [rows, contractById]);

  /** Contract value / balance due, computed from the linked contract (null when no contract is linked). */
  function contractFigures(r: IrInvoiceListRow): { value: number; cur: string; balance: number } | null {
    const c = r.contractUuid ? contractById.get(r.contractUuid) : undefined;
    if (!c) return null;
    const invoiced = c.oldInvoiced + (invoicedByContract.get(c.id) ?? 0);
    return { value: c.amount, cur: c.currency, balance: c.amount - invoiced };
  }
  const [editingContract, setEditingContract] = useState<string | null>(null);
  useRowFlash();
  const [searchQuery, setSearchQuery] = useState("");
  const [paidFilter, setPaidFilter] = useState<PaidFilter>("all");
  const [paFilter, setPaFilter] = useState<PaFilter>("all");
  const [sortBy, setSortBy] = useState<SortBy>("default");
  const [sortDir, setSortDir] = useState<SortDir>("desc");
  const [columnFilters, setColumnFilters] = useState<Record<string, Set<string>>>({});
  const [exporting, setExporting] = useState(false);

  function toggleSort(col: SortBy) {
    if (sortBy === col) setSortDir((d) => (d === "asc" ? "desc" : "asc"));
    else {
      setSortBy(col);
      setSortDir("asc");
    }
  }

  function saveField(id: string, key: string, raw: string) {
    setRows((prev) =>
      prev.map((r) => {
        if (r.id !== id) return r;
        if (key === "pa_signed") return { ...r, pa_signed: raw === "true" };
        if (key === "ir_number") {
          // the IR request gives the project code and the budget line (also saved on the server)
          const ref = raw.trim() ? irRefs[irKey(raw)] : undefined;
          return {
            ...r,
            ir_number: raw.trim() || null,
            ...(ref?.project ? { project_code: ref.project } : {}),
            ...(ref?.budget ? { budget_line: ref.budget } : {}),
          };
        }
        if (key === "contract_number") {
          const found = raw.trim() ? contractByNumber.get(normalizeContractNumber(raw)) : undefined;
          return { ...r, contract_number: raw.trim() || null, contractUuid: found?.id ?? null, contract_id: found?.id ?? null };
        }
        if (NUMERIC_KEYS.has(key)) {
          const n = raw.trim() ? parseFloat(raw) : null;
          if (key === "amount") return { ...r, amount: n ?? r.amount };
          return { ...r, [key]: n } as IrInvoiceListRow;
        }
        return { ...r, [key]: raw.trim() || null } as IrInvoiceListRow;
      })
    );
    void updateInvoiceField(id, key, raw);
  }

  function removeRow(id: string) {
    const r = rows.find((x) => x.id === id);
    const label = r
      ? [r.supplier, r.protocol && `prot. ${r.protocol}`, r.amount != null && `${r.amount} ${r.currency}`]
          .filter(Boolean)
          .join(" · ")
      : "this invoice";
    if (!window.confirm(`Delete this invoice?

${label}

This cannot be undone.`)) return;
    setRows((prev) => prev.filter((x) => x.id !== id));
    void deleteInvoice(id);
  }

  // rows left by the search box and the two menus, before the column autofilters
  const searched = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    let list = rows;
    if (paidFilter === "unpaid") list = list.filter((r) => payStatus(r) === "unpaid");
    if (paidFilter === "partial") list = list.filter((r) => payStatus(r) === "partial");
    if (paidFilter === "paid") list = list.filter((r) => payStatus(r) === "paid");
    if (paFilter === "signed") list = list.filter((r) => r.pa_signed);
    if (paFilter === "unsigned") list = list.filter((r) => !r.pa_signed);
    if (q) {
      list = list.filter((r) =>
        [r.supplier, r.ir_number, r.protocol, r.contract_number, r.project_code, cupForProject(projectCups, r.project_code) ?? r.cup, r.notes].some(
          (v) => (v || "").toLowerCase().includes(q)
        )
      );
    }
    const dir = sortDir === "asc" ? 1 : -1;
    const time = (d: string | null) => (d ? new Date(d).getTime() : -Infinity);
    const sorted = [...list];
    if (sortBy === "payment") sorted.sort((a, b) => dir * (time(a.payment_date) - time(b.payment_date)));
    else if (sortBy === "due") sorted.sort((a, b) => dir * (time(a.due_date) - time(b.due_date)));
    else if (sortBy === "amount") sorted.sort((a, b) => dir * (a.amount - b.amount));
    else if (sortBy === "supplier")
      sorted.sort((a, b) => dir * (a.supplier || "").localeCompare(b.supplier || ""));
    else sorted.sort((a, b) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime());
    return sorted;
  }, [rows, searchQuery, paidFilter, paFilter, sortBy, sortDir, projectCups]);

  /** What a column shows for a row: the text listed and matched by its autofilter, and how to order it. */
  function filterCell(r: IrInvoiceListRow, key: Col["key"]): { text: string; order: string | number } {
    const money = (n: number | null | undefined, suffix = "") =>
      n === null || n === undefined ? { text: "", order: Infinity } : { text: formatMoney(n) + suffix, order: n };
    const day = (d: string | null) =>
      d ? { text: new Date(d).toLocaleDateString("en-GB"), order: d } : { text: "", order: "" };
    if (key === "due_date") return day(r.due_date);
    if (key === "payment_date") {
      const st = payStatus(r);
      if (st === "partial") return { text: "Partial", order: "partial" };
      if (st === "paid") return r.payment_date ? day(r.payment_date) : { text: "Paid", order: "paid" };
      return r.toPay > 0 ? { text: "to pay", order: "to pay" } : { text: "", order: "" };
    }
    if (key === "amount") return money(r.amount);
    if (key === "paid") return money(r.paid > 0 ? r.paid : null);
    if (key === "remaining") return money(remainingOf(r) > 0.005 ? remainingOf(r) : null);
    if (key === "contract_value" || key === "balance_due") {
      const f = contractFigures(r);
      if (!f) return money(null);
      return money(key === "contract_value" ? f.value : f.balance, f.cur !== r.currency ? ` ${f.cur}` : "");
    }
    const text =
      key === "pa_signed"
        ? r.pa_signed ? "Yes" : "No"
        : key === "cup"
          ? (projectCupOf(r) ?? r.cup ?? "")
          : String(r[key] ?? "");
    return { text, order: text };
  }

  const matchesColumns = (r: IrInvoiceListRow, except?: string) =>
    Object.entries(columnFilters).every(
      ([key, allowed]) => key === except || allowed.has(filterCell(r, key as Col["key"]).text)
    );

  const filtered = searched.filter((r) => matchesColumns(r));

  /** Values offered by a column's autofilter: those left by all the other filters, as in Excel. */
  function columnValues(key: Col["key"]): string[] {
    const cells = searched.filter((r) => matchesColumns(r, key)).map((r) => filterCell(r, key));
    cells.sort((a, b) =>
      typeof a.order === "number" && typeof b.order === "number"
        ? a.order - b.order
        : String(a.order).localeCompare(String(b.order), undefined, { numeric: true })
    );
    return [...new Set(cells.map((c) => c.text))];
  }

  const columnFilterButton = (col: Col) => (
    <ColumnFilter
      label={col.label}
      values={() => columnValues(col.key)}
      selected={columnFilters[col.key] ?? null}
      onChange={(next) =>
        setColumnFilters((prev) => {
          const copy = { ...prev };
          if (next) copy[col.key] = next;
          else delete copy[col.key];
          return copy;
        })
      }
    />
  );

  async function exportExcel() {
    if (filtered.length === 0) return;
    setExporting(true);
    try {
      const XLSX = await import("xlsx");
      const exportRows = filtered.map((r) => ({
        IR: r.ir_number || "",
        Protocol: r.protocol || "",
        "Contract #": r.contract_number || "",
        Supplier: r.supplier || "",
        "Due date": r.due_date || "",
        "Paid": r.paid || "",
        "Remaining": remainingOf(r) || "",
        "Payment date": payText(r),
        "Payment note": r.payment_note || "",
        Currency: r.currency,
        Amount: r.amount,
        "PA signed": r.pa_signed ? "OK" : "",
        Project: r.project_code || "",
        "Budget line": r.budget_line || "",
        "CUP\\AID": projectCupOf(r) ?? r.cup ?? "",
        "Contract value": contractFigures(r)?.value ?? "",
        "Balance due": contractFigures(r)?.balance ?? "",
        Notes: r.notes || "",
      }));
      const ws = XLSX.utils.json_to_sheet(exportRows);
      ws["!cols"] = Object.keys(exportRows[0]).map((k) => ({ wch: Math.min(Math.max(k.length, 12), 40) }));
      const wb = XLSX.utils.book_new();
      XLSX.utils.book_append_sheet(wb, ws, "Invoices");
      XLSX.writeFile(wb, `PAS_invoices_${new Date().toISOString().slice(0, 10)}.xlsx`);
    } finally {
      setExporting(false);
    }
  }

  function sortArrow(col: SortBy) {
    if (sortBy !== col) return "";
    return sortDir === "asc" ? " ↑" : " ↓";
  }

  function renderCell(r: IrInvoiceListRow, col: Col) {
    const value = r[col.key as keyof IrInvoiceListRow];
    // Contract #: shown as a link to the contract record; the pencil switches to editing the number.
    if (col.key === "contract_number" && r.contractUuid && editingContract !== r.id) {
      return (
        <span style={{ display: "inline-flex", alignItems: "center", gap: 6 }}>
          <Link
            href={`/contracts/${r.contractUuid}`}
            title="Open contract"
            style={{ color: "var(--navy)", fontWeight: 600, textDecoration: "underline" }}
          >
            {(value as string) || "—"}
          </Link>
          <button
            type="button"
            title="Edit contract number"
            onClick={() => setEditingContract(r.id)}
            style={{ border: "none", background: "transparent", cursor: "pointer", color: "var(--ink-soft)", fontSize: 12 }}
          >
            ✎
          </button>
        </span>
      );
    }
    if (col.key === "contract_number") {
      return (
        <input
          autoFocus={editingContract === r.id}
          defaultValue={(value as string) ?? ""}
          onBlur={(e) => {
            saveField(r.id, col.key, e.target.value);
            setEditingContract(null);
          }}
          style={cellInputStyle}
          title={value && !r.contractUuid ? "No matching contract found" : undefined}
        />
      );
    }
    // Paid: total of the payments with a date (computed, edited in the invoice payments)
    if (col.key === "paid") {
      const st = payStatus(r);
      return (
        <span
          title={r.toPay > 0 ? `${formatMoney(r.toPay)} authorized, date still to enter` : "Total of the payments with a date"}
          style={{ fontWeight: 500, color: st === "partial" ? "var(--brick)" : undefined }}
        >
          {r.paid > 0 ? formatMoney(r.paid) : "—"}
        </span>
      );
    }
    // Remaining: invoice amount minus the paid total
    if (col.key === "remaining") {
      return (
        <span title="Invoice amount minus the paid total" style={{ fontWeight: 500 }}>
          {remainingOf(r) > 0.005 ? formatMoney(remainingOf(r)) : "—"}
        </span>
      );
    }
    // Payment date: read-only, comes from the invoice payments (detail page); "Partial" while only part is paid
    if (col.key === "payment_date") {
      const st = payStatus(r);
      return (
        <span
          title={st === "unpaid" && r.toPay > 0 ? "Payment authorized: enter its date in the invoice payments" : "From the invoice payments"}
          style={{ color: st === "partial" ? "var(--brick)" : undefined, fontWeight: st === "partial" ? 600 : undefined }}
        >
          {st === "paid" ? (r.payment_date ? new Date(r.payment_date).toLocaleDateString("en-GB") : "Paid") : st === "partial" ? payText(r) : r.toPay > 0 ? "to pay" : "—"}
        </span>
      );
    }
    if (col.key === "cup" && projectCupOf(r)) {
      return (
        <span title={`From Approved projects (project ${r.project_code})`} style={{ fontWeight: 500 }}>
          {projectCupOf(r)}
        </span>
      );
    }
    if (col.key === "contract_value" || col.key === "balance_due") {
      const f = contractFigures(r);
      if (!f) return <span style={{ color: "var(--ink-soft)" }}>—</span>;
      const v = col.key === "contract_value" ? f.value : f.balance;
      return (
        <span
          title={
            col.key === "contract_value"
              ? "Value of the linked contract"
              : "Contract value minus all invoices recorded for the contract"
          }
          style={{ color: col.key === "balance_due" && v < -0.005 ? "var(--brick)" : undefined, fontWeight: 500 }}
        >
          {formatMoney(v)}
          {f.cur !== r.currency ? ` ${f.cur}` : ""}
        </span>
      );
    }
    if (col.type === "checkbox") {
      return (
        <input
          type="checkbox"
          checked={!!value}
          onChange={(e) => saveField(r.id, col.key, String(e.target.checked))}
        />
      );
    }
    if (col.type === "date") {
      return (
        <input
          type="date"
          defaultValue={(value as string) ?? ""}
          onBlur={(e) => saveField(r.id, col.key, e.target.value)}
          style={cellInputStyle}
        />
      );
    }
    if (col.type === "number") {
      return (
        <MoneyInput
          defaultValue={value === null || value === undefined ? "" : (value as number)}
          onCommit={(v) => saveField(r.id, col.key, v)}
          style={{ ...cellInputStyle, minWidth: 110 }}
        />
      );
    }
    return (
      <input
        defaultValue={(value as string) ?? ""}
        onBlur={(e) => saveField(r.id, col.key, e.target.value)}
        style={cellInputStyle}
      />
    );
  }

  const totalAmount = filtered.reduce((s, r) => s + (r.currency === "EUR" ? r.amount : 0), 0);

  return (
    <div>
      <div
        style={{
          display: "flex",
          justifyContent: "space-between",
          alignItems: "center",
          marginBottom: 12,
          gap: 8,
          flexWrap: "wrap",
        }}
      >
        <div style={{ fontSize: 13, color: "var(--ink-soft)" }}>
          {`Invoices (${filtered.length}${filtered.length === rows.length ? "" : ` of ${rows.length}`}) · EUR total ${formatMoney(totalAmount)} (other currencies excluded)`}
          {Object.keys(columnFilters).length > 0 && (
            <button type="button" className="col-filter-reset" onClick={() => setColumnFilters({})}>
              Clear column filters
            </button>
          )}
        </div>
        <div style={{ display: "flex", gap: 8 }}>
          <Link href="/invoices/new" className="ghost">
            + New invoice
          </Link>
          <button type="button" className="export" onClick={exportExcel} disabled={filtered.length === 0 || exporting}>
            {exporting ? "Exporting…" : "Export Excel"}
          </button>
        </div>
      </div>

      <div style={{ display: "flex", gap: 8, marginBottom: 14, flexWrap: "wrap" }}>
        <input
          type="text"
          placeholder="Search by supplier, IR, protocol, contract, project, CUP\AID…"
          value={searchQuery}
          onChange={(e) => setSearchQuery(e.target.value)}
          style={{ maxWidth: 420 }}
        />
        <select
          value={paidFilter}
          onChange={(e) => setPaidFilter(e.target.value as PaidFilter)}
          style={{ width: "auto", minWidth: 150 }}
          title="Filter by payment"
        >
          <option value="all">All payments</option>
          <option value="unpaid">Unpaid</option>
          <option value="partial">Partly paid</option>
          <option value="paid">Paid</option>
        </select>
        <select
          value={paFilter}
          onChange={(e) => setPaFilter(e.target.value as PaFilter)}
          style={{ width: "auto", minWidth: 150 }}
          title="Filter by PA signed"
        >
          <option value="all">PA: all</option>
          <option value="signed">PA signed</option>
          <option value="unsigned">PA not signed</option>
        </select>
      </div>

      {filtered.length === 0 && <p className="empty">No invoices match.</p>}

      {rows.length > 0 && (
        <div className="table-wrap fit-screen">
          <table style={{ width: "max-content" }}>
            <thead>
              <tr>
                <th className="col-frozen" style={frozenStyle(0, W_LINK)}></th>
                {COLUMNS.slice(0, FROZEN_COLS).map((col, i) => (
                  <th
                    key={col.key}
                    className={[col.sort ? "sortable" : "", "col-frozen", i === 1 ? "col-frozen-edge" : ""]
                      .filter(Boolean)
                      .join(" ")}
                    style={{
                      textAlign: "left",
                      ...(i === 0 ? frozenStyle(W_LINK, W_IR) : frozenStyle(W_LINK + W_IR, W_SUPPLIER)),
                    }}
                    onClick={col.sort ? () => toggleSort(col.sort!) : undefined}
                  >
                    {col.label}
                    {col.sort ? sortArrow(col.sort) : ""}
                    {columnFilterButton(col)}
                  </th>
                ))}
                <th></th>
                <th></th>
                {COLUMNS.slice(FROZEN_COLS).map((col) => (
                  <th
                    key={col.key}
                    className={col.sort ? "sortable" : undefined}
                    style={{ textAlign: col.align === "right" ? "right" : "left" }}
                    onClick={col.sort ? () => toggleSort(col.sort!) : undefined}
                  >
                    {col.label}
                    {col.sort ? sortArrow(col.sort) : ""}
                    {columnFilterButton(col)}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {filtered.map((r) => (
                <tr key={r.id} id={`inv-${r.id}`}>
                  <td className="center col-frozen" style={frozenStyle(0, W_LINK)}>
                    <Link
                      href={`/invoices/${r.id}`}
                      title="Open the full record"
                      style={{ fontWeight: 600, color: "var(--navy)" }}
                    >
                      ↗
                    </Link>
                  </td>
                  {COLUMNS.slice(0, FROZEN_COLS).map((col, i) => (
                    <td
                      key={col.key}
                      className={["col-frozen", i === 1 ? "col-frozen-edge" : ""].filter(Boolean).join(" ")}
                      style={{
                        whiteSpace: "nowrap",
                        ...(i === 0 ? frozenStyle(W_LINK, W_IR) : frozenStyle(W_LINK + W_IR, W_SUPPLIER)),
                      }}
                    >
                      {renderCell(r, col)}
                    </td>
                  ))}
                  <td className="center" style={{ whiteSpace: "nowrap" }}>
                    {r.request_id && (
                      <Link
                        href={`/requests/${r.request_id}`}
                        title="Open IR request"
                        style={{ fontWeight: 600, color: "var(--navy)" }}
                      >
                        IR↗
                      </Link>
                    )}{" "}
                    {r.contractUuid && (
                      <Link
                        href={`/contracts/${r.contractUuid}`}
                        title="Open contract"
                        style={{ fontWeight: 600, color: "var(--navy)" }}
                      >
                        C↗
                      </Link>
                    )}
                  </td>
                  <td className="center">
                    <button
                      type="button"
                      onClick={() => removeRow(r.id)}
                      title="Delete invoice"
                      style={{
                        border: "none",
                        background: "transparent",
                        color: "var(--brick)",
                        cursor: "pointer",
                        fontSize: 13,
                      }}
                    >
                      ×
                    </button>
                  </td>
                  {COLUMNS.slice(FROZEN_COLS).map((col) => (
                    <td
                      key={col.key}
                      style={
                        col.align === "right"
                          ? { textAlign: "right", whiteSpace: "nowrap", minWidth: 120 }
                          : col.key === "currency"
                            ? { whiteSpace: "nowrap", width: 64, minWidth: 64, maxWidth: 64 }
                            : { whiteSpace: "nowrap", minWidth: col.width ?? 110 }
                      }
                    >
                      {renderCell(r, col)}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
