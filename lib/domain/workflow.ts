"use server";

import { redirect } from "next/navigation";
import { headers } from "next/headers";
import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";
import { fetchProjectCups, cupForProject, fetchProjectList, unknownProjects } from "@/lib/domain/projectCups";
import { sendEmail, escapeHtml } from "@/lib/notify";
import { parseAllocations } from "@/lib/domain/allocations";
import { ADVANCE_REASONS, ADVANCE_PROOF_DOC_KEYS, isAdvanceOverdue } from "@/lib/domain/advances";
import {
  isDerogation,
  procedureAllowed,
  PAYMENT_ONLY_CATEGORIES,
  paymentOnlyPmRequired,
  type ProcCode,
  procConfigFor,
  PROC_CONFIG,
  paymentSlots,
  irSlots,
  slotRoleForDesignated,
  pmSigns,
  waitingForPm,
  slotLabel,
  slotSigned,
  buildRequestCode,
  documentsComplete,
  ROLE_LABEL,
  type Role,
  type SignSlot,
} from "@/lib/domain/procedures";
import { HQ, holdersFor, rolesFor } from "@/lib/domain/countryRoles";
import { eurValue } from "@/lib/domain/inforeuro";

// redirect() throws internally — used here to bring a readable error message
// back to the originating page instead of letting the server action blow up
// with a raw Postgres exception.
function fail(path: string, message: string): never {
  redirect(`${path}?error=${encodeURIComponent(message)}`);
}

export async function createRequest(formData: FormData) {
  const country = String(formData.get("country") || "").trim().toUpperCase();
  const projectCode = String(formData.get("project_code") || "").trim();
  const budgetLine = String(formData.get("budget_line") || "").trim();
  const description = String(formData.get("description") || "").trim();
  const estimatedPrice = parseFloat(String(formData.get("estimated_price") || ""));
  const currency = String(formData.get("currency") || "EUR").trim() || "EUR";
  const chosenProc = String(formData.get("proc_code") || "").trim() as ProcCode;
  const derogationReason = String(formData.get("derogation_reason") || "").trim();
  const derogationDate = String(formData.get("derogation_date") || "").trim();
  const derogationFlag = formData.get("derogation") === "on";
  const donorProcedure = String(formData.get("donor_procedure") || "").trim();
  const coordinationCost = formData.get("coordination_cost") === "on";
  const cupCode = String(formData.get("cup_code") || "").trim();
  const institutionalActivity = formData.get("institutional_activity") === "on";
  const occasionalCollaborator = formData.get("occasional_collaborator") === "on";

  // country offices have their own pages, roles and currency
  const formPath = country && country !== HQ ? `/paesi/${country}/new` : "/requests/new";

  if (
    !country ||
    !projectCode ||
    (!budgetLine && !coordinationCost) ||
    !description ||
    !Number.isFinite(estimatedPrice) ||
    estimatedPrice <= 0
  ) {
    fail(formPath, "Fill in all required fields with a valid amount.");
  }
  if (!PROC_CONFIG.some((c) => c.code === chosenProc)) {
    fail(formPath, "Choose the procedure.");
  }
  // split of the IR on more than one project (main project = the fields above)
  const split = parseAllocations(formData, { projectCode, budgetLine });
  if (split.error) fail(formPath, split.error);
  // direct purchases have no offers: the supplier is typed here
  const directSupplier = chosenProc === "DIR" ? String(formData.get("direct_supplier") || "").trim() : "";
  if (chosenProc === "DIR" && !directSupplier) {
    fail(formPath, "Enter the supplier of the direct purchase.");
  }
  const supabase = await createClient();
  if (country !== HQ) {
    const { data: office } = await supabase.from("countries").select("active").eq("code", country).maybeSingle();
    if (!office?.active) fail(formPath, "This country is not open for new requests.");
  }
  // the thresholds of PR04 are in EUR
  const priceEur = country === HQ ? estimatedPrice : await eurValue(estimatedPrice, currency.toUpperCase());
  if (priceEur === null) {
    fail(formPath, `The exchange rate for ${currency} is not available: check the currency code or try again later.`);
  }
  if (!derogationFlag && !procedureAllowed(chosenProc, priceEur)) {
    fail(
      formPath,
      "The procedure is lower than the one required by the amount. Only Single Quotation instead of Three Quotations is allowed, as a derogation."
    );
  }
  const procCode = chosenProc;
  // amount in the 3Q range but run as SQ: derogation, with the reason and the RAC authorization
  const derogation = derogationFlag || isDerogation(procCode, priceEur);
  if (derogation && !derogationReason) {
    fail(formPath, "A derogation requires the reason supporting it.");
  }
  {
    const projectError = coordinationCost
      ? null
      : unknownProjects(await fetchProjectList(supabase, country === HQ ? undefined : country), [projectCode, ...split.rows.map((r) => r.project_code)]);
    if (projectError) fail(formPath, projectError);
  }

  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) fail(formPath, "Session expired, please log in again.");

  const myRoles = await rolesFor(supabase, user.id, country);
  if (!myRoles.has("BH")) {
    fail(formPath, "Only someone with the Budget Holder role can create a request.");
  }

  // Every signature required (PM + administration CAR/RAC, see irSlots) must be designated before the
  // request is created (checked before the IR number is drawn, so a refused request does not burn a number).
  // whoever holds the PM role declares in the form whether they compile as PM (only CAR/RAC sign) or as Budget Holder
  // (the PM signs too). The PM of a project can change or delegate, so nothing is decided from the project.
  const creatorIsPm = myRoles.has("PM") && formData.get("compile_as") === "pm";
  const pmRequired = pmSigns(procCode, coordinationCost, creatorIsPm);
  const required = irSlots({ procCode, coordinationCost, derogation, pmRequired });
  const pickedIds = required.map((slot) => ({
    slot,
    userId: String(formData.get(`approver_${slot.id}`) || "").trim(),
  }));
  const missing = pickedIds.filter((p) => !p.userId).map((p) => slotLabel(p.slot));
  if (missing.length > 0) {
    fail(formPath, `Choose the approver for: ${missing.join(", ")}. The request cannot be created without them.`);
  }
  const selfPicked = pickedIds.filter((p) => p.userId === user.id).map((p) => slotLabel(p.slot));
  if (selfPicked.length > 0) {
    fail(formPath, `You cannot be your own approver (${selfPicked.join(", ")}): pick another person.`);
  }
  const holders = await holdersFor(supabase, country, required.flatMap((sl) => sl.roles));
  // the role under which each person is designated: the first role of the slot they really hold
  const picked = pickedIds.map((p) => ({
    ...p,
    role: p.slot.roles.find((r) => holders.some((h) => h.user_id === p.userId && h.role === r)),
  }));
  const notHolding = picked.filter((p) => !p.role).map((p) => slotLabel(p.slot));
  if (notHolding.length > 0) {
    fail(formPath, `The person chosen does not hold the required role: ${notHolding.join(", ")}.`);
  }
  const designated = picked.map((p) => ({ role: p.role as Role, userId: p.userId }));
  // dual authorization: the same person cannot fill two slots
  if (new Set(designated.map((d) => d.userId)).size !== designated.length) {
    fail(formPath, "Each signature must be given by a different person: pick different approvers.");
  }

  // IR number of the office ("12/IT"): continuous per office, never collides with the historic
  // register numbers. Drawn here and consumed right after, in the same server action.
  const { data: irNumber, error: irError } = await supabase.rpc("next_ir_number", { office: country });
  if (irError || !irNumber) {
    fail(formPath, irError?.message ?? "Unable to generate the IR number.");
  }
  const irToken = irNumber.replace("/", "-");

  const code = buildRequestCode({ procCode, description, projectCode, irToken });

  const { data: inserted, error: insertError } = await supabase
    .from("requests")
    .insert({
      code,
      ir_number: irNumber,
      country,
      project_code: projectCode,
      budget_line: budgetLine,
      allocations: split.rows,
      description,
      estimated_price: estimatedPrice,
      estimated_price_eur: country === HQ ? null : priceEur,
      currency: currency.toUpperCase(),
      proc_code: procCode,
      derogation,
      derogation_reason: derogation ? derogationReason : null,
      derogation_date: derogation && derogationDate ? derogationDate : null,
      donor_procedure: donorProcedure || null,
      coordination_cost: coordinationCost,
      direct_supplier: directSupplier || null,
      cup_code: cupForProject(await fetchProjectCups(supabase), projectCode) ?? (cupCode || null),
      institutional_activity: institutionalActivity,
      occasional_collaborator: occasionalCollaborator,
      initiated_by: user.id,
      pm_required: pmRequired,
      // every request, direct purchases included, starts with the IR approval
      stage: "ir_auth",
    })
    .select("id")
    .single();

  if (insertError || !inserted) {
    fail(formPath, insertError?.message ?? "Unable to create the request.");
  }

  await supabase.from("audit_log").insert({
    request_id: inserted.id,
    user_id: user.id,
    action: "request_created",
  });

  const { data: me } = await supabase.from("profiles").select("full_name, email").eq("id", user.id).maybeSingle();
  const requester = me ? `${me.full_name}${me.email ? ` (${me.email})` : ""}` : "A colleague";

  await designateAndNotifyApprovers({
    supabase,
    requestId: inserted.id,
    requester,
    picks: designated,
    code,
    description,
    estimatedPrice,
    currency,
  });

  revalidatePath("/");
  redirect(`/requests/${inserted.id}`);
}

