"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import ColumnFilter from "@/components/ColumnFilter";
import MoneyInput from "@/components/MoneyInput";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  CONTRACT_STATUS_LABEL,
  CONTRACT_KIND_SUGGESTIONS,
  CONTRACT_UNITS,
  daysUntil,
  formatDateIT,
  formatMoney,
  type ContractRow,
  type ContractStatus,
} from "@/lib/domain/contracts";
import { updateContractField, updateWarnDays } from "@/app/(dashboard)/contracts/actions";

export type ContractListRow = ContractRow & {
  paid: number;
  tranchesCount: number;
  project_cup: string | null;
  alert: "overdue" | "soon" | null;
};

type SortBy = "default" | "status" | "subject" | "amount" | "deadline";
type SortDir = "asc" | "desc";
type FieldType = "readonly" | "text" | "select" | "date" | "number" | "checkbox";

const th: React.CSSProperties = { textAlign: "left" };
const thRight: React.CSSProperties = { textAlign: "right" };
const thCenter: React.CSSProperties = { textAlign: "center" };
const td: React.CSSProperties = { whiteSpace: "nowrap" };
const tdRight: React.CSSProperties = { textAlign: "right", whiteSpace: "nowrap" };
const tdCheck: React.CSSProperties = { textAlign: "center" };
const cellInputStyle: React.CSSProperties = { minWidth: 90 };

// Frozen columns: link, ID, Subject (they stay in view while scrolling to the right).
const W_LINK = 34;
const W_ID = 84;
const W_SUBJECT = 220;
const frozenStyle = (left: number, width: number): React.CSSProperties => ({
  left,
  width,
  minWidth: width,
  maxWidth: width,
});
const FROZEN_COLS = 2;

// Columns, in the same left-to-right order as the original "Elenco contratti"
// Google Sheet, so the shape is familiar even though this now scrolls.
// `type` drives which inline-editable control the cell renders as — every
// column here saves directly to the DB on blur/change, same as the sibling
// Geko Lite/RICO apps' inline-edit tables.
type Col = {
  key: string;
  label: string;
  sort?: SortBy;
  align?: "right" | "center";
  type: FieldType;
  width?: number;
  options?: string[];
};

const COLUMNS: Col[] = [
  { key: "legacy_id", label: "ID", type: "text", width: 70 },
  { key: "subject", label: "Subject", sort: "subject", type: "text", width: 170 },
  { key: "status", label: "Status", sort: "status", type: "select", options: ["in_corso", "concluso", "annullato"] },
  { key: "unit", label: "Unit", type: "select", options: CONTRACT_UNITS, width: 220 },
  { key: "role_title", label: "Role", type: "text" },
  { key: "activity", label: "Activity", type: "text", width: 180 },
  { key: "country", label: "Country", type: "text" },
  { key: "start_date", label: "Start", type: "date" },
  { key: "end_date", label: "End", sort: "deadline", type: "date" },
  { key: "contract_kind", label: "Contract type", type: "text" },
  { key: "amount", label: "Amount", sort: "amount", align: "right", type: "number" },
  { key: "paid", label: "Paid", align: "right", type: "readonly" },
  { key: "balance", label: "Balance", align: "right", type: "readonly" },
  { key: "project_code", label: "Project", type: "text" },
  { key: "project_cup", label: "CUP\\AID (from project)", type: "readonly" },
  { key: "ir_code", label: "IR", type: "text" },
  { key: "signed", label: "Signed", align: "center", type: "checkbox" },
  { key: "privacy", label: "Privacy", align: "center", type: "checkbox" },
  { key: "code_of_conduct", label: "Code of Conduct", align: "center", type: "checkbox" },
  { key: "psea_policy", label: "PSEA Policy", align: "center", type: "checkbox" },
  { key: "criminal_record_check", label: "Criminal record check", align: "center", type: "checkbox" },
  { key: "technical_requirements_check", label: "Technical requirements", align: "center", type: "checkbox" },
  { key: "labor_inspectorate_notice", label: "Labor inspectorate", align: "center", type: "checkbox" },
  { key: "public_body_authorization", label: "Public body authorization", align: "center", type: "checkbox" },
  { key: "referent", label: "Referent", type: "text" },
  { key: "notes", label: "Notes", type: "text", width: 220 },
  { key: "project_deadline", label: "Project deadline (from Approved projects)", type: "readonly" },
];

