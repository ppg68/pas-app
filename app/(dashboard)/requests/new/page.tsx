import Link from "next/link";
import { createClient } from "@/lib/supabase/server";
import type { Role } from "@/lib/domain/procedures";
import { fetchProjectCups, fetchProjectList } from "@/lib/domain/projectCups";
import { fetchProjectPms } from "@/lib/domain/projectPm";
import ProcedureGuide from "@/components/requests/ProcedureGuide";
import NewRequestForm, { type Candidate } from "@/components/requests/NewRequestForm";
import NewPaymentForm from "@/components/requests/NewPaymentForm";

const APPROVER_ROLES: Role[] = ["PM", "CAR", "RAC"];

export default async function NewRequestPage({
  searchParams,
}: {
  searchParams: Promise<{ error?: string; type?: string }>;
}) {
  const { error, type } = await searchParams;
  const paymentOnly = type === "payment";

  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  const projectCups = await fetchProjectCups(supabase);
  const projectList = await fetchProjectList(supabase);

  const [{ data: roleRows }, { data: profiles }, { data: assignmentRows }] = await Promise.all([
    supabase.from("user_roles").select("user_id, role").in("role", APPROVER_ROLES),
    supabase.from("profiles").select("id, full_name, email"),
    supabase.from("project_assignments").select("project_code, pm_user_id, car_user_id"),
  ]);

  const profileById = new Map((profiles ?? []).map((p) => [p.id, p]));
  const candidates: Partial<Record<Role, Candidate[]>> = {};
  (roleRows ?? []).forEach((r) => {
    // The creator can never sign their own request, so they are not offered.
    if (r.user_id === user?.id) return;
    const p = profileById.get(r.user_id);
    if (!p?.email) return;
    const role = r.role as Role;
    (candidates[role] ??= []).push({ id: p.id, name: p.full_name, email: p.email });
  });
  Object.values(candidates).forEach((list) => list.sort((a, b) => a.name.localeCompare(b.name)));

  const { data: myRoleRows } = await supabase.from("user_roles").select("role").eq("user_id", user?.id ?? "");
  const creatorHasPmRole = (myRoleRows ?? []).some((r) => r.role === "PM");

  const assignments: Record<string, Partial<Record<"PM" | "CAR", string>>> = {};
  (assignmentRows ?? []).forEach((a) => {
    assignments[a.project_code] = {
      ...(a.pm_user_id ? { PM: a.pm_user_id } : {}),
      ...(a.car_user_id ? { CAR: a.car_user_id } : {}),
    };
  });

  // the PM written in the project card (Progetti approvati) is only a SUGGESTION for the PM approver
  const projectPms = await fetchProjectPms(supabase);
  Object.entries(projectPms).forEach(([code, pmId]) => {
    assignments[code] = { ...(assignments[code] ?? {}), PM: pmId };
  });

  return (
    <div style={{ maxWidth: 640 }}>
      <div style={{ display: "flex", alignItems: "center", gap: 10, marginBottom: 16 }}>
        <h1 style={{ margin: 0 }}>{paymentOnly ? "New payment request" : "New request"}</h1>
        <ProcedureGuide currentStage="request" paymentOnly={paymentOnly} />
      </div>
      <div style={{ display: "flex", gap: 8, marginBottom: 16, fontSize: 13 }}>
        <Link href="/requests/new" style={{ padding: "4px 12px", border: "1px solid var(--line)", borderRadius: 999, fontWeight: paymentOnly ? 400 : 600 }}>
          Purchase (IR)
        </Link>
        <Link href="/requests/new?type=payment" style={{ padding: "4px 12px", border: "1px solid var(--line)", borderRadius: 999, fontWeight: paymentOnly ? 600 : 400 }}>
          Payment only (no IR)
        </Link>
      </div>

      {error && <div className="banner error">{error}</div>}

      {paymentOnly ? (
        <NewPaymentForm candidates={candidates} assignments={assignments} projectCups={projectCups} projectList={projectList} creatorHasPmRole={creatorHasPmRole} />
      ) : (
        <NewRequestForm candidates={candidates} assignments={assignments} projectCups={projectCups} projectList={projectList} creatorHasPmRole={creatorHasPmRole} />
      )}
    </div>
  );
}
