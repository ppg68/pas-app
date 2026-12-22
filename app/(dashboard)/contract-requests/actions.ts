"use server";

import { redirect } from "next/navigation";
import { headers } from "next/headers";
import { after } from "next/server";
import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";
import { sendEmail, escapeHtml } from "@/lib/notify";
import {
  buildContractBlocks,
  type ContractBlock,
  type ContractRequestRow,
  type ContractType,
  type RequestKind,
  type SchedaData,
} from "@/lib/domain/contractRequests";

// redirect() throws internally: used to bring a readable message back to the page (same pattern as workflow.ts).
function fail(path: string, message: string): never {
  redirect(`${path}${path.includes("?") ? "&" : "?"}error=${encodeURIComponent(message)}`);
}

/** Returned to the form on a validation error: the message plus everything the user typed. */
export type FormState = { error: string; values: Record<string, string> } | null;

function draft(f: FormData): Record<string, string> {
  const v: Record<string, string> = {};
  for (const [k, val] of f.entries()) if (typeof val === "string" && !k.startsWith("$ACTION")) v[k] = val;
  return v;
}

const str = (f: FormData, k: string) => String(f.get(k) || "").trim();
const opt = (f: FormData, k: string) => str(f, k) || null;

type Holder = { id: string; full_name: string; email: string | null };

async function holders(supabase: Awaited<ReturnType<typeof createClient>>, role: "PM" | "RAC" | "CAR" | "CONTRACTS" | "DG") {
  const { data } = await supabase.rpc("contract_role_holders", { r: role });
  return (data ?? []) as Holder[];
}

/** Second approver: anyone holding the RAC or the CAR role. */
async function racOrCar(supabase: Awaited<ReturnType<typeof createClient>>) {
  const [racs, cars] = await Promise.all([holders(supabase, "RAC"), holders(supabase, "CAR")]);
  const seen = new Set<string>();
  return [...racs, ...cars].filter((h) => !seen.has(h.id) && seen.add(h.id)).sort((a, b) => a.full_name.localeCompare(b.full_name));
}

async function baseUrl() {
  const h = await headers();
  const host = h.get("x-forwarded-host") ?? h.get("host");
  const proto = h.get("x-forwarded-proto") ?? "https";
  return host ? `${proto}://${host}` : "";
}

/** Reads the scheda fields from the form (same field names for create and edit). */
function parseScheda(f: FormData, kind: RequestKind) {
  const amount = parseFloat(str(f, "amount"));
  const data: SchedaData = {
    capacity: str(f, "capacity") || undefined,
    party_art: (str(f, "party_art") as SchedaData["party_art"]) || undefined,
    lang: (str(f, "lang") === "en" ? "en" : "it") as SchedaData["lang"],
    other_reimb: str(f, "other_reimb") || undefined,
    flights_count: str(f, "flights_count") || undefined,
    flights_route: str(f, "flights_route") || undefined,
    flights_max: str(f, "flights_max") || undefined,
    flight_bl: str(f, "flight_bl") || undefined,
    visa_bl: str(f, "visa_bl") || undefined,
    insurance: str(f, "insurance") as SchedaData["insurance"],
    insurance_bl: str(f, "insurance_bl") || undefined,
    equipment: str(f, "equipment") || undefined,
    public_employee: str(f, "public_employee") as SchedaData["public_employee"],
    tdr: f.get("tdr") === "on",
    signing_date: str(f, "signing_date") || undefined,
    other_projects: str(f, "other_projects") || undefined,
  };
  // no start date entered = the contract starts at signature
  const startOnSignature = f.get("start_on_signature") === "on" || !str(f, "start_date");
  return {
    amount,
    fields: {
      kind,
      ir_code: opt(f, "ir_code"),
      proc_type: opt(f, "proc_type"),
      party_name: str(f, "party_name"),
      party_short: opt(f, "party_short"),
      nationality: opt(f, "nationality"),
      address: opt(f, "address"),
      tax_code: opt(f, "tax_code"),
      vat_number: opt(f, "vat_number"),
      email: opt(f, "email"),
      pec: opt(f, "pec"),
      legal_rep: opt(f, "legal_rep"),
      legal_rep_role: opt(f, "legal_rep_role"),
      contact_person: opt(f, "contact_person"),
      contact_email: opt(f, "contact_email"),
      contact_email_admin: opt(f, "contact_email_admin"),
      contract_type: (str(f, "contract_type") === "occasional" ? "occasional" : "consultancy_vat") as ContractType,
      start_on_signature: startOnSignature,
      start_date: startOnSignature ? null : opt(f, "start_date"),
      end_date: opt(f, "end_date"),
      project_title: opt(f, "project_title"),
      donor_code: opt(f, "donor_code"),
      internal_code: opt(f, "internal_code"),
      budget_line: opt(f, "budget_line"),
      role_title: opt(f, "role_title"),
      staff_like: f.get("staff_like") === "on",
      activities: opt(f, "activities"),
      objective: opt(f, "objective"),
      minors: f.get("minors") === "on",
      work_place: opt(f, "work_place"),
      amount,
      currency: str(f, "currency") || "EUR",
      fee_mode: (str(f, "fee_mode") === "daily" ? "daily" : "total") as "daily" | "total",
      fee_note: opt(f, "fee_note"),
      payment_terms: opt(f, "payment_terms"),
      data,
    },
  };
}

