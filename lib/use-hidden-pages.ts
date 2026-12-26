"use client";

import { useEffect, useState } from "react";
import { createClient } from "@/lib/supabase";
import { getOrganisationId } from "@/lib/org";
import { cleanHiddenPages, type PageKey } from "@/lib/pages";

// One read per organisation per page load, shared by the menu and the page gate.
let cache: { orgId: string; pages: Promise<PageKey[]> } | null = null;

async function load(orgId: string): Promise<PageKey[]> {
  const { data, error } = await createClient()
    .from("organisations")
    .select("hidden_pages")
    .eq("id", orgId)
    .maybeSingle();
  // Before migration 033 the column is missing: every page stays on.
  if (error || !data) return [];
  return cleanHiddenPages((data as { hidden_pages?: unknown }).hidden_pages);
}

/** Pages Kayd has switched off for the signed-in organisation. Empty while loading. */
export function useHiddenPages(): PageKey[] {
  const [hidden, setHidden] = useState<PageKey[]>([]);
  useEffect(() => {
    let cancelled = false;
    (async () => {
      const orgId = await getOrganisationId();
      if (!orgId) return;
      if (!cache || cache.orgId !== orgId) cache = { orgId, pages: load(orgId) };
      const pages = await cache.pages;
      if (!cancelled) setHidden(pages);
    })();
    return () => {
      cancelled = true;
    };
  }, []);
  return hidden;
}
