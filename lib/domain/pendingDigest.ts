import { closersFor } from "./closers";
import { paymentSlots, slotSigned, type ProcCode, type Role } from "./procedures";

export type DigestRequest = {
  id: string;
  code: string;
  description: string;
  stage: string;
  proc_code: ProcCode;
  coordination_cost: boolean;
  pm_required: boolean;
  initiated_by: string | null;
  currency: string;
  winner_offer_id: string | null;
  increment_amount: number | null;
};

export type DigestInput = {
  /** open PAS requests: in the payment stage, or completed and not yet closed for archiving (no imported ones) */
  requests: DigestRequest[];
  authorizations: {
    id: string;
    request_id: string;
    status: string;
    amount: number;
    currency: string;
    euro_equivalent: number | null;
    beneficiary: string;
    prepared_by: string | null;
  }[];
  signatures: { payment_authorization_id: string; signer_role: string; signed_by: string | null }[];
  offers: { id: string; price: number }[];
  approvers: { request_id: string; user_id: string; signer_role: string }[];
  roles: { user_id: string; role: string }[];
  files: { request_id: string; doc_key: string }[];
};

export type DigestItem = { requestId: string; code: string; description: string; note: string };
export type Digest = { toApprove: DigestItem[]; toClose: DigestItem[]; residual: DigestItem[] };

const money = (n: number) => n.toLocaleString("it-IT", { minimumFractionDigits: 2, maximumFractionDigits: 2 });

/** What is still waiting, per person who has to act on it. */
export function buildDigests(input: DigestInput): Map<string, Digest> {
  const out = new Map<string, Digest>();
  const add = (userId: string, list: keyof Digest, item: DigestItem) => {
    let d = out.get(userId);
    if (!d) out.set(userId, (d = { toApprove: [], toClose: [], residual: [] }));
    d[list].push(item);
  };

  for (const r of input.requests) {
    const item = (note: string): DigestItem => ({ requestId: r.id, code: r.code, description: r.description, note });
    const designated = input.approvers.filter((a) => a.request_id === r.id);
    const pas = input.authorizations.filter((a) => a.request_id === r.id);

    if (r.stage === "completed") {
      const has = (k: string) => input.files.some((f) => f.request_id === r.id && f.doc_key === k);
      const missing = [has("07") ? "" : "invoice (07)", has("10") ? "" : "proof of payment (10)"].filter(Boolean);
      const note = missing.length ? `first upload: ${missing.join(" and ")}` : "files are there: press Close procedure and archive";
      for (const id of closersFor(designated, input.roles)) add(id, "toClose", item(note));
      continue;
    }
    if (r.stage !== "payment") continue;

    const pending = pas.filter((a) => a.status === "pending");
    for (const pa of pending) {
      const slots = paymentSlots({ procCode: r.proc_code, coordinationCost: r.coordination_cost, pmRequired: r.pm_required });
      const sigs = input.signatures.filter((s) => s.payment_authorization_id === pa.id);
      const open = slots.filter((sl) => !slotSigned(sl, sigs.map((s) => s.signer_role as Role)));
      // the PM signs first: until then nobody else is chased
      const pmSlot = open.find((sl) => sl.roles.includes("PM"));
      const signed = new Set(sigs.map((s) => s.signed_by));
      const targets = new Set<string>();
      for (const sl of pmSlot ? [pmSlot] : open) {
        const named = designated.filter((d) => sl.roles.includes(d.signer_role as Role)).map((d) => d.user_id);
        const ids = named.length ? named : input.roles.filter((h) => sl.roles.includes(h.role as Role)).map((h) => h.user_id);
        ids.forEach((id) => targets.add(id));
      }
      for (const id of targets) {
        if (id === pa.prepared_by || id === r.initiated_by || signed.has(id)) continue;
        add(id, "toApprove", item(`${money(pa.amount)} ${pa.currency} to ${pa.beneficiary}`));
      }
    }

    // partly authorized, nothing waiting: the request stays open until the winning offer is reached
    const authorized = pas.filter((a) => a.status === "authorized");
    const offer = input.offers.find((o) => o.id === r.winner_offer_id);
    if (pending.length === 0 && authorized.length > 0 && offer) {
      const target = offer.price + (r.increment_amount ?? 0);
      // same sum the database uses to close the request
      const total = authorized.reduce(
        (s, a) => s + (a.currency === r.currency ? a.amount : r.currency === "EUR" ? (a.euro_equivalent ?? 0) : 0),
        0
      );
      if (total < target - 0.005) {
        const note = `authorized ${money(total)} of ${money(target)} ${r.currency}, ${money(target - total)} left`;
        for (const id of closersFor(designated, input.roles)) add(id, "residual", item(note));
      }
    }
  }
  return out;
}
