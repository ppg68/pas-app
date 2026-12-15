"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import { deleteRequest } from "@/lib/domain/workflow";
import { formatDateIT, formatMoney } from "@/lib/domain/contracts";
import ColumnFilter from "@/components/ColumnFilter";
import {
  procConfigFor,
  PAYMENT_ONLY_CATEGORIES,
  STAGE_LABELS,
  STAGE_TITLES,
  type ProcCode,
  type Stage,
} from "@/lib/domain/procedures";

function procLabel(r: { proc_code: ProcCode; payment_only?: boolean | null; pay_category?: string | null }): string {
  return r.payment_only
    ? `Payment only${r.pay_category ? ` — ${PAYMENT_ONLY_CATEGORIES[r.pay_category] ?? r.pay_category}` : ""}`
    : procConfigFor(r.proc_code).label;
}

export type RequestRow = {
  id: string;
  code: string;
  country: string;
  project_code: string;
  budget_line: string;
  description: string;
  estimated_price: number;
  currency: string;
  proc_code: ProcCode;
  payment_only?: boolean | null;
  pay_category?: string | null;
  derogation: boolean;
  derogation_reason: string | null;
  coordination_cost: boolean;
  cup_code: string | null;
  institutional_activity: boolean;
  occasional_collaborator: boolean;
  stage: Stage;
  archive_requested_at?: string | null;
  archive_done_at?: string | null;
  is_legacy?: boolean | null;
  folder_path: string | null;
  ir_number: string | null;
  protocol: string;
  created_at: string;
  initiatedByName: string;
  winnerSupplier: string;
  offersCount: number;
  awaitingMe: boolean;
};

/**
 * A closed IR made in the PAS is "awaiting archive" until its files are on the server (Administration closes the
 * procedure, then the script moves the files), then "archived". IRs imported from the old register have no files.
 */
type ArchiveState = "none" | "awaiting" | "archived";
function archiveState(r: Pick<RequestRow, "stage" | "archive_done_at" | "is_legacy">): ArchiveState {
  if (r.stage !== "completed") return "none";
  if (r.archive_done_at) return "archived";
  return r.is_legacy ? "none" : "awaiting";
}

function stageText(r: Pick<RequestRow, "stage" | "archive_done_at" | "is_legacy">): string {
  const a = archiveState(r);
  if (a === "archived") return "Closed · archived";
  if (a === "awaiting") return "Closed · awaiting archive";
  return STAGE_TITLES[r.stage];
}

type SortKey =
  | "created"
  | "code"
  | "protocol"
  | "description"
  | "project"
  | "procedure"
  | "supplier"
  | "amount"
  | "stage"
  | "initiator";
type SortDir = "asc" | "desc";

/** HQ codes start with the IR number ("790_C_3Q_…"); field-office codes don't. */
function irNumber(r: RequestRow): string {
  // numbering per office ("12/IT"); older requests: the number at the start of the HQ code
  return r.ir_number ?? (r.country === "IT" ? r.code.split("_")[0] : "");
}

const SORTERS: Record<SortKey, (a: RequestRow, b: RequestRow) => number> = {
  created: (a, b) => new Date(a.created_at).getTime() - new Date(b.created_at).getTime(),
  code: (a, b) => a.code.localeCompare(b.code, undefined, { numeric: true }),
  protocol: (a, b) => a.protocol.localeCompare(b.protocol, undefined, { numeric: true }),
  description: (a, b) => a.description.localeCompare(b.description),
  project: (a, b) => (a.project_code || "").localeCompare(b.project_code || ""),
  procedure: (a, b) => a.proc_code.localeCompare(b.proc_code),
  supplier: (a, b) => a.winnerSupplier.localeCompare(b.winnerSupplier),
  amount: (a, b) => (a.estimated_price || 0) - (b.estimated_price || 0),
  stage: (a, b) => STAGE_LABELS.indexOf(a.stage) - STAGE_LABELS.indexOf(b.stage),
  initiator: (a, b) => a.initiatedByName.localeCompare(b.initiatedByName),
};

type ColumnId = SortKey | "budget" | "cup" | "derog";

