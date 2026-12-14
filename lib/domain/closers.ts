/** CAR / RAC to tell about a procedure: those designated on the request, otherwise every CAR and RAC. */
export function closersFor(
  designated: { user_id: string; signer_role: string }[],
  roles: { user_id: string; role: string }[],
  exclude: string | null = null
): string[] {
  const isAdmin = (r: string) => r === "CAR" || r === "RAC";
  const pick = (ids: string[]) => Array.from(new Set(ids)).filter((id) => id !== exclude);
  const named = pick(designated.filter((d) => isAdmin(d.signer_role)).map((d) => d.user_id));
  return named.length ? named : pick(roles.filter((r) => isAdmin(r.role)).map((r) => r.user_id));
}