/**
 * Payment-only request ("Solo pagamento"): utilities, insurance, flights, annual subscriptions... No IR approval,
 * no offers: the request is created directly in the payment stage and the Budget Holder prepares the payment
 * authorization (PR04.AA05). Signatures: CAR or RAC (RAC for coordination costs) + the PM above 200 EUR, designated here.
 */
export async function createPaymentRequest(formData: FormData) {
  const path = "/requests/new?type=payment";
  const country = String(formData.get("country") || "").trim().toUpperCase();
  const projectCode = String(formData.get("project_code") || "").trim();
  const budgetLine = String(formData.get("budget_line") || "").trim();
  const description = String(formData.get("description") || "").trim();
  const supplier = String(formData.get("supplier") || "").trim();
  const category = String(formData.get("category") || "").trim();
  const amount = parseFloat(String(formData.get("estimated_price") || ""));
  const currency = String(formData.get("currency") || "EUR").trim() || "EUR";
  const coordinationCost = formData.get("coordination_cost") === "on";
  const cupCode = String(formData.get("cup_code") || "").trim();

  if (!country || !projectCode || (!budgetLine && !coordinationCost) || !description || !supplier || !Number.isFinite(amount) || amount <= 0) {
    fail(path, "Fill in all required fields with a valid amount.");
  }
  if (!(category in PAYMENT_ONLY_CATEGORIES)) fail(path, "Choose the category of the expense.");

  const split = parseAllocations(formData, { projectCode, budgetLine });
  if (split.error) fail(path, split.error);

  if (country !== HQ) fail(path, "Payment-only requests are for the headquarters only.");
  const supabase = await createClient();
  {
    const projectError = coordinationCost
      ? null
      : unknownProjects(await fetchProjectList(supabase), [projectCode, ...split.rows.map((r) => r.project_code)]);
    if (projectError) fail(path, projectError);
  }
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) fail(path, "Session expired, please log in again.");

  const { data: myRoles } = await supabase.from("user_roles").select("role").eq("user_id", user.id);
  if (!(myRoles ?? []).some((r) => r.role === "BH")) {
    fail(path, "Only someone with the Budget Holder role can create a request.");
  }

  const creatorIsPm = (myRoles ?? []).some((r) => r.role === "PM") && formData.get("compile_as") === "pm";
  const pmRequired = paymentOnlyPmRequired(amount, coordinationCost, creatorIsPm);
  // stored as a direct purchase: the payment signatures are the administration (CAR or RAC) + the PM when pmRequired
  const required = paymentSlots({ procCode: "DIR", coordinationCost, pmRequired });
  const pickedIds = required.map((slot) => ({ slot, userId: String(formData.get(`approver_${slot.id}`) || "").trim() }));
  const missing = pickedIds.filter((p) => !p.userId).map((p) => slotLabel(p.slot));
  if (missing.length > 0) fail(path, `Choose the approver for: ${missing.join(", ")}. The request cannot be created without them.`);
  const selfPicked = pickedIds.filter((p) => p.userId === user.id).map((p) => slotLabel(p.slot));
  if (selfPicked.length > 0) fail(path, `You cannot be your own approver (${selfPicked.join(", ")}): pick another person.`);

  const { data: holders } = await supabase
    .from("user_roles")
    .select("user_id, role")
    .in("user_id", pickedIds.map((p) => p.userId));
  const picked = pickedIds.map((p) => ({
    ...p,
    role: p.slot.roles.find((r) => (holders ?? []).some((h) => h.user_id === p.userId && h.role === r)),
  }));
  const notHolding = picked.filter((p) => !p.role).map((p) => slotLabel(p.slot));
  if (notHolding.length > 0) fail(path, `The person chosen does not hold the required role: ${notHolding.join(", ")}.`);
  const designated = picked.map((p) => ({ role: p.role as Role, userId: p.userId }));
  if (new Set(designated.map((d) => d.userId)).size !== designated.length) {
    fail(path, "Each signature must be given by a different person: pick different approvers.");
  }

  // own numbering "1/PAY-IT", so the IR series stays clean
  const { data: number, error: numberError } = await supabase.rpc("next_ir_number", { office: `PAY-${country}` });
  if (numberError || !number) fail(path, numberError?.message ?? "Unable to generate the number.");
  const token = number.replace("/", "-");
  const shortDesc = description.replace(/\s+/g, " ");
  const code = `${token}_P_PAY_${category}_${shortDesc}_${projectCode}`;

  const { data: inserted, error: insertError } = await supabase
    .from("requests")
    .insert({
      code,
      ir_number: number,
      country,
      project_code: projectCode,
      budget_line: budgetLine,
      allocations: split.rows,
      description,
      estimated_price: amount,
      currency,
      proc_code: "DIR",
      derogation: false,
      coordination_cost: coordinationCost,
      direct_supplier: supplier,
      cup_code: cupForProject(await fetchProjectCups(supabase), projectCode) ?? (cupCode || null),
      initiated_by: user.id,
      pm_required: pmRequired,
      payment_only: true,
      pay_category: category,
      stage: "payment",
    })
    .select("id")
    .single();
  if (insertError || !inserted) fail(path, insertError?.message ?? "Unable to create the request.");

  await supabase.from("audit_log").insert({ request_id: inserted.id, user_id: user.id, action: "payment_request_created" });
  // the approvers are stored now and emailed when the payment authorization is prepared (notifyPaymentAuthorizers)
  await supabase
    .from("request_approvers")
    .insert(designated.map((d) => ({ request_id: inserted.id, signer_role: d.role, user_id: d.userId })));

  revalidatePath("/");
  redirect(`/requests/${inserted.id}`);
}

