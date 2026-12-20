"use client";

import { FUELS, aciPrice, fuelKey, fuelUnit, type FuelPriceRow } from "@/lib/domain/fuelPrices";
import ProjectInput from "@/components/requests/ProjectInput";
import { projectKey, type ProjectCodes } from "@/lib/domain/projectCups";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { createClient } from "@/lib/supabase/client";
import { guessFromPdf, type ReceiptGuess } from "@/lib/pdfAmount";
import { EXPENSE_ACCEPT, EXPENSE_BUCKET, EXPENSE_MAX_BYTES, isPdf, uploadExpenseFile } from "@/lib/expenseUpload";
import {
  SECTIONS,
  lineAmountEur,
  MIN_EXPENSE_DATE,
  money,
  rateFromEur,
  round2,
  type ExpenseFileRow,
  type ExpenseLineRow,
  type ExpenseSaveResult,
  type ExpenseReportRow,
  type ExpenseSection,
  type LineInput,
} from "@/lib/domain/expenses";

export type Holder = { id: string; full_name: string; email: string | null };
export type TripOption = {
  id: string;
  number: string;
  traveler_name: string;
  destination: string;
  start_date: string;
  end_date: string;
  project_title: string | null;
  internal_code: string | null;
  donor_code: string | null;
};

const row: React.CSSProperties = { display: "flex", gap: 12, flexWrap: "wrap" };
const col = (flex = 1, min = 160): React.CSSProperties => ({ flex, minWidth: min });
const cell: React.CSSProperties = { padding: "3px 4px", verticalAlign: "top" };
const inp: React.CSSProperties = { width: "100%", minWidth: 0 };
// currency and number fields: less side padding, so that all the characters are visible
const num: React.CSSProperties = { ...inp, padding: "8px 6px", textAlign: "right" };

/** A row of the form: the typed values plus its receipt (a file chosen now, or the one already saved). */
type Row = LineInput & {
  key: string;
  line_id?: string;
  file: File | null;
  existing: ExpenseFileRow | null;
  /** the quietanza (proof of payment) of the row */
  proof: File | null;
  existingProof: ExpenseFileRow | null;
};

const emptyLine = (section: ExpenseSection): Row => ({
  key: crypto.randomUUID(),
  file: null,
  existing: null,
  proof: null,
  existingProof: null,
  section,
  line_date: "",
  budget_line: "",
  location: "",
  motive: "",
  km: "",
  fuel_price: "",
  currency: "EUR",
  amount_orig: "",
  exchange_rate: "",
  paid_with_card: false,
});


// The "From / to" of a mileage row is stored in the one location text as "Milano – Roma" (or "Milano – Roma (A/R)").
const SEP = " – ";
function parsePlaces(loc: string): { from: string; to: string; ar: boolean } {
  const ar = /\(A\/R\)\s*$/i.test(loc);
  const base = loc.replace(/\s*\(A\/R\)\s*$/i, "");
  const m = /^(.*?)\s*–\s*(.*)$/.exec(base);
  return m ? { from: m[1], to: m[2], ar } : { from: base, to: "", ar };
}
const joinPlaces = (from: string, to: string, ar: boolean) => `${from}${to || ar ? SEP + to : ""}${ar ? " (A/R)" : ""}`;

/** "400" -> "400,00" once the person leaves the field; anything with more than 2 decimals is left as typed. */
function twoDecimals(v: string) {
  const t = v.trim().replace(",", ".");
  return /^\d+(\.\d{0,2})?$/.test(t) ? Number(t).toFixed(2).replace(".", ",") : v;
}

function fromRow(l: ExpenseLineRow, files: ExpenseFileRow[]): Row {
  const s = (n: number | null) => (n == null ? "" : String(n));
  return {
    key: l.id,
    line_id: l.id,
    file: null,
    existing: files.find((f) => f.line_id === l.id && f.kind !== "payment_proof") ?? null,
    proof: null,
    existingProof: files.find((f) => f.line_id === l.id && f.kind === "payment_proof") ?? null,
    section: l.section,
    line_date: l.line_date ?? "",
    budget_line: l.budget_line ?? "",
    location: l.location ?? "",
    motive: l.motive ?? "",
    km: s(l.km),
    fuel_price: s(l.fuel_price),
    currency: l.currency || "EUR",
    amount_orig: twoDecimals(s(l.amount_orig)),
    exchange_rate: s(l.exchange_rate),
    paid_with_card: l.paid_with_card ?? false,
  };
}

