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
  countries,
  countryRoleText,
  isHq,
}: {
  fullName: string;
  roles: Role[];
  canCreateRequest: boolean;
  canSeeContracts: boolean;
  canSeeTeam: boolean;
  onSignOut: () => void;
  /** country offices of this person (PAS Paesi) */
  countries: { code: string; name: string }[];
  countryRoleText: string;
  /** has at least one headquarters role, or no country at all */
  isHq: boolean;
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
        {[roles.map((r) => ROLE_LABEL[r]).join(", "), countryRoleText].filter(Boolean).join(" · ") || "no role"}
      </div>

      <nav className="nav">
        {isHq && (
          <>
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
          </>
        )}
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
        {countries.length > 0 && (
          <>
            <div style={{ marginTop: 12, fontSize: 11, letterSpacing: 1, opacity: 0.6, padding: "0 12px" }}>PAS PAESI</div>
            {countries.map((c) => (
              <Link key={c.code} href={`/paesi/${c.code}`} className={isActive(`/paesi/${c.code}`) ? "active" : ""}>
                {c.name}
              </Link>
            ))}
          </>
        )}
      </nav>

      <form action={onSignOut}>
        <button type="submit" className="sidebar-action">
          Sign out
        </button>
      </form>
    </aside>
  );
}
