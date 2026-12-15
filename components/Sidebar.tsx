"use client";

import NavToggle from "@/components/NavToggle";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { ROLE_LABEL, type Role } from "@/lib/domain/procedures";

/** Small pill for sections still under development / being tested. */
const Wip = () => (
  <span className="wip-badge" title="Section in progress: still being tested, feedback welcome">
    in progress
  </span>
);

export default function Sidebar({
  fullName,
  roles,
  canCreateRequest,
  canSeeContracts,
  canSeeTeam,
  onSignOut,
}: {
  fullName: string;
  roles: Role[];
  canCreateRequest: boolean;
  canSeeContracts: boolean;
  canSeeTeam: boolean;
  onSignOut: () => void;
}) {
  const pathname = usePathname();
  const isActive = (href: string) =>
    href === "/" ? pathname === "/" : pathname.startsWith(href);

  return (
    <aside className="sidebar">
      <NavToggle />
      <div className="brand">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src="/pas-logo-light.svg" width={44} height={44} alt="PAS" />
        <span>Istituto Oikos</span>
      </div>

      <div className="identity">
        <b>{fullName}</b>
        {roles.length > 0 ? roles.map((r) => ROLE_LABEL[r]).join(", ") : "no role"}
      </div>

      <nav className="nav">
        <Link href="/" className={isActive("/") ? "active" : ""}>
          Requests
        </Link>
        {canCreateRequest && (
          <Link href="/requests/new" className={isActive("/requests/new") ? "active" : ""}>
            New request
          </Link>
        )}
        {canCreateRequest && (
          <Link href="/requests/new?type=payment">
            New payment request <Wip />
          </Link>
        )}
        <Link href="/advances" className={isActive("/advances") ? "active" : ""}>
          Advances
        </Link>
        <Link href="/contract-requests" className={isActive("/contract-requests") ? "active" : ""}>
          Contract requests
        </Link>
        <Link href="/trips" className={isActive("/trips") ? "active" : ""}>
          Trasferte <Wip />
        </Link>
        <Link href="/expenses" className={isActive("/expenses") ? "active" : ""}>
          Expense reports <Wip />
        </Link>
        {canSeeContracts && (
          <Link href="/contracts" className={isActive("/contracts") ? "active" : ""}>
            Contracts
          </Link>
        )}
        {canSeeContracts && (
          <Link href="/invoices" className={isActive("/invoices") ? "active" : ""}>
            Invoices
          </Link>
        )}
        {canSeeTeam && (
          <Link href="/settings/team" className={isActive("/settings/team") ? "active" : ""}>
            Team
          </Link>
        )}
        {canSeeTeam && (
          <Link href="/settings/fuel-prices" className={isActive("/settings/fuel-prices") ? "active" : ""}>
            Fuel prices
          </Link>
        )}
        <a href="https://oikos-project-admin.vercel.app" target="_blank" rel="noopener noreferrer">
          Approved projects (AP) ↗
        </a>
      </nav>

      <form action={onSignOut}>
        <button type="submit" className="sidebar-action">
          Sign out
        </button>
      </form>
    </aside>
  );
}