/**
 * Approvers picked on the form (fields "approver_<slot>", required and validated in createRequest):
 * stored on the request and emailed a link. Never blocks request creation — email problems are
 * swallowed (the request page shows who was designated and whether they were notified).
 */
async function designateAndNotifyApprovers(params: {
  supabase: Awaited<ReturnType<typeof createClient>>;
  requestId: string;
  requester: string;
  picks: { role: Role; userId: string }[];
  code: string;
  description: string;
  estimatedPrice: number;
  currency: string;
}) {
  const { supabase, requestId, picks } = params;
  if (picks.length === 0) return;

  const { error } = await supabase.from("request_approvers").insert(
    picks.map((p) => ({ request_id: requestId, signer_role: p.role, user_id: p.userId }))
  );
  if (error) return;

  const ids = Array.from(new Set(picks.map((p) => p.userId)));
  const { data: profiles } = await supabase.from("profiles").select("id, full_name, email").in("id", ids);

  const h = await headers();
  const host = h.get("x-forwarded-host") ?? h.get("host");
  const proto = h.get("x-forwarded-proto") ?? "https";
  const link = host ? `${proto}://${host}/requests/${requestId}` : "";

  for (const userId of ids) {
    const profile = (profiles ?? []).find((p) => p.id === userId);
    if (!profile?.email) continue;
    const roles = picks.filter((v) => v.userId === userId).map((v) => ROLE_LABEL[v.role]);
    const afterPm = picks.some((v) => v.role === "PM") && !picks.some((v) => v.userId === userId && v.role === "PM");
    const result = await sendEmail({
      to: profile.email,
      subject: `IR ${params.code}: approval requested by ${params.requester.split(" (")[0]}`,
      html: `<p>Hello ${escapeHtml(profile.full_name)},</p>
<p><b>${escapeHtml(params.requester)}</b> has created a new internal request that is waiting for your approval as <b>${escapeHtml(roles.join(", "))}</b>:</p>
<p><b>${escapeHtml(params.code)}</b><br>${escapeHtml(params.description)}<br>${params.estimatedPrice} ${escapeHtml(params.currency)}</p>
${afterPm ? "<p>The PM signs first: you will receive another email when it is your turn.</p>" : ""}
${link ? `<p><a href="${link}">Open the request in PAS</a></p>` : ""}`,
    });
    if (result.ok) {
      await supabase
        .from("request_approvers")
        .update({ notified_at: new Date().toISOString() })
        .eq("request_id", requestId)
        .eq("user_id", userId);
    }
  }
}

/** Who has to sign each slot: the designated approver, else every holder of the slot's roles. */
async function slotApprovers(
  supabase: Awaited<ReturnType<typeof createClient>>,
  requestId: string,
  slots: SignSlot[]
): Promise<{ userId: string; slot: SignSlot }[]> {
  const roles = slots.flatMap((sl) => sl.roles);
  if (roles.length === 0) return [];
  const [{ data: designated }, { data: request }] = await Promise.all([
    supabase.from("request_approvers").select("user_id, signer_role").eq("request_id", requestId).in("signer_role", roles),
    supabase.from("requests").select("country").eq("id", requestId).single(),
  ]);
  const holders = await holdersFor(supabase, request?.country ?? HQ, roles);
  return slots.flatMap((slot) => {
    const picked = (designated ?? []).filter((d) => slot.roles.includes(d.signer_role as Role)).map((d) => d.user_id);
    const ids = picked.length
      ? picked
      : holders.filter((h) => slot.roles.includes(h.role)).map((h) => h.user_id);
    return ids.map((userId) => ({ userId: userId as string, slot }));
  });
}

/**
 * A signature has been given (IR approval or payment): everyone involved is told - whoever compiled the request
 * (or prepared the payment) and the approvers of every slot, except the person who just signed. The approvers whose
 * turn it now is are told so. Best effort - an email problem never blocks the signature.
 */
