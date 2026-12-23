import { notFound } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import type { Role } from "@/lib/domain/procedures";
import { fetchProjectCups } from "@/lib/domain/projectCups";
import { holdersFor, rolesFor } from "@/lib/domain/countryRoles";
import NewRequestForm, { type Candidate } from "@/components/requests/NewRequestForm";

/** New purchase request of a country office: same form as the headquarters, with the people of the country. */
export default async function NewCountryRequestPage({
  params,
  searchParams,
}: {
  params: Promise<{ code: string }>;
  searchParams: Promise<{ error?: string }>;
}) {
  const code = (await params).code.toUpperCase();
  const { error } = await searchParams;
  const supabase = await createClient();
  const [{ data: country }, { data: userData }] = await Promise.all([
    supabase.from("countries").select("code, name, currency, active").eq("code", code).maybeSingle(),
    supabase.auth.getUser(),
  ]);
  const userId = userData.user?.id ?? "";
  const myRoles = await rolesFor(supabase, userId, code);
  if (!country?.active || !myRoles.has("BH")) notFound();

  const [projectCups, holders, { data: profiles }] = await Promise.all([
    fetchProjectCups(supabase),
    holdersFor(supabase, code, ["PM", "CAR", "RAC"]),
    supabase.from("profiles").select("id, full_name, email"),
  ]);
  const profileById = new Map((profiles ?? []).map((p) => [p.id, p]));
  const candidates: Partial<Record<Role, Candidate[]>> = {};
  // The creator can never sign their own request, so they are not offered.
  const others = holders.filter((h) => h.user_id !== userId);
  // the administration signature of a country is its CAR; the RAC of the headquarters is offered for that slot
  // only when the country has no CAR (RAC-only slots, e.g. tenders, always list the RAC: see slotCandidates)
  others.forEach((h) => {
    const p = profileById.get(h.user_id);
    if (!p?.email) return;
    (candidates[h.role] ??= []).push({ id: p.id, name: p.full_name, email: p.email });
  });
  Object.values(candidates).forEach((list) => list.sort((a, b) => a.name.localeCompare(b.name)));

  return (
    <div style={{ maxWidth: 640 }}>
      <h1 style={{ marginBottom: 16 }}>New purchase request — {country.name}</h1>
      {error && <div className="banner error">{error}</div>}
      <NewRequestForm
        candidates={candidates}
        assignments={{}}
        projectCups={projectCups}
        creatorHasPmRole={myRoles.has("PM")}
        office={{ code, currency: country.currency }}
      />
    </div>
  );
}
