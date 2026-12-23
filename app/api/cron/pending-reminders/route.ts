import { createClient } from "@supabase/supabase-js";
import type { Database } from "@/types/database.types";
import { sendEmail, escapeHtml } from "@/lib/notify";
import { buildDigests, type DigestInput, type DigestItem } from "@/lib/domain/pendingDigest";

export const dynamic = "force-dynamic";

/**
 * Monday reminder (Vercel Cron, see vercel.json, "Authorization: Bearer $CRON_SECRET"): payments waiting for a
 * signature, procedures to close for archiving and requests left partly authorized. One e-mail per person, only
 * to those who have something waiting.
 */
export async function GET(req: Request) {
  const secret = process.env.CRON_SECRET;
  if (!secret || req.headers.get("authorization") !== `Bearer ${secret}`) return new Response("Unauthorized", { status: 401 });
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) return new Response("Missing Supabase settings", { status: 500 });
  const supabase = createClient<Database, "pas">(url, key, { db: { schema: "pas" }, auth: { persistSession: false } });

  // requests imported from the old register have no procedure to follow here
  const { data: requests, error } = await supabase
    .from("requests")
    .select("id, code, description, stage, proc_code, coordination_cost, pm_required, initiated_by, currency, winner_offer_id, increment_amount")
    .eq("country", "IT") // country offices: reminders not yet available
    .in("stage", ["payment", "completed"])
    .is("archive_requested_at", null)
    .or("is_legacy.is.null,is_legacy.eq.false");
  if (error) return new Response(error.message, { status: 500 });
  if (!requests?.length) return Response.json({ emails: 0 });

  const ids = requests.map((r) => r.id);
  const offerIds = requests.map((r) => r.winner_offer_id).filter((v): v is string => !!v);
  const [pas, offers, approvers, roles, files] = await Promise.all([
    supabase
      .from("payment_authorizations")
      .select("id, request_id, status, amount, currency, euro_equivalent, beneficiary, prepared_by")
      .in("request_id", ids),
    supabase.from("offers").select("id, price").in("id", offerIds),
    supabase.from("request_approvers").select("request_id, user_id, signer_role").in("request_id", ids),
    supabase.from("user_roles").select("user_id, role"),
    supabase.from("request_files").select("request_id, doc_key").in("request_id", ids).in("doc_key", ["07", "10"]),
  ]);
  const paIds = (pas.data ?? []).map((a) => a.id);
  const signatures = await supabase
    .from("payment_authorization_signatures")
    .select("payment_authorization_id, signer_role, signed_by")
    .in("payment_authorization_id", paIds);
  const failed = [pas, offers, approvers, roles, files, signatures].find((x) => x.error);
  if (failed?.error) return new Response(failed.error.message, { status: 500 });

  const digests = buildDigests({
    requests,
    authorizations: pas.data ?? [],
    signatures: signatures.data ?? [],
    offers: offers.data ?? [],
    approvers: approvers.data ?? [],
    roles: roles.data ?? [],
    files: files.data ?? [],
  } as DigestInput);
  if (digests.size === 0) return Response.json({ emails: 0 });

  const { data: people } = await supabase.from("profiles").select("id, full_name, email").in("id", [...digests.keys()]);
  const site = process.env.NEXT_PUBLIC_SITE_URL ?? "https://pas-app-five.vercel.app";
  const section = (title: string, items: DigestItem[]) =>
    items.length
      ? `<h3>${title} (${items.length})</h3><ul>${items
          .map(
            (i) =>
              `<li><a href="${site}/requests/${i.requestId}"><b>${escapeHtml(i.code)}</b></a> — ${escapeHtml(i.description)}<br>${escapeHtml(i.note)}</li>`
          )
          .join("")}</ul>`
      : "";

  let sent = 0;
  for (const p of people ?? []) {
    const d = digests.get(p.id);
    if (!d || !p.email) continue;
    const total = d.toApprove.length + d.toClose.length + d.residual.length;
    const r = await sendEmail({
      to: p.email,
      subject: `PAS: ${total} procedure(s) waiting`,
      html: `<p>Hello ${escapeHtml(p.full_name)},</p><p>This is the weekly summary of what is still open in the PAS.</p>${section("Payments waiting for your signature", d.toApprove)}${section("Procedures to close for archiving", d.toClose)}${section("Partly authorized: the request stays open", d.residual)}`,
    });
    if (r.ok) sent++;
  }
  return Response.json({ emails: sent });
}
