"use client";

import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";

const PANEL_WIDTH = 260;

/**
 * Excel-style autofilter for one column: search box plus a tick list of the values.
 * `selected` is null when the column is not filtered.
 */
export default function ColumnFilter({
  label,
  values,
  selected,
  onChange,
}: {
  label: string;
  values: () => string[];
  selected: Set<string> | null;
  onChange: (next: Set<string> | null) => void;
}) {
  const [pos, setPos] = useState<{ top: number; left: number } | null>(null);
  const [options, setOptions] = useState<string[]>([]);
  const [draft, setDraft] = useState<Set<string>>(new Set());
  const [query, setQuery] = useState("");
  const buttonRef = useRef<HTMLButtonElement>(null);
  const panelRef = useRef<HTMLDivElement>(null);
  const open = pos !== null;

  useEffect(() => {
    if (!open) return;
    const outside = (e: Event) => {
      const t = e.target as Node;
      return !panelRef.current?.contains(t) && !buttonRef.current?.contains(t);
    };
    const close = (e: Event) => {
      if (outside(e)) setPos(null);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setPos(null);
    };
    const onResize = () => setPos(null);
    document.addEventListener("mousedown", close);
    document.addEventListener("scroll", close, true);
    document.addEventListener("keydown", onKey);
    window.addEventListener("resize", onResize);
    return () => {
      document.removeEventListener("mousedown", close);
      document.removeEventListener("scroll", close, true);
      document.removeEventListener("keydown", onKey);
      window.removeEventListener("resize", onResize);
    };
  }, [open]);

  function toggleOpen() {
    if (open) {
      setPos(null);
      return;
    }
    const rect = buttonRef.current!.getBoundingClientRect();
    const list = values();
    setOptions(list);
    setDraft(new Set(selected ? list.filter((v) => selected.has(v)) : list));
    setQuery("");
    setPos({
      top: rect.bottom + 4,
      left: Math.max(8, Math.min(rect.left, window.innerWidth - PANEL_WIDTH - 8)),
    });
  }

  const q = query.trim().toLowerCase();
  const shown = q ? options.filter((v) => (v || "(blank)").toLowerCase().includes(q)) : options;
  const checkedShown = shown.filter((v) => draft.has(v));
  const allChecked = shown.length > 0 && checkedShown.length === shown.length;

  function search(text: string) {
    setQuery(text);
    // as in Excel: typing ticks exactly the matching values
    const t = text.trim().toLowerCase();
    setDraft(new Set(t ? options.filter((v) => (v || "(blank)").toLowerCase().includes(t)) : options));
  }

  function apply() {
    if (checkedShown.length === 0) return;
    onChange(checkedShown.length === options.length ? null : new Set(checkedShown));
    setPos(null);
  }

  return (
    <>
      <button
        ref={buttonRef}
        type="button"
        className={selected ? "col-filter active" : "col-filter"}
        title={`Filter by ${label}`}
        aria-label={`Filter by ${label}`}
        onClick={(e) => {
          e.stopPropagation();
          toggleOpen();
        }}
      >
        ▾
      </button>
      {pos &&
        createPortal(
          <div
            ref={panelRef}
            className="col-filter-panel"
            style={{ top: pos.top, left: pos.left, width: PANEL_WIDTH }}
            // the portal still bubbles React events to the header: keep clicks away from sorting
            onClick={(e) => e.stopPropagation()}
          >
            <input
              type="text"
              placeholder="Search…"
              value={query}
              autoFocus
              onChange={(e) => search(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter") apply();
              }}
            />
            <div className="col-filter-list" style={{ maxHeight: Math.max(120, window.innerHeight - pos.top - 110) }}>
              {shown.length > 0 && (
                <label>
                  <input
                    type="checkbox"
                    checked={allChecked}
                    onChange={() => setDraft(allChecked ? new Set() : new Set(shown))}
                  />
                  <strong>(Select all)</strong>
                </label>
              )}
              {shown.map((v) => (
                <label key={v}>
                  <input
                    type="checkbox"
                    checked={draft.has(v)}
                    onChange={() => {
                      const next = new Set(draft);
                      if (!next.delete(v)) next.add(v);
                      setDraft(next);
                    }}
                  />
                  <span>{v || "(blank)"}</span>
                </label>
              ))}
              {shown.length === 0 && <p>No matching values.</p>}
            </div>
            <div className="col-filter-actions">
              <button type="button" onClick={apply} disabled={checkedShown.length === 0}>
                OK
              </button>
              <button
                type="button"
                disabled={!selected}
                onClick={() => {
                  onChange(null);
                  setPos(null);
                }}
              >
                Clear filter
              </button>
            </div>
          </div>,
          document.body
        )}
    </>
  );
}