export default function ExpenseForm({
  action,
  defaults,
  defaultLines,
  defaultFiles,
  trips,
  fuelPrices = [],
  projectCodes = {},
  workerName,
  people,
  canFileForOthers = false,
  pms,
  racs,
  submitLabel,
}: {
  action: (formData: FormData) => Promise<ExpenseSaveResult>;
  defaults?: Partial<ExpenseReportRow>;
  defaultLines?: ExpenseLineRow[];
  defaultFiles?: ExpenseFileRow[];
  trips?: TripOption[];
  fuelPrices?: FuelPriceRow[];
  /** CUP\AID and donor code per project (Approved projects) */
  projectCodes?: Record<string, ProjectCodes>;
  workerName?: string;
  /** everybody registered in PAS: the choices for "report for another person" */
  people?: Holder[];
  /** the filer carries the flag (Logistics / Contracts) */
  canFileForOthers?: boolean;
  /** approver pickers, only when creating */
  pms?: Holder[];
  racs?: Holder[];
  submitLabel: string;
}) {
  const d = defaults ?? {};
  const [worker, setWorker] = useState(d.worker_name ?? workerName ?? "");
  const [workerId, setWorkerId] = useState(d.worker_id && d.worker_id !== d.requested_by ? d.worker_id : "");
  const [subject, setSubject] = useState(d.subject ?? "");
  const [donor, setDonor] = useState(d.donor_code ?? "");
  const [internal, setInternal] = useState(d.internal_code ?? "");
  const [cup, setCup] = useState(d.cup_code ?? "");
  // the project in Approved projects fills in the CUP\AID and the official donor code
  function changeInternal(v: string) {
    setInternal(v);
    const pc = projectCodes[projectKey(v)];
    if (pc) {
      setCup(pc.cup ?? "");
      setDonor(pc.donor ?? "");
    }
  }
  const known = !!projectCodes[projectKey(internal)];
  const [coordination, setCoordination] = useState(d.coordination ?? false);
  const [tripId, setTripId] = useState(d.trip_id ?? "");
  const [lines, setLines] = useState<Row[]>(() => (defaultLines ?? []).map((l) => fromRow(l, defaultFiles ?? [])));
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [fuel, setFuel] = useState(() => fuelKey(d.fuel) ?? "");
  const fk = fuelKey(fuel);

  // the ACI price follows the travel date and the fuel, unless the person typed a different one
  function changeFuel(next: string) {
    const nk = fuelKey(next);
    setFuel(next);
    setLines((ls) =>
      ls.map((l) =>
        l.section === "km" && (!l.fuel_price || l.fuel_price === aciPrice(fuelPrices, l.line_date, fk))
          ? { ...l, fuel_price: aciPrice(fuelPrices, l.line_date, nk) }
          : l
      )
    );
  }
  function changeKmDate(i: number, date: string) {
    setLines((ls) =>
      ls.map((l, k) =>
        k === i
          ? {
              ...l,
              line_date: date,
              fuel_price: !l.fuel_price || l.fuel_price === aciPrice(fuelPrices, l.line_date, fk) ? aciPrice(fuelPrices, date, fk) : l.fuel_price,
            }
          : l
      )
    );
  }

  function pickTrip(id: string) {
    setTripId(id);
    const t = (trips ?? []).find((x) => x.id === id);
    if (!t) return;
    setWorker(t.traveler_name);
    if (!subject) setSubject(`Trip ${t.number}: ${t.destination}`);
    if (!internal && t.internal_code) changeInternal(t.internal_code);
    if (!donor && t.donor_code) setDonor(t.donor_code);
  }

  const patch = (i: number, p: Partial<LineInput>) => setLines((ls) => ls.map((l, k) => (k === i ? { ...l, ...p } : l)));
  const remove = (i: number) => setLines((ls) => ls.filter((_, k) => k !== i));
  const totalAll = round2(lines.reduce((s, l) => s + lineAmountEur(l), 0));
  const totalCard = round2(lines.reduce((s, l) => s + (l.paid_with_card && l.section !== "km" ? lineAmountEur(l) : 0), 0));
  const total = round2(totalAll - totalCard);
  const patchRow = (i: number, p: Partial<Row>) => setLines((ls) => ls.map((l, k) => (k === i ? { ...l, ...p } : l)));


  // currency conversion: the InforEuro monthly rate of the receipt date fills the rate (the person can overwrite it)
  const [autoFx, setAutoFx] = useState<Record<string, string>>({});
  const [fxNote, setFxNote] = useState<Record<string, string>>({});
  // the euro amount typed by the person (bank statement): the rate is then worked out from the two amounts
  const [typedEur, setTypedEur] = useState<Record<string, string>>({});
  const forgetEur = (key: string) =>
    setTypedEur((t) => {
      const { [key]: _drop, ...rest } = t;
      return rest;
    });
  const eurRateNote = (rate: string, cur: string) =>
    rate ? `Rate from your euro amount: 1 EUR = ${rate} ${cur}` : "Enter both amounts: the rate is calculated";
  function changeEur(i: number, l: Row, value: string) {
    const rate = rateFromEur(l.amount_orig, value);
    if (value) setTypedEur((t) => ({ ...t, [l.key]: value }));
    else forgetEur(l.key);
    patch(i, { exchange_rate: rate });
    setFxNote((n) => ({ ...n, [l.key]: value ? eurRateNote(rate, l.currency) : "" }));
  }
  /** a new amount in the receipt currency: if the euro amount was typed it stays, and the rate follows */
  function amountPatch(l: Row, amount: string): Partial<LineInput> {
    const eur = typedEur[l.key];
    if (eur === undefined) return { amount_orig: amount };
    const rate = rateFromEur(amount, eur);
    setFxNote((n) => ({ ...n, [l.key]: eurRateNote(rate, l.currency) }));
    return { amount_orig: amount, exchange_rate: rate };
  }

  async function fillRate(key: string, currency: string, date: string, force = false) {
    const cur = currency.trim().toUpperCase();
    if (cur === "EUR" || !/^[A-Z]{3}$/.test(cur) || !date) return;
    const l = lines.find((x) => x.key === key);
    // an automatic rate never overwrites a rate or a euro amount the person typed
    if (!force && typedEur[key] !== undefined) return;
    if (!force && l?.exchange_rate && l.exchange_rate !== autoFx[key]) return;
    try {
      const res = await fetch(`/api/inforeuro?currency=${cur}&date=${date}`);
      const j = (await res.json()) as { rate?: number; year?: number; month?: number; error?: string };
      if (!res.ok || j.rate == null) {
        setFxNote((n) => ({ ...n, [key]: j.error ?? "Could not get the InforEuro rate. Type it." }));
        return;
      }
      const rate = String(j.rate);
      setAutoFx((a) => ({ ...a, [key]: rate }));
      setLines((ls) => ls.map((x) => (x.key === key ? { ...x, exchange_rate: rate } : x)));
      setFxNote((n) => ({ ...n, [key]: `InforEuro ${String(j.month).padStart(2, "0")}/${j.year}: 1 EUR = ${rate} ${cur}` }));
    } catch {
      setFxNote((n) => ({ ...n, [key]: "Could not get the InforEuro rate. Type it." }));
    }
  }


  // amount / currency / date read from the text of the receipt PDF: shown as a suggestion, applied only on confirmation
  const [guess, setGuess] = useState<Record<string, ReceiptGuess | "reading">>({});
  async function onReceiptFile(i: number, key: string, file: File | null) {
    patchRow(i, { file });
    if (!file) {
      setGuess((g) => {
        const { [key]: _drop, ...rest } = g;
        return rest;
      });
      return;
    }
    setGuess((g) => ({ ...g, [key]: "reading" }));
    const r = await guessFromPdf(file);
    setGuess((g) => ({ ...g, [key]: r }));
  }
  function applyGuess(i: number, key: string) {
    const g = guess[key];
    const l = lines[i];
    if (!g || g === "reading" || !l) return;
    const cur = g.currency ?? ((l.currency || "EUR").toUpperCase());
    const date = g.date ?? l.line_date;
    patch(i, {
      ...(g.amount != null ? amountPatch(l, twoDecimals(String(g.amount))) : {}),
      ...(g.currency ? { currency: g.currency } : {}),
      ...(g.date ? { line_date: g.date } : {}),
    });
    if (cur !== "EUR" && typedEur[l.key] === undefined) void fillRate(l.key, cur, date, true);
    setGuess((x) => {
      const { [key]: _drop, ...rest } = x;
      return rest;
    });
  }

  // km from the road distance between the two places (OpenStreetMap + OSRM, through /api/distance)
  const [autoKm, setAutoKm] = useState<Record<string, string>>({});
  const [kmNote, setKmNote] = useState<Record<string, string>>({});
  async function calcKm(i: number, force = false) {
    const l = lines[i];
    if (!l || l.section !== "km") return;
    const { from, to, ar } = parsePlaces(l.location);
    if (!from.trim() || !to.trim()) return;
    // an automatic calculation never overwrites a number the person typed
    if (!force && l.km && l.km !== autoKm[l.key]) return;
    setKmNote((n) => ({ ...n, [l.key]: "Calculating the distance…" }));
    try {
      const res = await fetch(`/api/distance?from=${encodeURIComponent(from.trim())}&to=${encodeURIComponent(to.trim())}`);
      const j = (await res.json()) as { km?: number; from?: string; to?: string; error?: string };
      if (!res.ok || j.km == null) {
        setKmNote((n) => ({ ...n, [l.key]: j.error ?? "Could not calculate the distance. Type the km." }));
        return;
      }
      const km = String(ar ? j.km * 2 : j.km);
      setAutoKm((a) => ({ ...a, [l.key]: km }));
      patchRow(i, { km });
      const short = (x?: string) => (x ?? "").split(",").slice(0, 2).join(",").trim();
      setKmNote((n) => ({ ...n, [l.key]: `${short(j.from)} → ${short(j.to)}: ${j.km} km${ar ? " × 2 (round trip)" : ""}` }));
    } catch {
      setKmNote((n) => ({ ...n, [l.key]: "Could not calculate the distance. Type the km." }));
    }
  }

  async function onSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (busy) return;
    setError(null);
    // every row but the mileage ones needs its receipt
    for (let i = 0; i < lines.length; i++) {
      const l = lines[i];
      if (l.section !== "km" && !l.file && !l.existing) {
        setError(`Row ${i + 1}: attach the receipt (mileage rows need none).`);
        return;
      }
      for (const f of [l.file, l.proof]) {
        if (f && !isPdf(f)) {
          setError(`Row ${i + 1}: ${f.name} is not a PDF. Only PDF files are accepted.`);
          return;
        }
        if (f && f.size > EXPENSE_MAX_BYTES) {
          setError(`Row ${i + 1}: ${f.name} is larger than 20 MB.`);
          return;
        }
      }
    }
    setBusy(true);
    try {
      const res = await action(new FormData(e.currentTarget));
      if (res.error || !res.id || !res.lineIds) {
        setError(res.error ?? "Could not save the report.");
        setBusy(false);
        return;
      }
      const supabase = createClient();
      const {
        data: { user },
      } = await supabase.auth.getUser();
      // receipts replaced or belonging to removed rows
      const keepIds = new Set([...lines.filter((l) => l.existing).map((l) => l.existing!.id), ...lines.filter((l) => l.existingProof).map((l) => l.existingProof!.id)]);
      const drop = (defaultFiles ?? []).filter((f) => f.line_id && !keepIds.has(f.id));
      const problems: string[] = [];
      for (let i = 0; i < lines.length; i++) {
        const l = lines[i];
        if (!l.file) continue;
        const msg = await uploadExpenseFile(supabase, res.id, res.lineIds[i], l.budget_line, l.file, user?.id);
        if (msg) problems.push(`Row ${i + 1}: ${msg}`);
        else {
          const old = l.existing;
          if (old && !drop.some((f) => f.id === old.id)) drop.push(old);
        }
      }
      // the quietanza of each row, uploaded the same way; a new one replaces the old one
      for (let i = 0; i < lines.length; i++) {
        const l = lines[i];
        if (!l.proof) continue;
        const msg = await uploadExpenseFile(supabase, res.id, res.lineIds[i], l.budget_line, l.proof, user?.id, "payment_proof");
        if (msg) problems.push(`Row ${i + 1} (payment proof): ${msg}`);
        else {
          const old = l.existingProof;
          if (old && !drop.some((f) => f.id === old.id)) drop.push(old);
        }
      }
      for (const f of drop) {
        const { error: dErr } = await supabase.from("expense_files").delete().eq("id", f.id);
        if (!dErr) await supabase.storage.from(EXPENSE_BUCKET).remove([f.storage_path]);
      }
      if (problems.length > 0) {
        // the report is saved: the missing receipts can be added from the report page
        window.alert(`The report was saved, but some receipts could not be uploaded:\n${problems.join("\n")}\nAttach them again with Edit report.`);
      }
      router.push(defaultLines ? `/expenses/${res.id}` : `/expenses/${res.id}?new=1`);
      router.refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not save the report.");
      setBusy(false);
    }
  }

  return (
    <form onSubmit={(e) => void onSubmit(e)} className="card" style={{ display: "flex", flexDirection: "column", gap: 14 }}>
      <input type="hidden" name="lines_json" value={JSON.stringify(lines.map(({ key: _k, file: _f, existing: _e, proof: _p, existingProof: _ep, ...rest }) => rest))} />
      <input type="hidden" name="trip_id" value={tripId} />

      <h2 style={{ fontSize: "1rem", borderBottom: "1px solid var(--line)", paddingBottom: 4 }}>Report</h2>
      {trips && trips.length > 0 && (
        <div className="field">
          <label>Related trip (optional: fills in the data below)</label>
          <select value={tripId} onChange={(e) => pickTrip(e.target.value)}>
            <option value="">— none —</option>
            {trips.map((t) => (
              <option key={t.id} value={t.id}>
                {t.number} · {t.traveler_name} · {t.destination} ({t.start_date})
              </option>
            ))}
          </select>
        </div>
      )}
      <div style={row}>
        <div className="field" style={col(1, 220)}>
          <label>Surname and name of the worker *</label>
          {canFileForOthers && (
            <label className="checkbox-row" style={{ marginBottom: 4 }}>
              <input
                type="checkbox"
                checked={workerId !== ""}
                onChange={(e) => {
                  if (!e.target.checked) {
                    setWorkerId("");
                    setWorker(workerName ?? "");
                  } else {
                    setWorkerId((people ?? [])[0]?.id ?? "");
                    setWorker((people ?? [])[0]?.full_name ?? "");
                  }
                }}
              />{" "}
              I am filing this report for another person
            </label>
          )}
          {canFileForOthers && workerId !== "" ? (
            <>
              <select
                value={workerId}
                onChange={(e) => {
                  setWorkerId(e.target.value);
                  setWorker((people ?? []).find((p) => p.id === e.target.value)?.full_name ?? "");
                }}
              >
                {(people ?? []).map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.full_name}
                  </option>
                ))}
              </select>
              <input type="hidden" name="worker_name" value={worker} />
              <input type="hidden" name="worker_id" value={workerId} />
            </>
          ) : (
            <input name="worker_name" value={worker} onChange={(e) => setWorker(e.target.value)} required />
          )}
        </div>
        <div className="field" style={col(2, 220)}>
          <label>Object of the expenses *</label>
          <input name="subject" value={subject} onChange={(e) => setSubject(e.target.value)} required />
        </div>
      </div>
      <label className="checkbox-row">
        <input type="checkbox" name="coordination" checked={coordination} onChange={(e) => setCoordination(e.target.checked)} /> All the expenses are on the coordination (the budget line is then optional)
      </label>
      <div style={row}>
        <div className="field" style={col()}>
          <label>Internal project code *</label>
          <ProjectInput name="internal_code" value={internal} onChange={(e) => changeInternal(e.target.value)} required />
        </div>
        <div className="field" style={col()}>
          <label>Official donor project code{known ? " (from Approved projects)" : ""}</label>
          <input name="donor_code" value={donor} onChange={(e) => setDonor(e.target.value)} readOnly={known && !!donor} />
        </div>
        <div className="field" style={col()}>
          <label>CUP\AID{known ? " (from Approved projects)" : ""}</label>
          <input name="cup_code" value={cup} onChange={(e) => setCup(e.target.value)} readOnly={known && !!cup} />
        </div>
      </div>

      {SECTIONS.map((sec) => {
        const idx = lines.map((l, i) => [l, i] as const).filter(([l]) => l.section === sec.key);
        const sub = round2(idx.reduce((s, [l]) => s + lineAmountEur(l), 0));
        const isKm = sec.key === "km";
        return (
          <div key={sec.key} style={{ display: "flex", flexDirection: "column", gap: 8 }}>
            <h2 style={{ fontSize: "1rem", marginTop: 8, borderBottom: "1px solid var(--line)", paddingBottom: 4 }}>
              {sec.title}
              {sec.account && <span style={{ float: "right", fontWeight: 400, color: "var(--ink-soft)" }}>{sec.account}</span>}
            </h2>
            {isKm && (
              <div style={row}>
                <div className="field" style={col()}>
                  <label>Make and model of the car</label>
                  <input name="car_model" defaultValue={d.car_model ?? ""} />
                </div>
                <div className="field" style={col()}>
                  <label>Fuel used</label>
                  <select name="fuel" value={fuel} onChange={(e) => changeFuel(e.target.value)}>
                    <option value="">— choose —</option>
                    {FUELS.map((x) => (
                      <option key={x.key} value={x.key}>
                        {x.label}
                      </option>
                    ))}
                    {fuel && !fk && <option value={fuel}>{fuel}</option>}
                  </select>
                </div>
              </div>
            )}
            <p className="subtitle" style={{ margin: 0 }}>
              {sec.hint}.{" "}
              {isKm
                ? "The km are calculated from the road distance between the two cities you enter (you can correct them). The ACI cost is the national average price of the week of the travel date, for the fuel used (per litre; per kg for methane; per kWh for electricity): it is filled in automatically once you choose the fuel and the date."
                : "For another currency enter the 3-letter code (USD, MZN, ...): the InforEuro monthly rate of the month of the receipt is filled in and converted to euro (foreign units per 1 EUR); you can overwrite it. If you know the euro amount (e.g. from the bank statement), type it in the € column: the rate is calculated from the two amounts."}
            </p>
            {isKm && (
              <details style={{ fontSize: "0.85rem", color: "var(--ink-soft)" }}>
                <summary style={{ cursor: "pointer" }}>If the price is empty or you want to check it on the ACI site</summary>
                <ol style={{ margin: "6px 0 0 18px", padding: 0 }}>
                  <li>
                    Open{" "}
                    <a href="https://www.aci.it/i-servizi/servizi-online/costi-chilometrici.html" target="_blank" rel="noreferrer">
                      ACI - Costi chilometrici
                    </a>{" "}
                    (go to the service; register and log in if asked).
                  </li>
                  <li>Open &quot;Prezzo carburanti&quot; and the PDF of the fuel prices.</li>
                  <li>Find the date of the week of the trip and read the price of the fuel used (e.g. 06/03/2023 petrol 1,853).</li>
                  <li>Type it in the &quot;ACI € / litre&quot; field (€ / kg for methane, € / kWh for electricity), with the dot or the comma.</li>
                </ol>
              </details>
            )}
            {idx.length > 0 && (
              <div style={{ overflowX: "auto" }}>
                <table style={{ width: "100%", minWidth: 1500, borderCollapse: "collapse", fontSize: "0.85rem" }}>
                  <thead>
                    <tr style={{ textAlign: "left" }}>
                      <th style={cell}>Date</th>
                      <th style={cell}></th>
                      <th style={cell}>Budget line{coordination ? "" : " *"}</th>
                      <th style={cell}>{isKm ? "From / to" : "Location"}</th>
                      <th style={cell}>Purpose</th>
                      {isKm ? (
                        <>
                          <th style={cell}>km</th>
                          <th style={cell}>ACI € / {fuelUnit(fk)}</th>
                        </>
                      ) : (
                        <>
                          <th style={cell}>Curr.</th>
                          <th style={cell}>Amount</th>
                          <th style={cell}>Rate</th>
                        </>
                      )}
                      <th style={{ ...cell, textAlign: "right" }}>€</th>
                      <th style={cell}>{isKm ? "" : "Receipt"}</th>
                      <th style={cell}>{isKm ? "" : "Payment proof (quietanza)"}</th>
                      <th style={cell}>{isKm ? "" : "Oikos card"}</th>
                      <th style={cell}></th>
                    </tr>
                  </thead>
                  <tbody>
                    {idx.map(([l, i], k) => (
                      <tr key={l.key}>
                        <td style={cell}>
                          <input type="date" min={MIN_EXPENSE_DATE} style={inp} value={l.line_date} onChange={(e) => {
                            if (isKm) changeKmDate(i, e.target.value);
                            else {
                              patch(i, { line_date: e.target.value });
                              void fillRate(l.key, l.currency, e.target.value);
                            }
                          }} />
                        </td>
                        <td style={{ ...cell, width: 30 }}>
                          {k > 0 && (
                            <button
                              type="button"
                              className="ghost"
                              title="copy budget line, location and motive from the row above"
                              onClick={() => {
                                const prev = idx[k - 1][0];
                                patch(i, { budget_line: prev.budget_line, location: prev.location, motive: prev.motive });
                              }}
                            >
                              ↑
                            </button>
                          )}
                        </td>
                        <td style={{ ...cell, width: 80 }}>
                          <input style={inp} value={l.budget_line} required={!coordination} onChange={(e) => patch(i, { budget_line: e.target.value })} />
                        </td>
                        <td style={isKm ? { ...cell, width: 220, minWidth: 220, maxWidth: 220 } : { ...cell, minWidth: 180 }}>
                          {isKm ? (
                            (() => {
                              const pl = parsePlaces(l.location);
                              return (
                                <div style={{ display: "flex", flexDirection: "column", gap: 3 }}>
                                  <input
                                    style={inp}
                                    placeholder="From (city)"
                                    value={pl.from}
                                    onChange={(e) => patch(i, { location: joinPlaces(e.target.value, pl.to, pl.ar) })}
                                    onBlur={() => void calcKm(i)}
                                  />
                                  <input
                                    style={inp}
                                    placeholder="To (city)"
                                    value={pl.to}
                                    onChange={(e) => patch(i, { location: joinPlaces(pl.from, e.target.value, pl.ar) })}
                                    onBlur={() => void calcKm(i)}
                                  />
                                  <label className="checkbox-row" style={{ fontSize: "0.8rem" }}>
                                    <input
                                      type="checkbox"
                                      checked={pl.ar}
                                      onChange={(e) => {
                                        patch(i, { location: joinPlaces(pl.from, pl.to, e.target.checked) });
                                        // the km follow: round trip doubles the one-way distance
                                        const one = autoKm[l.key] && l.km === autoKm[l.key] ? Number(l.km) / (pl.ar ? 2 : 1) : null;
                                        if (one) {
                                          const km = String(e.target.checked ? one * 2 : one);
                                          setAutoKm((a) => ({ ...a, [l.key]: km }));
                                          patch(i, { km });
                                        }
                                      }}
                                    />{" "}
                                    Round trip (A/R)
                                  </label>
                                  <button type="button" className="ghost" style={{ padding: "2px 8px", fontSize: "0.8rem" }} onClick={() => void calcKm(i, true)} title="Calculate the km from the two places">
                                    Calculate km
                                  </button>
                                  {kmNote[l.key] && <span style={{ fontSize: 11, color: "var(--ink-soft)", overflowWrap: "anywhere" }}>{kmNote[l.key]}</span>}
                                </div>
                              );
                            })()
                          ) : (
                            <input style={inp} value={l.location} onChange={(e) => patch(i, { location: e.target.value })} />
                          )}
                        </td>
                        <td style={{ ...cell, minWidth: 220 }}>
                          <input style={inp} value={l.motive} onChange={(e) => patch(i, { motive: e.target.value })} />
                        </td>
                        {isKm ? (
                          <>
                            <td style={{ ...cell, width: 70 }}>
                              <input style={inp} inputMode="decimal" value={l.km} onChange={(e) => patch(i, { km: e.target.value })} />
                            </td>
                            <td style={{ ...cell, width: 80 }}>
                              <input style={inp} inputMode="decimal" value={l.fuel_price} onChange={(e) => patch(i, { fuel_price: e.target.value })} />
                            </td>
                          </>
                        ) : (
                          <>
                            <td style={{ ...cell, width: 76, minWidth: 76 }}>
                              <input
                                style={{ ...num, textAlign: "center" }}
                                value={l.currency}
                                maxLength={3}
                                onChange={(e) => {
                                  const currency = e.target.value.toUpperCase();
                                  // the rate of the previous currency is no longer valid (unless it comes from a typed euro amount)
                                  patch(i, { currency, ...(typedEur[l.key] === undefined ? { exchange_rate: "" } : {}) });
                                }}
                                onBlur={() => void fillRate(l.key, l.currency, l.line_date)}
                              />
                            </td>
                            <td style={{ ...cell, width: 140, minWidth: 140 }}>
                              <input style={num} inputMode="decimal" value={l.amount_orig} onChange={(e) => patch(i, amountPatch(l, e.target.value))} onBlur={() => patch(i, { amount_orig: twoDecimals(l.amount_orig) })} />
                            </td>
                            <td style={{ ...cell, width: 140, minWidth: 140 }}>
                              <input
                                style={num}
                                inputMode="decimal"
                                value={l.exchange_rate}
                                disabled={(l.currency || "EUR").toUpperCase() === "EUR"}
                                title="You can type a different rate (e.g. the one of the bank or of the receipt)"
                                onChange={(e) => {
                                  forgetEur(l.key);
                                  patch(i, { exchange_rate: e.target.value });
                                  setFxNote((n) => ({ ...n, [l.key]: "Rate typed by you (1 EUR = " + (e.target.value || "?") + " " + (l.currency || "") + ")" }));
                                }}
                              />
                              {(l.currency || "EUR").toUpperCase() !== "EUR" && (
                                <>
                                  <button type="button" className="ghost" style={{ padding: "1px 6px", fontSize: "0.75rem", marginTop: 2 }} onClick={() => { forgetEur(l.key); void fillRate(l.key, l.currency, l.line_date, true); }} title="Get the InforEuro rate of the month of the receipt">
                                    InforEuro
                                  </button>
                                  {fxNote[l.key] && <div style={{ fontSize: 11, color: "var(--ink-soft)", minWidth: 120 }}>{fxNote[l.key]}</div>}
                                </>
                              )}
                            </td>
                          </>
                        )}
                        {!isKm && (l.currency || "EUR").toUpperCase() !== "EUR" ? (
                          <td style={{ ...cell, width: 130, minWidth: 130 }}>
                            <input
                              style={num}
                              inputMode="decimal"
                              aria-label={`Euro amount of row ${i + 1}`}
                              title="You can type the euro amount (e.g. from the bank statement): the rate is calculated"
                              value={typedEur[l.key] ?? (lineAmountEur(l) ? twoDecimals(lineAmountEur(l).toFixed(2)) : "")}
                              onChange={(e) => changeEur(i, l, e.target.value)}
                              onBlur={() => {
                                const eur = typedEur[l.key];
                                if (eur !== undefined) setTypedEur((t) => ({ ...t, [l.key]: twoDecimals(eur) }));
                              }}
                            />
                          </td>
                        ) : (
                          <td style={{ ...cell, textAlign: "right", whiteSpace: "nowrap", paddingTop: 9 }}>{money(lineAmountEur(l))}</td>
                        )}
                        <td style={{ ...cell, width: 170, minWidth: 170 }}>
                          {!isKm && (
                            <div style={{ display: "flex", flexDirection: "column", gap: 2 }}>
                              {l.existing && !l.file && <span style={{ fontSize: "0.78rem", wordBreak: "break-all" }}>{l.existing.file_name}</span>}
                              <input
                                type="file"
                                accept={EXPENSE_ACCEPT}
                                aria-label={`Receipt of row ${i + 1}`}
                                style={{ fontSize: "0.75rem", maxWidth: 170 }}
                                onChange={(ev) => void onReceiptFile(i, l.key, ev.target.files?.[0] ?? null)}
                              />
                              {(() => {
                                const g = guess[l.key];
                                if (!g) return null;
                                if (g === "reading") return <span style={{ fontSize: 11, color: "var(--ink-soft)" }}>Reading the PDF…</span>;
                                if (g.noText || (g.amount == null && !g.date))
                                  return <span style={{ fontSize: 11, color: "var(--ink-soft)" }}>No amount found in this PDF (a scan?): type it.</span>;
                                return (
                                  <div style={{ fontSize: 11, border: "1px dashed var(--line)", borderRadius: 6, padding: "4px 6px", display: "flex", flexDirection: "column", gap: 3 }}>
                                    <span>
                                      Found:{" "}
                                      <b>
                                        {g.amount != null ? `${money(g.amount)} ${g.currency ?? ""}` : "no amount"}
                                      </b>
                                      {g.date ? ` · ${g.date.split("-").reverse().join("/")}` : ""}
                                    </span>
                                    <span style={{ display: "flex", gap: 6 }}>
                                      <button type="button" className="primary" style={{ padding: "1px 8px", fontSize: "0.75rem" }} onClick={() => applyGuess(i, l.key)}>
                                        Use
                                      </button>
                                      <button type="button" className="ghost" style={{ padding: "1px 8px", fontSize: "0.75rem" }} onClick={() => setGuess((x) => { const { [l.key]: _d, ...rest } = x; return rest; })}>
                                        Ignore
                                      </button>
                                    </span>
                                  </div>
                                );
                              })()}
                            </div>
                          )}
                        </td>
                        <td style={{ ...cell, width: 170, minWidth: 170 }}>
                          {!isKm && (
                            <div style={{ display: "flex", flexDirection: "column", gap: 2 }}>
                              {l.existingProof && !l.proof && <span style={{ fontSize: "0.78rem", wordBreak: "break-all" }}>{l.existingProof.file_name}</span>}
                              <input
                                type="file"
                                accept={EXPENSE_ACCEPT}
                                aria-label={`Payment proof of row ${i + 1}`}
                                style={{ fontSize: "0.75rem", maxWidth: 170 }}
                                onChange={(ev) => patchRow(i, { proof: ev.target.files?.[0] ?? null })}
                              />
                            </div>
                          )}
                        </td>
                        <td style={{ ...cell, width: 60, textAlign: "center", paddingTop: 9 }}>
                          {!isKm && (
                            <input
                              type="checkbox"
                              checked={l.paid_with_card}
                              title="Paid with the Oikos credit card: not reimbursed"
                              aria-label={`Row ${i + 1} paid with the Oikos credit card`}
                              onChange={(e) => patch(i, { paid_with_card: e.target.checked })}
                            />
                          )}
                        </td>
                        <td style={cell}>
                          <button type="button" className="ghost danger" onClick={() => remove(i)} title="Remove the row">
                            ×
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
            <div style={{ display: "flex", gap: 12, alignItems: "center", justifyContent: "space-between" }}>
              <button type="button" className="ghost" onClick={() => setLines((ls) => [...ls, emptyLine(sec.key)])}>
                + Add a row
              </button>
              <b>Total: € {money(sub)}</b>
            </div>
          </div>
        );
      })}

      <div style={{ borderTop: "2px solid var(--ink)", paddingTop: 8, textAlign: "right", fontSize: "1.05rem", display: "flex", flexDirection: "column", gap: 4 }}>
        <span>TOTAL: € {money(totalAll)}</span>
        <span>TOTAL PAID WITH OIKOS CREDIT CARD: € {money(totalCard)}</span>
        <b>TOTAL to be reimbursed: € {money(total)}</b>
      </div>

      <div className="field">
        <label>Notes</label>
        <textarea name="notes" rows={2} style={{ resize: "vertical" }} defaultValue={d.notes ?? ""} />
      </div>
      <p className="subtitle" style={{ margin: 0 }}>
        Attach the receipt of every row (mileage rows need none) and, if you have it, the payment proof (quietanza), as PDF files. Tick &quot;Oikos card&quot; on the rows paid with the company credit card: they stay in the report but are not reimbursed: the approvers can open them from the report.
      </p>

      {pms && racs && (
        <>
          <h2 style={{ fontSize: "1rem", marginTop: 8, borderBottom: "1px solid var(--line)", paddingBottom: 4 }}>Approval</h2>
          <p className="subtitle" style={{ margin: 0 }}>
            If you have a superior, choose them: they approve first. The RAC or CAR always approves last and checks that everything is
            in order. If you choose no superior, the report goes straight to the RAC or CAR. Then the administration records it in Callisto.
          </p>
          <div style={row}>
            <div className="field" style={col()}>
              <label>Superior (optional)</label>
              <select name="approver_PM" defaultValue="">
                <option value="">— no superior —</option>
                {pms.map((h) => (
                  <option key={h.id} value={h.id}>
                    {h.full_name}
                  </option>
                ))}
              </select>
            </div>
            <div className="field" style={col()}>
              <label>RAC / CAR *</label>
              <select name="approver_RAC" required defaultValue="">
                <option value="" disabled>
                  Choose…
                </option>
                {racs.map((h) => (
                  <option key={h.id} value={h.id}>
                    {h.full_name}
                  </option>
                ))}
              </select>
            </div>
          </div>
        </>
      )}

      {error && <div className="banner error">{error}</div>}
      <button type="submit" className="primary" style={{ width: "fit-content", marginTop: 6 }} disabled={busy} aria-busy={busy}>
        {busy ? "Saving…" : submitLabel}
      </button>
    </form>
  );
}
