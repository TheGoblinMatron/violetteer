// Better Auth may supply Date objects or ISO strings. Date.parse(Date) drops
// milliseconds and can trigger repeated refreshes before the grant expires.
export function sessionDeadline(session) {
  if (!session) return Infinity;
  return Math.min(
    new Date(session.session.expiresAt).getTime(),
    session.catalog?.expiresAt ? new Date(session.catalog.expiresAt).getTime() : Infinity,
  );
}
