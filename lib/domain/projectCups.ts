import type { SupabaseClient } from "@supabase/supabase-js";

/** Key used for project codes everywhere: trimmed and upper-cased. */
export function projectKey(code: string | null | undefined): string {
  return (code ?? "").trim().toUpperCase();
}

/**
 * CUP of each project, read from Progetti approvati through pas.project_cups().
 * Plain object (serialisable for client components) keyed by projectKey(code).
 * Empty if the function is missing or access is denied.
 */
export async function fetchProjectCups(
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  supabase: SupabaseClient<any, any, any>
): Promise<Record<string, string>> {
  const { data } = await supabase.rpc("project_cups");
  const out: Record<string, string> = {};
  ((data ?? []) as { codice: string; cup: string }[]).forEach((r) => {
    if (r.cup) out[r.codice] = r.cup;
  });
  return out;
}

export type ProjectCodes = { cup: string | null; donor: string | null };

/** CUP\AID and official donor project code of each project (Progetti approvati), keyed by projectKey(code). */
export async function fetchProjectCodes(
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  supabase: SupabaseClient<any, any, any>
): Promise<Record<string, ProjectCodes>> {
  const { data } = await supabase.rpc("project_codes");
  const out: Record<string, ProjectCodes> = {};
  ((data ?? []) as { codice: string; cup: string | null; donor_code: string | null }[]).forEach((r) => {
    out[r.codice] = { cup: r.cup, donor: r.donor_code };
  });
  return out;
}

export function cupForProject(cups: Record<string, string>, code: string | null | undefined): string | null {
  return cups[projectKey(code)] ?? null;
}

export type ProjectOption = { code: string; title: string | null };

/** Projects of Progetti approvati with the flag "Conta progetto" (pas.project_list()), for the project-code drop-down. */
export async function fetchProjectList(
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  supabase: SupabaseClient<any, any, any>,
  /** country office: only its projects */
  country?: string
): Promise<ProjectOption[]> {
  const { data } = country
    ? await supabase.rpc("country_project_list", { c: country })
    : await supabase.rpc("project_list");
  return ((data ?? []) as { codice: string; titolo: string | null }[]).map((r) => ({ code: r.codice, title: r.titolo }));
}

/** Error message if some code is not in the list (an empty list = function missing: no check). */
export function unknownProjects(list: ProjectOption[], codes: string[]): string | null {
  if (list.length === 0) return null;
  const known = new Set(list.map((p) => projectKey(p.code)));
  const bad = codes.filter((c) => c && !known.has(projectKey(c)));
  return bad.length ? `Project code not found among the approved projects: ${bad.join(", ")}. Choose it from the list.` : null;
}