async function notifySignature(params: {
  supabase: Awaited<ReturnType<typeof createClient>>;
  requestId: string;
  signerId: string;
  role: Role;
  phase: "ir_auth" | "payment";
  slots: SignSlot[];
  openSlots: SignSlot[];
  initiatorId: string | null;
  req: { code: string; description: string; estimated_price: number; currency: string };
}) {
  const { supabase, requestId, signerId, role, phase, slots, openSlots, initiatorId, req } = params;
  try {
    const approvers = await slotApprovers(supabase, requestId, slots);
    const ids = Array.from(new Set([...(initiatorId ? [initiatorId] : []), ...approvers.map((a) => a.userId)])).filter(
      (id) => id !== signerId
    );
    if (ids.length === 0) return;
    const [{ data: profiles }, { data: signer }] = await Promise.all([
      supabase.from("profiles").select("id, full_name, email").in("id", ids),
      supabase.from("profiles").select("full_name").eq("id", signerId).maybeSingle(),
    ]);

    const h = await headers();
    const host = h.get("x-forwarded-host") ?? h.get("host");
    const proto = h.get("x-forwarded-proto") ?? "https";
    const link = host ? `${proto}://${host}/requests/${requestId}` : "";

    const authorized = openSlots.length === 0;
    const isPayment = phase === "payment";
    const signedRoles = slots.filter((sl) => !openSlots.includes(sl)).flatMap((sl) => sl.roles);
    const who = `${escapeHtml(signer?.full_name ?? "An approver")} (${escapeHtml(ROLE_LABEL[role])})`;
    const what = isPayment ? "payment authorization" : "internal request";
    const pending = openSlots.map(slotLabel).join(", then ");

    for (const p of profiles ?? []) {
      if (!p.email) continue;
      const myTurn = approvers.some(
        (a) => a.userId === p.id && openSlots.includes(a.slot) && !waitingForPm(a.slot, slots, signedRoles)
      );
      const outcome = authorized
        ? isPayment
          ? "<p>All required signatures are in: the <b>payment is authorized</b>.</p>"
          : `<p>All required signatures are in: the request is <b>authorized</b>${
              p.id === initiatorId ? " and you can proceed with entering the data" : ""
            }.</p>`
        : myTurn
          ? "<p><b>It is now your turn to sign.</b></p>"
          : `<p>Still waiting for: <b>${escapeHtml(pending)}</b>.</p>`;
      const subject = authorized
        ? isPayment
          ? `IR ${req.code}: payment authorized`
          : `IR ${req.code} authorized${p.id === initiatorId ? ": you can proceed" : ""}`
        : myTurn
          ? `IR ${req.code}: your turn to sign the ${what}`
          : `IR ${req.code}: ${what} signed by ${signer?.full_name ?? "an approver"}`;

      await sendEmail({
        to: p.email,
        subject,
        html: `<p>Hello ${escapeHtml(p.full_name)},</p>
<p>${who} has signed the ${what}:</p>
<p><b>${escapeHtml(req.code)}</b><br>${escapeHtml(req.description)}<br>${req.estimated_price} ${escapeHtml(req.currency)}</p>
${outcome}
${link ? `<p><a href="${link}">Open the request in PAS</a></p>` : ""}`,
      });
    }
  } catch {
    // notification is best effort
  }
}

/**
 * Tells everyone who manages Contracts (role CONTRACTS) that a request is ready to be paid:
 * its payment is fully authorized (direct purchases included).
 * Best effort — an email problem never blocks the workflow.
 */
async function notifyContractsOfPayment(params: {
  supabase: Awaited<ReturnType<typeof createClient>>;
  requestId: string;
  excludeUserId?: string;
  directPurchase: boolean;
  req: { code: string; description: string; estimated_price: number; currency: string };
}) {
  const { supabase, requestId, excludeUserId, directPurchase, req } = params;
  try {
    const { data: request } = await supabase.from("requests").select("country").eq("id", requestId).single();
    const country = request?.country ?? HQ;
    const holders = await holdersFor(supabase, country, [country === HQ ? "CONTRACTS" : "CAR"]);
    const ids = Array.from(new Set(holders.map((h) => h.user_id))).filter((id) => id !== excludeUserId);
    if (ids.length === 0) return;
    const { data: profiles } = await supabase.from("profiles").select("full_name, email").in("id", ids);

    const h = await headers();
    const host = h.get("x-forwarded-host") ?? h.get("host");
    const proto = h.get("x-forwarded-proto") ?? "https";
    const link = host ? `${proto}://${host}/requests/${requestId}` : "";

    for (const p of profiles ?? []) {
      if (!p.email) continue;
      await sendEmail({
        to: p.email,
        subject: `IR ${req.code}: ready for payment`,
        html: `<p>Hello ${escapeHtml(p.full_name)},</p>
<p>${
          directPurchase
            ? "A direct purchase (no authorization required) has all its documents and is ready for payment:"
            : "The payment of this request has been authorized and is ready to be paid:"
        }</p>
<p><b>${escapeHtml(req.code)}</b><br>${escapeHtml(req.description)}<br>${req.estimated_price} ${escapeHtml(req.currency)}</p>
${link ? `<p><a href="${link}">Open the request in PAS</a></p>` : ""}`,
      });
    }
  } catch {
    // notification is best effort
  }
}

/**
 * An approver rejects the request at the IR approval stage (errors in the compilation, etc.).
 * The reason is mandatory; the request is closed as "rejected" and the requester opens a new one.
 */
/** True when the request designates a different person for this slot (see slotRoleForDesignated). */
async function notDesignatedFor(
  supabase: Awaited<ReturnType<typeof createClient>>,
  requestId: string,
  slot: SignSlot,
  role: Role,
  userId: string
): Promise<boolean> {
  const { data } = await supabase.from("request_approvers").select("signer_role, user_id").eq("request_id", requestId);
  const designated = new Map<Role, string>((data ?? []).map((a) => [a.signer_role as Role, a.user_id as string]));
  return slotRoleForDesignated(slot, new Set<Role>([role]), designated, userId) === undefined;
}