/** The text each column shows, which is what its autofilter lists and matches. */
const CELL_TEXT: Record<ColumnId, (r: RequestRow) => string> = {
  code: (r) => irNumber(r) || r.code,
  protocol: (r) => r.protocol || "",
  description: (r) => r.description || "",
  created: (r) => formatDateIT(r.created_at.slice(0, 10)),
  project: (r) => r.project_code || "",
  budget: (r) => r.budget_line || "",
  procedure: (r) => procLabel(r),
  supplier: (r) => r.winnerSupplier || "",
  amount: (r) => `${formatMoney(r.estimated_price)} ${r.currency}`,
  stage: stageText,
  initiator: (r) => r.initiatedByName || "",
  cup: (r) => r.cup_code || "",
  derog: (r) => (r.derogation ? "Yes" : "No"),
};

type ColumnFilters = Partial<Record<ColumnId, Set<string>>>;

function matchesFilters(r: RequestRow, filters: ColumnFilters, except?: ColumnId): boolean {
  return (Object.keys(filters) as ColumnId[]).every(
    (id) => id === except || filters[id]!.has(CELL_TEXT[id](r))
  );
}

const HEADERS: { key: SortKey | null; filter?: ColumnId; label: string; align?: "right" }[] = [
  { key: "code", label: "IR" },
  { key: "protocol", label: "Protocol" },
  { key: "description", label: "Description" },
  { key: "created", label: "Date" },
  { key: "project", label: "Project" },
  { key: null, filter: "budget", label: "Budget line" },
  { key: "procedure", label: "Procedure" },
  { key: "supplier", label: "Supplier" },
  { key: "amount", label: "Amount", align: "right" },
  { key: "stage", label: "Stage" },
  { key: "initiator", label: "Initiated by" },
  { key: null, filter: "cup", label: "CUP\\AID" },
  { key: null, filter: "derog", label: "Derog." },
];

// Frozen columns (stay in view while scrolling to the right): link, [delete], IR, Protocol, Description.
const W_LINK = 34;
const W_DELETE = 30;
const W_IR = 70;
const W_PROT = 110;
const W_DESC = 260;

function frozen(left: number, width: number): React.CSSProperties {
  return { left, width, minWidth: width, maxWidth: width };
}

