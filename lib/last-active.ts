/**
 * When people were last active, and when they last really signed in.
 * Server only: needs the service-role client (see migration 028).
 */
import type { createAdminClient } from "@/lib/supabase-admin";

type AdminClient = ReturnType<typeof createAdminClient>;

export type LastSeen = {
  /** Latest of sign-in, session refresh and recorded activity. */
  lastActiveAt: string | null;
  /** Last real sign-in (password, code or link). */
  lastSignInAt: string | null;
};

const NEVER: LastSeen = { lastActiveAt: null, lastSignInAt: null };

/** One person. */
export async function loadLastSeen(admin: AdminClient, uid: string): Promise<LastSeen> {
  const [active, auth] = await Promise.all([
    admin.rpc("user_last_active", { uid }),
    admin.auth.admin.getUserById(uid),
  ]);
  if (active.error) throw new Error(active.error.message);
  if (auth.error) throw new Error(auth.error.message);
  return {
    lastActiveAt: (active.data as string | null) ?? null,
    lastSignInAt: auth.data.user?.last_sign_in_at ?? null,
  };
}

/** Many people in one query. Returns a lookup that answers "never" for unknown ids. */
export async function loadLastSeenMany(
  admin: AdminClient,
  uids: string[]
): Promise<(uid: string) => LastSeen> {
  if (uids.length === 0) return () => NEVER;
  const { data, error } = await admin.rpc("users_last_active", { uids });
  if (error) throw new Error(error.message);
  const rows = (data ?? []) as {
    user_id: string;
    last_active_at: string | null;
    last_sign_in_at: string | null;
  }[];
  const byId = new Map(
    rows.map((r) => [r.user_id, { lastActiveAt: r.last_active_at, lastSignInAt: r.last_sign_in_at }])
  );
  return (uid) => byId.get(uid) ?? NEVER;
}

/** The most recent of several timestamps, ignoring empty ones. */
export function latest(values: (string | null)[]): string | null {
  return values.reduce<string | null>(
    (best, v) => (v && (!best || Date.parse(v) > Date.parse(best)) ? v : best),
    null
  );
}