export async function rejectIrAuth(requestId: string, role: Role, formData: FormData) {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return;
  const path = `/requests/${requestId}`;
  const reason = String(formData.get("reason") || "").trim();
  if (!reason) fail(path, "Please write the reason for rejecting the request.");

  const { data: req } = await supabase
    .from("requests")
    .select("proc_code, stage, code, description, estimated_price, currency, initiated_by, derogation, coordination_cost, pm_required")
    .eq("id", requestId)
    .single();
  if (!req || req.stage !== "ir_auth") {
    revalidatePath(path);
    return;
  }
  const slots = irSlots({
    procCode: req.proc_code,
    coordinationCost: req.coordination_cost,
    derogation: req.derogation,
    pmRequired: req.pm_required,
  });
  // same eligibility as signing: a required role, and not the person who created the request
  const rejectSlot = slots.find((sl) => sl.roles.includes(role));
  if (!rejectSlot || req.initiated_by === user.id || (await notDesignatedFor(supabase, requestId, rejectSlot, role, user.id))) {
    revalidatePath(path);
    return;
  }

  const { error } = await supabase
    .from("requests")
    .update({
      stage: "rejected",
      rejected_reason: reason,
      rejected_at: new Date().toISOString(),
      rejected_by: user.id,
    })
    .eq("id", requestId);
  if (error) fail(path, error.message);

  await supabase.from("audit_log").insert({
    request_id: requestId,
    user_id: user.id,
    role,
    action: "ir_rejected",
  });

  try {
    if (req.initiated_by) {
      const [{ data: initiator }, { data: rejector }] = await Promise.all([
        supabase.from("profiles").select("full_name, email").eq("id", req.initiated_by).maybeSingle(),
        supabase.from("profiles").select("full_name").eq("id", user.id).maybeSingle(),
      ]);
      if (initiator?.email) {
        const h = await headers();
        const host = h.get("x-forwarded-host") ?? h.get("host");
        const proto = h.get("x-forwarded-proto") ?? "https";
        const link = host ? `${proto}://${host}/requests/${requestId}` : "";
        await sendEmail({
          to: initiator.email,
          subject: `IR ${req.code} rejected`,
          html: `<p>Hello ${escapeHtml(initiator.full_name)},</p>
<p>${escapeHtml(rejector?.full_name ?? "An approver")} (${escapeHtml(ROLE_LABEL[role])}) has <b>rejected</b> your internal request:</p>
<p><b>${escapeHtml(req.code)}</b><br>${escapeHtml(req.description)}<br>${req.estimated_price} ${escapeHtml(req.currency)}</p>
<p>Reason: ${escapeHtml(reason)}</p>
<p>Please open a new request with the corrections.</p>
${link ? `<p><a href="${link}">Open the request in PAS</a></p>` : ""}`,
        });
      }
    }
  } catch {
    // notification is best effort
  }

  revalidatePath(path);
  revalidatePath("/");
}

export async function signIrAuth(requestId: string, role: Role) {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return;

  const { data: req0 } = await supabase
    .from("requests")
    .select("proc_code, stage, derogation, coordination_cost, pm_required")
    .eq("id", requestId)
    .single();
  if (!req0 || req0.stage !== "ir_auth") {
    revalidatePath(`/requests/${requestId}`);
    return;
  }
  const slots = irSlots({
    procCode: req0.proc_code,
    coordinationCost: req0.coordination_cost,
    derogation: req0.derogation,
    pmRequired: req0.pm_required,
  });
  const { data: before } = await supabase
    .from("signatures")
    .select("signer_role, signed_by")
    .eq("request_id", requestId)
    .eq("phase", "ir_auth");
  const slot = slots.find((sl) => sl.roles.includes(role));
  // the role must be required, its slot still open, and the signer must not have signed another slot
  // (dual authorization needs two different people)
  if (
    !slot ||
    slotSigned(slot, (before ?? []).map((x) => x.signer_role)) ||
    waitingForPm(slot, slots, (before ?? []).map((x) => x.signer_role as Role)) ||
    (before ?? []).some((x) => x.signed_by === user.id) ||
    (await notDesignatedFor(supabase, requestId, slot, role, user.id))
  ) {
    revalidatePath(`/requests/${requestId}`);
    return;
  }

  // "role holder signs" (RLS) rejects the insert if the user doesn't have `role`; the
  // enforce_segregation_of_duties trigger rejects it if they created the request
  // themselves or already signed it. In these cases the error is ignored here: the UI only shows the
  // "Sign" button when none applies, so this shouldn't happen in normal use.
  const { error } = await supabase.from("signatures").insert({
    request_id: requestId,
    phase: "ir_auth",
    signer_role: role,
    signed_by: user.id,
    signed_at: new Date().toISOString(),
  });
  if (error) {
    revalidatePath(`/requests/${requestId}`);
    return;
  }

  await supabase.from("audit_log").insert({
    request_id: requestId,
    user_id: user.id,
    role,
    action: "ir_auth_signed",
  });

  const { data: req } = await supabase
    .from("requests")
    .select("proc_code, stage, code, description, estimated_price, currency, initiated_by")
    .eq("id", requestId)
    .single();

  if (req && req.stage === "ir_auth") {
    const signedRoles = [...(before ?? []).map((x) => x.signer_role), role];
    const open = slots.filter((sl) => !slotSigned(sl, signedRoles));
    const allSigned = open.length === 0;

    if (allSigned) {
      const nextStage = procConfigFor(req.proc_code).minOffers === 0 ? "documents" : "offers";
      await supabase.from("requests").update({ stage: nextStage }).eq("id", requestId);
    }

    await notifySignature({
      supabase,
      requestId,
      signerId: user.id,
      role,
      phase: "ir_auth",
      slots,
      openSlots: open,
      initiatorId: req.initiated_by,
      req,
    });
  }

  revalidatePath(`/requests/${requestId}`);
}

export async function addOffer(requestId: string, formData: FormData) {
  const supplier = String(formData.get("supplier") || "").trim();
  const price = parseFloat(String(formData.get("price") || ""));
  if (!supplier || !Number.isFinite(price) || price <= 0) return;

  const supabase = await createClient();
  await supabase.from("offers").insert({ request_id: requestId, supplier, price });

  revalidatePath(`/requests/${requestId}`);
}

export async function closeOffers(requestId: string) {
  const supabase = await createClient();
  const { data: req } = await supabase
    .from("requests")
    .select("proc_code, stage")
    .eq("id", requestId)
    .single();
  if (!req || req.stage !== "offers") return;

  const { count } = await supabase
    .from("offers")
    .select("id", { count: "exact", head: true })
    .eq("request_id", requestId);

  if ((count ?? 0) < procConfigFor(req.proc_code).minOffers) return;

  await supabase.from("requests").update({ stage: "winner" }).eq("id", requestId);
  revalidatePath(`/requests/${requestId}`);
}

export async function selectWinner(requestId: string, formData: FormData) {
  const offerId = String(formData.get("offer_id") || "");
  const note = String(formData.get("note") || "").trim();
  if (!offerId) return;

  const supabase = await createClient();
  const { data: req } = await supabase
    .from("requests")
    .select("stage")
    .eq("id", requestId)
    .single();
  if (!req || req.stage !== "winner") return;

  await supabase
    .from("requests")
    .update({ winner_offer_id: offerId, winner_note: note || null, stage: "documents" })
    .eq("id", requestId);

  revalidatePath(`/requests/${requestId}`);
}

export async function toggleDoc(requestId: string, docKey: string, checked: boolean) {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return;

  await supabase.from("request_documents").upsert({
    request_id: requestId,
    doc_key: docKey,
    checked,
    checked_by: user.id,
    checked_at: new Date().toISOString(),
  });

  revalidatePath(`/requests/${requestId}`);
}

