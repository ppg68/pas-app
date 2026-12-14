"use client";

import { useState } from "react";
import Link from "next/link";
import ColumnFilter from "@/components/ColumnFilter";
import { KIND_LABEL, STATUS_LABEL, type ContractRequestRow } from "@/lib/domain/contractRequests";

export type ContractRequestListRow = Pick<
  ContractRequestRow,
  "id" | "number" | "kind" | "status" | "party_name" | "requester_name" | "amount" | "currency" | "start_date" | "end_date" | "contract_id"
> & {
  /** roles that still have to sign, comma separated */
  missing: string;
};

const periodText = (r: ContractRequestListRow) => `${r.start_date ?? "from signature"} → ${r.end_date ?? ""}`;
const amountText = (r: ContractRequestListRow) =>
  `${r.amount.toLocaleString("it-IT", { minimumFractionDigits: 2 })} ${r.currency}`;

type Column = {
  label: string;
  align?: "right";
  /** what the autofilter lists and matches */
  text: (r: ContractRequestListRow) => string;
  /** how the values are ordered in the autofilter (default: by text) */
  order?: (r: ContractRequestListRow) => string | number;
};

const COLUMNS: Column[] = [
  { label: "No.", text: (r) => String(r.number) },
  { label: "Party", text: (r) => r.party_name ?? "" },
  { label: "Type", text: (r) => KIND_LABEL[r.kind] },
  { label: "Period", text: periodText, order: (r) => r.start_date ?? "" },
  { label: "Amount", align: "right", text: amountText, order: (r) => r.amount },
  { label: "Requested by", text: (r) => r.requester_name ?? "" },
  { label: "Status", text: (r) => STATUS_LABEL[r.status] },
];

export default function ContractRequestsTable({ rows }: { rows: ContractRequestListRow[] }) {
  const [filters, setFilters] = useState<Record<string, Set<string>>>({});

  const matches = (r: ContractRequestListRow, except?: string) =>
    COLUMNS.every((c) => c.label === except || !filters[c.label] || filters[c.label].has(c.text(r)));

  const filtered = rows.filter((r) => matches(r));
  const hasFilters = Object.keys(filters).length > 0;

  /** Values offered by a column's autofilter: those left by all the other filters, as in Excel. */
  function values(col: Column): string[] {
    const order = col.order ?? col.text;
    const list = rows.filter((r) => matches(r, col.label));
    list.sort((a, b) => {
      const x = order(a);
      const y = order(b);
      return typeof x === "number" && typeof y === "number"
        ? x - y
        : String(x).localeCompare(String(y), undefined, { numeric: true });
    });
    return [...new Set(list.map(col.text))];
  }

  function setFilter(label: string, next: Set<string> | null) {
    setFilters((prev) => {
      const copy = { ...prev };
      if (next) copy[label] = next;
      else delete copy[label];
      return copy;
    });
  }

  return (
    <>
      {hasFilters && (
        <div style={{ fontSize: 13, color: "var(--ink-soft)", marginBottom: 8 }}>
          {`Requests (${filtered.length} of ${rows.length})`}
          <button type="button" className="col-filter-reset" onClick={() => setFilters({})}>
            Clear column filters
          </button>
        </div>
      )}
      <div className="table-wrap">
        <table>
          <thead>
            <tr>
              {COLUMNS.map((col) => (
                <th key={col.label} style={col.align ? { textAlign: col.align } : undefined}>
                  {col.label}
                  <ColumnFilter
                    label={col.label}
                    values={() => values(col)}
                    selected={filters[col.label] ?? null}
                    onChange={(next) => setFilter(col.label, next)}
                  />
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {filtered.map((r) => (
              <tr key={r.id}>
                <td>
                  <Link href={`/contract-requests/${r.id}`}>{r.number}</Link>
                </td>
                <td>{r.party_name}</td>
                <td>{KIND_LABEL[r.kind]}</td>
                <td>{periodText(r)}</td>
                <td className="value" style={{ textAlign: "right" }}>
                  {amountText(r)}
                </td>
                <td>{r.requester_name}</td>
                <td>
                  <span className={`stamp ${r.status === "pending" ? "warn" : r.status === "approved" ? "brand" : ""}`}>
                    {STATUS_LABEL[r.status]}
                  </span>
                  {r.status === "pending" && r.missing ? (
                    <span style={{ fontSize: 11, color: "var(--ink-soft)", marginLeft: 6 }}>waiting: {r.missing}</span>
                  ) : null}
                  {r.contract_id ? <span style={{ fontSize: 11, marginLeft: 6 }}>· in Contracts list</span> : null}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {filtered.length === 0 && <p className="empty">No requests match the filters.</p>}
    </>
  );
}
