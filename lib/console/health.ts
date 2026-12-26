/**
 * Live checks of the services the console itself depends on. Each check is a
 * real call made now, so "Working" means it just answered. Server only.
 */
import { createAdminClient } from "@/lib/supabase-admin";

export type ServiceCheck = { name: string; ok: boolean; ms: number };

async function timed(name: string, run: () => Promise<{ error: unknown }>): Promise<ServiceCheck> {
  const started = Date.now();
  try {
    const { error } = await run();
    return { name, ok: !error, ms: Date.now() - started };
  } catch {
    return { name, ok: false, ms: Date.now() - started };
  }
}

export async function checkServices(): Promise<ServiceCheck[]> {
  const admin = createAdminClient();
  return Promise.all([
    timed("Database", async () => admin.from("organisations").select("id", { count: "exact", head: true })),
    timed("Sign-in", async () => admin.auth.admin.listUsers({ page: 1, perPage: 1 })),
  ]);
}
