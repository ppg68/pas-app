import Link from "next/link";
import { notFound } from "next/navigation";
import RequestList from "@/components/requests/RequestList";
import { createClient } from "@/lib/supabase/server";
import { rolesFor } from "@/lib/domain/countryRoles";

/** Purchase requests of one country office (the database shows them only to who works there). */
export default async function CountryPage({ params }: { params: Promise<{ code: string }> }) {
  const code = (await params).code.toUpperCase();
  const supabase = await createClient();
  const [{ data: country }, { data: userData }] = await Promise.all([
    supabase.from("countries").select("code, name, currency, active").eq("code", code).maybeSingle(),
    supabase.auth.getUser(),
  ]);
  if (!country) notFound();
  const roles = await rolesFor(supabase, userData.user?.id ?? "", code);
  if (roles.size === 0) notFound();

  return (
    <>
      {country.active && !roles.has("BH") && (
        <p className="hint" style={{ marginBottom: 12 }}>
          To open a request here you need the Budget Holder role in {country.name} (Team → PAS Paesi). Your headquarters
          roles do not count in a country.
        </p>
      )}
      {roles.has("BH") && country.active && (
        <p style={{ marginBottom: 12 }}>
          <Link href={`/paesi/${code}/new`} className="primary">
            New purchase request
          </Link>
        </p>
      )}
      <RequestList country={code} title={`${country.name} — purchase requests`} />
    </>
  );
}