function validate(kind: RequestKind, p: ReturnType<typeof parseScheda>): string | null {
  const f = p.fields;
  if (!f.party_name) return (kind === "company" ? "Enter the name of the company or organisation." : "Enter the name and surname.");
  if (!Number.isFinite(p.amount) || p.amount <= 0) return ("Enter the contract amount.");
  if (!f.activities) return ("Describe the activities to be carried out.");
  if (!f.end_date) return ("Enter the end date.");
  if (f.start_date && f.end_date && f.end_date < f.start_date) return ("The end date is before the start date.");
  if (!f.address) return (kind === "company" ? "Enter the registered office of the company." : "Enter the residence.");
  if (!f.tax_code && !f.vat_number) return ("Enter the tax code (C.F.) or the VAT number (P.IVA): at least one is required.");
  if (kind === "company" && !f.legal_rep) return ("Enter the legal representative of the company.");
  if (kind === "company" ? !f.contact_person || !f.contact_email : !f.email) {
    return kind === "company" ? "Enter the supplier contact person and email." : "Enter the supplier email.";
  }
  if (!f.ir_code && !f.staff_like) {
    return "Enter the IR number. If there is no IR, tick \"No IR: consultancy similar to STAFF\" (the only exception).";
  }
  if (!f.project_title) return ("Enter the project title.");
  if (!f.internal_code) return ("Enter the internal code.");
  if (!f.payment_terms) return ("Enter the payment terms.");
  return null;
}