export async function advanceToPayment(requestId: string) {
  const supabase = await createClient();
  const { data: req } = await supabase
    .from("requests")
    .select("proc_code, stage")
    .eq("id", requestId)
    .single();
  if (!req || req.stage !== "documents") {
    fail(`/requests/${requestId}`, "The request is not in the documents stage.");
  }

  const { data: docs } = await supabase
    .from("request_documents")
    .select("doc_key, checked")
    .eq("request_id", requestId);

  const docsMap: Record<string, boolean> = {};
  (docs ?? []).forEach((d) => {
    docsMap[d.doc_key] = d.checked;
  });

  if (!documentsComplete(req.proc_code, docsMap)) {
    fail(`/requests/${requestId}`, "Required documents are missing.");
  }

  // every procedure, DIR included, goes through the payment stage: payment authorization (PA) with dual approval.
  await supabase.from("requests").update({ stage: "payment" }).eq("id", requestId);

  revalidatePath(`/requests/${requestId}`);
  redirect(`/requests/${requestId}`);
}

/**
 * Advance payment: goes to the payment stage WITHOUT the invoice (07). Every other required document must be there, and
 * a proforma / quotation / order confirmation (folder 03 or 06) must be uploaded. The payment authorization is then
 * prepared as an advance (see createPaymentAuthorization): the invoice has to be linked within 30 days.
 */
export async function advanceToPaymentAsAdvance(requestId: string) {
  const path = `/requests/${requestId}`;
  const supabase = await createClient();
  const { data: req } = await supabase.from("requests").select("proc_code, stage").eq("id", requestId).single();
  if (!req || req.stage !== "documents") fail(path, "The request is not in the documents stage.");

  const { data: docs } = await supabase.from("request_documents").select("doc_key, checked").eq("request_id", requestId);
  const docsMap: Record<string, boolean> = {};
  (docs ?? []).forEach((d) => {
    docsMap[d.doc_key] = d.checked;
  });
  // only the invoice may be missing
  if (!documentsComplete(req.proc_code, { ...docsMap, "07": true })) fail(path, "Required documents are missing.");

  const { count: proofs } = await supabase
    .from("request_files")
    .select("id", { count: "exact", head: true })
    .eq("request_id", requestId)
    .in("doc_key", ADVANCE_PROOF_DOC_KEYS);
  if (!proofs) {
    fail(path, "Advance payment: upload the proforma / quotation / order confirmation first (folder 03 Quotations received or 06 Purchase order).");
  }

  await supabase.from("requests").update({ stage: "payment" }).eq("id", requestId);
  await supabase.from("audit_log").insert({ request_id: requestId, action: "advance_payment_stage" });

  revalidatePath(path);
  redirect(path);
}

/**
 * Payment authorization (form PR04.AA05). Prepared by the person who compiled the request
 * (Budget Holder) or the PM while the request is in the payment stage; CAR / RAC approve it.
 * There can be several per request (advance, balance...).
 */
export async function createPaymentAuthorization(requestId: string, formData: FormData) {
  const path = `/requests/${requestId}`;
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) fail(path, "Session expired, please log in again.");

  const { data: req } = await supabase
    .from("requests")
    .select("id, code, description, proc_code, coordination_cost, pm_required, stage, initiated_by, currency")
    .eq("id", requestId)
    .single();
  if (!req || req.stage !== "payment") fail(path, "The request is not in the payment stage.");

  // the PM now signs the payment, so only the person who compiled the request prepares it
  if (req.initiated_by !== user.id) {
    fail(path, "Only the person who compiled the request (Budget Holder) can prepare a payment authorization.");
  }

  const text = (k: string) => String(formData.get(k) || "").trim();
  const num = (k: string): number | null | typeof NaN => {
    const v = text(k).replace(",", ".");
    if (v === "") return null;
    const n = parseFloat(v);
    return Number.isFinite(n) ? n : NaN;
  };

  const amount = num("amount");
  if (amount === null || Number.isNaN(amount) || amount <= 0) fail(path, "Enter a valid amount to be paid.");
  const balance = num("balance_after");
  const euro = num("euro_equivalent");
  if (Number.isNaN(balance) || Number.isNaN(euro)) fail(path, "Balance and Euro equivalent must be numbers.");
  const description = text("description");
  const beneficiary = text("beneficiary");
  if (!description || !beneficiary) fail(path, "Description of the payment and beneficiary are required.");
  const paymentType = text("payment_type");
  if (!["bank_transfer", "cash", "credit_card", "other"].includes(paymentType)) fail(path, "Choose the payment type.");
  const typeOther = text("payment_type_other");
  if (paymentType === "other" && !typeOther) fail(path, "Specify the payment type.");

  // advance payment: the invoice does not exist yet
  const isAdvance = text("is_advance") === "on";
  const advanceReason = text("advance_reason");
  const advanceReasonOther = text("advance_reason_other");
  if (isAdvance) {
    if (!(advanceReason in ADVANCE_REASONS)) fail(path, "Advance payment: choose the reason why there is no invoice yet.");
    if (advanceReason === "other" && !advanceReasonOther) fail(path, "Advance payment: specify the reason.");
    // the document that justifies the amount (proforma, quotation, order confirmation) must already be uploaded
    const { count: proofs } = await supabase
      .from("request_files")
      .select("id", { count: "exact", head: true })
      .eq("request_id", requestId)
      .in("doc_key", ADVANCE_PROOF_DOC_KEYS);
    if (!proofs) {
      fail(path, "Advance payment: upload the proforma / quotation / order confirmation first (folder 03 Quotations received or 06 Purchase order).");
    }
    // whoever has advances past the 30 days without invoice cannot open new ones
    const { data: openAdv } = await supabase
      .from("payment_authorizations")
      .select("authorized_at, created_at")
      .eq("prepared_by", user.id)
      .eq("is_advance", true)
      .is("invoice_id", null);
    if ((openAdv ?? []).some((a) => isAdvanceOverdue(a))) {
      fail(path, "You have advance payments still without invoice after 30 days: link the invoices (Advances page) before opening a new one.");
    }
  }

  // without invoice the payment can only be an advance (the invoice folder 07 is empty and no invoice is registered)
  if (!isAdvance) {
    const [{ data: inv07 }, { count: invCount }] = await Promise.all([
      supabase.from("request_documents").select("checked").eq("request_id", requestId).eq("doc_key", "07").maybeSingle(),
      supabase.from("invoices").select("id", { count: "exact", head: true }).eq("request_id", requestId),
    ]);
    if (!inv07?.checked && !invCount) {
      fail(
        path,
        "THE INVOICE IS NOT AVAILABLE YET. To authorize this payment before the invoice arrives, tick the box \"Advance payment — the invoice is not available yet\" at the top of this form, choose the reason, and make sure the proforma / quotation / order confirmation is uploaded in folder 03 Quotations received or 06 Purchase order."
      );
    }
  }

  const chosen = isAdvance ? [] : formData.getAll("invoice_ids").map(String).filter(Boolean);
  let invoiceId: string | null = chosen[0] ?? null;
  if (!invoiceId && !isAdvance) {
    // No invoice chosen: if the request has exactly one invoice not yet covered by a payment
    // authorization, it is the one this payment refers to (so "PA signed" gets ticked on approval).
    const [{ data: invs }, { data: used }] = await Promise.all([
      supabase.from("invoices").select("id").eq("request_id", requestId),
      supabase.from("payment_authorizations").select("id, invoice_id").eq("request_id", requestId),
    ]);
    const paIds = (used ?? []).map((u) => u.id);
    const { data: extra } = paIds.length
      ? await supabase.from("payment_authorization_invoices").select("invoice_id").in("payment_authorization_id", paIds)
      : { data: [] as { invoice_id: string }[] };
    const usedIds = new Set(
      [...(used ?? []), ...(extra ?? [])].map((u) => u.invoice_id).filter((v): v is string => !!v)
    );
    const free = (invs ?? []).filter((i) => !usedIds.has(i.id));
    if (free.length === 1) invoiceId = free[0].id;
  }
  // always the currency of the IR (the form shows it read-only)
  const currency = (req.currency || "EUR").toUpperCase();

  const { data: created, error } = await supabase.from("payment_authorizations").insert({
    request_id: requestId,
    invoice_id: invoiceId,
    description,
    bank_description: text("bank_description") || null,
    payment_type: paymentType,
    payment_type_other: paymentType === "other" ? typeOther : null,
    beneficiary,
    payment_details: text("payment_details") || null,
    amount,
    balance_after: balance,
    currency,
    euro_equivalent: euro,
    prepared_by: user.id,
    is_advance: isAdvance,
    advance_reason: isAdvance ? advanceReason : null,
    advance_reason_other: isAdvance && advanceReason === "other" ? advanceReasonOther : null,
  }).select("id").single();
  if (error || !created) fail(path, error?.message ?? "Unable to save the payment authorization.");

  // the further invoices ticked on the form
  for (const extraId of chosen.slice(1)) {
    const { error: linkError } = await supabase.rpc("add_pa_invoice", { pa_id: created.id, inv_id: extraId });
    if (linkError) fail(path, `Payment authorization saved, but an invoice was not linked: ${linkError.message}`);
  }

  await supabase.from("audit_log").insert({
    request_id: requestId,
    user_id: user.id,
    action: isAdvance ? "advance_payment_prepared" : "payment_authorization_prepared",
  });

  await notifyPaymentAuthorizers({
    supabase,
    requestId,
    preparerId: user.id,
    req,
    amount,
    currency,
    beneficiary,
  });

  revalidatePath(path);
  redirect(path);
}

