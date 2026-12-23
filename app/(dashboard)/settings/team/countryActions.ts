"use server";

import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";
import { COUNTRY_ROLES, type CountryRole } from "@/lib/domain/countries";

// Every change is allowed only to an ADMIN by the database policies (pas_0073).

function fail(message: string): never {
  redirect(`/settings/team?error=${encodeURIComponent(message)}`);
}

export async function addCountry(formData: FormData) {
  const code = String(formData.get("code") || "").trim().toUpperCase();
  const name = String(formData.get("name") || "").trim();
  const currency = String(formData.get("currency") || "").trim().toUpperCase();
  if (!/^[A-Z]{2}$/.test(code) || code === "IT") fail("The country code is two letters (IT is the headquarters).");
  if (!name || !/^[A-Z]{3}$/.test(currency)) fail("Enter the country name and the three-letter currency code.");
  const apName = String(formData.get("ap_name") || "").trim();
  if (!apName) fail("Enter the country as written in Approved projects (used to list its projects).");

  const supabase = await createClient();
  const { error } = await supabase.from("countries").insert({ code, name, currency, ap_name: apName });
  if (error) fail(error.code === "23505" ? `The country ${code} already exists.` : error.message);
  revalidatePath("/settings/team");
}

export async function setCountryActive(code: string, active: boolean) {
  const supabase = await createClient();
  const { data, error } = await supabase.from("countries").update({ active }).eq("code", code).select("code");
  if (error) fail(error.message);
  if (!data?.length) fail("The country was not changed (only an ADMIN can do it).");
  revalidatePath("/settings/team");
}

export async function addCountryRole(formData: FormData) {
  const email = String(formData.get("email") || "").trim().toLowerCase();
  const country = String(formData.get("country") || "");
  const role = String(formData.get("role") || "") as CountryRole;
  if (!email || !country || !COUNTRY_ROLES.includes(role)) fail("Enter an email address and choose country and role.");

  const supabase = await createClient();
  const { data: profile } = await supabase.from("profiles").select("id").eq("email", email).maybeSingle();

  // not signed in yet: the role waits and is applied at the first sign-in
  const { error } = profile
    ? await supabase.from("country_roles").insert({ user_id: profile.id, country, role })
    : await supabase.from("pending_country_roles").insert({ email, country, role });
  if (error) fail(error.code === "23505" ? "This person already has that role in that country." : error.message);
  revalidatePath("/settings/team");
}

export async function removeCountryRole(userId: string, country: string, role: CountryRole) {
  const supabase = await createClient();
  const { error } = await supabase
    .from("country_roles")
    .delete()
    .eq("user_id", userId)
    .eq("country", country)
    .eq("role", role);
  if (error) fail(error.message);
  revalidatePath("/settings/team");
}

export async function cancelPendingCountry(email: string, country: string, role: CountryRole) {
  const supabase = await createClient();
  const { error } = await supabase
    .from("pending_country_roles")
    .delete()
    .eq("email", email)
    .eq("country", country)
    .eq("role", role);
  if (error) fail(error.message);
  revalidatePath("/settings/team");
}
