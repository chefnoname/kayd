/**
 * Who is calling a client-app API route, and for which organisation.
 * Server-only: never import this from a client component.
 */
import type { SupabaseClient } from "@supabase/supabase-js";
import { isKaydStaff, loadMasterAccess } from "@/lib/master-access";
import { logKaydAccess, staffFromUserId, type AccessEntry, type ConsoleStaff } from "@/lib/console/server";

export type Caller = {
  userId: string;
  role: string;
  organisationId: string | null;
  /** Set when this is Kayd's master account working in a client account. */
  master: ConsoleStaff | null;
};

/** The signed-in caller, or null when nobody is signed in. */
export async function getCaller(supabase: SupabaseClient): Promise<Caller | null> {
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return null;

  // The master account acts as an admin of the client account it has open.
  if (isKaydStaff(user)) {
    const access = await loadMasterAccess(supabase);
    const staff = access && (await staffFromUserId(user.id));
    return {
      userId: user.id,
      role: staff ? "admin" : "staff",
      organisationId: staff ? access.organisationId : null,
      master: staff || null,
    };
  }

  const { data } = await supabase
    .from("staff_users")
    .select("role, organisation_id")
    .eq("id", user.id)
    .maybeSingle();
  return {
    userId: user.id,
    role: (data?.role as string | null) ?? "staff",
    organisationId: (data?.organisation_id as string | null) ?? null,
    master: null,
  };
}

/**
 * Record a change the master account made through a server route. Those use the
 * service role, so the database triggers can't tell who it was. Call it before
 * the change: if it can't be logged, it must not happen.
 */
export async function logMasterChange(
  caller: Caller,
  entry: Omit<AccessEntry, "organisationId">
): Promise<void> {
  if (!caller.master) return;
  await logKaydAccess(caller.master, { ...entry, organisationId: caller.organisationId });
}
