"use client";

import { createContext, useContext, useEffect, useMemo, useRef, useState, type InputHTMLAttributes } from "react";
import { createClient } from "@/lib/supabase/client";

type Option = { code: string; title: string | null };

/** Country office whose projects are listed; empty = headquarters (every project). */
export const ProjectCountry = createContext("");

// one request per page load and country, shared by every ProjectInput
const cache = new Map<string, Promise<Option[]>>();
function loadProjects(country: string): Promise<Option[]> {
  let list = cache.get(country);
  if (!list) {
    list = (async () => {
      // functions added by pas_0071 / pas_0074, not in the generated types
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const db = createClient() as any;
      const { data } = country ? await db.rpc("country_project_list", { c: country }) : await db.rpc("project_list");
      return ((data ?? []) as { codice: string; titolo: string | null }[]).map((r) => ({ code: r.codice, title: r.titolo }));
    })().catch(() => []);
    cache.set(country, list);
  }
  return list;
}

const MAX_SHOWN = 60;

/** Codes that START with what is typed first (20 -> 20E, 200IT, 209E...), then codes containing it, then titles containing it. */
function search(options: Option[], query: string): Option[] {
  const q = query.trim().toUpperCase();
  if (!q) return options.slice(0, MAX_SHOWN);
  const starts: Option[] = [];
  const contains: Option[] = [];
  const inTitle: Option[] = [];
  for (const o of options) {
    const code = o.code.toUpperCase();
    if (code.startsWith(q)) starts.push(o);
    else if (code.includes(q)) contains.push(o);
    else if ((o.title ?? "").toUpperCase().includes(q)) inTitle.push(o);
  }
  return [...starts, ...contains, ...inTitle].slice(0, MAX_SHOWN);
}

/**
 * Text input with a search list of the projects of Progetti approvati that count as a project (flag "Conta progetto",
 * pas.project_list()). Suggestion only: whatever is typed is kept (older contracts may use codes outside the list).
 * Works with controlled (value/onChange) and uncontrolled (defaultValue) inputs.
 */
export default function ProjectInput(props: InputHTMLAttributes<HTMLInputElement>) {
  const { onChange, onFocus, onKeyDown, onBlur, ...rest } = props;
  const ref = useRef<HTMLInputElement>(null);
  const country = useContext(ProjectCountry);
  const [options, setOptions] = useState<Option[]>([]);
  const [query, setQuery] = useState(String(props.value ?? props.defaultValue ?? ""));
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(-1);

  useEffect(() => {
    let alive = true;
    loadProjects(country).then((o) => alive && setOptions(o));
    return () => {
      alive = false;
    };
  }, [country]);

  const shown = useMemo(() => search(options, query), [options, query]);

  function pick(code: string) {
    const el = ref.current;
    if (!el) return;
    // goes through the native setter so React (controlled or not) sees a normal input event
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set?.call(el, code);
    el.dispatchEvent(new Event("input", { bubbles: true }));
    setQuery(code);
    setOpen(false);
    setActive(-1);
  }

  return (
    <div style={{ position: "relative" }}>
      <input
        {...rest}
        ref={ref}
        autoComplete="off"
        onChange={(e) => {
          setQuery(e.target.value);
          setOpen(true);
          setActive(-1);
          onChange?.(e);
        }}
        onFocus={(e) => {
          setOpen(true);
          onFocus?.(e);
        }}
        onBlur={(e) => {
          setOpen(false);
          onBlur?.(e);
        }}
        onKeyDown={(e) => {
          if (open && shown.length > 0) {
            if (e.key === "ArrowDown") {
              e.preventDefault();
              setActive((a) => Math.min(a + 1, shown.length - 1));
            } else if (e.key === "ArrowUp") {
              e.preventDefault();
              setActive((a) => Math.max(a - 1, 0));
            } else if (e.key === "Enter" && active >= 0) {
              e.preventDefault();
              pick(shown[active].code);
            } else if (e.key === "Escape") {
              setOpen(false);
            }
          }
          onKeyDown?.(e);
        }}
      />
      {open && shown.length > 0 && (
        <ul
          role="listbox"
          style={{
            position: "absolute",
            zIndex: 30,
            top: "100%",
            left: 0,
            width: "min(460px, 85vw)",
            maxHeight: 280,
            overflowY: "auto",
            margin: "2px 0 0",
            padding: 4,
            listStyle: "none",
            background: "#fff",
            border: "1px solid var(--line)",
            borderRadius: 8,
            boxShadow: "0 6px 20px rgba(0,0,0,0.12)",
          }}
        >
          {shown.map((o, i) => (
            <li
              key={o.code}
              role="option"
              aria-selected={i === active}
              onMouseDown={(e) => {
                e.preventDefault();
                pick(o.code);
              }}
              onMouseEnter={() => setActive(i)}
              ref={(el) => {
                if (el && i === active) el.scrollIntoView({ block: "nearest" });
              }}
              style={{
                display: "flex",
                gap: 8,
                alignItems: "baseline",
                padding: "5px 8px",
                borderRadius: 6,
                cursor: "pointer",
                fontSize: 13,
                background: i === active ? "#EEF1F6" : "transparent",
              }}
            >
              <strong style={{ minWidth: 62 }}>{o.code}</strong>
              <span style={{ color: "var(--ink-soft)", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                {o.title ?? ""}
              </span>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
