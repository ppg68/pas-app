"use client";

import { useState } from "react";
import MoneyInput from "@/components/MoneyInput";
import SubmitButton from "@/components/SubmitButton";
import { createPaymentAuthorization } from "@/lib/domain/workflow";
import { ADVANCE_REASONS, ADVANCE_INVOICE_DAYS } from "@/lib/domain/advances";

export type PaInvoiceOption = {
  id: string;
  label: string;
  supplier: string | null;
  amount: number;
  currency: string;
};

/**
 * Payment authorization (form PR04.AA05) prepared by the Budget Holder / PM. The fixed data of the
 * request (IR number, project, budget line, procedure) is shown read-only; CAR / RAC approve it afterwards.
 */
export default function PaymentAuthorizationForm({
  requestId,
  fixed,
  invoices,
  winnerSupplier,
  offerValue,
  authorizedTotal,
  currency,
  defaultBankDescription,
  invoiceUploaded = false,
  valueLabel = "Winning offer",
}: {
  requestId: string;
  fixed: { ir: string; project: string; budgetLine: string; procedure: string; projectName?: string };
  invoices: PaInvoiceOption[];
  winnerSupplier: string | null;
  offerValue: number | null;
  authorizedTotal: number;
  currency: string;
  defaultBankDescription: string;
  /** country office: the invoice file is in folder 07 (there is no invoice record) */
  invoiceUploaded?: boolean;
  /** what offerValue is, when there are no offers */
  valueLabel?: string;
}) {
  // a single invoice on the request is the obvious one: preselected
  const only = invoices.length === 1 ? invoices[0] : null;
  const [invoiceIds, setInvoiceIds] = useState<string[]>(only ? [only.id] : []);
  const [beneficiary, setBeneficiary] = useState(only?.supplier ?? winnerSupplier ?? "");
  const [amount, setAmount] = useState(only ? String(only.amount) : "");
  // the payment is always in the currency of the IR (it is not a free field: it keeps the balance consistent)
  const cur = currency;
  const [balance, setBalance] = useState(
    only && offerValue != null
      ? String(Math.round((offerValue - authorizedTotal - only.amount) * 100) / 100)
      : ""
  );
  const [balanceTouched, setBalanceTouched] = useState(false);
  const [paymentType, setPaymentType] = useState("bank_transfer");
  const [isAdvance, setIsAdvance] = useState(false);
  const [advanceReason, setAdvanceReason] = useState("proforma");

  const fmt = (n: number) => n.toLocaleString("it-IT", { minimumFractionDigits: 2, maximumFractionDigits: 2 });

  function suggestedBalance(amountStr: string): string {
    const a = parseFloat(amountStr.replace(",", "."));
    if (offerValue == null || !Number.isFinite(a)) return "";
    return String(Math.round((offerValue - authorizedTotal - a) * 100) / 100);
  }

  function onAmount(v: string) {
    setAmount(v);
    if (!balanceTouched) setBalance(suggestedBalance(v));
  }

  function toggleInvoice(id: string) {
    const next = invoiceIds.includes(id) ? invoiceIds.filter((x) => x !== id) : [...invoiceIds, id];
    setInvoiceIds(next);
    const chosen = invoices.filter((i) => next.includes(i.id));
    if (chosen.length === 0) return;
    if (chosen[0].supplier) setBeneficiary(chosen[0].supplier);
    onAmount(String(Math.round(chosen.reduce((s, i) => s + i.amount, 0) * 100) / 100));
  }

  const rowStyle: React.CSSProperties = { display: "flex", gap: 10, alignItems: "flex-end" };

  return (
    <form
      action={createPaymentAuthorization.bind(null, requestId)}
      style={{ display: "flex", flexDirection: "column", gap: 12, marginTop: 12 }}
    >
      <div style={{ fontSize: 12, color: "var(--ink-soft)", lineHeight: 1.6 }}>
        IR <b>{fixed.ir}</b> · project <b>{fixed.project}</b> · budget line <b>{fixed.budgetLine}</b> · procedure{" "}
        <b>{fixed.procedure}</b>
        <br />
        {offerValue != null && (
          <>
            {valueLabel} <b>{fmt(offerValue)} {currency}</b> · already authorized{" "}
            <b>{fmt(authorizedTotal)} {currency}</b> · remaining{" "}
            <b>{fmt(offerValue - authorizedTotal)} {currency}</b>
          </>
        )}
      </div>

      {invoices.length === 0 && !invoiceUploaded && !isAdvance && (
        <div style={{ background: "#FDECEA", border: "0.5px solid #E5A8A0", borderRadius: 8, padding: 10, fontSize: 12, lineHeight: 1.5 }}>
          <b>No invoice registered for this request yet.</b> If the invoice is still to be received, tick{" "}
          <b>Advance payment</b> below, otherwise the authorization will be refused.
        </div>
      )}

      <div className="field" style={{ background: "#FFF8E6", border: "0.5px solid #E8D9A8", borderRadius: 8, padding: 10 }}>
        <label style={{ display: "flex", gap: 8, alignItems: "center", fontWeight: 600 }}>
          <input
            type="checkbox"
            name="is_advance"
            checked={isAdvance}
            onChange={(e) => setIsAdvance(e.target.checked)}
            style={{ width: "auto" }}
          />
          Advance payment — the invoice is not available yet
        </label>
        {isAdvance && (
          <div style={{ display: "flex", flexDirection: "column", gap: 8, marginTop: 8, fontSize: 12, lineHeight: 1.5 }}>
            <div style={{ color: "var(--ink-soft)" }}>
              Upload the proforma / quotation / order confirmation first (folder <b>03 Quotations received</b> or{" "}
              <b>06 Purchase order</b>). The invoice must be linked to the payment within{" "}
              <b>{ADVANCE_INVOICE_DAYS} days</b> of the authorization: you and the administration get a reminder.
            </div>
            <div style={rowStyle}>
              <div className="field" style={{ width: 260 }}>
                <label>Why is there no invoice yet?</label>
                <select name="advance_reason" value={advanceReason} onChange={(e) => setAdvanceReason(e.target.value)}>
                  {Object.entries(ADVANCE_REASONS).map(([k, v]) => (
                    <option key={k} value={k}>
                      {v}
                    </option>
                  ))}
                </select>
              </div>
              {advanceReason === "other" && (
                <div className="field" style={{ flex: 1 }}>
                  <label>Specify</label>
                  <input name="advance_reason_other" required />
                </div>
              )}
            </div>
          </div>
        )}
      </div>

      {invoices.length > 0 && !isAdvance && (
        <div className="field">
          <label>Invoices this payment refers to (optional — tick one or more: beneficiary and total are filled in)</label>
          {invoices.map((i) => (
            <label key={i.id} style={{ display: "flex", gap: 8, alignItems: "center", fontWeight: 400, margin: "3px 0" }}>
              <input
                type="checkbox"
                name="invoice_ids"
                value={i.id}
                checked={invoiceIds.includes(i.id)}
                onChange={() => toggleInvoice(i.id)}
                style={{ width: "auto" }}
              />
              {i.label}
            </label>
          ))}
        </div>
      )}

      <div className="field">
        <label>Description of the payment (advance, balance, activity, supply of…)</label>
        <input name="description" required placeholder="e.g. Balance — supply of …" />
      </div>

      <div className="field">
        <label>Description to be entered in the bank transfer (CUP\AID or project code)</label>
        <input name="bank_description" defaultValue={defaultBankDescription} />
      </div>

      <div style={rowStyle}>
        <div className="field" style={{ width: 200 }}>
          <label>Payment type</label>
          <select name="payment_type" value={paymentType} onChange={(e) => setPaymentType(e.target.value)}>
            <option value="bank_transfer">Bank transfer</option>
            <option value="cash">Cash</option>
            <option value="credit_card">Credit card</option>
            <option value="other">Other (specify)</option>
          </select>
        </div>
        {paymentType === "other" && (
          <div className="field" style={{ flex: 1 }}>
            <label>Specify</label>
            <input name="payment_type_other" required />
          </div>
        )}
      </div>

      <div className="field">
        <label>Name of payment beneficiary</label>
        <input name="beneficiary" required value={beneficiary} onChange={(e) => setBeneficiary(e.target.value)} />
      </div>

      <div className="field">
        <label>IBAN / details for payment (bank account, etc.)</label>
        <textarea name="payment_details" rows={2} />
      </div>

      <div style={rowStyle}>
        <div className="field" style={{ flex: 1 }}>
          <label>Amount to be paid</label>
          <MoneyInput name="amount" required value={amount} onValueChange={(v) => onAmount(v)} />
        </div>
        <div className="field" style={{ width: 90 }}>
          <label>Currency</label>
          <input name="currency" value={cur} readOnly tabIndex={-1} style={{ background: "#EEF0F3", color: "var(--ink-soft)" }} title="Currency of the IR" />
        </div>
        <div className="field" style={{ flex: 1 }}>
          <label>Balance still to be paid</label>
          <MoneyInput
            name="balance_after"
            value={balance}
            onValueChange={(v) => {
              // the field also reports on blur: only a real change stops the automatic calculation
              if (v === balance) return;
              setBalance(v);
              setBalanceTouched(true);
            }}
          />
        </div>
        <div className="field" style={{ flex: 1 }}>
          <label>Euro equivalent (InforEuro)</label>
          <MoneyInput name="euro_equivalent" />
        </div>
      </div>

      <SubmitButton style={{ width: "fit-content" }}>
        Submit for authorization
      </SubmitButton>
    </form>
  );
}
