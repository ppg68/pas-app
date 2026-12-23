import { redirect } from "next/navigation";
import RequestList from "@/components/requests/RequestList";
import { createClient } from "@/lib/supabase/server";
import type { Role } from "@/lib/domain/procedures";
import { HQ, myCountries } from "@/lib/domain/countryRoles";

export default async function RequestListPage() {
  // who works only for a country office has nothing here: go to their country
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  const { data: hq } = await supabase.from("user_roles").select("role").eq("user_id", user?.id ?? "");
  if (!hq?.length) {
    const { countries } = await myCountries(supabase, user?.id ?? "", [] as Role[]);
    if (countries.length) redirect(`/paesi/${countries[0].code}`);
  }
  return <RequestList country={HQ} title="Requests" />;
}