// eslint-disable-next-line @typescript-eslint/no-explicit-any
function cellValue(row: ContractListRow, key: string): any {
  return (row as unknown as Record<string, unknown>)[key];
}

/** What a column shows for a row: the text listed and matched by its autofilter, and how to order it. */
function filterCell(c: ContractListRow, col: Col): { text: string; order: string | number } {
  const money = (n: number) => ({ text: formatMoney(n), order: n });
  if (col.key === "amount") return { text: `${c.currency} ${formatMoney(c.amount)}`, order: c.amount };
  if (col.key === "paid") return money(c.paid);
  if (col.key === "balance") return money(c.amount - c.paid);
  const value = cellValue(c, col.key);
  if (col.type === "date" || col.key === "project_deadline") {
    return value ? { text: formatDateIT(value as string), order: value as string } : { text: "", order: "" };
  }
  let text: string;
  if (col.type === "checkbox") text = value ? "Yes" : c.compliance_na?.includes(col.key) ? "n/a" : "No";
  else if (col.key === "status") text = CONTRACT_STATUS_LABEL[c.status];
  else text = String(value ?? "");
  return { text, order: text };
}

/** Why a contract is flagged (null = no alert). Same rules that colour the row. */
function alertReason(c: ContractListRow): string | null {
  const d = daysUntil(c.end_date);
  if (c.status === "in_corso" && d !== null && d < 0) {
    return `Contract end date passed ${Math.abs(d)} day${Math.abs(d) === 1 ? "" : "s"} ago, still "In corso"`;
  }
  if (c.alert === "overdue") return "Project has ended and this contract still has payments pending";
  if (c.alert === "soon") return "Project ends soon and this contract still has payments pending";
  return null;
}