export async function createContractRequest(kind: RequestKind, _prev: FormState, formData: FormData): Promise<FormState> {
  const path = `/contract-requests/new`;
  const back = `${path}?kind=${kind}`;
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) fail(back, "Session expired, please log in again.");

  const parsed = parseScheda(formData, kind);
  const bad = (error: string): FormState => ({ error, values: draft(formData) });
  const invalid = validate(kind, parsed);
  if (invalid) return bad(invalid);

  const [pms, racs] = await Promise.all([holders(supabase, "PM"), racOrCar(supabase)]);
  // The requester is the PM of the project: filing the request is already the PM's sign-off,
  // so only the RAC / CAR approval is asked.
  const requesterIsPm = pms.some((h) => h.id === user.id);
  const pmId = str(formData, "approver_PM");
  const racId = str(formData, "approver_RAC");
  if (!racId || (!requesterIsPm && !pmId)) {
    return bad(requesterIsPm ? "Choose the RAC or CAR who will approve." : "Choose the PM / Programme Manager and the RAC or CAR who will approve.");
  }
  if (pmId === user.id && !requesterIsPm) return bad("You cannot approve your own request.");
  if (racId === user.id) return bad("You cannot approve your own request.");

  const pm = requesterIsPm ? null : pms.find((h) => h.id === pmId);
  const rac = racs.find((h) => h.id === racId);
  if ((!requesterIsPm && !pm) || !rac) return bad("The chosen approver no longer holds the role. Choose again.");

  const { data: profile } = await supabase.from("profiles").select("full_name, email").eq("id", user.id).maybeSingle();

  const { data: inserted, error } = await supabase
    .from("contract_requests")
    .insert({
      ...parsed.fields,
      requested_by: user.id,
      requester_name: profile?.full_name ?? user.email ?? "",
      requester_email: profile?.email ?? user.email ?? null,
    })
    .select("id, number")
    .single();
  if (error || !inserted) return bad(error?.message ?? "Could not save the request.");

  const approvalRows = [
    ...(pm ? [{ request_id: inserted.id, signer_role: "PM" as const, user_id: pm.id, user_name: pm.full_name }] : []),
    { request_id: inserted.id, signer_role: "RAC" as const, user_id: rac!.id, user_name: rac!.full_name },
  ];
  const { error: apErr } = await supabase.from("contract_approvals").insert(approvalRows);
  if (apErr) {
    await supabase.from("contract_requests").delete().eq("id", inserted.id);
    return bad(apErr.message);
  }

  await notifyApprovers(inserted.id, inserted.number, profile?.full_name ?? "A colleague", parsed.fields.party_name, pm ? [pm, rac!] : [rac!]);
  revalidatePath("/contract-requests");
  redirect(`/contract-requests?created=${encodeURIComponent(inserted.number)}`);
}

async function notifyApprovers(id: string, number: string, requester: string, party: string, list: Holder[]) {
  const link = `${await baseUrl()}/contract-requests/${id}`;
  // sent after the response, so a slow SMTP server never delays or breaks saving the request
  after(async () => {
    try {
      for (const h of list) {
        if (!h.email) continue;
        const res = await sendEmail({
          to: h.email,
          subject: `Contract request ${number}: your approval is needed`,
          html: `<p>Hello ${escapeHtml(h.full_name)},</p>
<p><b>${escapeHtml(requester)}</b> asks to activate a contract with <b>${escapeHtml(party)}</b> (${escapeHtml(number)}). Your approval is needed.</p>
${link ? `<p><a href="${link}">Open the request in PAS</a></p>` : ""}`,
        });
        console.log(`[contract-requests] approval email ${number} -> ${h.email}: ${res.ok ? "sent" : res.error}`);
      }
    } catch (e) {
      console.error("[contract-requests] approval email failed", e);
    }
  });
}

export async function updateContractRequest(id: string, _prev: FormState, formData: FormData): Promise<FormState> {
  const path = `/contract-requests/${id}/edit`;
  const supabase = await createClient();
  const { data: row } = await supabase.from("contract_requests").select("kind").eq("id", id).maybeSingle();
  if (!row) fail("/contract-requests", "Request not found.");
  const kind = row.kind as RequestKind;
  const parsed = parseScheda(formData, kind);
  const invalid = validate(kind, parsed);
  if (invalid) return { error: invalid, values: draft(formData) };

  const { kind: _kind, ...fields } = parsed.fields;
  void _kind;
  const { error } = await supabase.from("contract_requests").update(fields).eq("id", id);
  if (error) return { error: error.message, values: draft(formData) };
  revalidatePath(`/contract-requests/${id}`);
  redirect(`/contract-requests/${id}`);
}