/** Emails the PM and CAR / RAC who must sign (the designated approver for the role, else every holder) that a PA is waiting. */
async function notifyPaymentAuthorizers(params: {
  supabase: Awaited<ReturnType<typeof createClient>>;
  requestId: string;
  preparerId: string;
  req: { code: string; description: string; proc_code: ProcCode; coordination_cost: boolean; pm_required: boolean; initiated_by: string | null };
  amount: number;
  currency: string;
  beneficiary: string;
}) {
  const { supabase, requestId, preparerId, req, amount, currency, beneficiary } = params;
  try {
    const { data: prep } = await supabase.from("profiles").select("full_name, email").eq("id", preparerId).maybeSingle();
    const preparedBy = prep ? `${prep.full_name}${prep.email ? ` (${prep.email})` : ""}` : "The Budget Holder";
    const roles = paymentSlots({
      procCode: req.proc_code,
      coordinationCost: req.coordination_cost,
      pmRequired: req.pm_required,
    }).flatMap((sl) => sl.roles);
    if (roles.length === 0) return;

    const { data: designated } = await supabase
      .from("request_approvers")
      .select("user_id, signer_role")
      .eq("request_id", requestId)
      .in("signer_role", roles);
    // one designated person per slot; a slot nobody was designated for falls back to every holder of its roles
    const designatedRows = designated ?? [];
    const ids = designatedRows.map((d) => d.user_id);
    const { data: request } = await supabase.from("requests").select("country").eq("id", requestId).single();
    const holders = await holdersFor(supabase, request?.country ?? HQ, roles);
    for (const sl of paymentSlots({
      procCode: req.proc_code,
      coordinationCost: req.coordination_cost,
      pmRequired: req.pm_required,
    })) {
      if (!designatedRows.some((d) => sl.roles.includes(d.signer_role as Role))) {
        ids.push(...holders.filter((h) => sl.roles.includes(h.role)).map((h) => h.user_id));
      }
    }
    const targets = Array.from(new Set(ids)).filter((id) => id !== preparerId && id !== req.initiated_by);
    if (targets.length === 0) return;

    const { data: profiles } = await supabase.from("profiles").select("id, full_name, email").in("id", targets);
    const pmIds = req.pm_required
      ? (await slotApprovers(supabase, requestId, paymentSlots({ procCode: req.proc_code, coordinationCost: req.coordination_cost, pmRequired: true })))
          .filter((a) => a.slot.roles.includes("PM"))
          .map((a) => a.userId)
      : [];

    const h = await headers();
    const host = h.get("x-forwarded-host") ?? h.get("host");
    const proto = h.get("x-forwarded-proto") ?? "https";
    const link = host ? `${proto}://${host}/requests/${requestId}` : "";

    for (const p of profiles ?? []) {
      if (!p.email) continue;
      await sendEmail({
        to: p.email,
        subject: `IR ${req.code}: payment authorization to approve (from ${preparedBy.split(" (")[0]})`,
        html: `<p>Hello ${escapeHtml(p.full_name)},</p>
<p><b>${escapeHtml(preparedBy)}</b> has prepared a payment authorization that is waiting for your approval:</p>
<p><b>${escapeHtml(req.code)}</b><br>${escapeHtml(req.description)}<br>${amount} ${escapeHtml(currency)} — ${escapeHtml(beneficiary)}</p>
${req.pm_required && !pmIds.includes(p.id) ? "<p>The PM signs first: you will receive another email when it is your turn.</p>" : ""}
${link ? `<p><a href="${link}">Open the request in PAS</a></p>` : ""}`,
      });
    }
  } catch {
    // notification is best effort
  }
}

