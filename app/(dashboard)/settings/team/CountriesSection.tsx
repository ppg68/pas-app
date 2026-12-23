import { createClient } from "@/lib/supabase/server";
import { ROLE_LABEL } from "@/lib/domain/procedures";
import { COUNTRY_ROLES, type Country, type CountryRole } from "@/lib/domain/countries";
import ConfirmForm from "@/components/ConfirmForm";
import { addCountry, addCountryRole, cancelPendingCountry, removeCountryRole, setCountryActive } from "./countryActions";

/** Team page, "PAS Paesi": the countries and who can do what in each of them. */
export default async function CountriesSection({ people }: { people: { id: string; full_name: string; email: string | null }[] }) {
  const supabase = await createClient();
  const [{ data: countries, error }, { data: roles }, { data: pending }] = await Promise.all([
    supabase.from("countries").select("code, name, currency, active").order("name"),
    supabase.from("country_roles").select("user_id, country, role"),
    supabase.from("pending_country_roles").select("email, country, role").order("email"),
  ]);
  const list = (countries ?? []) as Country[];
  const byId = new Map(people.map((p) => [p.id, p]));
  const label = (userId: string) => byId.get(userId)?.full_name || byId.get(userId)?.email || "unknown person";

  return (
    <section style={{ marginTop: 40 }}>
      <h2 style={{ fontSize: 18, marginBottom: 4 }}>PAS Paesi</h2>
      <p className="subtitle" style={{ marginBottom: 16 }}>
        Roles valid only in one country. Whoever has only these roles does not see the headquarters requests.
        RAC and Administrator of the headquarters see every country.
      </p>
      {error && <div className="banner error">{error.message}</div>}

      {list.map((c) => {
        const mine = (roles ?? [])
          .filter((r) => r.country === c.code)
          .sort((a, b) => label(a.user_id).localeCompare(label(b.user_id)));
        const waiting = (pending ?? []).filter((p) => p.country === c.code);
        return (
          <div key={c.code} className="card">
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 10 }}>
              <b>
                {c.name} ({c.code}) · {c.currency}
                {!c.active && " · not active"}
              </b>
              <ConfirmForm
                action={setCountryActive.bind(null, c.code, !c.active)}
                message={
                  c.active
                    ? `Deactivate ${c.name}? No new requests can be opened; the existing ones stay.`
                    : `Activate ${c.name} again?`
                }
              >
                <button type="submit" className="pill">{c.active ? "Deactivate" : "Activate"}</button>
              </ConfirmForm>
            </div>
            <div style={{ display: "flex", gap: 6, flexWrap: "wrap", marginTop: 8 }}>
              {mine.length === 0 && waiting.length === 0 && (
                <span style={{ fontSize: 12, color: "var(--ink-soft)" }}>Nobody assigned yet.</span>
              )}
              {mine.map((r) => {
                const role = r.role as CountryRole;
                return (
                  <ConfirmForm
                    key={`${r.user_id}-${role}`}
                    action={removeCountryRole.bind(null, r.user_id, c.code, role)}
                    message={`Remove the role "${ROLE_LABEL[role]}" in ${c.name} from ${label(r.user_id)}?`}
                  >
                    <button type="submit" className="pill">
                      {label(r.user_id)}: {ROLE_LABEL[role]} ×
                    </button>
                  </ConfirmForm>
                );
              })}
              {waiting.map((p) => {
                const role = p.role as CountryRole;
                return (
                  <ConfirmForm
                    key={`${p.email}-${role}`}
                    action={cancelPendingCountry.bind(null, p.email, c.code, role)}
                    message={`Cancel the pending role "${ROLE_LABEL[role]}" in ${c.name} for ${p.email}?`}
                  >
                    <button type="submit" className="pill" title="Applied at the first sign-in">
                      {p.email} (not signed in yet): {ROLE_LABEL[role]} ×
                    </button>
                  </ConfirmForm>
                );
              })}
            </div>
          </div>
        );
      })}

      <form action={addCountryRole} style={{ display: "flex", gap: 10, alignItems: "flex-end", flexWrap: "wrap", marginTop: 12 }}>
        <div className="field" style={{ flex: 1, minWidth: 220 }}>
          <label>Email address of the person</label>
          <input name="email" type="email" required list="team-emails" />
          <datalist id="team-emails">
            {people.map((p) => (p.email ? <option key={p.id} value={p.email}>{p.full_name}</option> : null))}
          </datalist>
        </div>
        <div className="field">
          <label>Country</label>
          <select name="country" required>
            {list.filter((c) => c.active).map((c) => (
              <option key={c.code} value={c.code}>{c.name}</option>
            ))}
          </select>
        </div>
        <div className="field">
          <label>Role in the country</label>
          <select name="role">
            {COUNTRY_ROLES.map((r) => (
              <option key={r} value={r}>{ROLE_LABEL[r]}</option>
            ))}
          </select>
        </div>
        <button type="submit" className="primary">Assign</button>
      </form>

      <form action={addCountry} style={{ display: "flex", gap: 10, alignItems: "flex-end", flexWrap: "wrap", marginTop: 20 }}>
        <div className="field" style={{ width: 90 }}>
          <label>Code</label>
          <input name="code" required maxLength={2} placeholder="TZ" />
        </div>
        <div className="field" style={{ flex: 1, minWidth: 180 }}>
          <label>New country</label>
          <input name="name" required placeholder="Tanzania" />
        </div>
        <div className="field" style={{ minWidth: 180 }}>
          <label>Country in Approved projects</label>
          <input name="ap_name" required placeholder="Tanzania" />
        </div>
        <div className="field" style={{ width: 110 }}>
          <label>Currency</label>
          <input name="currency" required maxLength={3} placeholder="TZS" />
        </div>
        <button type="submit" className="pill">Add country</button>
      </form>
    </section>
  );
}