export async function signContractRequest(id: string, role: "PM" | "RAC") {
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("sign_contract_request", { rid: id, as_role: role });
  if (error) fail(`/contract-requests/${id}`, error.message);

  type Mail = { to: string; subject: string; html: string };
  const mails: Mail[] = [];
  try {
    const { data: req } = await supabase
      .from("contract_requests")
      .select("number, party_name, requester_name, requester_email")
      .eq("id", id)
      .maybeSingle();
    const link = `${await baseUrl()}/contract-requests/${id}`;
    if (req) {
      const allSigned = Boolean((data as { all_signed?: boolean } | null)?.all_signed);
      if (allSigned) {
        // only the people involved: the requester (below) and the approvers chosen on this
        // request (PM, RAC/CAR); other role holders are not notified
        // Contracts always gets it (it prepares the contract)
        const [{ data: aps }, pms, racs, contracts, racRole, directors] = await Promise.all([
          supabase.from("contract_approvals").select("user_id").eq("request_id", id),
          holders(supabase, "PM"),
          racOrCar(supabase),
          holders(supabase, "CONTRACTS"),
          holders(supabase, "RAC"),
          holders(supabase, "DG"),
        ]);
        const chosen = new Set((aps ?? []).map((a) => a.user_id));
        const seen = new Set<string>();
        const to = [
          ...contracts,
          ...[...pms, ...racs].filter((h) => chosen.has(h.id)),
        ].filter((h) => h.email && req.requester_email !== h.email && !seen.has(h.email) && seen.add(h.email));
        // the RAC and the Director are always informed when a contract request is approved
        const inform = [...racRole, ...directors].filter((h) => h.email && req.requester_email !== h.email && !seen.has(h.email) && seen.add(h.email));
        for (const h of inform) {
          mails.push({
            to: h.email!,
            subject: `Contract request ${req.number} approved: ${req.party_name}`,
            html: `<p>Hello ${escapeHtml(h.full_name)},</p>
<p>For your information: the contract request <b>${escapeHtml(req.number)}</b> (${escapeHtml(req.party_name)}, requested by ${escapeHtml(req.requester_name)}) is fully approved. Contracts will now prepare the contract.</p>
${link ? `<p><a href="${link}">Open the request in PAS</a></p>` : ""}`,
          });
        }
        for (const h of to) {
          mails.push({
            to: h.email!,
            subject: `Contract request ${req.number} approved: ${req.party_name}`,
            html: `<p>Hello ${escapeHtml(h.full_name)},</p>
<p>The contract request <b>${escapeHtml(req.number)}</b> (${escapeHtml(req.party_name)}, requested by ${escapeHtml(req.requester_name)}) is fully approved. Contracts can now prepare the contract.</p>
${link ? `<p><a href="${link}">Open the request in PAS</a></p>` : ""}`,
          });
        }
        if (req.requester_email) {
          mails.push({
            to: req.requester_email,
            subject: `Contract request ${req.number} approved`,
            html: `<p>Hello ${escapeHtml(req.requester_name)},</p><p>Your contract request <b>${escapeHtml(req.number)}</b> (${escapeHtml(req.party_name)}) is approved. Contracts will prepare the contract.</p>${link ? `<p><a href="${link}">Open the request</a></p>` : ""}`,
          });
        }
      } else if (req.requester_email) {
        mails.push({
          to: req.requester_email,
          subject: `Contract request ${req.number}: ${role === "RAC" ? "RAC / CAR" : role} approved`,
          html: `<p>Hello ${escapeHtml(req.requester_name)},</p><p>The ${role === "RAC" ? "RAC / CAR" : role} approved your contract request <b>${escapeHtml(req.number)}</b> (${escapeHtml(req.party_name)}). The other approval is still needed.</p>${link ? `<p><a href="${link}">Open the request</a></p>` : ""}`,
        });
      }
    }
  } catch {
    // best effort
  }
  after(async () => {
    for (const m of mails) {
      try {
        const res = await sendEmail(m);
        console.log(`[contract-requests] email '${m.subject}' -> ${m.to}: ${res.ok ? "sent" : res.error}`);
      } catch (e) {
        console.error("[contract-requests] email failed", e);
      }
    }
  });
  revalidatePath(`/contract-requests/${id}`);
  redirect(`/contract-requests/${id}`);
}