/**
 * PM and CAR / RAC approve a payment authorization (dual authorization). Each call gives one signature;
 * the database authorizes the PA, and closes the request when the winning offer is fully paid, once all
 * the required signatures are in.
 */
/**
 * Additional service after (or during) payment: the Budget Holder records an increment, up to 50% of the
 * initial value of the supply in total. The database checks the limit and reopens the payment stage.
 */
export async function addIncrement(requestId: string, formData: FormData) {
  const path = `/requests/${requestId}`;
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) fail(path, "Session expired, please log in again.");
  const amount = parseFloat(String(formData.get("amount") || "").replace(",", "."));
  const reason = String(formData.get("reason") || "").trim();
  if (!Number.isFinite(amount) || amount <= 0) fail(path, "Enter a valid additional amount.");
  if (!reason) fail(path, "The reason for the additional service is required.");

  const { data: r0 } = await supabase
    .from("requests")
    .select("estimated_price, increment_amount, winner_offer_id, currency")
    .eq("id", requestId)
    .single();
  if (r0) {
    const { data: offer } = r0.winner_offer_id
      ? await supabase.from("offers").select("price").eq("id", r0.winner_offer_id).maybeSingle()
      : { data: null };
    const cap = Math.round((offer?.price ?? r0.estimated_price) * 0.5 * 100) / 100;
    const left = Math.max(cap - Number(r0.increment_amount ?? 0), 0);
    if (amount > left + 0.005) {
      fail(
        path,
        `The additional service cannot exceed 50 percent of the initial value: you can add at most ${left.toFixed(2)} ${r0.currency}.`
      );
    }
  }

  const { error } = await supabase.rpc("add_increment", { req_id: requestId, amount, reason });
  if (error) fail(path, error.message);

  revalidatePath(path);
  revalidatePath("/");
  redirect(path);
}

/** Adds a further invoice to a payment authorization already prepared. */
export async function addPaInvoice(paId: string, requestId: string, formData: FormData) {
  const path = `/requests/${requestId}`;
  const supabase = await createClient();
  const invoiceId = String(formData.get("invoice_id") || "").trim();
  if (!invoiceId) fail(path, "Choose the invoice to add.");

  const { error } = await supabase.rpc("add_pa_invoice", { pa_id: paId, inv_id: invoiceId });
  if (error) fail(path, error.message);

  revalidatePath(path);
  revalidatePath("/invoices");
  redirect(path);
}

/** Links the invoice that finally arrived to an advance payment (closes the advance). */
export async function linkAdvanceInvoice(paId: string, requestId: string, formData: FormData) {
  const path = `/requests/${requestId}`;
  const supabase = await createClient();
  const invoiceId = String(formData.get("invoice_id") || "").trim();
  if (!invoiceId) fail(path, "Choose the invoice to link.");

  const { error } = await supabase.rpc("link_advance_invoice", { pa_id: paId, inv_id: invoiceId });
  if (error) fail(path, error.message);

  revalidatePath(path);
  revalidatePath("/advances");
  redirect(path);
}

export async function authorizePaymentAuth(paId: string, requestId: string, role: Role) {
  const path = `/requests/${requestId}`;
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) fail(path, "Session expired, please log in again.");

  const { data: req } = await supabase
    .from("requests")
    .select("code, description, estimated_price, currency, proc_code, coordination_cost, pm_required, initiated_by")
    .eq("id", requestId)
    .single();
  if (!req) fail(path, "Request not found.");

  const slots = paymentSlots({
    procCode: req.proc_code,
    coordinationCost: req.coordination_cost,
    pmRequired: req.pm_required,
  });
  if (!slots.some((sl) => sl.roles.includes(role))) {
    fail(path, `This payment must be authorized by: ${slots.map(slotLabel).join(" + ")}.`);
  }

  const { data: paSigned } = await supabase
    .from("payment_authorization_signatures")
    .select("signer_role")
    .eq("payment_authorization_id", paId);
  const mySlot = slots.find((sl) => sl.roles.includes(role));
  if (mySlot && (await notDesignatedFor(supabase, requestId, mySlot, role, user!.id))) {
    fail(path, "You are not the approver designated for this request.");
  }
  if (mySlot && waitingForPm(mySlot, slots, (paSigned ?? []).map((x) => x.signer_role as Role))) {
    fail(path, "The PM signs first: you can authorize this payment after the PM has signed.");
  }

  const { data: result, error } = await supabase.rpc("authorize_payment", { pa_id: paId, as_role: role });
  if (error) fail(path, error.message);
  const outcome = (result ?? {}) as { authorized?: boolean; pending?: string[][] };

  const { data: pa } = await supabase
    .from("payment_authorizations")
    .select("prepared_by, amount, currency, beneficiary")
    .eq("id", paId)
    .maybeSingle();

  if (pa) {
    // preparer and approvers are all told; the order (PM first) decides whose turn it is
    const pendingRoles = (outcome.pending ?? []).flat();
    await notifySignature({
      supabase,
      requestId,
      signerId: user.id,
      role,
      phase: "payment",
      slots,
      openSlots: outcome.authorized ? [] : slots.filter((sl) => sl.roles.some((r) => pendingRoles.includes(r))),
      initiatorId: pa.prepared_by,
      req: { code: req.code, description: req.description, estimated_price: pa.amount, currency: pa.currency },
    });
  }

  if (pa && outcome.authorized) {
    // Contracts is told it can pay
    await notifyContractsOfPayment({
      supabase,
      requestId,
      excludeUserId: user.id,
      directPurchase: false,
      req: {
        code: req.code,
        description: `${req.description} — payment of ${pa.amount} ${pa.currency} to ${pa.beneficiary}`,
        estimated_price: pa.amount,
        currency: pa.currency,
      },
    });
  }

  revalidatePath(path);
  redirect(path);
}

/** ADMIN-only hard delete (RLS "ADMIN deletes requests" enforces it too). */
export async function deleteRequest(requestId: string): Promise<{ ok: boolean; error?: string }> {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return { ok: false, error: "Session expired, please log in again." };

  const { data, error } = await supabase.from("requests").delete().eq("id", requestId).select("id");
  if (error) return { ok: false, error: error.message };
  // RLS filters rows silently: zero deleted rows means the caller isn't allowed.
  if (!data || data.length === 0) return { ok: false, error: "You are not allowed to delete this request." };

  revalidatePath("/");
  return { ok: true };
}
