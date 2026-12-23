import type { SupabaseClient, User } from "@supabase/supabase-js";

/** The client account Kayd's master login has open right now. */
export type MasterAccess = {
  organisationId: string;
  organisationName: string;
  expiresAt: string;
};

/** True for Kayd team logins. Only the service role can set this flag. */
export function isKaydStaff(user: Pick<User, "app_metadata"> | null | undefined): boolean {
  const flag = user?.app_metadata?.kayd_staff;
  return flag === true || flag === "true";
}

/**
 * Ask the database which client account the caller has open, if any. The
 * database checks that the caller is the master and that the time has not run
 * out (kayd_master_access, migration 030). Any error counts as no access.
 */
export async function loadMasterAccess(
  supabase: Pick<SupabaseClient, "rpc">
): Promise<MasterAccess | null> {
  const { data, error } = await supabase.rpc("kayd_master_access");
  const row = Array.isArray(data) ? data[0] : data;
  if (error || !row?.organisation_id) return null;
  return {
    organisationId: row.organisation_id,
    organisationName: row.organisation_name,
    expiresAt: row.expires_at,
  };
}
