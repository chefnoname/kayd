import type { createClient } from "@/lib/supabase";

type Client = ReturnType<typeof createClient>;

/** The id of a day that is only being looked at: it has no row in the database. */
export const UNSAVED_DAY = "";

/** What a new day holds before anyone touches it: the opening pounds and nothing else. */
export function newDay(date: string, openingGBP: number) {
  return {
    date,
    opening_gbp: openingGBP,
    cash_in_safe_gbp: openingGBP,
    closing_gbp: openingGBP,
  };
}

/** Create the day's row if it is missing, and return its id either way. */
export async function startDay(
  supabase: Client,
  orgId: string,
  date: string,
  openingGBP: number
): Promise<string> {
  const { error } = await supabase
    .from("daily_balances")
    .upsert(
      { organisation_id: orgId, ...newDay(date, openingGBP) },
      { onConflict: "organisation_id,date", ignoreDuplicates: true }
    );
  if (error) throw error;
  const { data, error: readError } = await supabase
    .from("daily_balances")
    .select("id")
    .eq("organisation_id", orgId)
    .eq("date", date)
    .single();
  if (readError) throw readError;
  return data.id as string;
}
