// Who holds which role on a request, depending on its country: "IT" (headquarters) uses pas.user_roles,
// a country office uses pas.country_roles (RAC and ADMIN of the headquarters are valid everywhere).
// The database enforces the same rule (pas_0073); here it decides what is shown and who is emailed.
import type { createClient } from "@/lib/supabase/server";
import type { Role } from "@/lib/domain/procedures";
import type { Country, CountryRole } from "@/lib/domain/countries";

type Supabase = Awaited<ReturnType<typeof createClient>>;

export const HQ = "IT";

export async function rolesFor(supabase: Supabase, userId: string, country: string): Promise<Set<Role>> {
  const { data: hq } = await supabase.from("user_roles").select("role").eq("user_id", userId);
  const hqRoles = (hq ?? []).map((r) => r.role as Role);
  if (country === HQ) return new Set(hqRoles);
  const { data: own } = await supabase.from("country_roles").select("role").eq("user_id", userId).eq("country", country);
  return new Set<Role>([
    ...(own ?? []).map((r) => r.role as Role),
    ...hqRoles.filter((r) => r === "RAC" || r === "ADMIN"),
  ]);
}

export async function holdersFor(
  supabase: Supabase,
  country: string,
  roles: Role[]
): Promise<{ user_id: string; role: Role }[]> {
  if (country === HQ) {
    const { data } = await supabase.from("user_roles").select("user_id, role").in("role", roles);
    return (data ?? []) as { user_id: string; role: Role }[];
  }
  const lists = await Promise.all(
    Array.from(new Set(roles)).map(async (role) => {
      const { data } = await supabase.rpc("country_role_holders", { c: country, r: role });
      return (data ?? []).map((p) => ({ user_id: p.id, role }));
    })
  );
  return lists.flat();
}

/** Countries the user works in (every active one for RAC / ADMIN of the headquarters), with their own roles. */
export async function myCountries(
  supabase: Supabase,
  userId: string,
  hqRoles: Role[]
): Promise<{ countries: Country[]; own: { country: string; role: CountryRole }[] }> {
  const [{ data: list }, { data: own }] = await Promise.all([
    supabase.from("countries").select("code, name, currency, active").order("name"),
    supabase.from("country_roles").select("country, role").eq("user_id", userId),
  ]);
  const mine = (own ?? []) as { country: string; role: CountryRole }[];
  const all = hqRoles.includes("RAC") || hqRoles.includes("ADMIN");
  return {
    countries: ((list ?? []) as Country[]).filter(
      (c) => mine.some((m) => m.country === c.code) || (all && c.active)
    ),
    own: mine,
  };
}