export async function cancelContractRequest(id: string) {
  const supabase = await createClient();
  const { error } = await supabase.from("contract_requests").update({ status: "cancelled" }).eq("id", id);
  if (error) fail(`/contract-requests/${id}`, error.message);
  revalidatePath("/contract-requests");
  redirect(`/contract-requests/${id}`);
}

export async function deleteContractRequest(id: string) {
  const supabase = await createClient();
  const { error } = await supabase.from("contract_requests").delete().eq("id", id);
  if (error) fail(`/contract-requests/${id}`, error.message);
  revalidatePath("/contract-requests");
  redirect("/contract-requests");
}

/** Contracts: (re)build the editable contract text from the scheda and the template. */
export async function generateContractText(id: string) {
  const supabase = await createClient();
  const { data: req } = await supabase.from("contract_requests").select("*").eq("id", id).maybeSingle();
  if (!req) fail("/contract-requests", "Request not found.");
  const blocks = buildContractBlocks(req as ContractRequestRow);
  const { error } = await supabase
    .from("contract_requests")
    .update({ contract_text: blocks, contract_generated_at: new Date().toISOString() })
    .eq("id", id);
  if (error) fail(`/contract-requests/${id}`, error.message);
  revalidatePath(`/contract-requests/${id}`);
  redirect(`/contract-requests/${id}`);
}

/** Contracts: save the hand-edited contract text. Fields are title_<i> / body_<i> in block order. */
export async function saveContractText(id: string, formData: FormData) {
  const supabase = await createClient();
  const { data: req } = await supabase.from("contract_requests").select("contract_text").eq("id", id).maybeSingle();
  const current = (req?.contract_text ?? []) as ContractBlock[];
  const next: ContractBlock[] = current
    .map((b, i) => ({
      key: b.key,
      title: String(formData.get(`title_${i}`) ?? b.title),
      body: String(formData.get(`body_${i}`) ?? b.body).replace(/\r\n/g, "\n"),
    }))
    .filter((_, i) => formData.get(`remove_${i}`) !== "on");
  const { error } = await supabase.from("contract_requests").update({ contract_text: next }).eq("id", id);
  if (error) fail(`/contract-requests/${id}`, error.message);
  revalidatePath(`/contract-requests/${id}`);
  redirect(`/contract-requests/${id}?saved=1`);
}

/** Contracts: create the draft in the Contracts register (number assigned by the database). */
export async function createContractDraft(id: string) {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  const { data: req } = await supabase.from("contract_requests").select("*").eq("id", id).maybeSingle();
  if (!req) fail("/contract-requests", "Request not found.");
  const r = req as ContractRequestRow;
  if (r.status !== "approved") fail(`/contract-requests/${id}`, "The request must be approved first.");
  if (r.contract_id) fail(`/contract-requests/${id}`, "A contract is already linked.");

  const { data: created, error } = await supabase
    .from("contracts")
    .insert({
      subject: r.party_name,
      status: "in_corso",
      contract_kind: r.contract_type === "occasional" ? "occasionale" : r.vat_number ? "P.IVA" : null,
      role_title: r.role_title,
      activity: r.activities?.split(/\r?\n/)[0] ?? null,
      project_code: r.internal_code,
      ir_code: r.ir_code,
      start_date: r.start_date,
      end_date: r.end_date,
      currency: r.currency,
      amount: r.amount,
      payment_terms: r.payment_terms,
      referent: r.requester_name,
      notes: `From contract request ${r.number}`,
      created_by: user?.id ?? null,
    })
    .select("id")
    .single();
  if (error || !created) fail(`/contract-requests/${id}`, error?.message ?? "Could not create the contract.");

  await supabase.from("contract_requests").update({ contract_id: created.id }).eq("id", id);
  revalidatePath(`/contract-requests/${id}`);
  redirect(`/contract-requests/${id}`);
}
