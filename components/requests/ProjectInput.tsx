"use client";

import { useEffect, useId, useState, type InputHTMLAttributes } from "react";
import { createClient } from "@/lib/supabase/client";

type Option = { code: string; title: string | null };

// one request per page load, shared by every ProjectInput
let cache: Promise<Option[]> | null = null;
function loadProjects(): Promise<Option[]> {
  cache ??= (async () => {
    // function added by pas_0071, not in the generated types
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const { data } = await (createClient() as any).rpc("project_list");
    return ((data ?? []) as { codice: string; titolo: string | null }[]).map((r) => ({ code: r.codice, title: r.titolo }));
  })().catch(() => []);
  return cache;
}

/**
 * Text input with a type-ahead list of the projects of Progetti approvati that count as a project (flag "Conta progetto",
 * pas.project_list()). Suggestion only: whatever is typed is kept (older contracts may use codes outside the list).
 */
export default function ProjectInput(props: InputHTMLAttributes<HTMLInputElement>) {
  const id = useId();
  const [options, setOptions] = useState<Option[]>([]);
  useEffect(() => {
    let alive = true;
    loadProjects().then((o) => alive && setOptions(o));
    return () => {
      alive = false;
    };
  }, []);
  return (
    <>
      <input {...props} list={id} autoComplete="off" />
      <datalist id={id}>
        {options.map((o) => (
          <option key={o.code} value={o.code}>
            {o.title ?? ""}
          </option>
        ))}
      </datalist>
    </>
  );
}