export default function RequestsExplorer({
  requests: initialRequests,
  canDelete,
}: {
  requests: RequestRow[];
  canDelete: boolean;
}) {
  const [requests, setRequests] = useState(initialRequests);
  const [searchQuery, setSearchQuery] = useState("");
  const [sortKey, setSortKey] = useState<SortKey>("created");
  const [sortDir, setSortDir] = useState<SortDir>("desc");
  const [stageFilter, setStageFilter] = useState<Stage | "awaiting_archive" | "archived" | "all">("all");
  const [awaitingOnly, setAwaitingOnly] = useState(false);
  const [columnFilters, setColumnFilters] = useState<ColumnFilters>({});
  const [exporting, setExporting] = useState(false);

  async function handleDelete(r: RequestRow) {
    const ok = window.confirm(
      `Delete request "${r.code}"?

This permanently removes the request together with its offers, signatures, documents and history. This cannot be undone.`
    );
    if (!ok) return;
    const res = await deleteRequest(r.id);
    if (!res.ok) {
      window.alert(res.error ?? "Could not delete the request.");
      return;
    }
    setRequests((prev) => prev.filter((x) => x.id !== r.id));
  }

  function toggleSort(key: SortKey) {
    if (sortKey === key) setSortDir((d) => (d === "asc" ? "desc" : "asc"));
    else {
      setSortKey(key);
      setSortDir(key === "created" || key === "amount" ? "desc" : "asc");
    }
  }

  // rows left by the search box and the toolbar, before the column autofilters
  const searchedRequests = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    let list = requests.filter(
      (r) =>
        (stageFilter === "all" ||
          (stageFilter === "awaiting_archive"
            ? archiveState(r) === "awaiting"
            : stageFilter === "archived"
              ? archiveState(r) === "archived"
              : r.stage === stageFilter)) &&
        (!awaitingOnly || r.awaitingMe)
    );
    if (q) {
      list = list.filter((r) =>
        [
          r.code,
          r.protocol,
          r.project_code,
          r.description,
          r.budget_line,
          r.initiatedByName,
          r.cup_code,
          r.winnerSupplier,
        ].some((v) => (v || "").toLowerCase().includes(q))
      );
    }
    return list;
  }, [requests, searchQuery, stageFilter, awaitingOnly]);

  const filteredRequests = useMemo(() => {
    const dir = sortDir === "asc" ? 1 : -1;
    return searchedRequests
      .filter((r) => matchesFilters(r, columnFilters))
      .sort((a, b) => dir * SORTERS[sortKey](a, b));
  }, [searchedRequests, columnFilters, sortKey, sortDir]);

  /** Values offered by a column's autofilter: those left by all the other filters, as in Excel. */
  function columnValues(id: ColumnId): string[] {
    const rows = searchedRequests.filter((r) => matchesFilters(r, columnFilters, id));
    const sorter = id === "budget" || id === "cup" || id === "derog" ? null : SORTERS[id];
    if (sorter) rows.sort(sorter);
    const values = [...new Set(rows.map(CELL_TEXT[id]))];
    if (!sorter) values.sort((a, b) => a.localeCompare(b, undefined, { numeric: true }));
    return values;
  }

  function setColumnFilter(id: ColumnId, next: Set<string> | null) {
    setColumnFilters((prev) => {
      const copy = { ...prev };
      if (next) copy[id] = next;
      else delete copy[id];
      return copy;
    });
  }

  const hasColumnFilters = Object.keys(columnFilters).length > 0;

  const irLeft = W_LINK + (canDelete ? W_DELETE : 0);
  const protLeft = irLeft + W_IR;
  const descLeft = protLeft + W_PROT;

  async function exportExcel() {
    if (filteredRequests.length === 0) return;
    setExporting(true);
    try {
      const XLSX = await import("xlsx");
      const rows = filteredRequests.map((r) => {
        const c = { label: procLabel(r) };
        return {
          "IR Code": r.code,
          Protocol: r.protocol,
          "Country/Office": r.country,
          Project: r.project_code,
          "Budget line": r.budget_line,
          Description: r.description,
          "CUP\\AID": r.cup_code || "",
          "Estimated amount": r.estimated_price,
          Currency: r.currency,
          Procedure: c.label,
          Supplier: r.winnerSupplier,
          "Institutional activity": r.institutional_activity ? "x" : "",
          "Occasional collaborator": r.occasional_collaborator ? "x" : "",
          Derogation: r.derogation ? `Yes — ${r.derogation_reason ?? ""}` : "No",
          "Coordination cost": r.coordination_cost ? "Yes" : "No",
          Stage: stageText(r),
          "Initiated by": r.initiatedByName,
          "No. of offers": r.offersCount,
        };
      });
      const ws = XLSX.utils.json_to_sheet(rows);
      ws["!cols"] = Object.keys(rows[0]).map((k) => ({
        wch: Math.min(Math.max(k.length, 14), 45),
      }));
      const wb = XLSX.utils.book_new();
      XLSX.utils.book_append_sheet(wb, ws, "IR List");
      const stamp = new Date().toISOString().slice(0, 10);
      XLSX.writeFile(wb, `PAS_IR_list_${stamp}.xlsx`);
    } finally {
      setExporting(false);
    }
  }

  const arrow = (key: SortKey | null) =>
    key && sortKey === key ? (sortDir === "asc" ? " ↑" : " ↓") : "";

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
          {filteredRequests.length === requests.length
            ? `Requests (${requests.length})`
            : `Requests (${filteredRequests.length} of ${requests.length})`}
          {hasColumnFilters && (
            <button type="button" className="col-filter-reset" onClick={() => setColumnFilters({})}>
              Clear column filters
            </button>
          )}
        </div>
        <button type="button" className="export" onClick={exportExcel} disabled={filteredRequests.length === 0 || exporting}>
          {exporting ? "Exporting…" : "Export Excel"}
        </button>
      </div>

      {requests.length > 0 && (
        <div className="toolbar">
          <input
            type="text"
            placeholder="Search by IR code, project, supplier, or description…"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
          />
          <select value={stageFilter} onChange={(e) => setStageFilter(e.target.value as Stage | "awaiting_archive" | "archived" | "all")}>
            <option value="all">All stages</option>
            {STAGE_LABELS.map((s) => (
              <option key={s} value={s}>
                {STAGE_TITLES[s]}
              </option>
            ))}
            <option value="awaiting_archive">Closed · awaiting archive</option>
            <option value="archived">Closed · archived</option>
          </select>
          <label className="checkbox-row" style={{ whiteSpace: "nowrap" }}>
            <input type="checkbox" checked={awaitingOnly} onChange={(e) => setAwaitingOnly(e.target.checked)} />{" "}
            Awaiting my approval ({requests.filter((r) => r.awaitingMe).length})
          </label>
        </div>
      )}

      {requests.length === 0 && <p className="empty">No requests yet.</p>}

      {requests.length > 0 && filteredRequests.length === 0 && (
        <p className="empty">No requests match the filters.</p>
      )}

      {requests.length > 0 && (
        <div className="table-wrap fit-screen">
          <table style={{ width: "max-content" }}>
            <thead>
              <tr>
                <th className="col-frozen" style={frozen(0, W_LINK)}></th>
                {canDelete && <th className="col-frozen" style={frozen(W_LINK, W_DELETE)}></th>}
                {HEADERS.map((h, i) => (
                  <th
                    key={h.label}
                    className={
                      [h.key ? "sortable" : "", i < 3 ? "col-frozen" : "", i === 2 ? "col-frozen-edge" : ""]
                        .filter(Boolean)
                        .join(" ") || undefined
                    }
                    style={{
                      textAlign: h.align ?? "left",
                      ...(i === 0 ? frozen(irLeft, W_IR) : {}),
                      ...(i === 1 ? frozen(protLeft, W_PROT) : {}),
                      ...(i === 2 ? frozen(descLeft, W_DESC) : {}),
                    }}
                    onClick={h.key ? () => toggleSort(h.key!) : undefined}
                  >
                    {h.label}
                    {arrow(h.key)}
                    <ColumnFilter
                      label={h.label}
                      values={() => columnValues((h.filter ?? h.key)!)}
                      selected={columnFilters[(h.filter ?? h.key)!] ?? null}
                      onChange={(next) => setColumnFilter((h.filter ?? h.key)!, next)}
                    />
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {filteredRequests.map((r) => (
                <tr key={r.id}>
                  <td className="center col-frozen" style={frozen(0, W_LINK)}>
                    <Link
                      href={`/requests/${r.id}`}
                      title="Open request"
                      style={{ fontWeight: 600, color: "var(--navy)" }}
                    >
                      ↗
                    </Link>
                  </td>
                  {canDelete && (
                    <td className="center col-frozen" style={frozen(W_LINK, W_DELETE)}>
                      <button
                        type="button"
                        onClick={() => void handleDelete(r)}
                        title="Delete request"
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
                  )}
                  <td className="col-frozen" style={{ ...frozen(irLeft, W_IR), whiteSpace: "nowrap" }} title={r.code}>
                    {irNumber(r) || r.code}
                  </td>
                  <td
                    className="col-frozen"
                    style={{ ...frozen(protLeft, W_PROT), whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}
                    title={r.protocol || undefined}
                  >
                    {r.protocol}
                  </td>
                  <td className="col-frozen col-frozen-edge" style={frozen(descLeft, W_DESC)}>
                    {r.description}
                  </td>
                  <td style={{ whiteSpace: "nowrap" }}>{formatDateIT(r.created_at.slice(0, 10))}</td>
                  <td style={{ whiteSpace: "nowrap" }}>{r.project_code}</td>
                  <td style={{ whiteSpace: "nowrap" }}>{r.budget_line}</td>
                  <td style={{ whiteSpace: "nowrap" }}>{procLabel(r)}</td>
                  <td
                    style={{
                      whiteSpace: "nowrap",
                      maxWidth: 240,
                      overflow: "hidden",
                      textOverflow: "ellipsis",
                    }}
                    title={r.winnerSupplier || undefined}
                  >
                    {r.winnerSupplier}
                  </td>
                  <td style={{ textAlign: "right", whiteSpace: "nowrap" }}>
                    {formatMoney(r.estimated_price)} {r.currency}
                  </td>
                  <td>
                    <span className="stamp brand">{stageText(r)}</span>
                  </td>
                  <td style={{ whiteSpace: "nowrap" }}>{r.initiatedByName}</td>
                  <td style={{ whiteSpace: "nowrap" }}>{r.cup_code}</td>
                  <td className="center" title={r.derogation_reason ?? undefined}>
                    {r.derogation ? "✓" : ""}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
