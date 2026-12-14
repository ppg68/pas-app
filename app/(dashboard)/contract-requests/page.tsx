import Link from "next/link";
import { createClient } from "@/lib/supabase/server";
import ContractRequestsTable from "@/components/contract-requests/ContractRequestsTable";
import { type ContractApproval, type ContractRequestRow } from "@/lib/domain/contractRequests";

export default async function ContractRequestsPage({
  searchParams,
}: {
  searchParams: Promise<{ created?: string }>;
}) {
  const { created } = await searchParams;
  const supabase = await createClient();
  const { data } = await supabase
    .from("contract_requests")
    .select("id, number, kind, status, party_name, requester_name, amount, currency, start_date, end_date, created_at, contract_id")
    .order("created_at", { ascending: false });
  const rows = (data ?? []) as Pick<
    ContractRequestRow,
    "id" | "number" | "kind" | "status" | "party_name" | "requester_name" | "amount" | "currency" | "start_date" | "end_date" | "created_at" | "contract_id"
  >[];

  const { data: aps } = await supabase.from("contract_approvals").select("request_id, signer_role, signed_at");
  const approvals = (aps ?? []) as Pick<ContractApproval, "request_id" | "signer_role" | "signed_at">[];
  const missing = (id: string) =>
    approvals
      .filter((a) => a.request_id === id && !a.signed_at)
      .map((a) => a.signer_role)
      .join(", ");

  return (
    <div>
      <div className="page-header">
        <div>
          <h1>Contract requests</h1>
          <p className="subtitle">Request to activate a contract with a consultant or a company (PR09 form, online).</p>
        </div>
        <div className="page-actions">
          <Link href="/contract-requests/new" className="primary">
            + New request
          </Link>
        </div>
      </div>

      {created && (
        <div className="banner">
          Request {created} sent. The approvers have been notified by email.
        </div>
      )}

      {rows.length === 0 ? (
        <p className="empty">No contract requests yet.</p>
      ) : (
        <ContractRequestsTable rows={rows.map((r) => ({ ...r, missing: missing(r.id) }))} />
      )}
    </div>
  );
}
