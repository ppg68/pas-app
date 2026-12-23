import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { ROLE_LABEL, ROLES, type Role } from "@/lib/domain/procedures";
import { addRole, removeRole, cancelPending, updatePersonName, updatePersonAccount, updatePersonFlag } from "./actions";
import RemovePersonButton from "./RemovePersonButton";
import ConfirmForm from "@/components/ConfirmForm";
import CountriesSection from "./CountriesSection";

export default async function TeamSettingsPage({
  searchParams,
}: {
  searchParams: Promise<{ error?: string }>;
}) {
  const { error } = await searchParams;
  const supabase = await createClient();

  const {
    data: { user },
  } = await supabase.auth.getUser();

  const { data: myRoles } = await supabase
    .from("user_roles")
    .select("role")
    .eq("user_id", user?.id ?? "");
  // Team is admin-only: everyone else is sent back to the request list.
  if (!(myRoles ?? []).some((r) => r.role === "ADMIN")) redirect("/");

  const { data: profiles } = await supabase
    .from("profiles")
    .select("id, full_name, email, callisto_account, can_file_for_others")
    .order("full_name");
  const { data: allRoles } = await supabase.from("user_roles").select("user_id, role");

  const { data: countryRoles } = await supabase.from("country_roles").select("user_id, country, role");

  const { data: pending } = await supabase
    .from("pending_roles")
    .select("email, role")
    .order("email");

  const rolesByUser = new Map<string, Role[]>();
  (allRoles ?? []).forEach((r) => {
    const list = rolesByUser.get(r.user_id) ?? [];
    list.push(r.role as Role);
    rolesByUser.set(r.user_id, list);
  });

  return (
    <div style={{ maxWidth: 640 }}>
      <h1 style={{ marginBottom: 4 }}>Team &amp; roles</h1>
      <p className="subtitle" style={{ marginBottom: 20 }}>
        Each person can have multiple roles at once — segregation of duties is
        checked per individual request, not per person (as in the prototype).
      </p>


      <div style={{ marginBottom: 24 }}>
        {(profiles ?? []).map((p) => {
          const roles = rolesByUser.get(p.id) ?? [];
          return (
            <div
              key={p.id}
              className="card"
              style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}
            >
              <div>
                <form
                  action={updatePersonName.bind(null, p.id)}
                  style={{ display: "flex", gap: 6, alignItems: "center", marginBottom: 2 }}
                >
                  <input
                    name="full_name"
                    defaultValue={p.full_name}
                    aria-label={`Name of ${p.email ?? "this person"}`}
                    style={{ fontSize: 14, fontWeight: 500, minWidth: 220 }}
                  />
                  <button type="submit" className="pill">
                    Save name
                  </button>
                </form>
                <form
                  action={updatePersonAccount.bind(null, p.id)}
                  style={{ display: "flex", gap: 6, alignItems: "center", marginBottom: 4 }}
                >
                  <input
                    name="callisto_account"
                    defaultValue={p.callisto_account ?? ""}
                    placeholder="Callisto account (e.g. D136)"
                    aria-label={`Callisto account of ${p.email ?? "this person"}`}
                    style={{ fontSize: 13, width: 220 }}
                  />
                  <button type="submit" className="pill">
                    Save account
                  </button>
                </form>
                <form
                  action={updatePersonFlag.bind(null, p.id, !p.can_file_for_others)}
                  style={{ display: "flex", gap: 6, alignItems: "center", marginBottom: 4 }}
                >
                  <span style={{ fontSize: 13 }}>
                    Expense reports: files for others and flags as paid: <b>{p.can_file_for_others ? "yes" : "no"}</b>
                  </span>
                  <button type="submit" className="pill">
                    {p.can_file_for_others ? "Remove" : "Allow"}
                  </button>
                </form>
                <div style={{ fontSize: 12, color: "var(--ink-soft)" }}>
                  {p.email} ·{" "}
                  {roles.length > 0
                    ? roles.map((r) => ROLE_LABEL[r]).join(", ")
                    : (countryRoles ?? []).some((c) => c.user_id === p.id)
                      ? "no headquarters role"
                      : "no role assigned — cannot sign anything yet"}
                  {(countryRoles ?? [])
                    .filter((c) => c.user_id === p.id)
                    .map((c) => ` · ${c.country}: ${ROLE_LABEL[c.role as Role]}`)
                    .join("")}
                </div>
              </div>
              <div style={{ display: "flex", gap: 6, flexWrap: "wrap", alignItems: "center", justifyContent: "flex-end" }}>
                {roles.map((r) => (
                  <ConfirmForm
                    key={r}
                    action={removeRole.bind(null, p.id, r)}
                    message={`Remove the role "${ROLE_LABEL[r]}" from ${p.full_name || p.email || "this person"}?`}
                  >
                    <button type="submit" className="pill">
                      {ROLE_LABEL[r]} ×
                    </button>
                  </ConfirmForm>
                ))}
                {p.id !== user?.id && <RemovePersonButton userId={p.id} name={p.full_name || p.email || "this person"} />}
              </div>
            </div>
          );
        })}
      </div>

      {(pending ?? []).length > 0 && (
        <div style={{ marginBottom: 24 }}>
          <h2 style={{ fontSize: 15, marginBottom: 8 }}>Pending — not signed in yet</h2>
          {(pending ?? []).map((p) => (
            <div
              key={`${p.email}-${p.role}`}
              className="card"
              style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}
            >
              <div>
                <div style={{ fontSize: 14, fontWeight: 500 }}>{p.email}</div>
                <div style={{ fontSize: 12, color: "var(--ink-soft)" }}>
                  {ROLE_LABEL[p.role as Role]} — applied automatically at first sign-in
                </div>
              </div>
              <ConfirmForm
                action={cancelPending.bind(null, p.email, p.role as Role)}
                message={`Cancel the pending role "${ROLE_LABEL[p.role as Role]}" for ${p.email}?`}
              >
                <button type="submit" className="pill">Cancel ×</button>
              </ConfirmForm>
            </div>
          ))}
        </div>
      )}

      {error && <div className="banner error">{error}</div>}

      <form action={addRole} style={{ display: "flex", gap: 10, alignItems: "flex-end" }}>
        <div className="field" style={{ flex: 1 }}>
          <label>Email address of the person (if they have not signed in yet, the role stays pending)</label>
          <input name="email" type="email" required placeholder="firstname.lastname@istituto-oikos.org" />
        </div>
        <div className="field">
          <label>Role to assign</label>
          <select name="role">
            {ROLES.map((r) => (
              <option key={r} value={r}>
                {ROLE_LABEL[r]}
              </option>
            ))}
          </select>
        </div>
        <button type="submit" className="primary">
          Assign
        </button>
      </form>

      <CountriesSection people={profiles ?? []} />
    </div>
  );
}