export default function ContractsExplorer({
  contracts,
  warnDays,
}: {
  contracts: ContractListRow[];
  warnDays: number;
}) {
  const router = useRouter();
  const [rows, setRows] = useState(contracts);
  const [warnInput, setWarnInput] = useState(String(warnDays));
  const [warnError, setWarnError] = useState<string | null>(null);
  const scrollRef = useRef<HTMLDivElement>(null);
  const hoveringRef = useRef(false);

  // Arrow keys, tied to mouse position rather than DOM focus — with editable
  // cells now in every row, focus constantly moves between inputs, so a
  // focus-based handler on the scroll container would be unreliable.
  useEffect(() => {
    function onKeyDown(e: KeyboardEvent) {
      if (!hoveringRef.current) return;
      const target = e.target as HTMLElement | null;
      if (target && ["INPUT", "SELECT", "TEXTAREA"].includes(target.tagName)) return;
      const el = scrollRef.current;
      if (!el || el.scrollWidth <= el.clientWidth) return;
      if (e.key === "ArrowRight") {
        el.scrollLeft += 60;
        e.preventDefault();
      } else if (e.key === "ArrowLeft") {
        el.scrollLeft -= 60;
        e.preventDefault();
      }
    }
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, []);

  const [searchQuery, setSearchQuery] = useState("");
  const [sortBy, setSortBy] = useState<SortBy>("default");
  const [sortDir, setSortDir] = useState<SortDir>("asc");
  const [statusFilter, setStatusFilter] = useState<"all" | ContractStatus>("in_corso");
  const [alertsOnly, setAlertsOnly] = useState(false);
  const [columnFilters, setColumnFilters] = useState<Record<string, Set<string>>>({});
  const [exporting, setExporting] = useState(false);

  function toggleSort(col: SortBy) {
    if (sortBy === col) {
      setSortDir((d) => (d === "asc" ? "desc" : "asc"));
    } else {
      setSortBy(col);
      setSortDir("asc");
    }
  }

  // Optimistic local save: update the row in state immediately, then persist.
  // The whitelist of what's actually writable lives server-side in
  // updateContractField — this just reflects the change back into the UI.
  function saveField(id: string, key: string, raw: string) {
    setRows((prev) =>
      prev.map((r) => {
        if (r.id !== id) return r;
        if (key === "amount") {
          const n = parseFloat(raw);
          return Number.isFinite(n) ? { ...r, amount: n } : r;
        }
        if (key === "status") return { ...r, status: raw as ContractStatus };
        return { ...r, [key]: raw || null } as ContractListRow;
      })
    );
    void updateContractField(id, key, raw);
  }

  function saveCheckbox(id: string, key: string, checked: boolean) {
    setRows((prev) => prev.map((r) => (r.id === id ? { ...r, [key]: checked } : r)));
    void updateContractField(id, key, String(checked));
  }

  // rows left by the search box and the toolbar, before the column autofilters
  const searched = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    let list = rows.filter((c) => statusFilter === "all" || c.status === statusFilter);
    if (alertsOnly) list = list.filter((c) => alertReason(c) !== null);
    if (q) {
      list = list.filter(
        (c) =>
          (c.subject || "").toLowerCase().includes(q) ||
          (c.project_code || "").toLowerCase().includes(q) ||
          (c.ir_code || "").toLowerCase().includes(q) ||
          (c.country || "").toLowerCase().includes(q) ||
          (c.legacy_id || "").toLowerCase().includes(q) ||
          (c.referent || "").toLowerCase().includes(q)
      );
    }

    const dir = sortDir === "asc" ? 1 : -1;
    if (alertsOnly && sortBy === "default") {
      // most urgent first: earliest end date on top
      list = [...list].sort((a, b) => (a.end_date || "9999").localeCompare(b.end_date || "9999"));
    } else if (sortBy === "status") {
      list = [...list].sort((a, b) => dir * a.status.localeCompare(b.status));
    } else if (sortBy === "subject") {
      list = [...list].sort((a, b) => dir * (a.subject || "").localeCompare(b.subject || ""));
    } else if (sortBy === "amount") {
      list = [...list].sort((a, b) => dir * ((a.amount || 0) - (b.amount || 0)));
    } else if (sortBy === "deadline") {
      list = [...list].sort((a, b) => {
        const da = a.end_date ? new Date(a.end_date).getTime() : Infinity;
        const db = b.end_date ? new Date(b.end_date).getTime() : Infinity;
        return dir * (da - db);
      });
    }
    return list;
  }, [rows, searchQuery, sortBy, sortDir, statusFilter, alertsOnly]);

  const matchesColumns = (c: ContractListRow, except?: string) =>
    COLUMNS.every(
      (col) => col.key === except || !columnFilters[col.key] || columnFilters[col.key].has(filterCell(c, col).text)
    );

  const filtered = searched.filter((c) => matchesColumns(c));
  const hasColumnFilters = Object.keys(columnFilters).length > 0;

  /** Values offered by a column's autofilter: those left by all the other filters, as in Excel. */
  function columnValues(col: Col): string[] {
    const cells = searched.filter((c) => matchesColumns(c, col.key)).map((c) => filterCell(c, col));
    cells.sort((a, b) =>
      typeof a.order === "number" && typeof b.order === "number"
        ? a.order - b.order
        : String(a.order).localeCompare(String(b.order), undefined, { numeric: true })
    );
    return [...new Set(cells.map((c) => c.text))];
  }

  function setColumnFilter(key: string, next: Set<string> | null) {
    setColumnFilters((prev) => {
      const copy = { ...prev };
      if (next) copy[key] = next;
      else delete copy[key];
      return copy;
    });
  }

  const alertCount = useMemo(
    () => rows.filter((c) => (statusFilter === "all" || c.status === statusFilter) && alertReason(c) !== null).length,
    [rows, statusFilter]
  );

  async function exportExcel() {
    if (filtered.length === 0) return;
    setExporting(true);
    try {
      const XLSX = await import("xlsx");
      const exportRows = filtered.map((c) => ({
        ID: c.legacy_id || "",
        Subject: c.subject,
        Status: CONTRACT_STATUS_LABEL[c.status],
        Unit: c.unit || "",
        Role: c.role_title || "",
        Activity: c.activity || "",
        Country: c.country || "",
        "Signed date": c.signed_date || "",
        Start: c.start_date || "",
        End: c.end_date || "",
        Currency: c.currency,
        Amount: c.amount,
        "Contract type": c.contract_kind || "",
        Paid: c.paid,
        Balance: c.amount - c.paid,
        Project: c.project_code || "",
        "CUP\\AID (project)": c.project_cup || "",
        IR: c.ir_code || "",
        "Payment terms": c.payment_terms || "",
        Signed: c.signed ? "x" : "",
        Privacy: c.privacy ? "x" : "",
        "Code of Conduct": c.code_of_conduct ? "x" : "",
        "PSEA Policy": c.psea_policy ? "x" : "",
        "Criminal record check": c.criminal_record_check ? "x" : c.compliance_na?.includes("criminal_record_check") ? "n/a" : "",
        "Technical requirements check": c.technical_requirements_check ? "x" : "",
        "Labor inspectorate notice": c.labor_inspectorate_notice ? "x" : c.compliance_na?.includes("labor_inspectorate_notice") ? "n/a" : "",
        "Public body authorization": c.public_body_authorization ? "x" : c.compliance_na?.includes("public_body_authorization") ? "n/a" : "",
        Referent: c.referent || "",
        Notes: c.notes || "",
        "Project deadline": c.project_deadline || "",
      }));
      const ws = XLSX.utils.json_to_sheet(exportRows);
      ws["!cols"] = Object.keys(exportRows[0]).map((k) => ({
        wch: Math.min(Math.max(k.length, 12), 40),
      }));
      const wb = XLSX.utils.book_new();
      XLSX.utils.book_append_sheet(wb, ws, "Contracts");
      const stamp = new Date().toISOString().slice(0, 10);
      XLSX.writeFile(wb, `PAS_contracts_${stamp}.xlsx`);
    } finally {
      setExporting(false);
    }
  }

  function sortArrow(col: SortBy) {
    if (sortBy !== col) return "";
    return sortDir === "asc" ? " ↑" : " ↓";
  }

  function renderCell(c: ContractListRow, col: Col) {
    const value = cellValue(c, col.key);

    if (col.type === "readonly") {
      if (col.key === "paid") return formatMoney(c.paid);
      if (col.key === "balance") return formatMoney(c.amount - c.paid);
      if (col.key === "project_deadline") {
        if (!c.project_deadline) return "—";
        return (
          <span
            title={
              c.alert === "overdue"
                ? "Project ended: contract still open with payments pending"
                : c.alert === "soon"
                  ? "Project ending soon: contract still open with payments pending"
                  : undefined
            }
            style={{
              color: c.alert === "overdue" ? "var(--brick)" : undefined,
              fontWeight: c.alert ? 600 : undefined,
            }}
          >
            {formatDateIT(c.project_deadline)}
            {c.alert === "overdue" && " ⚠ overdue"}
            {c.alert === "soon" && " ⚠ soon"}
          </span>
        );
      }
      return value ?? "—";
    }

    if (col.type === "checkbox") {
      // marked "not necessary" on the contract page: shown as n/a (change it from the contract page)
      if (!value && c.compliance_na?.includes(col.key)) {
        return (
          <span style={{ color: "var(--ink-soft)", fontSize: 12 }} title="Not necessary for this contract">
            n/a
          </span>
        );
      }
      return (
        <input
          type="checkbox"
          defaultChecked={Boolean(value)}
          onChange={(e) => saveCheckbox(c.id, col.key, e.target.checked)}
        />
      );
    }

    if (col.type === "select") {
      return (
        <select
          defaultValue={(value as string | null) ?? ""}
          onChange={(e) => saveField(c.id, col.key, e.target.value)}
          style={{ ...cellInputStyle, cursor: "pointer" }}
        >
          {col.key !== "status" && <option value=""></option>}
          {/* keep an old free-text value (historic variants) selectable until it is changed */}
          {col.key !== "status" && value && !(col.options ?? []).includes(value as string) && (
            <option value={value as string}>{value as string}</option>
          )}
          {(col.options ?? []).map((o) => (
            <option key={o} value={o}>
              {CONTRACT_STATUS_LABEL[o as ContractStatus] ?? o}
            </option>
          ))}
        </select>
      );
    }

    if (col.type === "date") {
      const overdue =
        col.key === "end_date" &&
        c.status === "in_corso" &&
        (() => {
          const d = daysUntil(c.end_date);
          return d !== null && d < 0;
        })();
      return (
        <input
          type="date"
          defaultValue={(value as string) ?? ""}
          onBlur={(e) => saveField(c.id, col.key, e.target.value)}
          style={{
            ...cellInputStyle,
            color: overdue ? "var(--brick)" : undefined,
            fontWeight: overdue ? 500 : undefined,
          }}
        />
      );
    }

    if (col.type === "number") {
      return (
        <div style={{ display: "flex", alignItems: "center", gap: 4, justifyContent: "flex-end" }}>
          <span style={{ color: "var(--ink-soft)" }}>{c.currency}</span>
          <MoneyInput
            defaultValue={value as number}
            onCommit={(v) => saveField(c.id, col.key, v)}
            style={{ ...cellInputStyle, minWidth: 100, width: 112 }}
          />
        </div>
      );
    }

    // text
    if (col.key === "contract_kind") {
      return (
        <>
          <input
            list="contract-kind-options"
            defaultValue={(value as string) ?? ""}
            onBlur={(e) => saveField(c.id, col.key, e.target.value)}
            style={cellInputStyle}
          />
          <datalist id="contract-kind-options">
            {CONTRACT_KIND_SUGGESTIONS.map((k) => (
              <option key={k} value={k} />
            ))}
          </datalist>
        </>
      );
    }
    return (
      <input
        defaultValue={(value as string) ?? ""}
        onBlur={(e) => saveField(c.id, col.key, e.target.value)}
        style={cellInputStyle}
      />
    );
  }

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
          {searchQuery || hasColumnFilters
            ? `Contracts (${filtered.length} of ${rows.length})`
            : `Contracts (${filtered.length})`}
          {hasColumnFilters && (
            <button type="button" className="col-filter-reset" onClick={() => setColumnFilters({})}>
              Clear column filters
            </button>
          )}
        </div>
        <button type="button" className="export" onClick={exportExcel} disabled={filtered.length === 0 || exporting}>
          {exporting ? "Exporting…" : "Export Excel"}
        </button>
      </div>

      <div className="toolbar" style={{ maxWidth: "none" }}>
        <input
          type="text"
          placeholder="Search by subject, project, IR, country, or referent…"
          value={searchQuery}
          onChange={(e) => setSearchQuery(e.target.value)}
        />
        <select value={statusFilter} onChange={(e) => setStatusFilter(e.target.value as "all" | ContractStatus)}>
          <option value="all">All statuses</option>
          <option value="in_corso">In corso</option>
          <option value="concluso">Concluso</option>
          <option value="annullato">Annullato</option>
        </select>
        <button
          type="button"
          className={alertsOnly ? "primary" : "ghost"}
          onClick={() => setAlertsOnly((v) => !v)}
          title="Show only contracts with an alert, most urgent first"
          style={{ whiteSpace: "nowrap" }}
        >
          ⚠ With alert ({alertCount})
        </button>
        <span
          style={{
            display: "inline-flex",
            alignItems: "center",
            gap: 6,
            fontSize: 12,
            fontWeight: 400,
            textTransform: "none",
            letterSpacing: 0,
            color: "var(--ink-soft)",
            whiteSpace: "nowrap",
          }}
          title="Number of days before the end of a project from which an open contract with payments pending is flagged (shared by everyone)."
        >
          Alert: project ends in
          <input
            type="number"
            min={0}
            max={730}
            value={warnInput}
            onChange={(e) => setWarnInput(e.target.value)}
            onBlur={async () => {
              if (warnInput === String(warnDays)) return;
              const res = await updateWarnDays(Number(warnInput));
              if (!res.ok) {
                setWarnError(res.error ?? "Could not save.");
                setWarnInput(String(warnDays));
                return;
              }
              setWarnError(null);
              router.refresh();
            }}
            onKeyDown={(e) => e.key === "Enter" && (e.target as HTMLInputElement).blur()}
            style={{ width: 56, padding: "4px 6px" }}
          />
          days
        </span>
        {warnError && <span style={{ color: "var(--brick)", fontSize: 12 }}>{warnError}</span>}
      </div>

      {filtered.length === 0 && <p className="empty">No contracts match.</p>}

      {filtered.length > 0 && (
        <p style={{ fontSize: 12, color: "var(--ink-soft)", marginBottom: 6 }}>
          Click a cell to edit it directly (saved automatically). Click the ↗ to open the full
          record (tranches, compliance checklist). Scroll, or hover the table and use ← → , to
          see more columns.
        </p>
      )}

      {rows.length > 0 && (
        <div
          ref={scrollRef}
          tabIndex={0}
          onMouseEnter={() => {
            hoveringRef.current = true;
          }}
          onMouseLeave={() => {
            hoveringRef.current = false;
          }}
          className="table-wrap fit-screen"
          style={{ outline: "none" }}
        >
          <table style={{ width: "max-content" }}>
            <thead>
              <tr>
                <th className="col-frozen" style={frozenStyle(0, W_LINK)}></th>
                {COLUMNS.map((col, i) => (
                  <th
                    key={col.key}
                    className={
                      [col.sort ? "sortable" : "", i < FROZEN_COLS ? "col-frozen" : "", i === 1 ? "col-frozen-edge" : ""]
                        .filter(Boolean)
                        .join(" ") || undefined
                    }
                    style={{
                      ...(col.key === "amount"
                        ? thCenter
                        : col.align === "right"
                          ? thRight
                          : col.align === "center"
                            ? thCenter
                            : th),
                      ...(i === 0 ? frozenStyle(W_LINK, W_ID) : i === 1 ? frozenStyle(W_LINK + W_ID, W_SUBJECT) : {}),
                    }}
                    onClick={col.sort ? () => toggleSort(col.sort!) : undefined}
                  >
                    {col.label}
                    {col.sort ? sortArrow(col.sort) : ""}
                    <ColumnFilter
                      label={col.label}
                      values={() => columnValues(col)}
                      selected={columnFilters[col.key] ?? null}
                      onChange={(next) => setColumnFilter(col.key, next)}
                    />
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {filtered.map((c) => {
                const dLeft = daysUntil(c.end_date);
                const overdue = (dLeft !== null && dLeft < 0 && c.status === "in_corso") || c.alert === "overdue";
                return (
                  <tr key={c.id} className={overdue ? "overdue" : undefined} title={alertReason(c) ?? undefined}>
                    <td className="center col-frozen" style={frozenStyle(0, W_LINK)}>
                      <Link
                        href={`/contracts/${c.id}`}
                        title="Open full record"
                        style={{ fontWeight: 600, color: "var(--navy)" }}
                      >
                        ↗
                      </Link>
                    </td>
                    {COLUMNS.map((col, i) => (
                      <td
                        key={col.key}
                        className={
                          [i < FROZEN_COLS ? "col-frozen" : "", i === 1 ? "col-frozen-edge" : ""]
                            .filter(Boolean)
                            .join(" ") || undefined
                        }
                        style={
                          i === 0
                            ? { ...td, ...frozenStyle(W_LINK, W_ID) }
                            : i === 1
                              ? { ...td, ...frozenStyle(W_LINK + W_ID, W_SUBJECT) }
                              : col.align === "right"
                                ? tdRight
                                : col.align === "center"
                                  ? tdCheck
                                  : { ...td, minWidth: col.width ?? 110 }
                        }
                      >
                        {renderCell(c, col)}
                      </td>
                    ))}
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
