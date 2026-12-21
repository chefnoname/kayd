/**
 * When people were last active: the latest of sign-in, session refresh and
 * recorded activity. Server only: needs the service-role client (migration 028).
 */
import type { createAdminClient } from "@/lib/supabase-admin";

type AdminClient = ReturnType<typeof createAdminClient>;

/** One person. */
export async function loadLastActive(admin: AdminClient, uid: string): Promise<string | null> {
  const { data, error } = await admin.rpc("user_last_active", { uid });
  if (error) throw new Error(error.message);
  return (data as string | null) ?? null;
}

/** Many people in one query. Returns a lookup that answers null for unknown ids. */
export async function loadLastActiveMany(
  admin: AdminClient,
  uids: string[]
): Promise<(uid: string) => string | null> {
  if (uids.length === 0) return () => null;
  const { data, error } = await admin.rpc("users_last_active", { uids });
  if (error) throw new Error(error.message);
  const rows = (data ?? []) as { user_id: string; last_active_at: string | null }[];
  const byId = new Map(rows.map((r) => [r.user_id, r.last_active_at]));
  return (uid) => byId.get(uid) ?? null;
}

/** The most recent of several timestamps, ignoring empty ones. */
export function latest(values: (string | null)[]): string | null {
  return values.reduce<string | null>(
    (best, v) => (v && (!best || Date.parse(v) > Date.parse(best)) ? v : best),
    null
  );
}
